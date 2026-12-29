import assert from "node:assert/strict";
import {after,test} from "node:test";

const originalFetch=globalThis.fetch;
globalThis.fetch=()=>assert.fail("Unexpected request");
const digest="a".repeat(64),server="dev-schedules",csrf="test_csrf-42";
const marker="huo-automations";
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
const {createSchedules,sampleSchedules,ScheduleFailure,validPlan,firstSlot}=await import("../src/scheduleWorkspace.ts");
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


const plan={kind:"task",title:"Audit",detail:'Check: "A" \\ "B"',target:"Astra-1.0_test",
  zone:"UTC",local:"2026-03-28T08:50",cadence:"once"};
const create=(revision=0,value=plan)=>({action:"create",revision,plan:value});
const change=(action,revision,id="s1")=>({action,revision,id});
const advance=(revision,hours=1)=>({action:"advance",revision,hours});
const seed={zone:"Europe/Madrid",local:"2026-03-28T10:00",cadence:"daily",state:"active",next:"2026-03-28T09:00Z"};
const initial={revision:0,now:"2026-03-28T08:00Z",schedules:[
  {...seed,id:"s1",kind:"task",title:"Atlas",detail:"Check dependencies",target:"Astra"},
  {...seed,id:"s2",kind:"reminder",title:"Demo",detail:"Review changes",target:"chat"},
  {...seed,id:"s3",kind:"workflow",title:"Release",detail:"Review checks",target:"review"},
],runs:[{id:"r1",schedule:"s3",at:"2026-03-28T07:45Z",status:"failed",source:"webhook",retryOf:null}]};
const row={...plan,id:"s4",state:"active",next:plan.local+"Z"};
const created={...initial,revision:1,schedules:[...initial.schedules,row]};
const astral="\u{10400}";
const maximum={...plan,title:astral.repeat(60),detail:astral.repeat(240),target:"a".repeat(120)};

test("sample requests isolate tabs, inputs, simultaneous writes and returned data without fetching",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const api=sampleSchedules(),input=structuredClone(create());
  assert.deepEqual(await api.request(read,signal),initial);
  const first=api.request(input,signal),second=api.request(input,signal);
  input.plan.title="Changed";
  const result=await first;
  assert.deepEqual(result,created);
  await assert.rejects(second,failure(409));
  result.schedules[0].next=null;
  result.runs.pop();
  assert.deepEqual(await api.request(read,signal),created);
  assert.deepEqual(await sampleSchedules().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
});

test("first slots round-trip the calendar and reject gaps and folds in both regions",()=>{
  for(const [zone,local,expected] of [
    ["Europe/Madrid","2026-03-29T01:59","2026-03-29T00:59Z"],
    ["Europe/Madrid","2026-03-29T02:30",null],
    ["Europe/Madrid","2026-03-29T03:00","2026-03-29T01:00Z"],
    ["Europe/Madrid","2026-10-25T02:00",null],
    ["America/New_York","2026-03-08T02:59",null],
    ["America/New_York","2026-11-01T01:30",null],
    ["America/New_York","2026-11-01T02:00","2026-11-01T07:00Z"],
    ["America/New_York","2026-07-01T00:00","2026-07-01T04:00Z"],
    ["UTC","2028-02-29T23:59","2028-02-29T23:59Z"],
  ]) assert.equal(firstSlot({...plan,zone,local}),expected);
  assert.equal(validPlan(maximum,initial.now),true);
  assert.equal(validPlan({...plan,local:"2027-03-28T08:00"},initial.now),true);
  assert.equal(validPlan({...plan,local:"2026-03-28T08:01"},initial.now),true);
  for(const now of ["2026-03-28T08:00","2026-02-29T08:00Z","2026-03-28T08:00:00Z",null])
    assert.equal(validPlan(plan,now),false);
});

test("advance emits the newest slot in schedule order across a 23-hour day",async()=>{
  const api=sampleSchedules(),send=input=>api.request(input,signal);
  await send(create(0,{...plan,zone:"Europe/Madrid",local:"2026-03-29T01:30",cadence:"daily"}));
  const result=await send(advance(1,24));
  assert.equal(result.now,"2026-03-29T08:00Z");
  assert.deepEqual(result.runs.slice(1,4),[1,2,3].map(i=>({id:"r"+(i+1),schedule:"s"+i,
    at:result.now,status:"done",source:"timer",retryOf:null})));
  assert.equal(result.schedules[0].next,"2026-03-30T08:00Z");
  assert.equal(result.runs[4].status,"missed");
  assert.equal(result.schedules[3].next,"2026-03-29T23:30Z");
  const early=sampleSchedules();
  await early.request(create(0,{...plan,zone:"Europe/Madrid",local:"2026-03-28T10:30",cadence:"daily"}),signal);
  assert.equal((await early.request(advance(1,24),signal)).schedules[3].next,"2026-03-29T08:30Z");
});

