import {readWorker} from "./details.ts";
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
function item({id,text,attachment_id}:Record<string,unknown>){
  check(key(id) && typeof text==="string" && text.length<=16000);
  check(attachment_id===undefined || key(attachment_id));
  return {id,text,...(attachment_id ? {attachmentId:attachment_id}:{})};
}
const agent=(x:unknown):x is Agent=>x==="codex" || x==="claude-code" || x==="local";
function relations(raw:unknown,view:TurnState) {
  const result=list(raw,row=>readWorker(row,"turn"));
  for (const row of result) {
    const link=row.lineage!;
    check(!row.pull && !row.added && !row.removed);
    if(link.kind==="helper") {
      const active=view.helpers.find(h=>h.id===row.id);
      check(!row.id.startsWith("version-") &&
        !!active===(row.status==="working" || row.status==="waiting") &&
        (!active || active.text===row.request));
      continue;
    }
    const version=view.branches.find(b=>b.id===link.branch);
    check(version && row.id==="version-"+version.id && version.action===link.kind &&
      agent(link.from) && link.to===version.agent && (link.kind==="handoff" ? link.from!==link.to : link.from===link.to) &&
      agent(row.agent) && (row.agent===version.agent || row.agent==="local") &&
      !row.summary && !row.decision && link.report==="none" && link.messages.length<=48);
    if (version.id===view.branch) {
      check(row.agent===view.agent && version.agent===view.owner &&
        row.status===(view.busy ? "working" : view.canResume ? "stopped" : "idle") &&
        (link.kind==="handoff" ? !!row.request.trim() : !row.request));
    } else {
      check((row.status==="idle" || row.status==="stopped") && !link.messages.length && !row.request);
    }
  }
  check(view.helpers.every(h=>result.some(r=>r.id===h.id && r.lineage?.kind==="helper")) &&
    view.branches.every(b=>result.some(r=>r.lineage?.branch===b.id)));
  return result;
}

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
  const view={thread,revision,csrf,write,busy,chat,agent:x.agent,owner:x.owner,queue:list(x.queue,item),
    helpers:list(x.helpers,item),branch,branches,canResume,canSteer,canFork,canRewind};
  return x.relations===undefined ? view : {...view,relations:relations(x.relations,view)};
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
    const {files,...plain}=request;
    check(Object.entries(plain).every(([key,value])=>receipt[key]===value));
    if(files) {
      check(Array.isArray(receipt.files) && receipt.files.length===files.length);
      for(const [i,file] of files.entries()) {
        const bytes=await crypto.subtle.digest("SHA-256",await file.arrayBuffer());
        const digest=Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
        const saved:unknown=receipt.files[i];
        record(saved);
        check(saved.name===file.name && saved.digest===digest);
      }
    } else check(receipt.files===undefined);
    return true;
  },
  async apply(view,request,signal){
    if (!view.write || request.action==="finish" || request.revision!==view.revision) throw new Rejected("turnDenied");
    const local=request.action==="send" && request.target==="local";
    const payload={...request} as Record<string,unknown>;
    if(request.files) {
      try {
        payload.files=await Promise.all(request.files.map(async file=>{
          const bytes=new Uint8Array(await file.arrayBuffer());
          let binary="";
          for(let offset=0;offset<bytes.length;offset+=8192) binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
          return {name:file.name,data:btoa(binary)};
        }));
      } catch {throw new Rejected("turnFailed");}
    }
    const r=await fetch(path(view.thread)+(local?"/local":""),{...policy,signal,method:"POST",
      headers:{Accept:"application/json","Content-Type":"application/json","X-Baton-CSRF":view.csrf},
      body:JSON.stringify(payload)});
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
