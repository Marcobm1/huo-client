import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

export type Plan={
  kind:"task"|"reminder"|"workflow";title:string;detail:string;
  zone:"Europe/Madrid"|"UTC"|"America/New_York";local:string;
  cadence:"once"|"daily"|"weekly";target:string;
};
export type Schedule=Plan & {id:string;state:"active"|"cancelled"|"done";next:string|null};
export type Run={
  id:string;schedule:string;at:string;status:"done"|"missed"|"failed"|"cancelled";
  source:"timer"|"manual"|"webhook"|"retry";retryOf:string|null;
};
export type Data={revision:number;now:string;schedules:Schedule[];runs:Run[]};
type Write=
  | {action:"create";revision:number;plan:Plan}
  | {action:"run"|"cancel"|"retry";revision:number;id:string}
  | {action:"advance";revision:number;hours:1|24};
export type ScheduleRequest={action:"read"}|Write;
export type ScheduleSource={request:(input:ScheduleRequest,signal:AbortSignal)=>Promise<Data>};
export class ScheduleFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Schedule operation failed: "+status);
    this.status=status;
  }
}

const fields=["kind","title","detail","zone","local","cadence","target"];
const scheduleFields=[...fields,"id","state","next"];
const runFields=["id","schedule","at","status","source","retryOf"];
const maxSchedules=16,maxRuns=128,hour=3600000,day=24*hour;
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
function iso(ms:number):string {
  return new Date(ms).toISOString().slice(0,16)+"Z";
}
function utc(value:unknown):value is string {
  if(typeof value!=="string" || !/^\d{4}-\d\d-\d\dT\d\d:\d\dZ$/.test(value) || value.startsWith("0000")) return false;
  const ms=Date.parse(value);
  return Number.isFinite(ms) && iso(ms)===value;
}
function plan(value:Record<string,unknown>):Plan|undefined {
  const {kind,title,detail,zone,local,cadence,target}=value;
  if(!validText(title,60) || !validText(detail,240) ||
    (zone!=="UTC" && zone!=="Europe/Madrid" && zone!=="America/New_York") ||
    typeof local!=="string" || !utc(local+"Z") ||
    (cadence!=="once" && cadence!=="daily" && cadence!=="weekly") ||
    typeof target!=="string" ||
    !(kind==="task" && /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/.test(target) &&
        target.split("/").every(segment=>segment && segment!=="." && segment!=="..") ||
      kind==="reminder" && target==="chat" ||
      kind==="workflow" && (target==="checks" || target==="review"))) return;
  return {kind,title,detail,zone,local,cadence,target};
}

const formats=new Map<Plan["zone"],Intl.DateTimeFormat>();
// Represent the wall clock on a UTC calendar so adding a day preserves the hour.
function wall(ms:number,zone:Plan["zone"]):number {
  if(zone==="UTC") return ms;
  let format=formats.get(zone);
  if(!format) {
    format=new Intl.DateTimeFormat("en-US",{timeZone:zone,year:"numeric",month:"2-digit",
      day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
    formats.set(zone,format);
  }
  const p=Object.fromEntries(format.formatToParts(ms).map(({type,value})=>[type,value]));
  const date=new Date(0);
  date.setUTCFullYear(Number(p.year),Number(p.month)-1,Number(p.day));
  date.setUTCHours(Number(p.hour),Number(p.minute));
  return date.getTime();
}
function resolve(local:number,zone:Plan["zone"]):string|null {
  // Probe both sides of a possible transition. Gaps have no match, folds have two.
  const offsets=new Set([local-day,local+day].map(ms=>wall(ms,zone)-ms));
  const matches=[...offsets].map(offset=>local-offset).filter(ms=>wall(ms,zone)===local);
  if(matches.length!==1) return null;
  const result=iso(matches[0]);
  return utc(result) ? result : null;
}
export function firstSlot(value:Plan):string|null {
  const checked=exact(value,fields) && plan(value);
  return checked ? resolve(Date.parse(checked.local+"Z"),checked.zone) : null;
}
function inRange(first:string,now:string):boolean {
  return first>now && Date.parse(first)-Date.parse(now)<=365*day;
}
export function validPlan(value:Plan,now:string):boolean {
  const first=firstSlot(value);
  return !!first && utc(now) && inRange(first,now);
}
function following(item:Schedule,slot:string):string|null {
  if(item.cadence==="once") return null;
  const step=item.cadence==="daily" ? day : 7*day;
  const current=wall(Date.parse(slot),item.zone);
  // Neither supported region has consecutive daily or weekly transitions.
  return resolve(current+step,item.zone) ?? resolve(current+2*step,item.zone);
}

// Copy only validated fields before awaiting or serializing anything.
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
    check(checked && firstSlot(checked),400);
    return {action,revision,plan:checked};
  }
  if(action==="advance") {
    check(exact(input,["action","revision","hours"]),400);
    const {hours}=input;
    check(hours===1 || hours===24,400);
    return {action,revision,hours};
  }
  check((action==="run" || action==="cancel" || action==="retry") &&
    exact(input,["action","revision","id"]),400);
  const {id}=input;
  check(typeof id==="string" && (action==="retry" ? /^r[1-9]\d{0,15}$/ : /^s[1-9]\d{0,15}$/).test(id) &&
    count(Number(id.slice(1))),400);
  return {action,revision,id};
}

