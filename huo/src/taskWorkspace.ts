import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

export type TaskDraft={
  project:"Atlas"|"Beacon";
  title:string;
  description:string;
  model:string;
  effort:string;
  fast:boolean;
};
type Write=
  | {action:"create";revision:number;draft:TaskDraft}
  | {action:"retry";revision:number;id:string}
  | {action:"move";revision:number;id:string;index:number};
export type TaskRequest={action:"read"}|Write;
export type TaskSnapshot={revision:number;order:string[];created:TaskDraft[];retries:string[]};
export type TaskWorkspace={
  request:(input:TaskRequest,signal:AbortSignal)=>Promise<TaskSnapshot>;
};
export class TaskFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Task operation failed: "+status);
    this.status=status;
  }
}

const base=["pilot-notes",...Array.from({length:12},(_,i)=>"q-"+(i+1))];
export const capacity=53;
const models=["Astra","Astra-mini","Opus","Sonnet","Neon","Flash","ollama/local","opencode-go/orbit","ember:7b"];
function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new TaskFailure(status);
}
function exact(value:unknown,fields:string[],status=502):asserts value is Record<string,unknown> {
  check(value && typeof value==="object" && !Array.isArray(value) &&
    Reflect.ownKeys(value).length===fields.length && fields.every(field=>Object.hasOwn(value,field)),status);
}
function count(value:unknown):value is number {
  return typeof value==="number" && Number.isSafeInteger(value) && value>=0;
}
function historyId(id:unknown):id is string {
  return typeof id==="string" && /^h-[1-9]\d{0,2}$/.test(id) && Number(id.slice(2))<=380;
}
export function failed(id:string) {
  return Number(id.slice(2))%5===1;
}
function queueId(id:unknown):id is string {
  if(typeof id!=="string") return false;
  if(id.startsWith("retry-")) {
    const original="h-"+id.slice(6);
    return historyId(original) && failed(original);
  }
  return base.includes(id) || (/^new-[1-9]\d?$/.test(id) && Number(id.slice(4))<=capacity-base.length);
}
export function validTaskText(value:unknown,limit:number):value is string {
  return typeof value==="string" && value.length<=2*limit && [...value].length<=limit &&
    !/[\u0000-\u0009\u000b-\u001f\u007f\ud800-\udfff]/u.test(value);
}
function draft(value:unknown,status:number):TaskDraft {
  exact(value,["project","title","description","model","effort","fast"],status);
  const {project,title,description,model,effort,fast}=value;
  check(project==="Atlas" || project==="Beacon",status);
  check(validTaskText(title,120) && title.length && !title.includes("\n") && title.trim()===title,status);
  check(validTaskText(description,1200),status);
  check(typeof model==="string" && models.includes(model) && typeof effort==="string",status);
  check(effort==="" || (["Astra","Opus","Sonnet","Neon"].includes(model) && ["low","medium","high"].includes(effort)) ||
    (model==="Astra" && effort==="xhigh") || (model==="Opus" && effort==="max"),status);
  check(fast===false || (fast===true && (model==="Astra" || model==="Opus")),status);
  return {project,title,description,model,effort,fast};
}

// Only checked primitives cross the async boundary, including the nested draft.
function request(input:TaskRequest):TaskRequest {
  check(input && typeof input==="object",400);
  const {action}=input;
  if(action==="read") {
    exact(input,["action"],400);
    return {action};
  }
  const {revision}=input;
  check(count(revision),400);
  if(action==="create") {
    exact(input,["action","revision","draft"],400);
    return {action,revision,draft:draft(input.draft,400)};
  }
  const {id}=input;
  if(action==="retry") {
    exact(input,["action","revision","id"],400);
    check(historyId(id),400);
    return {action,revision,id};
  }
  exact(input,["action","revision","id","index"],400);
  const {index}=input;
  check(action==="move" && queueId(id) && count(index) && index<capacity,400);
  return {action,revision,id,index};
}

function initial():TaskSnapshot {
  return {revision:0,order:[...base],created:[],retries:[]};
}

// The sample publishes this snapshot. The signed transport requires an exact acknowledgement.
function apply(state:TaskSnapshot,next:Write):TaskSnapshot {
  check(next.revision===state.revision && next.revision<Number.MAX_SAFE_INTEGER,409);
  const result=structuredClone(state);
  const {order,created,retries}=result;
  if(next.action==="move") {
    const from=order.indexOf(next.id);
    check(from>=0 && next.index<order.length && next.index!==from,409);
    order.splice(from,1);
    order.splice(next.index,0,next.id);
  } else {
    check(order.length<capacity,409);
    if(next.action==="create") {
      created.push(next.draft);
      order.push("new-"+created.length);
    } else {
      check(failed(next.id) && !retries.includes(next.id),409);
      retries.push(next.id);
      order.push("retry-"+next.id.slice(2));
    }
  }
  result.revision++;
  return result;
}

