import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

export type Lesson="lists"|"copies"|"mean"|"median";
export type Reading={id:string;title:string;text:string;done:boolean;note:string};
export type Data={
  revision:number;current:Lesson;seen:Lesson[];passed:Lesson[];review:Lesson[];
  notes:Record<Lesson,string>;python:"new"|"retry"|"passed";readings:Reading[];
};
type Write={revision:number} & (
  | {action:"mark";lesson:Lesson}
  | {action:"answer";lesson:Lesson;choice:0|1|2}
  | {action:"note";lesson:Lesson;note:string}
  | {action:"check";code:string}
  | {action:"add";title:string;text:string}
  | {action:"reading";id:string;done:boolean;note:string}
);
export type LearningRequest={action:"read"}|Write;
export type LearningSource={request:(input:LearningRequest,signal:AbortSignal)=>Promise<Data>};
export class LearningFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Learning operation failed: "+status);
    this.status=status;
  }
}

export const correctChoice:Record<Lesson,number>=Object.freeze({lists:1,copies:2,mean:0,median:1});
const lessons=Object.keys(correctChoice) as Lesson[];
const fields=["revision","current","seen","passed","review","notes","python","readings"];
const readingFields=["id","title","text","done","note"];
const limits={title:100,text:2000,note:800,code:600};
const maxReadings=20;

function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new LearningFailure(status);
}
function exact(value:unknown,keys:string[]):value is Record<string,unknown> {
  return !!value && typeof value==="object" && !Array.isArray(value) &&
    Reflect.ownKeys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
}
// Model a single return statement. Keep Python token boundaries intact.
export function examplePasses(code:string) {
  return /^[ \t]*return[ \t]+items[ \t]*\+[ \t]*\[[ \t]*item[ \t]*\][ \t]*$/.test(
    code.replace(/^[\r\n]+|[\r\n]+$/g,""));
}
function count(value:unknown):value is number {
  return typeof value==="number" && Number.isSafeInteger(value) && value>=0;
}
function lessonId(value:unknown):value is Lesson {
  return typeof value==="string" && Object.hasOwn(correctChoice,value);
}
export function validText(value:string,kind:keyof typeof limits):boolean {
  const limit=limits[kind];
  return typeof value==="string" && (kind==="note" || value.length>0) && value.length<=2*limit &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ud800-\udfff]/u.test(value) &&
    (kind!=="title" || !/[\t\r\n]/.test(value)) &&
    (kind==="note" || kind==="code" || value.trim()===value) && [...value].length<=limit;
}

// Snapshot only the validated primitives. Never serialize the caller's object.
function request(input:LearningRequest):LearningRequest {
  check(input && typeof input==="object",400);
  const {action}=input;
  if(action==="read") {
    check(exact(input,["action"]),400);
    return {action};
  }
  const {revision}=input;
  check(count(revision),400);
  if(action==="check") {
    const {code}=input;
    check(exact(input,["action","revision","code"]) && validText(code,"code"),400);
    return {action,revision,code};
  }
  if(action==="add") {
    const {title,text}=input;
    check(exact(input,["action","revision","title","text"]) && validText(title,"title") && validText(text,"text"),400);
    return {action,revision,title,text};
  }
  if(action==="reading") {
    const {id,done,note}=input;
    check(exact(input,["action","revision","id","done","note"]) && typeof id==="string" &&
      /^p[1-9][0-9]{0,2}$/.test(id) && typeof done==="boolean" && validText(note,"note"),400);
    return {action,revision,id,done,note};
  }
  const {lesson}=input;
  check(lessonId(lesson),400);
  if(action==="mark") {
    check(exact(input,["action","revision","lesson"]),400);
    return {action,revision,lesson};
  }
  if(action==="note") {
    const {note}=input;
    check(exact(input,["action","revision","lesson","note"]) && validText(note,"note"),400);
    return {action,revision,lesson,note};
  }
  const {choice}=input;
  check(action==="answer" && exact(input,["action","revision","lesson","choice"]) &&
    (choice===0 || choice===1 || choice===2),400);
  return {action,revision,lesson,choice};
}

function initial():Data {
  return {revision:0,current:"lists",seen:[],passed:[],review:["mean"],
    notes:{lists:"",copies:"",mean:"",median:""},python:"new",readings:[
      {id:"p1",title:"Python",text:"Lists",done:false,note:""},
      {id:"p2",title:"Data",text:"Median",done:true,note:""},
    ]};
}
function append(list:Lesson[],lesson:Lesson) {
  if(!list.includes(lesson)) list.push(lesson);
}
function apply(state:Data,input:Write):Data {
  check(input.revision===state.revision && input.revision<Number.MAX_SAFE_INTEGER,409);
  const result=structuredClone(state);
  result.revision++;
  switch(input.action) {
    case "mark":
      append(result.seen,input.lesson);
      result.current=input.lesson;
      break;
    case "answer":
      if(input.choice===correctChoice[input.lesson]) {
        append(result.passed,input.lesson);
        result.review=result.review.filter(id=>id!==input.lesson);
      } else append(result.review,input.lesson);
      break;
    case "note":
      result.notes[input.lesson]=input.note;
      break;
    case "check":
      // This rehearsal only compares text. The body never enters the snapshot.
      if(result.python!=="passed") {
        result.python=examplePasses(input.code) ? "passed" : "retry";
      }
      break;
    case "add":
      check(result.readings.length<maxReadings,422);
      result.readings.push({id:"p"+(result.readings.length+1),title:input.title,text:input.text,done:false,note:""});
      break;
    case "reading": {
      const row=result.readings.find(item=>item.id===input.id);
      check(row,404);
      row.done=input.done;
      row.note=input.note;
      break;
    }
  }
  return result;
}

