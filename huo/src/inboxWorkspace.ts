import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

const ids=["permission","question","proposal","task","reply","debate","arrival"] as const;
const decisions={allow:"permission",deny:"permission",compact:"question",wide:"question",
  accept:"proposal",dismiss:"proposal"} as const;
const hour=3_600_000;
export type InboxId=typeof ids[number];
type Decision=keyof typeof decisions;
export type InboxItem={id:InboxId;seen:boolean;until:number;result:""|Decision};
export type InboxSnapshot={revision:number;now:number;claimed:boolean;items:InboxItem[]};
type Write=
  | {action:"markAll"|"notify"|"claim";revision:number}
  | {action:"seen"|"unread"|"snooze"|"wake"|"restore"|Decision;id:InboxId;revision:number};
export type InboxRequest={action:"read"}|Write;
export type InboxWorkspace={
  request:(input:InboxRequest,signal:AbortSignal)=>Promise<InboxSnapshot>;
};
export class InboxFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Inbox operation failed: "+status);
    this.status=status;
  }
}

function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new InboxFailure(status);
}
function exact(value:unknown,fields:string[],status=502):asserts value is Record<string,unknown> {
  check(value && typeof value==="object" && !Array.isArray(value) &&
    Reflect.ownKeys(value).length===fields.length && fields.every(field=>Object.hasOwn(value,field)),status);
}
function count(value:unknown):value is number {
  return typeof value==="number" && Number.isSafeInteger(value) && value>=0;
}
function decision(value:unknown):value is Decision {
  return typeof value==="string" && Object.hasOwn(decisions,value);
}
function snoozable(id:InboxId) {
  return id==="question" || id==="proposal";
}

// Copy only checked primitives before yielding or serializing.
function request(input:InboxRequest):InboxRequest {
  check(input && typeof input==="object",400);
  const {action}=input;
  if(action==="read") {
    exact(input,["action"],400);
    return {action};
  }
  const {revision}=input;
  check(count(revision),400);
  if(action==="markAll" || action==="notify" || action==="claim") {
    exact(input,["action","revision"],400);
    return {action,revision};
  }
  check("id" in input,400);
  exact(input,["action","id","revision"],400);
  const {id}=input;
  check(ids.includes(id) && (action==="seen" || action==="unread" || action==="snooze" ||
    action==="wake" || action==="restore" || decision(action)),400);
  return {action,id,revision};
}

function initial():InboxSnapshot {
  return {revision:0,now:0,claimed:false,
    items:ids.slice(0,-1).map(id=>({id,seen:id==="debate",until:0,result:""}))};
}

function apply(state:InboxSnapshot,next:Write,now:number,status=409):InboxSnapshot {
  check(state.revision===next.revision && next.revision<Number.MAX_SAFE_INTEGER,status);
  const result=structuredClone(state);
  result.now=now;
  result.revision++;
  const {action}=next;
  if(action==="markAll") {
    for(const item of result.items) item.seen=true;
  } else if(action==="notify") {
    check(!result.items.some(item=>item.id==="arrival"),status);
    result.items.push({id:"arrival",seen:false,until:0,result:""});
  } else if(action==="claim") {
    check(!result.claimed && result.items.some(item=>item.id==="arrival" && !item.seen),status);
    result.claimed=true;
  } else {
    check("id" in next,status);
    const item=result.items.find(row=>row.id===next.id);
    check(item,status);
    if(action==="seen" || action==="unread") {
      item.seen=action==="seen";
    } else if(action==="snooze" || action==="wake") {
      check(snoozable(item.id) && !item.result && (action==="wake" ? item.until>0 : item.until<=now),status);
      item.until=action==="wake" ? 0 : now+hour;
      check(count(item.until),status);
    } else if(action==="restore") {
      check(item.id==="proposal" && item.result==="dismiss",status);
      item.result="";
      item.seen=false;
    } else {
      check(decisions[action]===item.id && !item.result,status);
      item.result=action;
      item.until=0;
      item.seen=true;
    }
  }
  return result;
}

function sameState(a:InboxSnapshot,b:InboxSnapshot) {
  return a.claimed===b.claimed && a.items.length===b.items.length && a.items.every((item,i)=>{
    const other=b.items[i];
    return item.id===other.id && item.seen===other.seen && item.until===other.until && item.result===other.result;
  });
}

