import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

export type Mode="full"|"read";
export type Device={id:string;mode:Mode};
export type Data={revision:number;serial:number;devices:Device[];pending:Device|null};
type Write={revision:number} & (
  | {action:"pair";mode:Mode}
  | {action:"accept"|"cancel"|"expire"|"revoke";id:string}
);
export type AccessRequest={action:"read"}|Write;
export type AccessSource={request:(input:AccessRequest,signal:AbortSignal)=>Promise<Data>};
export class AccessFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Access operation failed: "+status);
    this.status=status;
  }
}

const maxDevices=8,maxSerial=999;
function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new AccessFailure(status);
}
function exact(value:unknown,keys:string[]):value is Record<string,unknown> {
  return !!value && typeof value==="object" && !Array.isArray(value) &&
    Reflect.ownKeys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
}
function count(value:unknown):value is number {
  return typeof value==="number" && Number.isSafeInteger(value) && value>=0;
}
function deviceId(id:unknown):id is string {
  return typeof id==="string" && /^d[1-9][0-9]{0,2}$/.test(id);
}
function validMode(mode:unknown):mode is Mode {
  return mode==="full" || mode==="read";
}

// Copy only the validated primitives before yielding or serializing.
function request(input:AccessRequest):AccessRequest {
  check(input && typeof input==="object",400);
  const {action}=input;
  if(action==="read") {
    check(exact(input,["action"]),400);
    return {action};
  }
  const {revision}=input;
  check(count(revision),400);
  if(action==="pair") {
    const {mode}=input;
    check(exact(input,["action","revision","mode"]) && validMode(mode),400);
    return {action,revision,mode};
  }
  const {id}=input;
  check((action==="accept" || action==="cancel" || action==="expire" || action==="revoke") &&
    exact(input,["action","revision","id"]) && deviceId(id),400);
  return {action,revision,id};
}

function initial():Data {
  return {revision:0,serial:3,devices:[
    {id:"d1",mode:"full"},{id:"d2",mode:"read"},{id:"d3",mode:"full"},
  ],pending:null};
}
function apply(state:Data,input:Write):Data {
  check(input.revision===state.revision,409);
  const result=structuredClone(state);
  if(input.action==="pair") {
    check(!result.pending,409);
    check(result.devices.length<maxDevices && result.serial<maxSerial,422);
    result.serial++;
    result.pending={id:"d"+result.serial,mode:input.mode};
  } else if(input.action==="revoke") {
    check(input.id!=="d1",403);
    const index=result.devices.findIndex(row=>row.id===input.id);
    check(index>=0,409);
    result.devices.splice(index,1);
  } else {
    check(result.pending && result.pending.id===input.id,409);
    if(input.action==="accept") result.devices.push(result.pending);
    result.pending=null;
  }
  result.revision++;
  return result;
}

export function sampleAccess():AccessSource {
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

function device(value:unknown):Device {
  check(exact(value,["id","mode"]) && deviceId(value.id) && validMode(value.mode));
  return {id:value.id,mode:value.mode};
}
function decode(data:ArrayBuffer):Data {
  let raw:string,value:unknown;
  try {
    raw=new TextDecoder("utf-8",{fatal:true}).decode(data);
    value=JSON.parse(raw);
  } catch {
    throw new AccessFailure(502);
  }
  check(exact(value,["revision","serial","devices","pending"]));
  const {revision,serial}=value;
  check(count(revision) && count(serial) && serial<=maxSerial &&
    Array.isArray(value.devices) && value.devices.length<=maxDevices);
  const devices=value.devices.map(device);
  const pending=value.pending===null ? null : device(value.pending);
  // No valid string in this schema contains a colon. Detect overwritten keys.
  check(raw.split(":").length-1===4+2*(devices.length+Number(!!pending)));
  check(devices[0]?.id==="d1");
  let last=0;
  for(const row of devices) {
    const n=Number(row.id.slice(1));
    check(n>last && n<=serial);
    last=n;
  }
  // An eighth device blocks every subsequent pair until a revocation.
  if(devices.length===maxDevices) check(last===serial);
  if(pending) check(pending.id==="d"+serial && last<serial);
  return {revision,serial,devices,pending};
}

// Other tabs can make several writes between reads. Each serial is issued
// once, so an old ID must still be active or be the known pending device.
function validateRead(previous:Data,result:Data) {
  const pairs=result.serial-previous.serial;
  check(pairs>=0);
  if(!pairs && result.pending) check(result.pending.mode===previous.pending?.mode);
  let kept=0;
  for(const row of result.devices) {
    const old=previous.devices.find(item=>item.id===row.id);
    if(old) {
      check(row.mode===old.mode);
      kept++;
    } else if(Number(row.id.slice(1))<=previous.serial) {
      check(row.id===previous.pending?.id && row.mode===previous.pending.mode);
    }
  }
  // Closing a pair costs one write. Each closed pair absent from the final
  // list was either discarded or accepted then revoked (one extra write).
  const closed=pairs+Number(!!previous.pending)-Number(!!result.pending);
  const added=result.devices.length-kept;
  const minimum=pairs+closed+previous.devices.length-kept;
  const writes=result.revision-previous.revision;
  check(writes>=minimum && writes<=minimum+closed-added);
}

export function createAccess():AccessSource|undefined {
  if(!session || isStale()) return;
  const grant=()=>document.querySelector<HTMLMetaElement>('meta[name="huo-access"]')?.content;
  const csrf=grant();
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const path="/pilot/api/access";
  const headers={Accept:"application/json","Content-Type":"application/json","X-Baton-CSRF":csrf,
    "X-Huo-Pilot":session.digest,"X-Huo-Build":session.server};
  let latest=initial(),writing=false;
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
        check(!isStale() && grant()===csrf,0);
        if(!response.ok) throw new AccessFailure(response.status);
        check(response.status===200 && !response.redirected && response.body &&
          (!response.url || response.url===location.origin+path) &&
          response.headers.get("content-type")?.split(";")[0]==="application/json");
        let bytes=0;
        const limited=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
          transform(chunk,controller) {
            bytes+=chunk.byteLength;
            check(bytes<=4096);
            controller.enqueue(chunk);
          },
        }),{signal});
        const data=await new Response(limited).arrayBuffer();
        signal.throwIfAborted();
        check(!isStale() && grant()===csrf,0);
        const result=decode(data);
        if(predicted) check(JSON.stringify(result)===JSON.stringify(predicted));
        check(result.revision>=latest.revision,409);
        validateRead(latest,result);
        latest=result;
        return structuredClone(result);
      } catch(error) {
        signal.throwIfAborted();
        if(error instanceof AccessFailure) throw error;
        throw new AccessFailure(0);
      } finally {
        if(predicted) writing=false;
      }
    },
  };
}