export function sampleLearning():LearningSource {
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

function lessonList(value:unknown):Lesson[] {
  check(Array.isArray(value) && value.length<=lessons.length && value.every(lessonId) &&
    new Set(value).size===value.length);
  return value;
}
function decode(data:ArrayBuffer):Data {
  let raw:string,value:unknown;
  try {
    raw=new TextDecoder("utf-8",{fatal:true}).decode(data);
    value=JSON.parse(raw);
  } catch {
    throw new LearningFailure(502);
  }
  check(exact(value,fields));
  const {revision,current,notes,python,readings}=value;
  check(count(revision) && lessonId(current) && exact(notes,lessons) &&
    (python==="new" || python==="retry" || python==="passed") &&
    Array.isArray(readings) && readings.length<=maxReadings);
  // JSON.parse keeps the last duplicate. Count key separators outside strings.
  let quoted=false,separators=0;
  for(let i=0;i<raw.length;i++) {
    if(quoted && raw[i]==="\\") i++;
    else if(raw[i]==='"') quoted=!quoted;
    else if(!quoted && raw[i]===":") separators++;
  }
  check(separators===fields.length+lessons.length+readingFields.length*readings.length);
  const checkedNotes={} as Record<Lesson,string>;
  for(const id of lessons) {
    const note=notes[id];
    check(typeof note==="string" && validText(note,"note"));
    checkedNotes[id]=note;
  }
  const rows=readings.map((item:unknown,i:number):Reading=>{
    check(exact(item,readingFields));
    const {id,title,text,done,note}=item;
    check(typeof id==="string" && id==="p"+(i+1) && typeof title==="string" && validText(title,"title") &&
      typeof text==="string" && validText(text,"text") && typeof done==="boolean" &&
      typeof note==="string" && validText(note,"note"));
    return {id,title,text,done,note};
  });
  return {revision,current,seen:lessonList(value.seen),passed:lessonList(value.passed),
    review:lessonList(value.review),notes:checkedNotes,python,readings:rows};
}

// Other tabs can make several writes between reads. Charge the fewest writes
// that can produce this snapshot. Any remaining revisions can be no-op notes.
function validateRead(previous:Data,result:Data) {
  check(previous.seen.every((id,i)=>result.seen[i]===id) &&
    previous.passed.every((id,i)=>result.passed[i]===id));
  const marks=result.seen.slice(previous.seen.length);
  let writes=marks.length;
  if(result.current!==(marks.at(-1)??previous.current)) {
    check(result.seen.includes(result.current));
    writes++;
  }
  const passed=result.passed.slice(previous.passed.length);
  writes+=passed.length;
  // A correct answer removes a review entry, a wrong one appends it.
  // Keep the longest prefix still in order and untouched by new passes.
  let kept=0;
  for(const id of previous.review) {
    if(passed.includes(id)) continue;
    if(id===result.review[kept]) kept++;
    else {
      check(previous.passed.includes(id));
      writes++;
    }
  }
  writes+=result.review.length-kept;
  for(const id of lessons) if(result.notes[id]!==previous.notes[id]) writes++;
  if(result.python!==previous.python) {
    check(previous.python!=="passed" && result.python!=="new");
    writes++;
  }
  check(result.readings.length>=previous.readings.length);
  for(const [i,row] of result.readings.entries()) {
    const old=previous.readings[i];
    if(old) check(row.title===old.title && row.text===old.text);
    else writes++;
    if(row.done!==(old?.done??false) || row.note!==(old?.note??"")) writes++;
  }
  check(writes<=result.revision-previous.revision);
}

export function createLearning():LearningSource|undefined {
  if(!session || isStale()) return;
  const grant=()=>document.querySelector<HTMLMetaElement>('meta[name="huo-learning"]')?.content;
  const csrf=grant();
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const path="/pilot/api/learning";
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
      const body=JSON.stringify(next);
      check(new TextEncoder().encode(body).byteLength<=32768,400);
      if(predicted) writing=true;
      try {
        const response=await fetch(path,{method:"POST",mode:"same-origin",credentials:"same-origin",
          cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",headers,body,signal});
        checkPilotResponse(response);
        signal.throwIfAborted();
        check(!isStale() && grant()===csrf,0);
        if(!response.ok) throw new LearningFailure(response.status);
        check(response.status===200 && !response.redirected && response.body &&
          (!response.url || response.url===location.origin+path) &&
          response.headers.get("content-type")?.split(";")[0]==="application/json");
        let bytes=0;
        const limited=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
          transform(chunk,controller) {
            bytes+=chunk.byteLength;
            // Enough for 20 readings and every note as escaped surrogate pairs.
            check(bytes<=768*1024);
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
        if(error instanceof LearningFailure) throw error;
        throw new LearningFailure(0);
      } finally {
        if(predicted) writing=false;
      }
    },
  };
}
