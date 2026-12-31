import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

export type Data={revision:number;worker:boolean;tool:boolean;mcp:boolean;cache:boolean;ticket:string|null};
const targets={
  stop:["worker",false],clean:["cache",false],
  enableTool:["tool",true],disableTool:["tool",false],
  enableMcp:["mcp",true],disableMcp:["mcp",false],
} as const;
export type Operation=keyof typeof targets;
type Write={revision:number;operation:Operation} & (
  | {action:"prepare"}
  | {action:"confirm"|"cancel";ticket:string}
);
export type MachineRequest={action:"read"}|Write;
export type MachineSource={request:(input:MachineRequest,signal:AbortSignal)=>Promise<Data>};
export class MachineFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Machine operation failed: "+status);
    this.status=status;
  }
}

function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new MachineFailure(status);
}
function exact(value:unknown,keys:string[]):value is Record<string,unknown> {
  return !!value && typeof value==="object" && !Array.isArray(value) &&
    Reflect.ownKeys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
}
function count(value:unknown):value is number {
  return typeof value==="number" && Number.isSafeInteger(value) && value>=0;
}
function validTicket(value:unknown):value is string {
  return typeof value==="string" && /^[a-f0-9]{32}$/.test(value);
}

// Copy only the validated primitives before yielding or serializing.
function request(input:MachineRequest):MachineRequest {
  check(input && typeof input==="object",400);
  const {action}=input;
  if(action==="read") {
    check(exact(input,["action"]),400);
    return {action};
  }
  const {revision,operation}=input;
  check(count(revision) && typeof operation==="string" && Object.hasOwn(targets,operation),400);
  if(action==="prepare") {
    check(exact(input,["action","revision","operation"]),400);
    return {action,revision,operation};
  }
  check((action==="confirm" || action==="cancel") && exact(input,["action","revision","operation","ticket"]),400);
  const {ticket}=input;
  check(validTicket(ticket),409);
  return {action,revision,operation,ticket};
}

function initial():Data {
  return {revision:0,worker:true,tool:true,mcp:false,cache:true,ticket:null};
}
function predict(state:Data,input:Write):Data {
  const [field,value]=targets[input.operation];
  check(input.revision===state.revision && input.revision<Number.MAX_SAFE_INTEGER && state[field]!==value,409);
  return input.action==="confirm" ? {...state,[field]:value,revision:state.revision+1} : state;
}

// One source is one portable session. Only the prepare reply carries the ticket.
export function sampleMachines(now=()=>performance.now()):MachineSource {
  let state=initial();
  let pending:{operation:Operation;revision:number;ticket:string;expires:number}|undefined;
  return {
    async request(input,signal) {
      signal.throwIfAborted();
      const next=request(input);
      await Promise.resolve();
      signal.throwIfAborted();
      if(next.action==="read") return {...state};
      const predicted=predict(state,next);
      const {revision,operation}=next;
      if(next.action==="prepare") {
        const ticket=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,"0")).join("");
        pending={revision,operation,ticket,expires:now()+60000};
        return {...state,ticket};
      }
      check(pending && pending.ticket===next.ticket && pending.revision===revision &&
        pending.operation===operation && now()<pending.expires,409);
      pending=undefined;
      state=predicted;
      return {...state};
    },
  };
}

function decode(data:ArrayBuffer,prepare:boolean):Data {
  let raw:string,value:unknown;
  try {
    raw=new TextDecoder("utf-8",{fatal:true}).decode(data);
    value=JSON.parse(raw);
  } catch {
    throw new MachineFailure(502);
  }
  // No valid string here contains a colon. Reject duplicate keys lost by JSON.parse.
  check(exact(value,["revision","worker","tool","mcp","cache","ticket"]) && raw.split(":").length===7);
  const {revision,worker,tool,mcp,cache,ticket}=value;
  check(count(revision) && typeof worker==="boolean" && typeof tool==="boolean" &&
    typeof mcp==="boolean" && typeof cache==="boolean");
  if(prepare) check(validTicket(ticket));
  else check(ticket===null);
  return {revision,worker,tool,mcp,cache,ticket};
}

// Each confirmation flips one flag. Only tool and MCP can flip back.
function validateRead(previous:Data,result:Data) {
  check((previous.worker || !result.worker) && (previous.cache || !result.cache));
  const changes=(["worker","tool","mcp","cache"] as const).filter(key=>previous[key]!==result[key]).length;
  const gap=result.revision-previous.revision;
  check(gap>=changes && (gap-changes)%2===0);
}

export function pilotMachines():MachineSource|undefined {
  if(!session || isStale()) return;
  const grant=()=>document.querySelector<HTMLMetaElement>('meta[name="huo-machines"]')?.content;
  const csrf=grant();
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const path="/pilot/api/machines";
  const headers={Accept:"application/json","Content-Type":"application/json","X-Baton-CSRF":csrf,
    "X-Huo-Pilot":session.digest,"X-Huo-Build":session.server};
  let latest=initial(),writing=false;
  return {
    async request(input,signal) {
      signal.throwIfAborted();
      const next=request(input);
      check(!isStale() && grant()===csrf,0);
      if(next.action!=="read") check(!writing,409);
      const predicted=next.action==="read" ? undefined : predict(latest,next);
      if(predicted) writing=true;
      let response:Response|undefined;
      try {
        response=await fetch(path,{method:"POST",mode:"same-origin",credentials:"same-origin",
          cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",headers,body:JSON.stringify(next),signal});
        checkPilotResponse(response);
        signal.throwIfAborted();
        check(!isStale() && grant()===csrf,0);
        if(!response.ok) throw new MachineFailure(response.status);
        check(response.status===200 && !response.redirected && response.body &&
          (!response.url || response.url===location.origin+path) &&
          response.headers.get("content-type")?.split(";")[0]==="application/json");
        let bytes=0;
        const limited=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
          transform(chunk,controller) {
            bytes+=chunk.byteLength;
            check(bytes<=1024);
            controller.enqueue(chunk);
          },
        }),{signal});
        const data=await new Response(limited).arrayBuffer();
        signal.throwIfAborted();
        check(!isStale() && grant()===csrf,0);
        const result=decode(data,next.action==="prepare");
        if(predicted) {
          check(result.revision===predicted.revision);
          validateRead(predicted,result);
        }
        check(result.revision>=latest.revision,409);
        validateRead(latest,result);
        latest={...result,ticket:null};
        return result;
      } catch(error) {
        signal.throwIfAborted();
        if(error instanceof MachineFailure) throw error;
        throw new MachineFailure(response?.status===401 ? 401 : 0);
      } finally {
        if(predicted) writing=false;
      }
    },
  };
}
