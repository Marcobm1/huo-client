import {checkPilotResponse,isStale,session} from "./pilotSession.ts";
import {sampleResources} from "./sampleResources.ts";

export type FileBody={path:string;kind:string;text:string;size:number;cut:boolean;mark:string};
type Entry={name:string;dir:boolean;ignored:boolean};
type Hit={path:string;line:number;text:string};
export interface FileWorkspace {
  tree(path:string,signal:AbortSignal):Promise<{path:string;more:boolean;entries:Entry[]}>;
  read(path:string,signal:AbortSignal):Promise<FileBody>;
  search(q:string,signal:AbortSignal):Promise<{more:boolean;hits:Hit[]}>;
  save(path:string,text:string,mark:string):Promise<{mark:string}>;
}
export class FileFailure extends Error {
  status:number;
  constructor(status:number) {
    super("File operation failed: "+status);
    this.status=status;
  }
}

const MAX_TEXT=400_000, MAX_SAVE=MAX_TEXT, MAX_ENTRIES=1000, MAX_HITS=100;
const utf8=new TextEncoder();
const hash=(value:unknown):value is string=>typeof value==="string" && /^[a-f0-9]{64}$/.test(value);
function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new FileFailure(status);
}
function record(value:unknown):asserts value is Record<string,unknown> {
  check(value && typeof value==="object" && !Array.isArray(value));
}
function relative(path:unknown,root=false):path is string {
  return typeof path==="string" && path.length<=1000 && !/[:\\\x00-\x1f\x7f\p{Surrogate}]/u.test(path) &&
    ((root && path==="") || path.split("/").every(p=>p && p!=="." && p!==".." && p.toLowerCase()!==".git"));
}
function query(q:string) {
  check(typeof q==="string" && q.length<=200 && q.trim() && !/[\0\r\n\p{Surrogate}]/u.test(q),400);
  return q.trim();
}
function edit(path:string,text:string,mark:string) {
  check(relative(path) && hash(mark) && typeof text==="string" && !/[\0\p{Surrogate}]/u.test(text),400);
  check(text.length<=MAX_SAVE && utf8.encode(text).length<=MAX_SAVE,413);
}

function directory(path:string,{path:returned,more,entries}:Record<string,unknown>) {
  check(returned===path && typeof more==="boolean" && Array.isArray(entries) && entries.length<=MAX_ENTRIES);
  const seen=new Set<string>();
  return {path,more,entries:entries.map((item:unknown)=>{
    record(item);
    const {name,dir,ignored}=item;
    check(relative(name) && !name.includes("/") && !seen.has(name) &&
      (!path || relative(path+"/"+name)) && typeof dir==="boolean" && typeof ignored==="boolean");
    seen.add(name);
    return {name,dir,ignored};
  })};
}
function body(path:string,{path:returned,kind,text,size,cut,mark}:Record<string,unknown>):FileBody {
  check(returned===path && typeof kind==="string" &&
    ["text","binary","image","pdf","sound","video","zip","words","sheets"].includes(kind));
  check(typeof size==="number" && Number.isSafeInteger(size) && size>=0 && typeof cut==="boolean" &&
    typeof text==="string" && text.length<=MAX_TEXT && !/[\0\p{Surrogate}]/u.test(text));
  // Workbench omits the mark for binary files. Only complete text can grant an edit.
  if(kind!=="text") {
    check((mark===undefined || mark==="") && (kind==="words" || text===""));
    return {path,kind,text,size,cut,mark:""};
  }
  check(cut===(size>MAX_TEXT) && (mark==="" || (!cut && hash(mark))));
  // Only CRLF normalization can shorten editable text. A split UTF-8 sequence
  // at the preview boundary can grow into a three-byte replacement character.
  const bytes=utf8.encode(text).length;
  check(bytes<=Math.min(size,MAX_TEXT)+(cut ? 2 : 0));
  if(mark && bytes<size) check(size-bytes<=(text.match(/\n/g)?.length??0));
  return {path,kind,text,size,cut,mark};
}
function results({more,hits}:Record<string,unknown>) {
  check(typeof more==="boolean" && Array.isArray(hits) && hits.length<=MAX_HITS);
  return {more,hits:hits.map((item:unknown)=>{
    record(item);
    const {path,line,text}=item;
    check(relative(path) && typeof line==="number" && Number.isSafeInteger(line) && line>=0 &&
      typeof text==="string" && text.length<=1000 && !/[\0\r\n]/.test(text));
    return {path,line,text};
  })};
}