function initial():Data {
  function seed(id:string,kind:Plan["kind"],title:string,detail:string,target:string):Schedule {
    return {kind,title,detail,zone:"Europe/Madrid",local:"2026-03-28T10:00",cadence:"daily",target,
      id,state:"active",next:"2026-03-28T09:00Z"};
  }
  return {revision:0,now:"2026-03-28T08:00Z",schedules:[
    seed("s1","task","Atlas","Check dependencies","Astra"),
    seed("s2","reminder","Demo","Review changes","chat"),
    seed("s3","workflow","Release","Review checks","review"),
  ],runs:[{id:"r1",schedule:"s3",at:"2026-03-28T07:45Z",status:"failed",source:"webhook",retryOf:null}]};
}
function grace(item:Plan):number {
  return item.kind==="reminder" && item.cadence==="once" ? day : 10*60000;
}
function due(item:Schedule,now:string):string|null {
  let slot:string|null=null;
  while(item.next && item.next<=now) {
    slot=item.next;
    item.next=following(item,slot);
    if(!item.next) item.state="done";
  }
  return slot;
}
function apply(state:Data,input:Write):Data {
  check(input.revision===state.revision && input.revision<Number.MAX_SAFE_INTEGER,409);
  const result=structuredClone(state);
  const {schedules,runs}=result;
  result.revision++;
  function append(item:Schedule,at:string,status:Run["status"],source:Run["source"],retryOf:string|null=null) {
    check(runs.length<maxRuns,422);
    runs.push({id:"r"+(runs.length+1),schedule:item.id,at,status,source,retryOf});
  }
  if(input.action==="create") {
    const next=firstSlot(input.plan);
    check(next && inRange(next,state.now),400);
    check(schedules.length<maxSchedules,422);
    schedules.push({...input.plan,id:"s"+(schedules.length+1),state:"active",next});
  } else if(input.action==="advance") {
    const ms=Date.parse(state.now)+input.hours*hour;
    result.now=iso(ms);
    check(utc(result.now),400);
    for(const item of schedules) {
      const slot=due(item,result.now);
      if(slot) append(item,slot,ms-Date.parse(slot)>grace(item) ? "missed" : "done","timer");
    }
  } else {
    const retry=input.action==="retry" ? runs.find(run=>run.id===input.id) : undefined;
    if(input.action==="retry") {
      check(retry,404);
      check(retry.status==="failed" && !runs.some(run=>run.retryOf===retry.id),409);
    }
    const item=schedules.find(row=>row.id===(retry?.schedule??input.id));
    check(item,404);
    check(item.state==="active",409);
    if(input.action==="cancel") {
      item.state="cancelled";
      item.next=null;
      append(item,state.now,"cancelled","manual");
    } else append(item,state.now,"done",retry ? "retry" : "manual",retry?.id);
  }
  return result;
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

function decode(data:ArrayBuffer):Data {
  let raw:string,value:unknown;
  try {
    raw=new TextDecoder("utf-8",{fatal:true}).decode(data);
    value=JSON.parse(raw);
  } catch {
    throw new ScheduleFailure(502);
  }
  check(exact(value,["revision","now","schedules","runs"]));
  const {revision,now,schedules,runs}=value;
  check(count(revision) && utc(now) && Array.isArray(schedules) && schedules.length<=maxSchedules &&
    Array.isArray(runs) && runs.length<=maxRuns);
  // JSON.parse overwrites duplicate keys. Count only separators outside strings.
  let quoted=false,separators=0;
  for(let i=0;i<raw.length;i++) {
    if(quoted && raw[i]==="\\") i++;
    else if(raw[i]==='"') quoted=!quoted;
    else if(!quoted && raw[i]===":") separators++;
  }
  check(separators===4+scheduleFields.length*schedules.length+runFields.length*runs.length);
  const rows=schedules.map((item:unknown,i:number):Schedule=>{
    check(exact(item,scheduleFields));
    const {id,state,next}=item,details=plan(item);
    check(details && typeof id==="string" && id==="s"+(i+1) && (state==="active" || state==="cancelled" || state==="done"));
    check(next===null || utc(next));
    check(state==="active" ? next && next>now : next===null);
    return {...details,id,state,next};
  });
  const history=runs.map((item:unknown,i:number):Run=>{
    check(exact(item,runFields));
    const {id,schedule,at,status,source,retryOf}=item;
    check(typeof id==="string" && id==="r"+(i+1) && typeof schedule==="string" && utc(at) && at<=now &&
      (status==="done" || status==="missed" || status==="failed" || status==="cancelled") &&
      (source==="timer" || source==="manual" || source==="webhook" || source==="retry") &&
      (retryOf===null || typeof retryOf==="string"));
    return {id,schedule,at,status,source,retryOf};
  });
  return {revision,now,schedules:rows,runs:history};
}

// Another tab can create schedules or advance several times between reads.
// Rebuild each timer from its last known slot, preserving all old runs and plans.
function validateRead(previous:Data,result:Data) {
  const before=Date.parse(previous.now),end=Date.parse(result.now);
  const added=result.runs.slice(previous.runs.length);
  const created=result.schedules.length-previous.schedules.length;
  check(created>=0 && JSON.stringify(result.runs.slice(0,previous.runs.length))===JSON.stringify(previous.runs));
  const advances=result.revision-previous.revision-created-added.filter(run=>run.source!=="timer").length;
  const hours=(end-before)/hour,days=(hours-advances)/23;
  // Each advance costs one revision and moves either one hour or 1 + 23 hours.
  check(Number.isInteger(hours) && count(days) && days<=advances);
  const rows=structuredClone(previous.schedules);
  for(const item of result.schedules.slice(rows.length)) {
    const {id,state,next,...details}=item;
    const first=firstSlot(details);
    check(first && first>previous.now && Date.parse(first)-end<=365*day);
    rows.push({...details,id,state:"active",next:first});
  }
  const retried=new Set(previous.runs.map(run=>run.retryOf));
  let earliest=before,lastIndex=-1;
  for(const run of added) {
    const index=rows.findIndex(item=>item.id===run.schedule);
    const item=rows[index],at=Date.parse(run.at);
    check(item && item.state==="active" && item.next);
    if(run.source==="timer") {
      // A 24-hour advance can cross two daily slots when spring starts.
      const first=Date.parse(item.next);
      check(at>=first && at-first<day && due(item,run.at)===run.at);
      check(run.retryOf===null && (run.status==="done" || run.status==="missed"));
      const step=days===advances ? day : hour;
      const minimum=Math.max(earliest+(index<=lastIndex ? hour : 0),
        at+(run.status==="missed" ? grace(item)+1 : 0));
      earliest=before+Math.ceil((minimum-before)/step)*step;
      check(earliest<=end && earliest-first<(days ? day : hour) &&
        (!item.next || earliest<Date.parse(item.next)) &&
        (run.status==="missed" || earliest-at<=grace(item)));
      lastIndex=index;
    } else {
      check(at>=earliest && at%hour===0 && run.at<item.next);
      earliest=at;
      lastIndex=rows.length;
      if(run.source==="retry") {
        const failed=previous.runs.find(old=>old.id===run.retryOf);
        check(failed?.status==="failed" && run.schedule===failed.schedule && run.status==="done" && !retried.has(run.retryOf));
        retried.add(run.retryOf);
      } else {
        check(run.source==="manual" && run.retryOf===null && (run.status==="done" || run.status==="cancelled"));
        if(run.status==="cancelled") {
          item.state="cancelled";
          item.next=null;
        }
      }
    }
  }
  check(JSON.stringify(rows)===JSON.stringify(result.schedules));
}

export function createSchedules():ScheduleSource|undefined {
  if(!session || isStale()) return;
  const grant=()=>document.querySelector<HTMLMetaElement>('meta[name="huo-automations"]')?.content;
  const csrf=grant();
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const path="/pilot/api/automations";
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
            // Includes escaped Unicode in every plan plus the entire run history.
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