function decode(data:ArrayBuffer):TaskSnapshot {
  let raw:string,value:unknown;
  try {
    raw=new TextDecoder("utf-8",{fatal:true}).decode(data);
    value=JSON.parse(raw);
  } catch {
    throw new TaskFailure(502);
  }
  exact(value,["revision","order","created","retries"]);
  const {revision,order,created,retries}=value;
  check(count(revision) && Array.isArray(order) && Array.isArray(created) && Array.isArray(retries));
  check(order.length<=capacity && order.length===base.length+created.length+retries.length);
  // JSON.parse loses duplicate fields. Count separators outside quoted draft text.
  let quoted=false,fields=0;
  for(let i=0;i<raw.length;i++) {
    if(quoted && raw[i]==="\\") i++;
    else if(raw[i]==='"') quoted=!quoted;
    else if(!quoted && raw[i]===":") fields++;
  }
  check(fields===4+6*created.length);
  const drafts=created.map(item=>draft(item,502));
  check(retries.every(id=>historyId(id) && failed(id)) && new Set(retries).size===retries.length);
  const expected=new Set([...base,...drafts.map((_,i)=>"new-"+(i+1)),...retries.map(id=>"retry-"+id.slice(2))]);
  check(order.every(id=>expected.delete(id)));
  return {revision,order,created:drafts,retries};
}

// For each prefix, count how many rows could have stayed in their original relative order.
function retained(before:string[],after:string[]) {
  const lengths=new Array<number>(before.length+1).fill(0);
  return [0,...after.map(id=>{
    const i=before.indexOf(id)+1;
    if(i>0) lengths[i]=1+Math.max(...lengths.slice(0,i));
    return Math.max(...lengths);
  })];
}

function validateRead(previous:TaskSnapshot,result:TaskSnapshot) {
  const {order,created,retries}=result;
  check(previous.created.every((item,i)=>JSON.stringify(item)===JSON.stringify(created[i])));
  check(previous.retries.every((id,i)=>id===retries[i]));
  const moves=result.revision-previous.revision-(order.length-previous.order.length);
  check(moves>=0);
  // Across tabs, appends may interleave. Unmoved rows are an old subsequence followed by
  // a merge of the two append logs. Every other row costs at least one move.
  const old=retained(previous.order,order);
  const reversed=order.toReversed();
  const added=retained(created.map((_,i)=>"new-"+(i+1)).slice(previous.created.length).reverse(),reversed);
  const retried=retained(retries.slice(previous.retries.length).map(id=>"retry-"+id.slice(2)).reverse(),reversed);
  const kept=Math.max(...old.map((n,i)=>n+added[order.length-i]+retried[order.length-i]));
  check(order.length-kept<=moves);
  // A single move must change the order unless both logs grew and could have interleaved differently.
  if(moves===1 && kept===order.length)
    check(created.length>previous.created.length && retries.length>previous.retries.length);
}

export function createTaskWorkspace():TaskWorkspace|undefined {
  if(!session || isStale()) return;
  const grant=()=>document.querySelector<HTMLMetaElement>('meta[name="huo-tasks"]')?.content;
  const csrf=grant();
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const headers={Accept:"application/json","Content-Type":"application/json","X-Baton-CSRF":csrf,
    "X-Huo-Pilot":session.digest,"X-Huo-Build":session.server};
  const path="/pilot/api/tasks";
  let latest=initial();
  let writing=false;
  return {
    async request(input,signal) {
      signal.throwIfAborted();
      const next=request(input);
      check(!isStale() && grant()===csrf,0);
      if(next.action!=="read") check(!writing,409);
      const predicted=next.action==="read" ? undefined : apply(latest,next);
      if(predicted) writing=true;
      try {
        const response=await fetch(path,{method:"POST",mode:"same-origin",credentials:"same-origin",
          cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",headers,body:JSON.stringify(next),signal});
        checkPilotResponse(response);
        signal.throwIfAborted();
        if(!response.ok) throw new TaskFailure(response.status);
        check(response.status===200 && !response.redirected && response.body &&
          (!response.url || response.url===location.origin+path) &&
          response.headers.get("content-type")?.split(";")[0]==="application/json");
        let bytes=0;
        const limited=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
          transform(chunk,controller) {
            bytes+=chunk.byteLength;
            // Forty full drafts, including four-byte UTF-8 characters, plus metadata.
            check(bytes<=256*1024);
            controller.enqueue(chunk);
          },
        }),{signal});
        const data=await new Response(limited).arrayBuffer();
        signal.throwIfAborted();
        check(!isStale() && grant()===csrf,0);
        const result=decode(data);
        if(predicted) check(JSON.stringify(result)===JSON.stringify(predicted));
        check(result.revision>=latest.revision,409);
        if(!predicted || result.revision===latest.revision) validateRead(latest,result);
        latest=result;
        return structuredClone(result);
      } catch(error) {
        signal.throwIfAborted();
        if(error instanceof TaskFailure) throw error;
        throw new TaskFailure(0);
      } finally {
        if(predicted) writing=false;
      }
    },
  };
}

export function sampleTasks():TaskWorkspace {
  let state=initial();
  return {
    async request(input,signal) {
      signal.throwIfAborted();
      const next=request(input);
      await Promise.resolve();
      signal.throwIfAborted();
      if(next.action!=="read") state=apply(state,next);
      return structuredClone(state);
    },
  };
}
