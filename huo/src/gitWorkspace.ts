import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

export type GitProject="atlas"|"beacon"|"folder";
export type GitTarget="local"|"copy";
export type Checkout={
  branch:string;
  head:string;
  branches:string[];
  files:{path:string;status:"modified"|"added"|"deleted"}[];
  subject:string;
};
export type GitState={
  project:GitProject;
  revision:string;
  local:Checkout|null;
  copy:Checkout|null;
  setup:"none"|"pending"|"failed"|"ready";
  checks:number;
};
export type GitAction=
  | {action:"switch"|"create";branch:string}
  | {action:"copy";base:string;branch:string}
  | {action:"setup"|"script"|"remove"}
  | {action:"commit";message:string;paths:string[]};
export interface GitWorkspace {
  read(project:GitProject,signal:AbortSignal):Promise<GitState>;
  act(project:GitProject,revision:string,target:GitTarget,action:GitAction):Promise<GitState>;
}
export class GitFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Git operation failed: "+status);
    this.status=status;
  }
}

const MAX_BRANCHES=1000, MAX_FILES=1000, MAX_BYTES=2*1024*1024;
function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new GitFailure(status);
}
function exact(value:unknown,fields:string[],status=502):asserts value is Record<string,unknown> {
  check(value && typeof value==="object" && !Array.isArray(value) &&
    Object.keys(value).length===fields.length && fields.every(field=>Object.hasOwn(value,field)),status);
}
function scope(project:GitProject) {
  check(project==="atlas" || project==="beacon" || project==="folder",400);
}
function hash(value:unknown):value is string {
  return typeof value==="string" && /^[a-f0-9]{64}$/.test(value);
}
export function validBranch(name:string):boolean {
  return typeof name==="string" && name.length<=80 && !name.includes("..") &&
    name.split("/").every(part=>/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(part) &&
      !part.endsWith(".") && !part.toLowerCase().endsWith(".lock") && part.toUpperCase()!=="HEAD");
}
export function branchConflict(branch:string,names:string[]) {
  const name=branch.toLowerCase();
  return names.some(ref=>{
    const existing=ref.toLowerCase();
    return name===existing || name.startsWith(existing+"/") || existing.startsWith(name+"/");
  });
}
function relative(path:unknown):path is string {
  return typeof path==="string" && path.length<=1000 && !/[:\\\x00-\x1f\x7f\p{Surrogate}]/u.test(path) &&
    path.split("/").every(p=>p && p!=="." && p!==".." && p.toLowerCase()!==".git");
}
function subject(text:unknown):text is string {
  return typeof text==="string" && text.length<=200 && !!text.trim() &&
    !/[\x00-\x1f\x7f\p{Surrogate}]/u.test(text);
}

// Rebuild the payload from checked primitives. Never spread a caller's object into a POST.
function requestAction(project:GitProject,revision:string,target:GitTarget,input:GitAction):GitAction {
  scope(project);
  check(hash(revision) && (target==="local" || target==="copy") && input && typeof input==="object",400);
  check(project!=="folder",403);
  const {action}=input;
  switch(action) {
    case "switch": case "create": {
      exact(input,["action","branch"],400);
      const {branch}=input;
      check(target==="local" && validBranch(branch),400);
      return {action,branch};
    }
    case "copy": {
      exact(input,["action","base","branch"],400);
      const {base,branch}=input;
      check(target==="local" && validBranch(base) && validBranch(branch) && base!==branch,400);
      return {action,base,branch};
    }
    case "setup": case "remove": case "script":
      exact(input,["action"],400);
      check(action==="script" || target==="copy",400);
      return {action};
    case "commit": {
      exact(input,["action","message","paths"],400);
      const {message,paths}=input;
      check(subject(message) && Array.isArray(paths) && paths.length>0 && paths.length<=MAX_FILES,400);
      const selected=new Set<string>();
      for(let index=0;index<paths.length;index++) {
        const path=paths[index];
        check(relative(path) && !selected.has(path),400);
        selected.add(path);
      }
      return {action,message,paths:[...selected]};
    }
    default: throw new GitFailure(400);
  }
}

