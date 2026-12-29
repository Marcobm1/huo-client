import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

export type ProjectRepo="atlas"|"beacon";
export type ProjectKeyName="DEMO_MAP"|"DEMO_BUILD"|"DEMO_REPORTS";
export type ProjectDefaults={
  agent:""|"codex"|"claude-code"|"gemini";
  model:""|"Astra"|"Opus"|"Neon";
  effort:""|"low"|"medium"|"high";
  place:""|"folder"|"copy";
};
export type ProjectRequest=
  | {repo:ProjectRepo;action:"read"}
  | {repo:ProjectRepo;action:"defaults";revision:number;defaults:ProjectDefaults}
  | {repo:ProjectRepo;action:"create"|"rotate"|"remove";revision:number;name:ProjectKeyName};
export type ProjectSnapshot={
  repo:ProjectRepo;
  revision:number;
  defaults:ProjectDefaults;
  keys:{name:ProjectKeyName;version:number}[];
};
export type ProjectWorkspace={
  request:(input:ProjectRequest,signal:AbortSignal)=>Promise<ProjectSnapshot>;
};
export class ProjectFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Project operation failed: "+status);
    this.status=status;
  }
}

function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new ProjectFailure(status);
}
function exact(value:unknown,fields:string[],status=502):asserts value is Record<string,unknown> {
  check(value && typeof value==="object" && !Array.isArray(value) &&
    Reflect.ownKeys(value).length===fields.length && fields.every(field=>Object.hasOwn(value,field)),status);
}
function count(value:unknown):value is number {
  return typeof value==="number" && Number.isSafeInteger(value) && value>=0;
}
function keyName(value:unknown):value is ProjectKeyName {
  return value==="DEMO_MAP" || value==="DEMO_BUILD" || value==="DEMO_REPORTS";
}
function settings(value:unknown,status:number):ProjectDefaults {
  exact(value,["agent","model","effort","place"],status);
  const {agent,model,effort,place}=value;
  check(place==="" || place==="folder" || place==="copy",status);
  check(effort==="" || effort==="low" || effort==="medium" || effort==="high",status);
  check((agent==="" && model==="" && effort==="") || (agent==="codex" && model==="Astra") ||
    (agent==="claude-code" && model==="Opus") || (agent==="gemini" && model==="Neon"),status);
  return {agent,model,effort,place};
}

// Both transports copy only checked primitives, before serializing or yielding to the caller.
function request(input:ProjectRequest):ProjectRequest {
  check(input && typeof input==="object",400);
  const {repo,action}=input;
  check(repo==="atlas" || repo==="beacon",400);
  if(action==="read") {
    exact(input,["repo","action"],400);
    return {repo,action};
  }
  const {revision}=input;
  check(count(revision) && revision<Number.MAX_SAFE_INTEGER,400);
  if(action==="defaults") {
    exact(input,["repo","action","revision","defaults"],400);
    return {repo,action,revision,defaults:settings(input.defaults,400)};
  }
  exact(input,["repo","action","revision","name"],400);
  const {name}=input;
  check((action==="create" || action==="rotate" || action==="remove") && keyName(name),400);
  return {repo,action,revision,name};
}

function empty(repo:ProjectRepo):ProjectSnapshot {
  return {repo,revision:0,defaults:{agent:"",model:"",effort:"",place:""},keys:[]};
}

// The sample publishes this change. The signed adapter uses it only to verify an acknowledgement.
function apply(state:ProjectSnapshot,next:Exclude<ProjectRequest,{action:"read"}>):ProjectSnapshot {
  check(state.revision===next.revision,409);
  const result=structuredClone(state);
  if(next.action==="defaults") result.defaults=next.defaults;
  else {
    const key=result.keys.find(item=>item.name===next.name);
    if(next.action==="create") {
      check(!key,409);
      result.keys.push({name:next.name,version:1});
    } else {
      check(key,404);
      if(next.action==="rotate") key.version++;
      else result.keys=result.keys.filter(item=>item!==key);
    }
  }
  result.revision++;
  return result;
}

