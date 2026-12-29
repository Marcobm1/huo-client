import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

export type TerminalThread="pilot-a"|"pilot-b";
export type TerminalEntry={
  id:string;
  number:number;
  cols:number;
  rows:number;
  ended:boolean;
  code:null|0;
  text:string;
  history:string[];
};
export type TerminalSnapshot={thread:TerminalThread;revision:string;terminals:TerminalEntry[]};
export type TerminalAction=
  | {action:"open";cols:number;rows:number}
  | {action:"size";id:string;cols:number;rows:number}
  | {action:"input";id:string;text:string}
  | {action:"close";id:string}
  | {action:"clear";id:string};
export interface TerminalWorkspace {
  read(thread:TerminalThread,signal:AbortSignal):Promise<TerminalSnapshot>;
  act(current:TerminalSnapshot,action:TerminalAction):Promise<TerminalSnapshot>;
}
export class TerminalFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Terminal operation failed: "+status);
    this.status=status;
  }
}

const MAX_TEXT=32768,MAX_HISTORY=50,MAX_TERMINALS=4;
const banner="Atlas · sandbox\nType help for commands.";
const snapshotKeys=["thread","revision","terminals"];
const entryKeys=["id","number","cols","rows","ended","code","text","history"];
function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new TerminalFailure(status);
}
function exact(value:unknown,keys:string[],status:number):asserts value is Record<string,unknown> {
  check(value && typeof value==="object" && !Array.isArray(value) &&
    Reflect.ownKeys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key)),status);
}
function scope(thread:unknown):asserts thread is TerminalThread {
  check(thread==="pilot-a" || thread==="pilot-b",400);
}
const identifier=(id:unknown)=>typeof id==="string" && /^[a-zA-Z0-9_-]{16}$/.test(id);
const within=(n:unknown,min:number,max:number)=>typeof n==="number" && Number.isInteger(n) && n>=min && n<=max;
const dimensions=(cols:unknown,rows:unknown)=>within(cols,20,500) && within(rows,4,300);
const line=(text:unknown)=>typeof text==="string" && text.length<=512 && !!text.trim() &&
  !/[\x00-\x1f\x7f\p{Surrogate}]/u.test(text);

function snapshot(value:unknown,status:number):TerminalSnapshot {
  exact(value,snapshotKeys,status);
  const {thread,revision,terminals}=value;
  check((thread==="pilot-a" || thread==="pilot-b") && typeof revision==="string" &&
    /^[a-f0-9]{64}$/.test(revision) && Array.isArray(terminals) && terminals.length<=MAX_TERMINALS,status);
  const ids=new Set(),numbers=new Set();
  for(const entry of terminals) {
    exact(entry,entryKeys,status);
    const {id,number,cols,rows,ended,code,text,history}=entry;
    check(identifier(id) && !ids.has(id) && within(number,1,MAX_TERMINALS) && !numbers.has(number) &&
      dimensions(cols,rows) && typeof ended==="boolean" && code===(ended ? 0 : null) &&
      typeof text==="string" && text.length<=MAX_TEXT && !/[\x00-\x09\x0b-\x1f\x7f\p{Surrogate}]/u.test(text) &&
      Array.isArray(history) && history.length<=MAX_HISTORY,status);
    for(let i=0;i<history.length;i++) check(line(history[i]) && history[i]!==history[i-1],status);
    ids.add(id);
    numbers.add(number);
  }
  return {thread,revision,terminals};
}

function decode(bytes:ArrayBuffer) {
  let raw:string;
  try {
    raw=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
  } catch {
    throw new TerminalFailure(502);
  }
  const result=snapshot(JSON.parse(raw),502);
  // JSON.parse keeps only the last occurrence of a key. The validated schema fixes the
  // total number of fields, so any extra colon outside a JSON string means a duplicate.
  let quoted=false,fields=0;
  for(let i=0;i<raw.length;i++) {
    if(quoted && raw[i]==="\\") i++;
    else if(raw[i]==='"') quoted=!quoted;
    else if(!quoted && raw[i]===":") fields++;
  }
  check(fields===snapshotKeys.length+result.terminals.length*entryKeys.length);
  return result;
}