function checkout(value:unknown):Checkout {
  exact(value,["branch","head","branches","files","subject"]);
  const {branch,head,branches,files}=value;
  check(typeof branch==="string" && validBranch(branch) && typeof head==="string" &&
    /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(head) && subject(value.subject));
  check(Array.isArray(branches) && branches.length<=MAX_BRANCHES && branches.includes(branch) &&
    branches.every(validBranch) && new Set(branches).size===branches.length);
  check(Array.isArray(files) && files.length<=MAX_FILES);
  const seen=new Set<string>();
  return {branch,head,branches,subject:value.subject,files:files.map((file:unknown):Checkout["files"][number]=>{
    exact(file,["path","status"]);
    const {path,status}=file;
    check(relative(path) && !seen.has(path) && (status==="modified" || status==="added" || status==="deleted"));
    seen.add(path);
    return {path,status};
  })};
}
function snapshot(project:GitProject,value:unknown):GitState {
  exact(value,["project","revision","local","copy","setup","checks"]);
  const {revision,setup,checks}=value;
  check(value.project===project && hash(revision) && typeof checks==="number" &&
    Number.isSafeInteger(checks) && checks>=0);
  const local=value.local===null ? null : checkout(value.local);
  const copy=value.copy===null ? null : checkout(value.copy);
  check(project==="folder" ? !local && !copy && !checks : local);
  if(copy) {
    check(setup==="pending" || setup==="failed" || setup==="ready");
    check(local && local.branch!==copy.branch && local.head.length===copy.head.length);
    const names=new Set(local.branches);
    check(names.size===copy.branches.length && copy.branches.every(name=>names.has(name)));
  } else check(setup==="none");
  return {project,revision,local,copy,setup,checks};
}

export function createGitWorkspace():GitWorkspace|undefined {
  if(!session || isStale()) return;
  const csrf=document.querySelector<HTMLMetaElement>('meta[name="huo-git"]')?.content;
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const headers={Accept:"application/json","X-Huo-Pilot":session.digest,"X-Huo-Build":session.server};
  const writeHeaders={...headers,"Content-Type":"application/json","X-Baton-CSRF":csrf};
  const policy={mode:"same-origin",credentials:"same-origin",cache:"no-store",redirect:"error",
    referrerPolicy:"no-referrer"} as const;

  async function send(project:GitProject,body?:string,signal?:AbortSignal) {
    check(!isStale(),0);
    try {
      const response=body===undefined ?
        await fetch("/pilot/api/git?project="+project,{...policy,method:"GET",headers,signal}) :
        await fetch("/pilot/api/git",{...policy,method:"POST",body,headers:writeHeaders});
      checkPilotResponse(response);
      signal?.throwIfAborted();
      if(!response.ok) throw new GitFailure(response.status);
      check(response.status===200 && !response.redirected && response.body &&
        response.headers.get("content-type")?.split(";")[0]==="application/json");
      // Count decoded bytes even when Content-Length is absent or compressed.
      let bytes=0;
      const limited=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
        transform(chunk,controller) {
          bytes+=chunk.byteLength;
          check(bytes<=MAX_BYTES);
          controller.enqueue(chunk);
        },
      }),{signal});
      const data:unknown=await new Response(limited).json();
      signal?.throwIfAborted();
      check(!isStale(),0);
      return snapshot(project,data);
    } catch(error) {
      signal?.throwIfAborted();
      if(error instanceof GitFailure) throw error;
      throw new GitFailure(error instanceof SyntaxError ? 502 : 0);
    }
  }

  return {
    async read(project,signal) {
      signal.throwIfAborted();
      scope(project);
      return send(project,undefined,signal);
    },
    async act(project,revision,target,input) {
      const action=requestAction(project,revision,target,input);
      const body=JSON.stringify({project,revision,target,...action});
      check(new TextEncoder().encode(body).length<=65536,400);
      return send(project,body);
    },
  };
}

