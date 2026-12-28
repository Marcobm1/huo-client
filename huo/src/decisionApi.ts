import {modes,levels,offered,Refused,Outdated,type Review,type Card,type DecisionSource} from "./decisions.ts";

function check(valid:unknown):asserts valid {
  if (!valid) throw new Error("Invalid decision response");
}
const key=(x:unknown):x is string=>typeof x==="string" && /^[\w-]{1,128}$/.test(x);
const text=(x:unknown,n=500):x is string=>typeof x==="string" && x.length<=n && !!x.trim();
function record(x:unknown):asserts x is Record<string,unknown> {
  check(x && typeof x==="object" && !Array.isArray(x));
}
function list(x:unknown,max:number):asserts x is unknown[] {
  check(Array.isArray(x) && x.length<=max);
}
function options<T extends string>(x:unknown,allowed:readonly T[]):T[] {
  list(x,allowed.length);
  check(x.every(v=>allowed.includes(v as T)) && new Set(x).size===x.length);
  return x as T[];
}
function card(x:unknown):Card {
  record(x);
  check(key(x.id) && text(x.title) && typeof x.detail==="string" && x.detail.length<=32768);
  const base={id:x.id,title:x.title,detail:x.detail};
  const kind=x.kind;
  switch (kind) {
    case "permission": {
      if (x.offer==null) return {...base,kind};
      record(x.offer);
      check(key(x.offer.id) && text(x.offer.label));
      return {...base,kind,offer:{id:x.offer.id,label:x.offer.label}};
    }
    case "plan":
      check(typeof x.round==="number" && Number.isSafeInteger(x.round) && x.round>0);
      return {...base,kind,round:x.round};
    case "worker":
      list(x.choices,32);
      return {...base,kind,choices:x.choices.map(worker=>{
        record(worker);
        check(key(worker.agent) && text(worker.model) && typeof worker.effort==="string" && worker.effort.length<=100);
        return {agent:worker.agent,model:worker.model,effort:worker.effort};
      })};
    case "question":
      list(x.questions,4);
      check(x.questions.length);
      return {...base,kind,questions:x.questions.map(q=>{
        record(q);
        check(text(q.question,1000) && typeof q.multi==="boolean");
        list(q.options,8);
        const choices=q.options.map(option=>{
          record(option);
          check(text(option.label,200) && typeof option.description==="string" && option.description.length<=500);
          return {label:option.label,description:option.description};
        });
        check(new Set(choices.map(o=>o.label)).size===choices.length);
        return {question:q.question,multi:q.multi,options:choices};
      })};
    default: throw new Error("Unsupported decision");
  }
}

export function parseReview(thread:string,x:unknown):Review {
  record(x);
  check(key(thread) && x.thread===thread && key(x.chat) &&
    typeof x.revision==="number" && Number.isSafeInteger(x.revision) && x.revision>=0 &&
    typeof x.write==="boolean" && typeof x.busy==="boolean" && key(x.csrf));
  const mode=options([x.mode],modes)[0],level=options([x.level],levels)[0];
  const available=options(x.modes,modes),allowed=options(x.levels,levels);
  check(available.includes(mode) && (!allowed.length || allowed.includes(level)));
  list(x.cards,64);
  const cards=x.cards.map(card);
  check(new Set(cards.map(c=>c.id)).size===cards.length);
  let goal=null;
  if (x.goal!==null) {
    record(x.goal);
    check(text(x.goal.text,4096) && typeof x.goal.paused==="boolean");
    goal={text:x.goal.text,paused:x.goal.paused};
  }
  return {thread,chat:x.chat,revision:x.revision,csrf:x.csrf,write:x.write,busy:x.busy,
    cards,mode,modes:available,level,levels:allowed,goal};
}

// This pilot transport exists only in the loopback entry point. Production
// endpoints, provider requests and dynamic action URLs are outside its scope.
async function request(thread:string,signal:AbortSignal,review?:Review,body?:string) {
  signal.throwIfAborted();
  const origin=globalThis.location;
  check(origin && ["http:","https:"].includes(origin.protocol) &&
    ["127.0.0.1","[::1]","localhost"].includes(origin.hostname) && key(thread));
  const headers:Record<string,string>={Accept:"application/json"};
  if (review) {
    headers["Content-Type"]="application/json";
    headers["X-Baton-CSRF"]=review.csrf;
  }
  const response=await fetch("/api/pilot-decisions/"+thread,{method:review?"POST":"GET",body,headers,
    signal,credentials:"omit",mode:"same-origin",redirect:"error",referrerPolicy:"no-referrer",cache:"no-store"});
  if (response.status===404 && !review) return null;
  if (response.status===403) throw new Refused();
  if (response.status===409 || response.status===404) throw new Outdated();
  check(response.status===200 && !response.redirected &&
    response.headers.get("content-type")?.split(";")[0]==="application/json");
  const data:unknown=await response.json();
  signal.throwIfAborted();
  record(data);
  return data;
}

export const decisionApi:DecisionSource={
  async read(thread,signal) {
    const data=await request(thread,signal);
    return data && parseReview(thread,data);
  },
  async apply(review,action,signal) {
    if (!offered(review,action)) throw new Refused();
    const {chat,revision}=review;
    const result=await request(review.thread,signal,review,JSON.stringify({chat,revision,
      kind:action.kind,id:action.id,payload:action.payload}));
    check(result?.ok===true);
  },
};
