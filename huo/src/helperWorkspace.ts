import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

export type HelperId="reviewer"|"writer";
type Decision="pending"|"kept"|"dismissed";
type Note={id:string;text:string;removed:boolean};
export type HelperSnapshot={
  helper:HelperId;
  revision:number;
  alerts:boolean;
  skills:string[];
  notes:Note[];
  suggestion:Decision;
  shift:Decision;
};
type Write={helper:HelperId;revision:number} & (
  | {action:"alerts";enabled:boolean}
  | {action:"skill";id:string;enabled:boolean}
  | {action:"note";text:string}
  | {action:"remove";id:string}
  | {action:"restore";id:string}
  | {action:"decide";kind:"suggestion"|"shift";value:Decision}
);
export type HelperRequest={action:"read";helper:HelperId}|Write;
export type HelperWorkspace={
  request:(input:HelperRequest,signal:AbortSignal)=>Promise<HelperSnapshot>;
};
export class HelperFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Helper operation failed: "+status);
    this.status=status;
  }
}

const catalogue={reviewer:["focus","contrast"],writer:["links","headings"]};
const capacity=20;
function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new HelperFailure(status);
}
function exact(value:unknown,fields:string[],status=502):asserts value is Record<string,unknown> {
  check(value && typeof value==="object" && !Array.isArray(value) &&
    Reflect.ownKeys(value).length===fields.length && fields.every(field=>Object.hasOwn(value,field)),status);
}
function count(value:unknown):value is number {
  return typeof value==="number" && Number.isSafeInteger(value) && value>=0;
}
function decision(value:unknown):value is Decision {
  return value==="pending" || value==="kept" || value==="dismissed";
}
export function validNote(text:unknown):text is string {
  return typeof text==="string" && text.length>0 && text.length<=800 && text.trim()===text &&
    !/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(text) && [...text].length<=400;
}

// Copy only validated primitives before yielding or serializing the request.
function request(input:HelperRequest):HelperRequest {
  check(input && typeof input==="object",400);
  const {action,helper}=input;
  check(helper==="reviewer" || helper==="writer",400);
  if(action==="read") {
    exact(input,["action","helper"],400);
    return {action,helper};
  }
  const {revision}=input;
  check(count(revision),400);
  const fields=["action","helper","revision"];
  if(action==="alerts") {
    exact(input,[...fields,"enabled"],400);
    const {enabled}=input;
    check(typeof enabled==="boolean",400);
    return {action,helper,revision,enabled};
  }
  if(action==="skill") {
    exact(input,[...fields,"id","enabled"],400);
    const {id,enabled}=input;
    check(catalogue[helper].includes(id) && typeof enabled==="boolean",400);
    return {action,helper,revision,id,enabled};
  }
  if(action==="note") {
    exact(input,[...fields,"text"],400);
    const {text}=input;
    check(validNote(text),400);
    return {action,helper,revision,text};
  }
  if(action==="decide") {
    exact(input,[...fields,"kind","value"],400);
    const {kind,value}=input;
    check((kind==="suggestion" || kind==="shift") && decision(value),400);
    return {action,helper,revision,kind,value};
  }
  exact(input,[...fields,"id"],400);
  const {id}=input;
  check((action==="remove" || action==="restore") && typeof id==="string" &&
    id.startsWith(helper+"-") && /^(?:[1-9]|1\d|20)$/.test(id.slice(helper.length+1)),400);
  return {action,helper,revision,id};
}

function initial(helper:HelperId):HelperSnapshot {
  return {helper,revision:0,alerts:false,skills:[],notes:[],suggestion:"pending",shift:"pending"};
}

// The sample publishes this change directly. Signed writes require the same result from the pilot.
function apply(state:HelperSnapshot,next:Write):HelperSnapshot {
  check(next.revision===state.revision && next.revision<Number.MAX_SAFE_INTEGER,409);
  const result=structuredClone(state);
  const {notes,skills}=result;
  if(next.action==="alerts") {
    check(result.alerts!==next.enabled,409);
    result.alerts=next.enabled;
  } else if(next.action==="skill") {
    const index=skills.indexOf(next.id);
    check((index<0)===next.enabled,409);
    if(next.enabled) skills.push(next.id);
    else skills.splice(index,1);
  } else if(next.action==="note") {
    check(notes.length<capacity && !notes.some(note=>note.text===next.text),409);
    notes.push({id:next.helper+"-"+(notes.length+1),text:next.text,removed:false});
  } else if(next.action==="decide") {
    check((result[next.kind]==="pending")!==(next.value==="pending"),409);
    result[next.kind]=next.value;
  } else {
    const note=notes.find(item=>item.id===next.id);
    const removed=next.action==="remove";
    check(note && note.removed!==removed,409);
    note.removed=removed;
  }
  result.revision++;
  return result;
}

