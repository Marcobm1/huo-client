import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

export type SchedulePlan={
  name:string;topic:string;people:string[];moderator:number;hours:number;window:string;
};
export type Schedule=SchedulePlan & {id:string;enabled:boolean};
export type ScheduleRun=SchedulePlan & {id:string;schedule:string};
export type ScheduleData={revision:number;schedules:Schedule[];runs:ScheduleRun[]};
type Write=
  | {action:"create";revision:number;plan:SchedulePlan}
  | {action:"toggle"|"delete"|"run";revision:number;id:string};
export type ScheduleRequest={action:"read"}|Write;
export type ScheduleSource={
  request:(input:ScheduleRequest,signal:AbortSignal)=>Promise<ScheduleData>;
};
export class ScheduleFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Schedule operation failed: "+status);
    this.status=status;
  }
}

export const scheduleModels=["Astra","Sonnet","Neon","Opus","Flash"];
const fields=["name","topic","people","moderator","hours","window"];
const maxSchedules=12,maxRuns=24;
const interval=/^(?:[01]\d|2[0-3]):[0-5]\d-(?:[01]\d|2[0-3]):[0-5]\d$/;
function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new ScheduleFailure(status);
}
function exact(value:unknown,keys:string[]):value is Record<string,unknown> {
  return !!value && typeof value==="object" && !Array.isArray(value) &&
    Reflect.ownKeys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
}
function count(value:unknown):value is number {
  return typeof value==="number" && Number.isSafeInteger(value) && value>=0;
}
function validText(value:unknown,limit:number):value is string {
  return typeof value==="string" && value.length>0 && value.length<=2*limit && value.trim()===value &&
    !/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(value) && [...value].length<=limit;
}
function plan(value:Record<string,unknown>):SchedulePlan|undefined {
  const {name,topic,people,moderator,hours,window}=value;
  if(!validText(name,60) || !validText(topic,300) ||
    !Array.isArray(people) || people.length<2 || people.length>4 || Reflect.ownKeys(people).length!==people.length+1 ||
    !count(moderator) || moderator>=people.length || !count(hours) || hours<1 || hours>8760 ||
    typeof window!=="string" || (window!=="" && (!interval.test(window) || window.slice(0,5)===window.slice(6)))) return;
  const copy:string[]=[];
  for(let i=0;i<people.length;i++) {
    const person=people[i];
    if(!Object.hasOwn(people,i) || !scheduleModels.includes(person) || copy.includes(person)) return;
    copy.push(person);
  }
  return {name,topic,people:copy,moderator,hours,window};
}
export function validSchedule(value:unknown):boolean {
  return exact(value,fields) && !!plan(value);
}
function scheduleId(value:unknown):value is string {
  return typeof value==="string" && /^sc-[1-9]\d{0,15}$/.test(value) && count(Number(value.slice(3)));
}

// Never serialize or retain the caller's objects.
function request(input:ScheduleRequest):ScheduleRequest {
  check(input && typeof input==="object",400);
  const {action}=input;
  if(action==="read") {
    check(exact(input,["action"]),400);
    return {action};
  }
  const {revision}=input;
  check(count(revision),400);
  if(action==="create") {
    check(exact(input,["action","revision","plan"]),400);
    const value=input.plan;
    check(exact(value,fields),400);
    const checked=plan(value);
    check(checked,400);
    return {action,revision,plan:checked};
  }
  check((action==="toggle" || action==="delete" || action==="run") &&
    exact(input,["action","revision","id"]),400);
  const {id}=input;
  check(scheduleId(id),400);
  return {action,revision,id};
}

function initial():ScheduleData {
  return {revision:0,schedules:[],runs:[]};
}

// Both the simulation and the pilot acknowledgement use the same transition.
function apply(state:ScheduleData,next:Write):ScheduleData {
  check(next.revision===state.revision && next.revision<Number.MAX_SAFE_INTEGER,409);
  const revision=state.revision+1;
  const {schedules,runs}=structuredClone(state);
  if(next.action==="create") {
    check(schedules.length<maxSchedules,409);
    schedules.unshift({...next.plan,id:"sc-"+revision,enabled:true});
  } else {
    const index=schedules.findIndex(item=>item.id===next.id);
    check(index>=0,409);
    const item=schedules[index];
    if(next.action==="toggle") item.enabled=!item.enabled;
    else if(next.action==="delete") schedules.splice(index,1);
    else {
      check(item.enabled && runs.length<maxRuns,409);
      const {id,enabled,...snapshot}=item;
      runs.unshift({...snapshot,people:[...snapshot.people],id:"run-"+revision,schedule:id});
    }
  }
  return {revision,schedules,runs};
}

