import assert from "node:assert/strict";
import {after,test} from "node:test";

const originalFetch=globalThis.fetch;
globalThis.fetch=()=>assert.fail("Unexpected request");
const digest="a".repeat(64),server="dev-schedules",csrf="test_csrf-42";
const marker="huo-debate-schedules";
const markers={"huo-pilot":"huo-pilot-v1:"+digest,"huo-build":server,"huo-helpers":csrf};
globalThis.location=new URL("http://127.0.0.1:8080/pilot/");
globalThis.document={querySelector(selector) {
  const name=/^meta\[name="(.+)"\]$/.exec(selector)?.[1];
  return Object.hasOwn(markers,name) ? {content:markers[name]} : null;
}};
globalThis.window=new EventTarget();
after(()=>{
  globalThis.fetch=originalFetch;
  delete globalThis.location;
  delete globalThis.document;
  delete globalThis.window;
});
const {createSchedules,sampleSchedules,ScheduleFailure,validSchedule}=await import("../src/debateSchedules.ts");
const {isStale,updateEvent}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const headers={"X-Huo-Build":server,"X-Huo-Pilot":digest,"Content-Type":"application/json"};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
const failure=status=>error=>error instanceof ScheduleFailure && error.status===status && !error.message.includes(csrf);
function signed() {
  markers[marker]=csrf;
  return createSchedules();
}

const read={action:"read"};
const plan={name:"Review",topic:'Compare: "a" \\ "b"',people:["Astra","Sonnet"],moderator:1,hours:12,window:"23:00-03:30"};
const create=(revision=0,value=plan)=>({action:"create",revision,plan:value});
const change=(action,revision,id="sc-1")=>({action,revision,id});
const initial={revision:0,schedules:[],runs:[]};
const row={...plan,id:"sc-1",enabled:true};
const created={revision:1,schedules:[row],runs:[]};
const run={...plan,id:"run-2",schedule:"sc-1"};
const ran={...created,revision:2,runs:[run]};
const deleted={...ran,revision:3,schedules:[]};
const astral="\u{10400}";

test("the portable sample isolates requests, returned data, history and tabs without fetching",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const api=sampleSchedules(),input=structuredClone(create());
  assert.deepEqual(await api.request(read,signal),initial);
  const first=api.request(input,signal),second=api.request(input,signal);
  input.plan.people.reverse();
  input.plan.name="Changed";
  const result=await first;
  assert.deepEqual(result,created);
  await assert.rejects(second,failure(409));
  result.schedules[0].people.pop();
  result.schedules[0].enabled=false;
  const snapshot=await api.request(change("run",1),signal);
  assert.deepEqual(snapshot,ran);
  snapshot.schedules[0].people.pop();
  assert.deepEqual(snapshot.runs[0],run);
  snapshot.runs[0].people.pop();
  assert.deepEqual(await api.request(change("delete",2),signal),deleted);
  for(const action of ["delete","run","toggle"]) await assert.rejects(api.request(change(action,3),signal),failure(409));
  assert.deepEqual(await api.request(read,signal),deleted);
  assert.deepEqual(await sampleSchedules().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
});

test("global revisions order schedules and snapshots and enforce both limits",async()=>{
  const api=sampleSchedules(),send=input=>api.request(input,signal);
  for(let i=0;i<12;i++) assert.equal((await send(create(i))).schedules[0].id,"sc-"+(i+1));
  assert.equal((await send(change("toggle",12))).schedules.at(-1).enabled,false);
  await assert.rejects(send(create(13)),failure(409));
  await assert.rejects(send(change("run",13)),failure(409));
  assert.equal((await send(change("toggle",13))).schedules.at(-1).enabled,true);
  await send(change("delete",14,"sc-12"));
  const state=await send(create(15));
  assert.deepEqual(state.schedules.slice(0,2).map(item=>item.id),["sc-16","sc-11"]);
  for(let i=16;i<40;i++) assert.equal((await send(change("run",i))).runs[0].id,"run-"+(i+1));
  await assert.rejects(send(change("run",40,"sc-16")),failure(409));
  const history=await send(change("delete",40));
  assert.equal(history.runs.length,24);
  assert.deepEqual(history.runs.at(-1),{...run,id:"run-17"});
});