// Only checked primitives can reach the wire. The caller cannot supply a thread or revision here.
function request(input:TerminalAction):TerminalAction {
  check(input && typeof input==="object",400);
  const {action}=input;
  switch(action) {
    case "open": {
      exact(input,["action","cols","rows"],400);
      const {cols,rows}=input;
      check(dimensions(cols,rows),400);
      return {action,cols,rows};
    }
    case "size": {
      exact(input,["action","id","cols","rows"],400);
      const {id,cols,rows}=input;
      check(identifier(id) && dimensions(cols,rows),400);
      return {action,id,cols,rows};
    }
    case "input": {
      exact(input,["action","id","text"],400);
      const {id,text}=input;
      check(identifier(id) && line(text),400);
      return {action,id,text};
    }
    case "clear":
    case "close": {
      exact(input,["action","id"],400);
      const {id}=input;
      check(identifier(id),400);
      return {action,id};
    }
    default: throw new TerminalFailure(400);
  }
}

function authorize(known:Map<TerminalThread,TerminalSnapshot>,expected:TerminalSnapshot,input:TerminalAction) {
  const action=request(input);
  const {thread,revision}=snapshot(expected,400);
  const current=known.get(thread);
  check(current && current.revision===revision,409);
  if(action.action==="open") check(current.terminals.length<MAX_TERMINALS,422);
  else {
    const item=current.terminals.find(t=>t.id===action.id);
    check(item,404);
    if(action.action==="size" || action.action==="input") check(!item.ended,422);
  }
  return {current,action};
}

function typeLine(item:TerminalEntry,text:string) {
  if(item.history.at(-1)!==text) item.history=[...item.history,text].slice(-MAX_HISTORY);
  let output:string;
  switch(text.trim()) {
    case "clear": item.text=""; return;
    case "help": output="help  pwd  ls  git status  clear  exit"; break;
    case "pwd": output="/workspace/atlas"; break;
    case "ls": output="README.md  src  tests"; break;
    case "git status": output="On branch main\nWorking tree clean"; break;
    case "exit":
      output="Process exited (0)";
      item.ended=true;
      item.code=0;
      break;
    default: output="Unknown command. Type help.";
  }
  const tail=(item.text+"\n$ "+text+"\n"+output).slice(-MAX_TEXT);
  // A UTF-16 cut can land between the halves of a supplementary character.
  item.text=tail.replace(/^[\uDC00-\uDFFF]/,"");
}

// The rehearsal is deterministic. Use the same transition to check every entry in a POST reply.
function apply(current:TerminalSnapshot,action:TerminalAction,newId?:string):TerminalEntry[] {
  const entries=structuredClone(current.terminals);
  if(action.action==="open") {
    check(newId && !entries.some(t=>t.id===newId));
    let number=1;
    while(entries.some(t=>t.number===number)) number++;
    entries.push({id:newId,number,cols:action.cols,rows:action.rows,ended:false,code:null,text:banner,history:[]});
  } else {
    const index=entries.findIndex(t=>t.id===action.id);
    const item=entries[index];
    switch(action.action) {
      case "size": item.cols=action.cols; item.rows=action.rows; break;
      case "input": typeLine(item,action.text); break;
      case "clear": item.text=""; break;
      case "close": entries.splice(index,1); break;
    }
  }
  return entries;
}
function sameEntries(expected:TerminalEntry[],actual:TerminalEntry[]) {
  return expected.length===actual.length && expected.every((entry,i)=>{
    const other=actual[i];
    return entry.id===other.id && entry.number===other.number && entry.cols===other.cols &&
      entry.rows===other.rows && entry.ended===other.ended && entry.code===other.code && entry.text===other.text &&
      entry.history.length===other.history.length && entry.history.every((line,j)=>line===other.history[j]);
  });
}