test("daily and weekly recurrences skip the Madrid gap and New York fold",async()=>{
  const api=sampleSchedules(),send=input=>api.request(input,signal);
  for(let i=0;i<3;i++) await send(change("cancel",i,"s"+(i+1)));
  await send(create(3,{...plan,zone:"Europe/Madrid",local:"2026-03-30T02:30",cadence:"daily"}));
  await send(create(4,{...plan,zone:"America/New_York",local:"2026-10-25T01:30",cadence:"weekly"}));
  let state=await send(advance(5,24));
  state=await send(advance(6,24));
  assert.equal(state.schedules[3].next,"2026-03-31T00:30Z");
  state=await send(change("cancel",7,"s4"));
  while(state.now<"2026-10-25T08:00Z") state=await send(advance(state.revision,24));
  assert.equal(state.schedules[4].next,"2026-11-08T06:30Z");
  state=await send(change("cancel",state.revision,"s5"));
  while(state.now<"2027-03-26T08:00Z") state=await send(advance(state.revision,24));
  state=await send(create(state.revision,{...plan,zone:"Europe/Madrid",local:"2027-03-27T02:30",cadence:"daily"}));
  state=await send(advance(state.revision,24));
  assert.equal(state.schedules[5].next,"2027-03-29T00:30Z");
});

test("ten minutes is inclusive, later slots are missed, and only one-time reminders catch up",async()=>{
  const api=sampleSchedules(),send=input=>api.request(input,signal);
  await send(create());
  await send(create(1,{...plan,local:"2026-03-28T08:49"}));
  const reminder={...plan,kind:"reminder",target:"chat",local:"2026-03-28T09:01"};
  await send(create(2,reminder));
  await send(create(3,{...reminder,cadence:"daily"}));
  const first=await send(advance(4));
  assert.deepEqual(first.runs.slice(-2).map(run=>run.status),["done","missed"]);
  for(const item of first.schedules.slice(3,5)) {
    assert.equal(item.state,"done");
    assert.equal(item.next,null);
    for(const action of ["cancel","run"]) await assert.rejects(send(change(action,5,item.id)),failure(409));
  }
  const last=await send(advance(5,24));
  assert.deepEqual(last.runs.slice(-2).map(run=>run.status),["done","missed"]);
  assert.equal(last.schedules[5].state,"done");
  assert.equal(last.schedules[6].next,"2026-03-29T09:01Z");
});

test("manual runs leave the timer alone, retries use run IDs once and cancellation is terminal",async()=>{
  const api=sampleSchedules(),send=input=>api.request(input,signal);
  const manual=await send(change("run",0));
  assert.deepEqual(manual.schedules,initial.schedules);
  assert.deepEqual(manual.runs[1],{id:"r2",schedule:"s1",at:initial.now,status:"done",source:"manual",retryOf:null});
  const retried=await send(change("retry",1,"r1"));
  assert.deepEqual(retried.runs[2],{id:"r3",schedule:"s3",at:initial.now,status:"done",source:"retry",retryOf:"r1"});
  for(const id of ["r1","r2","r3"]) await assert.rejects(send(change("retry",2,id)),failure(409));
  const cancelled=await send(change("cancel",2));
  assert.deepEqual(cancelled.schedules[0],{...initial.schedules[0],state:"cancelled",next:null});
  assert.deepEqual(cancelled.runs[3],{id:"r4",schedule:"s1",at:initial.now,status:"cancelled",source:"manual",retryOf:null});
  for(const action of ["cancel","run"]) await assert.rejects(send(change(action,3)),failure(409));
  assert.deepEqual((await send(advance(3))).runs.slice(4).map(run=>run.schedule),["s2","s3"]);
  const other=sampleSchedules();
  await other.request(change("cancel",0,"s3"),signal);
  await assert.rejects(other.request(change("retry",1,"r1"),signal),failure(409));
});

const badNumbers=[-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,"1",null,true];
const badText=[""," "," a","a ","a\u00a0","\ufeffa",null,false,1,["a"],
  ...["\0","\n","\t","\x1f","\x7f","\udfff","\ud800"].map(c=>"a"+c+"b")];