const badNumbers=[-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,"1",null,true];
const badText=[""," "," a","a ","a\u00a0","\ufeffa",null,false,1,["a"],
  ...["\0","\n","\t","\x1f","\x7f","\udfff","\ud800"].map(c=>"a"+c+"b")];
const badPlans=[null,[],{},Object.create(plan),{...plan,enabled:true},{...plan,toJSON:()=>plan},
  ...[...badText,astral.repeat(61),"a".repeat(61)].map(name=>({...plan,name})),
  ...[...badText,astral.repeat(301),"a".repeat(301)].map(topic=>({...plan,topic})),
  ...[null,"Astra",[],["Astra"],["Astra","Sonnet","Opus","Neon","Flash"],["Opus","Opus"],
    ["Astra","sonnet"],["Astra","Sonnet "],["Opus","Astra-mini"],["Flash",["Neon"]],new Array(2),
    Object.assign(["Astra","Opus"],{extra:1})].map(people=>({...plan,people})),
  ...[...badNumbers,2].map(moderator=>({...plan,moderator})),
  ...[...badNumbers,0,8761].map(hours=>({...plan,hours})),
  ...[null,1," ","9:00-10:00","09:00-9:30","24:00-00:01","00:00-23:60","11:59-11:59",
    " 11:00-12:00","11:00-12:00\n","12:12/13:13"].map(window=>({...plan,window}))];
test("plan validation counts Unicode code points, accepts overnight windows and checks the exact catalogue",()=>{
  for(const value of badPlans) assert.equal(validSchedule(value),false);
  for(const value of [plan,{...plan,moderator:0,hours:1,name:"a",topic:"b",window:""},
    {...plan,name:astral.repeat(60),topic:astral.repeat(300),people:["Neon","Opus","Flash","Astra"],
      moderator:3,hours:8760,window:"00:00-23:59"}]) assert.equal(validSchedule(value),true);
});

test("malformed requests and conflicts fail before either source can mutate or dispatch",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const invalid=[null,[],{},Object.create(read),{...read,revision:0},{...read,[Symbol()]:true},
    {...create(),toJSON:()=>read},{...change("run",0),extra:0},change("start",0),change(["run"],0),
    ...[1,null,["sc-1"],"run-1","sc-0","sc-01","sc-1\n","sc-9007199254740992"].map(id=>change("run",0,id)),
    ...badNumbers.map(revision=>create(revision)),...badPlans.map(value=>create(0,value))];
  for(const api of [sampleSchedules(),signed()]) {
    for(const input of invalid) await assert.rejects(api.request(input,signal),failure(400));
    for(const input of [create(1),change("run",0),change("delete",0),change("toggle",0)])
      await assert.rejects(api.request(input,signal),failure(409));
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("signed requests require a dedicated grant throughout the operation",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(initial));
  delete markers[marker];
  assert.equal(createSchedules(),undefined);
  for(const value of ["","bad header","bad\nheader","x".repeat(257)]) {
    markers[marker]=value;
    assert.equal(createSchedules(),undefined);
  }
  const api=signed();
  delete markers[marker];
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(fetch.mock.callCount(),0);
  markers[marker]=csrf;
  const pending=api.request(read,signal);
  markers[marker]="changed";
  await assert.rejects(pending,failure(0));
  assert.equal(fetch.mock.callCount(),1);
});