function decode(data:ArrayBuffer,expected:ProjectRequest,predicted?:ProjectSnapshot):ProjectSnapshot {
  let raw:string,value:unknown;
  try {
    raw=new TextDecoder("utf-8",{fatal:true}).decode(data);
    value=JSON.parse(raw);
  } catch {
    throw new ProjectFailure(502);
  }
  exact(value,["repo","revision","defaults","keys"]);
  const {repo,revision,keys}=value;
  check(repo===expected.repo && count(revision) && Array.isArray(keys) && keys.length<=3);
  const defaults=settings(value.defaults,502);
  const versions=new Map<ProjectKeyName,number>();
  let changes=defaults.agent || defaults.place ? 1 : 0;
  for(const key of keys) {
    exact(key,["name","version"]);
    const {name,version}=key;
    check(keyName(name) && !versions.has(name) && count(version) && version>0);
    versions.set(name,version);
    changes+=version;
  }
  check(changes<=revision);
  // No allowed string contains a colon. Extra separators expose duplicate JSON fields lost by JSON.parse.
  check(raw.split(":").length-1===8+2*keys.length);
  if(expected.action!=="read") {
    check(revision===expected.revision+1);
    if(predicted) {
      check(versions.size===predicted.keys.length &&
        predicted.keys.every(key=>versions.get(key.name)===key.version));
    } else if(expected.action!=="defaults") {
      const version=versions.get(expected.name);
      if(expected.action==="create") check(version===1);
      if(expected.action==="rotate") check(version && version>1);
      if(expected.action==="remove") check(version===undefined);
    }
    const saved=expected.action==="defaults" ? expected.defaults : predicted?.defaults;
    if(saved) check(defaults.agent===saved.agent && defaults.model===saved.model &&
      defaults.effort===saved.effort && defaults.place===saved.place);
  }
  return {repo:expected.repo,revision,defaults,keys};
}

export function signedProjects():ProjectWorkspace|undefined {
  if(!session || isStale()) return;
  const grant=()=>document.querySelector<HTMLMetaElement>('meta[name="huo-projects"]')?.content;
  const csrf=grant();
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const headers={Accept:"application/json","Content-Type":"application/json","X-Baton-CSRF":csrf,
    "X-Huo-Pilot":session.digest,"X-Huo-Build":session.server};
  const path="/pilot/api/projects";
  const latest={atlas:empty("atlas"),beacon:empty("beacon")};
  return {
    async request(input,signal) {
      signal.throwIfAborted();
      const expected=request(input);
      check(!isStale() && grant()===csrf,0);
      const previous=latest[expected.repo];
      check(expected.action==="read" || expected.revision>=previous.revision,409);
      const predicted=expected.action!=="read" && expected.revision===previous.revision ?
        apply(previous,expected) : undefined;
      try {
        const response=await fetch(path,{method:"POST",mode:"same-origin",credentials:"same-origin",
          cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",headers,body:JSON.stringify(expected),signal});
        checkPilotResponse(response);
        signal.throwIfAborted();
        if(!response.ok) throw new ProjectFailure(response.status);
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
        const result=decode(data,expected,predicted);
        check(result.revision>=latest[result.repo].revision,409);
        latest[result.repo]=result;
        return structuredClone(result);
      } catch(error) {
        signal.throwIfAborted();
        if(error instanceof ProjectFailure) throw error;
        throw new ProjectFailure(0);
      }
    },
  };
}

export function sampleProjects():ProjectWorkspace {
  const projects={atlas:empty("atlas"),beacon:empty("beacon")};
  return {
    async request(input,signal) {
      signal.throwIfAborted();
      const next=request(input);
      await Promise.resolve();
      signal.throwIfAborted();
      // Compare and publish in one turn so two clicks cannot consume the same revision.
      if(next.action!=="read") projects[next.repo]=apply(projects[next.repo],next);
      return structuredClone(projects[next.repo]);
    },
  };
}