// A branch owns a committed tip. Only a checkout owns pending changes.
type Tip=Pick<Checkout,"head"|"subject">;
function sampleProject(project:GitProject) {
  const tips=new Map<string,Tip>();
  const atlas=project==="atlas";
  const prefix=atlas ? "a" : project==="beacon" ? "b" : "f";
  let version=0;
  const revision=()=>prefix+version.toString(16).padStart(63,"0");
  if(project!=="folder") {
    tips.set("main",{head:prefix.repeat(40),subject:atlas ? "Add map layers" : "Add flight board"});
    if(atlas) {
      tips.set("layout",{head:"1".repeat(40),subject:"Arrange the map controls"});
      tips.set("release/atlas",{head:"2".repeat(40),subject:"Prepare the Atlas release"});
    } else tips.set("arrivals",{head:"3".repeat(40),subject:"Show arriving flights"});
  }
  function open(branch:string):Checkout {
    const tip=tips.get(branch);
    check(tip,422);
    return {branch,...tip,branches:[...tips.keys()],files:[]};
  }
  const local=project==="folder" ? null : open(atlas ? "layout" : "arrivals");
  if(atlas && local) local.files=[
    {path:"src/atlas.ts",status:"modified"},{path:"docs/guide.md",status:"modified"},
  ];
  const state:GitState={project,revision:revision(),local,copy:null,setup:"none",checks:0};

  function create(base:string,branch:string) {
    const tip=tips.get(base);
    check(tip && tips.size<MAX_BRANCHES && !branchConflict(branch,[...tips.keys()]),422);
    tips.set(branch,tip);
    return open(branch);
  }
  function apply(expected:string,target:GitTarget,action:GitAction) {
    // No yield between revision comparison and publication, even for simultaneous clicks.
    check(expected===state.revision,409);
    const current=state[target];
    check(current && state.local,422);
    switch(action.action) {
      case "switch": case "create":
        check(!current.files.length && current.branch!==action.branch && state.copy?.branch!==action.branch,422);
        state.local=action.action==="switch" ? open(action.branch) : create(current.branch,action.branch);
        if(state.copy) state.copy.branches=[...tips.keys()];
        break;
      case "copy":
        check(!state.copy,422);
        state.copy=create(action.base,action.branch);
        state.local.branches=[...tips.keys()];
        state.setup="pending";
        break;
      case "remove":
        check(!current.files.length,422);
        state.copy=null;
        state.setup="none";
        break;
      case "setup":
        check(state.setup==="pending" || state.setup==="failed",422);
        state.setup=atlas && state.setup==="pending" ? "failed" : "ready";
        break;
      case "script":
        // "Check maps" (Atlas) and "Check flights" (Beacon) only count explicit requests.
        check(target==="local" || state.setup==="ready",422);
        state.checks++;
        break;
      case "commit": {
        const selected=new Set(action.paths);
        const remaining=current.files.filter(file=>!selected.has(file.path));
        check(current.files.length-remaining.length===selected.size,422);
        current.files=remaining;
        // Keep consecutive commits distinct even in an abbreviated seven-character label.
        current.head=prefix+(version+1).toString(16).padStart(6,"0").padEnd(39,"0");
        current.subject=action.message.trim();
        tips.set(current.branch,{head:current.head,subject:current.subject});
        break;
      }
    }
    version++;
    state.revision=revision();
    return structuredClone(state);
  }
  return {read:()=>structuredClone(state),apply};
}

export function sampleGitWorkspace():GitWorkspace {
  const projects={atlas:sampleProject("atlas"),beacon:sampleProject("beacon"),folder:sampleProject("folder")};
  return {
    async read(project,signal) {
      signal.throwIfAborted();
      scope(project);
      await Promise.resolve();
      signal.throwIfAborted();
      return projects[project].read();
    },
    async act(project,revision,target,input) {
      const action=requestAction(project,revision,target,input);
      return projects[project].apply(revision,target,action);
    },
  };
}