test("signed requests send only validated values and match the sample transition for every action",async t=>{
  const api=signed(),sample=sampleSchedules();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  for(const input of [read,create(),change("run",1),change("toggle",2),change("toggle",3),
    create(4),change("run",5,"sc-5"),change("delete",6),read]) {
    reply=await sample.request(input,signal);
    const copy=Object.setPrototypeOf(structuredClone(input),{toJSON:()=>({url:"/other"})});
    const pending=api.request(copy,signal);
    copy.plan?.people.reverse();
    const result=await pending;
    assert.deepEqual(result,reply);
    result.schedules.pop();
    result.runs.pop();
    const [url,{body,...options}]=fetch.mock.calls.at(-1).arguments;
    assert.equal(url,"/pilot/api/debate-schedules");
    assert.deepEqual(JSON.parse(body),input);
    assert.deepEqual(options,{method:"POST",mode:"same-origin",credentials:"same-origin",cache:"no-store",
      redirect:"error",referrerPolicy:"no-referrer",signal,headers:{...headers,Accept:"application/json","X-Baton-CSRF":csrf}});
  }
});

test("a stale write needs an explicit refresh, parallel writes and late reads cannot overwrite it",async t=>{
  const api=signed(),late=Promise.withResolvers(),ack=Promise.withResolvers();
  const replies=[json({},409),json(created),late.promise,ack.promise,json(deleted)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  await assert.rejects(api.request(create(),signal),failure(409));
  assert.deepEqual(await api.request(read,signal),created);
  await assert.rejects(api.request(create(),signal),failure(409));
  const pending=api.request(read,signal),write=api.request(change("run",1),signal);
  await assert.rejects(api.request(change("toggle",1),signal),failure(409));
  ack.resolve(json(ran));
  assert.deepEqual(await write,ran);
  late.resolve(json(created));
  await assert.rejects(pending,failure(409));
  assert.deepEqual(await api.request(change("delete",2),signal),deleted);
  assert.equal(fetch.mock.callCount(),5);
});

test("invalid responses, duplicate keys and incorrect write acknowledgements never publish",async t=>{
  const api=signed();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>reply);
  const invalid=[null,[],{...initial,extra:1},{...initial,schedules:{}},{...initial,runs:null},
    ...badNumbers.map(revision=>({...initial,revision})),
    {...initial,revision:1},{...created,revision:0},{...created,revision:2},
    {...created,schedules:[row,row]},{...created,schedules:Array(13).fill(row)},
    {...ran,runs:Array(25).fill(run)},{...ran,runs:[run,run]},{...ran,schedules:[{...row,enabled:false}]},
    {...ran,revision:3,schedules:[row,{...row,id:"sc-3"}]},
    ...[null,{...row,id:"sc-01"},{...row,extra:1},{...row,enabled:1},{...row,people:["Astra"]}]
      .map(item=>({...created,schedules:[item]})),
    ...[null,{...run,id:"run-1"},{...run,id:"run-02"},{...run,schedule:"sc-2"},{...run,name:"Changed"},
      {...run,enabled:true},{...run,window:"bad"}].map(item=>({...ran,runs:[item]}))];
  for(const item of invalid) {
    reply=json(item);
    await assert.rejects(api.request(read,signal),failure(502));
  }
  const raw=JSON.stringify(created);
  for(const body of [raw.replace('"revision":','"r\\u0065vision":9,"revision":'),
    raw.replace('"name":','"name":"other","name":')]) {
    reply=new Response(body,{headers});
    await assert.rejects(api.request(read,signal),failure(502));
  }
  for(const value of [initial,ran,{...created,schedules:[{...row,topic:"Other"}]}]) {
    reply=json(value);
    await assert.rejects(api.request(create(),signal),failure(502));
  }
  reply=json({...created,schedules:[{enabled:true,id:"sc-1",...plan}]});
  assert.deepEqual(await api.request(create(),signal),created);
});

test("cross-tab refreshes preserve immutable plans and historical runs, even after deletion",async t=>{
  const api=signed();
  let reply=ran;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  assert.deepEqual(await api.request(read,signal),ran);
  for(reply of [created,{...ran,runs:[]},{...ran,schedules:[]},{...ran,revision:3,runs:[{...run,name:"Changed"}]},
    {...ran,revision:3,schedules:[{...row,name:"Changed"}]}]) {
    await assert.rejects(api.request(read,signal),failure(reply===created ? 409 : 502));
  }
  reply=deleted;
  assert.deepEqual(await api.request(read,signal),deleted);
  reply={...ran,revision:4};
  await assert.rejects(api.request(read,signal),failure(502));
  reply={...deleted,revision:6,runs:[{...run,id:"run-5",schedule:"sc-4"},run]};
  assert.deepEqual(await api.request(read,signal),reply);
});