function decode(data:ArrayBuffer,helper:HelperId):HelperSnapshot {
  let raw:string,value:unknown;
  try {
    raw=new TextDecoder("utf-8",{fatal:true}).decode(data);
    value=JSON.parse(raw);
  } catch {
    throw new HelperFailure(502);
  }
  exact(value,["helper","revision","alerts","skills","notes","suggestion","shift"]);
  const {revision,alerts,skills,notes,suggestion,shift}=value;
  check(value.helper===helper && count(revision) && typeof alerts==="boolean" && decision(suggestion) && decision(shift));
  check(Array.isArray(skills) && skills.length<=catalogue[helper].length &&
    skills.every(id=>catalogue[helper].includes(id)) && new Set(skills).size===skills.length);
  check(Array.isArray(notes) && notes.length<=capacity);
  // JSON.parse overwrites duplicate keys. Count field separators outside strings, including escaped quotes.
  let quoted=false,fields=0;
  for(let i=0;i<raw.length;i++) {
    if(quoted && raw[i]==="\\") i++;
    else if(raw[i]==='"') quoted=!quoted;
    else if(!quoted && raw[i]===":") fields++;
  }
  check(fields===7+3*notes.length);
  const checked=notes.map((item:unknown,i):Note=>{
    exact(item,["id","text","removed"]);
    const {id,text,removed}=item;
    check(id===helper+"-"+(i+1) && validNote(text) && typeof removed==="boolean");
    return {id,text,removed};
  });
  check(new Set(checked.map(note=>note.text)).size===checked.length);
  return {helper,revision,alerts,skills,notes:checked,suggestion,shift};
}

// Other tabs can write between reads. Count the minimum legal changes since the last snapshot.
function validateRead(previous:HelperSnapshot,result:HelperSnapshot) {
  let changes=Number(previous.alerts!==result.alerts);
  for(const kind of ["suggestion","shift"] as const) {
    if(previous[kind]!==result[kind])
      changes+=previous[kind]==="pending" || result[kind]==="pending" ? 1 : 2;
  }
  // Enabling appends. Only a prefix of the new list can be retained in its old order.
  let retained=0;
  for(const id of previous.skills) if(id===result.skills[retained]) retained++;
  changes+=previous.skills.length+result.skills.length-2*retained;
  check(result.notes.length>=previous.notes.length);
  for(const [i,note] of result.notes.entries()) {
    const old=previous.notes[i];
    if(old) check(old.text===note.text);
    else changes++;
    if((old?.removed??false)!==note.removed) changes++;
  }
  // Extra changes come in pairs, e.g. toggling alerts on and off.
  const extra=result.revision-previous.revision-changes;
  check(extra>=0 && extra%2===0);
}

export function createHelperWorkspace():HelperWorkspace|undefined {
  if(!session || isStale()) return;
  const grant=()=>document.querySelector<HTMLMetaElement>('meta[name="huo-helpers"]')?.content;
  const csrf=grant();
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const headers={Accept:"application/json","Content-Type":"application/json","X-Baton-CSRF":csrf,
    "X-Huo-Pilot":session.digest,"X-Huo-Build":session.server};
  const path="/pilot/api/helpers";
  const latest={reviewer:initial("reviewer"),writer:initial("writer")};
  const writing=new Set<HelperId>();
  return {
    async request(input,signal) {
      signal.throwIfAborted();
      const next=request(input);
      const {helper}=next;
      check(!isStale() && grant()===csrf,0);
      if(next.action!=="read") check(!writing.has(helper),409);
      const predicted=next.action==="read" ? undefined : apply(latest[helper],next);
      if(predicted) writing.add(helper);
      try {
        const response=await fetch(path,{method:"POST",mode:"same-origin",credentials:"same-origin",
          cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",headers,body:JSON.stringify(next),signal});
        checkPilotResponse(response);
        signal.throwIfAborted();
        if(!response.ok) throw new HelperFailure(response.status);
        check(response.status===200 && !response.redirected && response.body &&
          (!response.url || response.url===location.origin+path) &&
          response.headers.get("content-type")?.split(";")[0]==="application/json");
        let bytes=0;
        const limited=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
          transform(chunk,controller) {
            bytes+=chunk.byteLength;
            // Twenty notes of 400 four-byte UTF-8 characters plus metadata.
            check(bytes<=64*1024);
            controller.enqueue(chunk);
          },
        }),{signal});
        const data=await new Response(limited).arrayBuffer();
        signal.throwIfAborted();
        check(!isStale() && grant()===csrf,0);
        const result=decode(data,helper);
        if(predicted) check(JSON.stringify(result)===JSON.stringify(predicted));
        check(result.revision>=latest[helper].revision,409);
        validateRead(latest[helper],result);
        latest[helper]=result;
        return structuredClone(result);
      } catch(error) {
        signal.throwIfAborted();
        if(error instanceof HelperFailure) throw error;
        throw new HelperFailure(0);
      } finally {
        if(predicted) writing.delete(helper);
      }
    },
  };
}

export function sampleHelpers():HelperWorkspace {
  const states={reviewer:initial("reviewer"),writer:initial("writer")};
  return {
    async request(input,signal) {
      signal.throwIfAborted();
      const next=request(input);
      await Promise.resolve();
      signal.throwIfAborted();
      const {helper}=next;
      if(next.action!=="read") states[helper]=apply(states[helper],next);
      return structuredClone(states[helper]);
    },
  };
}