function decode(data:ArrayBuffer):InboxSnapshot {
  let raw:string,value:unknown;
  try {
    raw=new TextDecoder("utf-8",{fatal:true}).decode(data);
    value=JSON.parse(raw);
  } catch {
    throw new InboxFailure(502);
  }
  exact(value,["revision","now","claimed","items"]);
  const {revision,now,claimed,items}=value;
  check(count(revision) && count(now) && typeof claimed==="boolean" && Array.isArray(items));
  check(items.length===ids.length || (!claimed && items.length===ids.length-1));
  // No valid string contains a colon. Extra separators reveal duplicate JSON keys lost by JSON.parse.
  check(raw.split(":").length-1===4+4*items.length);
  let changes=claimed ? 1 : 0;
  let marked=false;
  for(const [index,item] of items.entries()) {
    exact(item,["id","seen","until","result"]);
    const id=ids[index];
    const {seen,until,result}=item;
    check(item.id===id && typeof seen==="boolean" && count(until));
    check(result==="" || (decision(result) && decisions[result]===id));
    check(until===0 || (snoozable(id) && !result && until<=now+hour));
    if(id==="arrival" || until || result) changes++;
    if((result || id==="debate") && !seen) changes++;
    if(!result && id!=="debate" && seen) marked=true;
  }
  // One markAll may account for every newly seen row.
  check(changes+Number(marked)<=revision);
  return {revision,now,claimed,items};
}

function acknowledge(previous:InboxSnapshot,next:Write,result:InboxSnapshot) {
  check(result.revision===next.revision+1);
  if(previous.revision===next.revision) {
    // Use the server clock even when the last read preceded a snooze expiry.
    check(sameState(apply(previous,next,result.now,502),result));
    return;
  }
  // Another tab may have supplied a newer revision. Check the requested effect even without its base.
  const {action}=next;
  if(action==="markAll") check(result.items.every(item=>item.seen));
  else if(action==="notify" || action==="claim") {
    check(result.claimed===(action==="claim") && result.items.some(item=>item.id==="arrival" && !item.seen));
  } else {
    check("id" in next);
    const item=result.items.find(row=>row.id===next.id);
    check(item);
    if(action==="seen" || action==="unread") check(item.seen===(action==="seen"));
    else if(action==="snooze" || action==="wake")
      check(snoozable(item.id) && !item.result && item.until===(action==="wake" ? 0 : result.now+hour));
    else if(action==="restore") check(item.id==="proposal" && !item.result && !item.seen && !item.until);
    else check(item.result===action && item.seen);
  }
}

export function createInboxWorkspace():InboxWorkspace|undefined {
  if(!session || isStale()) return;
  const grant=()=>document.querySelector<HTMLMetaElement>('meta[name="huo-inbox"]')?.content;
  const csrf=grant();
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const headers={Accept:"application/json","Content-Type":"application/json","X-Baton-CSRF":csrf,
    "X-Huo-Pilot":session.digest,"X-Huo-Build":session.server};
  const path="/pilot/api/inbox";
  let latest=initial();
  return {
    async request(input,signal) {
      signal.throwIfAborted();
      const next=request(input);
      check(!isStale() && grant()===csrf,0);
      const previous=latest;
      if(next.action!=="read") {
        check(next.revision>=previous.revision,409);
        // Only the server knows whether a previous snooze has expired.
        if(next.revision===previous.revision) {
          if(next.action==="snooze")
            check(snoozable(next.id) && previous.items.some(item=>item.id===next.id && !item.result),409);
          else apply(previous,next,previous.now);
        }
      }
      try {
        const response=await fetch(path,{method:"POST",mode:"same-origin",credentials:"same-origin",
          cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",headers,body:JSON.stringify(next),signal});
        checkPilotResponse(response);
        signal.throwIfAborted();
        if(!response.ok) throw new InboxFailure(response.status);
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
        if(next.action!=="read") acknowledge(previous,next,result);
        check(result.revision>=latest.revision,409);
        if(result.revision===latest.revision) {
          check(result.now>=latest.now,409);
          check(sameState(latest,result));
        }
        check(!latest.claimed || result.claimed);
        check(result.items.length>=latest.items.length);
        for(const [i,item] of latest.items.entries())
          if(item.result && item.result!=="dismiss") check(result.items[i].result===item.result);
        latest=result;
        return structuredClone(result);
      } catch(error) {
        signal.throwIfAborted();
        if(error instanceof InboxFailure) throw error;
        throw new InboxFailure(0);
      }
    },
  };
}

export function sampleInbox(now:()=>number=Date.now):InboxWorkspace {
  let state=initial();
  return {
    async request(input,signal) {
      signal.throwIfAborted();
      const next=request(input);
      await Promise.resolve();
      signal.throwIfAborted();
      const time=now();
      check(count(time));
      // Compare and publish in one turn. Reading an expired snooze never writes.
      if(next.action!=="read") state=apply(state,next,time);
      return structuredClone({...state,now:time});
    },
  };
}