export function createFileWorkspace():FileWorkspace|undefined {
  if(globalThis.location?.protocol==="file:") return sampleFileWorkspace();
  if(!session || isStale()) return;
  const csrf=document.querySelector<HTMLMetaElement>('meta[name="huo-files"]')?.content;
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const headers={Accept:"application/json","X-Huo-Pilot":session.digest,"X-Huo-Build":session.server};
  const policy={mode:"same-origin",credentials:"same-origin",cache:"no-store",redirect:"error",
    referrerPolicy:"no-referrer"} as const;

  async function receive(request:Promise<Response>,signal?:AbortSignal) {
    try {
      const response=await request;
      checkPilotResponse(response);
      signal?.throwIfAborted();
      if(!response.ok) throw new FileFailure(response.status);
      check(response.status===200 && !response.redirected &&
        response.headers.get("content-type")?.split(";")[0]==="application/json");
      const data:unknown=await response.json();
      signal?.throwIfAborted();
      check(!isStale(),0);
      record(data);
      return data;
    } catch(error) {
      signal?.throwIfAborted();
      if(error instanceof FileFailure) throw error;
      throw new FileFailure(error instanceof SyntaxError ? 502 : 0);
    }
  }
  function get(method:"tree"|"read"|"search",value:string,signal:AbortSignal) {
    signal.throwIfAborted();
    check(!isStale(),0);
    if(method!=="search") check(relative(value,method==="tree"),400);
    const params=new URLSearchParams(method==="search" ? {q:query(value)} : {path:value});
    return receive(fetch("/pilot/api/files/"+method+"?"+params,{...policy,method:"GET",headers,signal}),signal);
  }
  return {
    async tree(path,signal) {return directory(path,await get("tree",path,signal));},
    async read(path,signal) {return body(path,await get("read",path,signal));},
    async search(q,signal) {return results(await get("search",q,signal));},
    async save(path,text,mark) {
      edit(path,text,mark);
      check(!isStale(),0);
      const data=await receive(fetch("/pilot/api/files/save",{...policy,method:"POST",
        headers:{...headers,"Content-Type":"application/json","X-Baton-CSRF":csrf},
        body:JSON.stringify({path,text,mark})}));
      check(hash(data.mark));
      return {mark:data.mark};
    },
  };
}

async function digest(bytes:Uint8Array<ArrayBuffer>) {
  const sha=await crypto.subtle.digest("SHA-256",bytes);
  return Array.from(new Uint8Array(sha),b=>b.toString(16).padStart(2,"0")).join("");
}