test("both sources reject malformed input, unknown IDs and conflicts before dispatch",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const badPlans=[null,[],{},Object.create(plan),{...plan,id:"s1"},{...plan,toJSON:()=>plan},
    ...[...badText,astral.repeat(61)].map(title=>({...plan,title})),
    ...[...badText,astral.repeat(241)].map(detail=>({...plan,detail})),
    ...["",null,["A"],"a b","a/../b","a\n","á","a".repeat(121)].map(target=>({...plan,target})),
    ...["2026-03-28T08:00","2026-03-28T07:59","2027-03-28T08:01","2026-02-29T12:00",
      "2026-04-31T12:00","2026-04-01T24:00","2026-04-01T12:60","2026-04-01T12:00Z",null].map(local=>({...plan,local})),
    {...plan,zone:"Europe/Madrid",local:"2026-03-29T02:01"},
    {...plan,zone:"America/New_York",local:"2026-11-01T01:10"},
    {...plan,zone:"GMT"},{...plan,cadence:"hourly"},{...plan,kind:"event"},
    {...plan,kind:"reminder"},{...plan,kind:"workflow"}];
  for(const item of badPlans) assert.equal(validPlan(item,initial.now),false);
  const invalid=[null,[],{},Object.create(read),{...read,revision:0},{...read,[Symbol()]:true},
    {...create(),toJSON:()=>read},{...change("run",0),extra:0},change("start",0),change(["run"],0),
    ...[1,null,["s1"],"r1","s0","s01","s1\n","s9007199254740992"].map(id=>change("run",0,id)),
    change("retry",0,"s1"),{...advance(0),extra:true},...[0,-1,2,"1",true,1.5].map(hours=>advance(0,hours)),
    ...badNumbers.map(revision=>create(revision)),...badPlans.map(value=>create(0,value))];
  for(const api of [sampleSchedules(),signed()]) {
    for(const input of invalid) await assert.rejects(api.request(input,signal),failure(400));
    for(const input of [change("run",0,"s99"),change("retry",0,"r99"),change("cancel",0,"s99")])
      await assert.rejects(api.request(input,signal),failure(404));
    for(const input of [advance(1),create(1),change("run",1)]) await assert.rejects(api.request(input,signal),failure(409));
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("capacity errors leave the clock, history, timers and revision untouched even mid-batch",async t=>{
  const api=sampleSchedules(),send=input=>api.request(input,signal);
  for(let i=0;i<13;i++) await send(create(i,maximum));
  await assert.rejects(send(create(13)),failure(422));
  for(let i=13;i<138;i++) await send(change("run",i));
  const before=await send(read);
  assert.equal(before.runs.length,126);
  await assert.rejects(send(advance(138)),failure(422));
  assert.deepEqual(await send(read),before);
  await send(change("run",138));
  const full=await send(change("run",139));
  const escaped=JSON.stringify(full).replaceAll(astral,"\\ud801\\udc00");
  const fetch=t.mock.method(globalThis,"fetch",async()=>new Response(escaped,{headers}));
  const remote=signed();
  assert.deepEqual(await remote.request(read,signal),full);
  for(const source of [api,remote]) {
    for(const input of [create(140),change("run",140),change("retry",140,"r1"),change("cancel",140),advance(140)])
      await assert.rejects(source.request(input,signal),failure(422));
  }
  assert.deepEqual(await send(read),full);
  assert.equal(fetch.mock.callCount(),1);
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

test("signed requests send only copied fields and verify each acknowledgement against the sample",async t=>{
  const api=signed(),sample=sampleSchedules();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  for(const input of [read,create(),change("run",1),change("retry",2,"r1"),change("cancel",3,"s2"),
    advance(4),advance(5,24),create(6,{...plan,local:"2026-03-30T00:00",kind:"workflow",target:"checks"}),read]) {
    reply=await sample.request(input,signal);
    const copy=Object.setPrototypeOf(structuredClone(input),{toJSON:()=>({url:"/other"})});
    const pending=api.request(copy,signal);
    if(copy.plan) copy.plan.title="Changed";
    const result=await pending;
    assert.deepEqual(result,reply);
    result.schedules.pop();
    result.runs.pop();
    const [url,{body,...options}]=fetch.mock.calls.at(-1).arguments;
    assert.equal(url,"/pilot/api/automations");
    assert.deepEqual(JSON.parse(body),input);
    assert.deepEqual(options,{method:"POST",mode:"same-origin",credentials:"same-origin",cache:"no-store",
      redirect:"error",referrerPolicy:"no-referrer",signal,headers:{...headers,Accept:"application/json","X-Baton-CSRF":csrf}});
  }
});

test("stale writes need a refresh, concurrent writes and late reads cannot overwrite it",async t=>{
  const api=signed(),late=Promise.withResolvers(),ack=Promise.withResolvers(),sample=sampleSchedules();
  await sample.request(create(),signal);
  const advanced=await sample.request(advance(1,24),signal);
  const replies=[json({},409),json(created),late.promise,ack.promise,json(advanced)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  await assert.rejects(api.request(create(),signal),failure(409));
  assert.deepEqual(await api.request(read,signal),created);
  await assert.rejects(api.request(create(),signal),failure(409));
  const pending=api.request(read,signal),write=api.request(advance(1,24),signal);
  await assert.rejects(api.request(change("cancel",1),signal),failure(409));
  ack.resolve(json(advanced));
  assert.deepEqual(await write,advanced);
  late.resolve(json(created));
  await assert.rejects(pending,failure(409));
  assert.deepEqual(await api.request(read,signal),advanced);
  assert.equal(fetch.mock.callCount(),5);
});

test("invalid responses, duplicate keys and incorrect write acknowledgements never publish",async t=>{
  const api=signed();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>reply);
  const manual={id:"r2",schedule:"s1",at:initial.now,status:"done",source:"manual",retryOf:null};
  const timer=await sampleSchedules().request(advance(0),signal);
  const invalid=[null,[],{...initial,extra:1},{...initial,schedules:{}},{...initial,runs:null},
    ...badNumbers.map(revision=>({...initial,revision})),
    {...initial,revision:1},{...created,revision:0},{...created,revision:2},{...initial,now:"2026-03-28T08:01Z"},
    {...initial,now:"2026-02-29T08:00Z"},{...initial,runs:[]},{...initial,schedules:[]},
    {...initial,schedules:Array(17).fill(row)},{...initial,runs:Array(129).fill(manual)},
    {...timer,runs:timer.runs.slice(0,3)},{...timer,runs:timer.runs.map(run=>run.id==="r2" ? {...run,status:"missed"} : run)},
    ...[null,{...row,id:"s04"},{...row,extra:1},{...row,state:"done"},{...row,next:null},
      {...row,next:"2026-03-28T08:51Z"},{...row,detail:""},{...row,zone:"GMT"}]
      .map(item=>({...created,schedules:[...initial.schedules,item]})),
    ...[null,{...manual,id:"r02"},{...manual,schedule:"s4"},{...manual,extra:1},{...manual,status:"failed"},
      {...manual,source:"webhook"},{...manual,source:"retry",retryOf:"r1"},{...manual,retryOf:"r1"},
      {...manual,status:"cancelled"},{...manual,at:"2026-03-28T07:45Z"}]
      .map(item=>({...initial,revision:1,runs:[...initial.runs,item]}))];
  for(const item of invalid) {
    reply=json(item);
    await assert.rejects(api.request(read,signal),failure(502));
  }
  const raw=JSON.stringify(created);
  for(const body of [raw.replace('"revision":','"r\\u0065vision":9,"revision":'),
    raw.replace('"title":','"title":"other","title":')]) {
    reply=new Response(body,{headers});
    await assert.rejects(api.request(read,signal),failure(502));
  }
  for(const value of [initial,timer,{...created,schedules:[...initial.schedules,{...row,title:"Other"}]}]) {
    reply=json(value);
    await assert.rejects(api.request(create(),signal),failure(502));
  }
  reply=json({...created,schedules:[...initial.schedules,{state:"active",id:"s4",next:row.next,...plan}]});
  assert.deepEqual(await api.request(create(),signal),created);
});

test("refreshes accept multiple operations from another tab and preserve plans and runs",async t=>{
  const api=signed(),sample=sampleSchedules();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  for(const input of [create(),change("retry",1,"r1"),advance(2,24),change("cancel",3),advance(4),advance(5,24)])
    reply=await sample.request(input,signal);
  const saved=reply;
  assert.deepEqual(await api.request(read,signal),saved);
  for(reply of [
    {...saved,schedules:saved.schedules.map(item=>({...item,title:"Changed"}))},
    {...saved,runs:saved.runs.map(run=>({...run,status:"done"}))},
    {...saved,revision:7,runs:[...saved.runs,{...saved.runs[1],id:"r"+(saved.runs.length+1),at:saved.now}]},
  ]) await assert.rejects(api.request(read,signal),failure(502));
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
