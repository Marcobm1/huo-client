import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

export type Price={input:number;output:number};
export type Rating={fulfillment:number;correctness:number;rework:number;comment:string};
export type Data={revision:number;prices:Record<string,Price>;ratings:Record<string,Rating>};
type Write={revision:number} & (
  | {action:"price";model:string} & Price
  | {action:"reset";model:string}
  | {action:"rate";job:string} & Rating
);
export type UsageRequest={action:"read"}|Write;
export type UsageSource={request:(input:UsageRequest,signal:AbortSignal)=>Promise<Data>};
export class UsageFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Usage operation failed: "+status);
    this.status=status;
  }
}

const models=["Astra","Opus","Neon","Orbit"],jobs=["j1","j2","j3","j4","j5","j6"];
const priceFields=["input","output"],ratingFields=["fulfillment","correctness","rework","comment"];
function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new UsageFailure(status);
}
function record(value:unknown):value is Record<string,unknown> {
  return !!value && typeof value==="object" && !Array.isArray(value);
}
function exact(value:unknown,keys:string[]):value is Record<string,unknown> {
  return record(value) && Reflect.ownKeys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
}
function count(value:unknown):value is number {
  return typeof value==="number" && Number.isSafeInteger(value) && value>=0;
}
function amount(value:unknown):value is number {
  return typeof value==="number" && value>=0 && value<=10000 && Number(value.toFixed(4))===value;
}
function score(value:unknown):value is number {
  return count(value) && value>=1 && value<=10;
}
function price({input,output}:Record<string,unknown>,status=502):Price {
  check(amount(input) && amount(output),status);
  return {input,output};
}
function rating({fulfillment,correctness,rework,comment}:Record<string,unknown>,status=502):Rating {
  check(score(fulfillment) && score(correctness) && score(rework) && typeof comment==="string" &&
    comment.length<=500 && !/[\u0000\ud800-\udfff]/u.test(comment),status);
  return {fulfillment,correctness,rework,comment};
}

// Copy only the validated primitives before yielding or serializing.
function request(input:UsageRequest):UsageRequest {
  check(record(input),400);
  const {action}=input;
  if(action==="read") {
    check(exact(input,["action"]),400);
    return {action};
  }
  const {revision}=input;
  check(count(revision),400);
  if(action==="rate") {
    const {job}=input;
    check(exact(input,["action","revision","job",...ratingFields]) && jobs.includes(job),400);
    return {action,revision,job,...rating(input,400)};
  }
  const {model}=input;
  check(models.includes(model),400);
  if(action==="reset") {
    check(exact(input,["action","revision","model"]),400);
    return {action,revision,model};
  }
  check(action==="price" && exact(input,["action","revision","model",...priceFields]),400);
  return {action,revision,model,...price(input,400)};
}

function initial():Data {
  return {revision:0,prices:{},ratings:{
    j1:{fulfillment:9,correctness:8,rework:10,comment:""},
    j4:{fulfillment:7,correctness:8,rework:9,comment:""},
  }};
}
function apply(state:Data,input:Write):Data {
  check(input.revision===state.revision && input.revision<Number.MAX_SAFE_INTEGER,409);
  const result=structuredClone(state);
  if(input.action==="rate") result.ratings[input.job]=rating(input);
  else if(input.action==="price") result.prices[input.model]=price(input);
  else {
    check(Object.hasOwn(result.prices,input.model),409);
    delete result.prices[input.model];
  }
  result.revision++;
  return result;
}

export function sampleUsage():UsageSource {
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
    throw new UsageFailure(502);
  }
  check(exact(value,["revision","prices","ratings"]));
  const {revision,prices,ratings}=value;
  check(count(revision) && record(prices) && record(ratings));
  const result:Data={revision,prices:{},ratings:{}};
  for(const [model,row] of Object.entries(prices)) {
    check(models.includes(model) && exact(row,priceFields));
    result.prices[model]=price(row);
  }
  for(const [job,row] of Object.entries(ratings)) {
    check(jobs.includes(job) && exact(row,ratingFields));
    result.ratings[job]=rating(row);
  }
  // JSON.parse overwrites duplicate keys. Count separators outside quoted comments.
  let quoted=false,separators=0;
  for(let i=0;i<raw.length;i++) {
    if(quoted && raw[i]==="\\") i++;
    else if(raw[i]==='"') quoted=!quoted;
    else if(!quoted && raw[i]===":") separators++;
  }
  check(separators===3+Object.keys(prices).length*(1+priceFields.length)+Object.keys(ratings).length*(1+ratingFields.length));
  return result;
}

// Each write touches one row. Other tabs can reset prices but never remove ratings.
function validateRead(previous:Data,result:Data) {
  let changes=0;
  for(const model of models) {
    if(JSON.stringify(previous.prices[model])!==JSON.stringify(result.prices[model])) changes++;
  }
  for(const job of jobs) {
    check(!previous.ratings[job] || result.ratings[job]);
    if(JSON.stringify(previous.ratings[job])!==JSON.stringify(result.ratings[job])) changes++;
  }
  check(changes<=result.revision-previous.revision);
}

export function pilotUsage():UsageSource|undefined {
  if(!session || isStale()) return;
  const grant=()=>document.querySelector<HTMLMetaElement>('meta[name="huo-usage"]')?.content;
  const csrf=grant();
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const path="/pilot/api/usage";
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
      let response:Response|undefined;
      try {
        response=await fetch(path,{method:"POST",mode:"same-origin",credentials:"same-origin",
          cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",headers,body:JSON.stringify(next),signal});
        checkPilotResponse(response);
        signal.throwIfAborted();
        check(!isStale() && grant()===csrf,0);
        if(!response.ok) throw new UsageFailure(response.status);
        check(response.status===200 && !response.redirected && response.body &&
          (!response.url || response.url===location.origin+path) &&
          response.headers.get("content-type")?.split(";")[0]==="application/json");
        let bytes=0;
        const limited=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
          transform(chunk,controller) {
            bytes+=chunk.byteLength;
            // Six 500-unit comments can take 18,000 bytes as JSON escapes.
            check(bytes<=24*1024);
            controller.enqueue(chunk);
          },
        }),{signal});
        const data=await new Response(limited).arrayBuffer();
        signal.throwIfAborted();
        check(!isStale() && grant()===csrf,0);
        const result=decode(data);
        if(predicted) {
          check(result.revision===predicted.revision);
          validateRead(predicted,result);
        }
        check(result.revision>=latest.revision,409);
        validateRead(latest,result);
        latest=result;
        return structuredClone(result);
      } catch(error) {
        signal.throwIfAborted();
        if(error instanceof UsageFailure) throw error;
        throw new UsageFailure(response?.status===401 ? 401 : 0);
      } finally {
        if(predicted) writing=false;
      }
    },
  };
}