export function createTerminalWorkspace():TerminalWorkspace|undefined {
  if(!session || isStale()) return;
  const grant=()=>document.querySelector<HTMLMetaElement>('meta[name="huo-terminal"]')?.content;
  const csrf=grant();
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const headers={Accept:"application/json","X-Huo-Pilot":session.digest,"X-Huo-Build":session.server};
  const writeHeaders={...headers,"Content-Type":"application/json","X-Baton-CSRF":csrf};
  const policy={mode:"same-origin",credentials:"same-origin",cache:"no-store",redirect:"error",
    referrerPolicy:"no-referrer"} as const;
  const path="/pilot/api/terminals";
  const known=new Map<TerminalThread,TerminalSnapshot>();
  const reading=new Map<TerminalThread,symbol>();
  const writing=new Map<TerminalThread,TerminalSnapshot>();

  async function send(thread:TerminalThread,signal?:AbortSignal,body?:string) {
    check(!isStale() && grant()===csrf,0);
    try {
      const response=body===undefined ? await fetch(path+"?thread="+thread,{...policy,method:"GET",headers,signal}) :
        await fetch(path,{...policy,method:"POST",headers:writeHeaders,body});
      checkPilotResponse(response);
      signal?.throwIfAborted();
      if(!response.ok) throw new TerminalFailure(response.status);
      check(response.status===200 && !response.redirected && response.body &&
        response.headers.get("content-type")?.split(";")[0]==="application/json");
      let bytes=0;
      const limited=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
        transform(chunk,controller) {
          bytes+=chunk.byteLength;
          check(bytes<=2*1024*1024);
          controller.enqueue(chunk);
        },
      }),{signal});
      const data=await new Response(limited).arrayBuffer();
      signal?.throwIfAborted();
      const result=decode(data);
      check(result.thread===thread);
      return result;
    } catch(error) {
      signal?.throwIfAborted();
      if(error instanceof TerminalFailure) throw error;
      throw new TerminalFailure(error instanceof SyntaxError ? 502 : 0);
    }
  }
  function remember(next:TerminalSnapshot) {
    check(!isStale() && grant()===csrf,0);
    const peer=next.thread==="pilot-a" ? "pilot-b" : "pilot-a";
    const other=known.get(peer)??writing.get(peer);
    check(!other?.terminals.some(item=>next.terminals.some(t=>t.id===item.id)));
    known.set(next.thread,next);
    return structuredClone(next);
  }
  return {
    async read(thread,signal) {
      signal.throwIfAborted();
      scope(thread);
      check(!writing.has(thread),409);
      const ticket=Symbol();
      reading.set(thread,ticket);
      const next=await send(thread,signal);
      signal.throwIfAborted();
      check(reading.get(thread)===ticket,409);
      return remember(next);
    },
    async act(expected,input) {
      check(!isStale() && grant()===csrf,0);
      const {current,action}=authorize(known,expected,input);
      const {thread,revision}=current;
      // Even if the response is lost, the server may have opened a terminal. Require a fresh GET.
      known.delete(thread);
      reading.delete(thread);
      writing.set(thread,current);
      try {
        const next=await send(thread,undefined,JSON.stringify({thread,revision,...action}));
        check(next.revision!==revision && sameEntries(apply(current,action,next.terminals.at(-1)?.id),next.terminals));
        return remember(next);
      } finally {
        writing.delete(thread);
      }
    },
  };
}

export function sampleTerminalWorkspace():TerminalWorkspace {
  const known=new Map<TerminalThread,TerminalSnapshot>();
  let version=0;
  const revision=()=>(++version).toString(16).padStart(64,"0");
  return {
    async read(thread,signal) {
      signal.throwIfAborted();
      scope(thread);
      await Promise.resolve();
      signal.throwIfAborted();
      if(!known.has(thread)) known.set(thread,{thread,revision:revision(),terminals:[]});
      return structuredClone(known.get(thread)!);
    },
    async act(expected,input) {
      const {current,action}=authorize(known,expected,input);
      const terminals=apply(current,action,(version+1).toString(16).padStart(16,"0"));
      // Publish without yielding so only one action can consume this revision.
      const next={thread:current.thread,revision:revision(),terminals};
      known.set(next.thread,next);
      return structuredClone(next);
    },
  };
}