export function sampleSchedules():ScheduleSource {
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

function decode(data:ArrayBuffer):ScheduleData {
  let raw:string,value:unknown;
  try {
    raw=new TextDecoder("utf-8",{fatal:true}).decode(data);
    value=JSON.parse(raw);
  } catch {
    throw new ScheduleFailure(502);
  }
  check(exact(value,["revision","schedules","runs"]));
  const {revision,schedules,runs}=value;
  check(count(revision) && Array.isArray(schedules) && schedules.length<=maxSchedules &&
    Array.isArray(runs) && runs.length<=maxRuns);
  // JSON.parse silently overwrites duplicate keys. Count only separators outside strings.
  let quoted=false,separators=0;
  for(let i=0;i<raw.length;i++) {
    if(quoted && raw[i]==="\\") i++;
    else if(raw[i]==='"') quoted=!quoted;
    else if(!quoted && raw[i]===":") separators++;
  }
  check(separators===3+(fields.length+2)*(schedules.length+runs.length));
  let last=revision+1;
  const checked=schedules.map((item:unknown):Schedule=>{
    check(exact(item,[...fields,"id","enabled"]));
    const {id,enabled}=item,details=plan(item);
    check(details && scheduleId(id) && typeof enabled==="boolean");
    const created=Number(id.slice(3));
    check(created<last);
    last=created;
    return {...details,id,enabled};
  });
  last=revision+1;
  const history=runs.map((item:unknown):ScheduleRun=>{
    check(exact(item,[...fields,"id","schedule"]));
    const {id,schedule}=item,details=plan(item);
    check(details && scheduleId(schedule) && typeof id==="string" && /^run-[1-9]\d{0,15}$/.test(id));
    const ran=Number(id.slice(4));
    check(ran<last && Number(schedule.slice(3))<ran);
    last=ran;
    return {...details,id,schedule};
  });
  return {revision,schedules:checked,runs:history};
}

// Other tabs can write between reads. Plans cannot change and history only grows.
function validateRead(previous:ScheduleData,result:ScheduleData) {
  const added=result.runs.length-previous.runs.length;
  check(added>=0 && JSON.stringify(result.runs.slice(added))===JSON.stringify(previous.runs));
  const retained=new Map(result.schedules.map(item=>[item.id,item]));
  const known=new Map(previous.schedules.map(item=>[item.id,item]));
  const runRevisions=new Set<number>();
  const newRuns=result.runs.slice(0,added);
  let changes=added;
  for(const item of newRuns) {
    const ran=Number(item.id.slice(4));
    check(ran>previous.revision && (ran>previous.revision+1 || known.get(item.schedule)?.enabled));
    runRevisions.add(ran);
  }
  const plans=new Map<string,string>();
  for(const {id,enabled,...details} of previous.schedules) plans.set(id,JSON.stringify(details));
  function remember(id:string,details:SchedulePlan) {
    const created=Number(id.slice(3));
    check(!runRevisions.has(created));
    const encoded=JSON.stringify(details);
    if(plans.has(id)) check(plans.get(id)===encoded);
    else {
      check(created>previous.revision);
      plans.set(id,encoded);
      changes++;
    }
  }
  for(const {id,enabled,...details} of result.schedules) remember(id,details);
  const latestRun=new Map<string,number>();
  for(const {id,schedule,...details} of newRuns) {
    remember(schedule,details);
    if(!latestRun.has(schedule)) latestRun.set(schedule,Number(id.slice(4)));
  }
  for(const id of plans.keys()) {
    const wasEnabled=known.get(id)?.enabled??true;
    const current=retained.get(id);
    const ran=latestRun.get(id);
    if(ran && !wasEnabled) changes++;
    if(!current || current.enabled!==(ran ? true : wasEnabled)) {
      check((ran??Number(id.slice(3)))<result.revision);
      changes++;
    }
  }
  // A single extra toggle can disappear only when its schedule is deleted.
  // An unseen creation and deletion would require at least two extra writes.
  const extra=result.revision-previous.revision-changes;
  check(extra>=0 && (extra!==1 || plans.size>retained.size));
}

export function createSchedules():ScheduleSource|undefined {
  if(!session || isStale()) return;
  const grant=()=>document.querySelector<HTMLMetaElement>('meta[name="huo-debate-schedules"]')?.content;
  const csrf=grant();
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const path="/pilot/api/debate-schedules";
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
        if(!response.ok) throw new ScheduleFailure(response.status);
        check(response.status===200 && !response.redirected && response.body &&
          (!response.url || response.url===location.origin+path) &&
          response.headers.get("content-type")?.split(";")[0]==="application/json");
        let bytes=0;
        const limited=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
          transform(chunk,controller) {
            bytes+=chunk.byteLength;
            // Up to 36 plans with 360 code points each, including escaped surrogate pairs.
            check(bytes<=192*1024);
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
        if(error instanceof ScheduleFailure) throw error;
        throw new ScheduleFailure(0);
      } finally {
        if(predicted) writing=false;
      }
    },
  };
}