async function sampleFiles() {
  const {files}=await sampleResources.list(new AbortController().signal);
  return new Map<string,string|null>([
    ...files.map(({path,excerpt})=>[path,excerpt] as const),
    ["docs/guide.md","# Atlas field guide\n\nCheck every map before publishing. Include both the coast and the hills.\n\n## Release checklist\n\n- Confirm the map count for each layer.\n- Open the project report and check the totals.\n- Keep the previous export until the review is complete.\n\n## Map coverage\n\n| Layer | Maps | Checked |\n| --- | ---: | ---: |\n| Coast | 96 | 96 |\n| Hills | 64 | 64 |\n| **Total** | **160** | **160** |\n\n## Quick check\n\n```ts\nconst passed = 96 + 64;\nconst ready = passed === 160;\n```\n"],
    ["src/atlas.ts","export const layers = [\"Coast\", \"Hills\"];\nexport const ready = (passed: number) => passed === 160;\n\ntype Layer = {\n  name: string;\n  maps: number;\n  checked: number;\n};\n\nconst atlas: Layer[] = [\n  { name: \"Coast\", maps: 96, checked: 96 },\n  { name: \"Hills\", maps: 64, checked: 64 },\n];\n\n// Keep incomplete layers out of the release.\nexport function release(items: Layer[]) {\n  const complete = items.filter(layer => layer.maps === layer.checked);\n  const passed = complete.reduce((sum, layer) => sum + layer.checked, 0);\n\n  return {\n    passed,\n    ready: ready(passed),\n    layers: complete.map(layer => layer.name),\n  };\n}\n\nexport const report = release(atlas);\n"],
    ["docs/long.md",Array.from({length:200},(_,i)=>"Waypoint "+(i+1)).join("\n")],
    ["data/large.txt","0".repeat(MAX_TEXT+1)],
    ["data/sample.bin",null],
  ]);
}

// Each portable workspace owns its edits. No original file or browser storage is involved.
export function sampleFileWorkspace():FileWorkspace {
  let filesReady:ReturnType<typeof sampleFiles>|undefined;
  const ready=()=>filesReady??=sampleFiles();
  return {
    async tree(path,signal) {
      signal.throwIfAborted();
      check(relative(path,true),400);
      const files=await ready();
      signal.throwIfAborted();
      const entries=new Map<string,Entry>();
      const prefix=path ? path+"/" : "";
      for(const file of files.keys()) {
        if(!file.startsWith(prefix)) continue;
        const [name,child]=file.slice(prefix.length).split("/");
        entries.set(name,{name,dir:!!child,ignored:false});
      }
      check(entries.size,404);
      return {path,more:false,entries:[...entries.values()].sort((a,b)=>
        Number(b.dir)-Number(a.dir) || a.name.localeCompare(b.name))};
    },
    async read(path,signal) {
      signal.throwIfAborted();
      check(relative(path),400);
      const value=(await ready()).get(path);
      signal.throwIfAborted();
      check(value!==undefined,404);
      if(value===null) return {path,kind:"binary",size:4,text:"",cut:false,mark:""};
      const bytes=utf8.encode(value),size=bytes.length,cut=size>MAX_TEXT;
      const text=cut ? new TextDecoder().decode(bytes.subarray(0,MAX_TEXT)) : value;
      const mark=cut ? "" : await digest(bytes);
      signal.throwIfAborted();
      return {path,kind:"text",text,size,cut,mark};
    },
    async search(q,signal) {
      signal.throwIfAborted();
      const needle=query(q).toLowerCase(),hits:Hit[]=[];
      const files=await ready();
      signal.throwIfAborted();
      for(const [path,value] of files) {
        if(path.toLowerCase().includes(needle)) {
          if(hits.length===MAX_HITS) return {more:true,hits};
          hits.push({path,line:0,text:""});
        }
        if(value===null) continue;
        let line=0;
        for(const text of value.slice(0,MAX_TEXT).split("\n")) {
          line++;
          const at=text.toLowerCase().indexOf(needle);
          if(at<0) continue;
          if(hits.length===MAX_HITS) return {more:true,hits};
          const start=Math.max(0,at-60);
          hits.push({path,line,text:text.slice(start,start+240)});
        }
      }
      return {more:false,hits};
    },
    async save(path,text,mark) {
      edit(path,text,mark);
      const files=await ready();
      const current=files.get(path);
      check(current!==undefined,404);
      check(current!==null && utf8.encode(current).length<=MAX_TEXT,403);
      const next=text.replaceAll("\r\n","\n");
      const [before,after]=await Promise.all([digest(utf8.encode(current)),digest(utf8.encode(next))]);
      // Another save can finish while the digests are pending.
      check(mark===before && files.get(path)===current,409);
      files.set(path,next);
      return {mark:after};
    },
  };
}