test("the signed client accepts a full history of maximally escaped Unicode plans",async t=>{
  const api=signed(),sample=sampleSchedules();
  const maximum={...plan,name:astral.repeat(60),topic:astral.repeat(300),people:["Astra","Opus","Neon","Flash"]};
  let state=initial;
  for(let i=0;i<12;i++) state=await sample.request(create(i,maximum),signal);
  for(let i=12;i<36;i++) state=await sample.request(change("run",i),signal);
  const escaped=JSON.stringify(state).replaceAll(astral,"\\ud801\\udc00");
  const fetch=t.mock.method(globalThis,"fetch",async()=>new Response(escaped,{headers}));
  assert.deepEqual(await api.request(read,signal),state);
  await assert.rejects(api.request(create(36),signal),failure(409));
  await assert.rejects(api.request(change("run",36),signal),failure(409));
  assert.equal(fetch.mock.callCount(),1);
});

test("transport failures are bounded, sanitized and never retried",async t=>{
  const api=signed();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>{
    if(!reply) throw new TypeError(csrf);
    return reply;
  });
  await assert.rejects(api.request(create(),signal),failure(0));
  for(const status of [400,403,404,409,422,500]) {
    reply=json({detail:csrf},status);
    await assert.rejects(api.request(create(),signal),failure(status));
    assert.equal(reply.bodyUsed,false);
  }
  assert.equal(fetch.mock.callCount(),7);
  const oversized=new ReadableStream({start(controller) {
    controller.enqueue(new Uint8Array(192*1024).fill(32));
    controller.enqueue(new TextEncoder().encode(JSON.stringify(initial)));
    controller.close();
  }});
  for(reply of [Object.defineProperty(json(initial),"redirected",{value:true}),
    Object.defineProperty(json(initial),"url",{value:location.origin+"/api/other"}),json(initial,201),
    json(initial,200,{"Content-Type":"text/plain"}),new Response(null,{headers}),new Response("{",{headers}),
    new Response(new Uint8Array([255]),{headers}),new Response(oversized,{headers})])
    await assert.rejects(api.request(read,signal),failure(502));
});

test("abort before dispatch, publication, headers or body leaves state and write lock usable",async t=>{
  const api=signed(),offline=sampleSchedules();
  const waiting=Promise.withResolvers(),reading=Promise.withResolvers();
  const stream=new ReadableStream({pull(){reading.resolve();}},{highWaterMark:0});
  const replies=[waiting.promise,new Response(stream,{headers}),json(created)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  for(const source of [api,offline]) await assert.rejects(source.request(create(),AbortSignal.abort()),{name:"AbortError"});
  const local=new AbortController(),first=new AbortController(),second=new AbortController();
  const pending=offline.request(create(),local.signal);
  local.abort();
  await assert.rejects(pending,{name:"AbortError"});
  assert.deepEqual(await offline.request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
  const late=api.request(create(),first.signal);
  first.abort();
  waiting.resolve(json(created));
  await assert.rejects(late,{name:"AbortError"});
  const body=api.request(create(),second.signal);
  await reading.promise;
  second.abort();
  await assert.rejects(body,{name:"AbortError"});
  assert.deepEqual(await api.request(create(),signal),created);
});

test("a changed release invalidates the signed session while the sample stays available",async t=>{
  const api=signed(),changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(initial,200,{"X-Huo-Build":"other"}));
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(changed.mock.callCount(),1);
  assert.equal(isStale(),true);
  assert.equal(createSchedules(),undefined);
  await assert.rejects(api.request(read,signal),failure(0));
  assert.deepEqual(await sampleSchedules().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),1);
});
