import {Rejected,type Agent,type BranchAction,type Transport,type TurnState} from "./turns.ts";

function check(valid:unknown):asserts valid {
  if(!valid) throw new Error("Invalid turn response");
}
const key=(x:unknown):x is string=>typeof x==="string" && /^[\w-]{1,128}$/.test(x);
function record(x:unknown):asserts x is Record<string,unknown> {
  check(x && typeof x==="object" && !Array.isArray(x));
}
function list<T extends {id:string}>(x:unknown,parse:(item:Record<string,unknown>)=>T):T[] {
  check(Array.isArray(x) && x.length<=128);
  const items=x.map(item=>{record(item);return parse(item);});
  check(new Set(items.map(item=>item.id)).size===items.length);
  return items;
}
function item({id,text}:Record<string,unknown>){
  check(key(id) && typeof text==="string" && text.length<=16000);
  return {id,text};
}
const agent=(x:unknown):x is Agent=>x==="codex" || x==="claude-code" || x==="local";
export function parseTurns(thread:string,x:unknown):TurnState {
  record(x);
  const {revision,csrf,write,busy,chat,branch,canResume,canSteer,canFork,canRewind}=x;
  check(key(thread) && x.thread===thread && key(csrf) && (key(chat) || (chat==="" && !busy)) &&
    typeof revision==="number" && Number.isSafeInteger(revision) && revision>=0 && agent(x.agent) && agent(x.owner) &&
    typeof write==="boolean" && typeof busy==="boolean" && key(branch) &&
    typeof canResume==="boolean" && typeof canSteer==="boolean" &&
    typeof canFork==="boolean" && typeof canRewind==="boolean");
  const branches=list(x.branches,b=>{
    check(key(b.id) && b.id!=="main" && agent(b.agent) &&
      (b.action==="fork" || b.action==="rewind" || b.action==="handoff"));
    return {id:b.id,agent:b.agent,action:b.action as BranchAction};
  });
  check(branch==="main" || branches.some(b=>b.id===branch));
  return {thread,revision,csrf,write,busy,chat,agent:x.agent,owner:x.owner,queue:list(x.queue,item),
    helpers:list(x.helpers,item),branch,branches,canResume,canSteer,canFork,canRewind};
}

function path(thread:string) {
  const local=globalThis.location;
  check(local && ["http:","https:"].includes(local.protocol) &&
    ["127.0.0.1","[::1]","localhost"].includes(local.hostname) && key(thread));
  return "/api/pilot-turns/"+thread;
}
const policy={credentials:"omit",mode:"same-origin",redirect:"error",referrerPolicy:"no-referrer",cache:"no-store"} as const;
export const turnApi:Transport={
  async read(thread,signal){
    const r=await fetch(path(thread),{...policy,signal,headers:{Accept:"application/json"}});
    if (r.status===404) return null;
    check(r.status===200 && !r.redirected && r.headers.get("content-type")?.split(";")[0]==="application/json");
    return parseTurns(thread,await r.json());
  },
  async confirmed(thread,request,signal){
    const r=await fetch(path(thread),{...policy,signal,headers:{Accept:"application/json","X-Huo-Pilot-Receipt":request.once}});
    check(r.status===200 && !r.redirected);
    const data:unknown=await r.json();
    record(data);
    check(data.thread===thread);
    if(data.receipt===null) return false;
    record(data.receipt);
    const receipt=data.receipt;
    check(Object.entries(request).every(([key,value])=>receipt[key]===value));
    return true;
  },
  async apply(view,request,signal){
    if (!view.write || request.action==="finish" || request.revision!==view.revision) throw new Rejected("turnDenied");
    const local=request.action==="send" && request.target==="local";
    const r=await fetch(path(view.thread)+(local?"/local":""),{...policy,signal,method:"POST",
      headers:{Accept:"application/json","Content-Type":"application/json","X-Baton-CSRF":view.csrf},
      body:JSON.stringify(request)});
    if(r.status===403) throw new Rejected("turnDenied");
    if([404,409].includes(r.status)) throw new Rejected("turnStale");
    if([400,422].includes(r.status)) throw new Rejected("turnInvalid");
    if(r.status===503) throw new Rejected("turnFailed");
    check([200,202].includes(r.status) && !r.redirected);
    const reply:unknown=await r.json();
    record(reply);
    check(reply.ok===true && reply.once===request.once);
  },
};
