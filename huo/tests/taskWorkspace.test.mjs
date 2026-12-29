import assert from "node:assert/strict";
import {after,test} from "node:test";

const originalFetch=globalThis.fetch;
globalThis.fetch=()=>assert.fail("Unexpected request");
const digest="a".repeat(64),server="dev-tasks",csrf="test_csrf-42";
const markers={"huo-pilot":"huo-pilot-v1:"+digest,"huo-build":server,"huo-inbox":csrf};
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
const {createTaskWorkspace,sampleTasks,TaskFailure}=await import("../src/taskWorkspace.ts");
const {isStale,updateEvent}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const headers={"X-Huo-Build":server,"X-Huo-Pilot":digest,"Content-Type":"application/json"};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
const failure=status=>error=>error instanceof TaskFailure && error.status===status && !error.message.includes(csrf);
function signed() {
  markers["huo-tasks"]=csrf;
  return createTaskWorkspace();
}

const read={action:"read"};
const draft={project:"Atlas",title:'Review: "one"',description:'First\nSecond \\ ":',model:"Astra",effort:"xhigh",fast:true};
const create=(revision=0,fields={})=>({action:"create",revision,draft:{...draft,...fields}});
const retry=(revision=0,id="h-1")=>({action:"retry",revision,id});
const move=(revision=0,id="pilot-notes",index=12)=>({action:"move",revision,id,index});
const order=["pilot-notes",...Array.from({length:12},(_,i)=>"q-"+(i+1))];
const initial={revision:0,order,created:[],retries:[]};
const created={revision:1,order:[...order,"new-1"],created:[draft],retries:[]};
const retried={...created,revision:2,order:[...created.order,"retry-1"],retries:["h-1"]};
const moved={...retried,revision:3,order:["retry-1",...created.order]};

test("the portable sample isolates drafts and snapshots, serializes writes and stays offline",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const api=sampleTasks(),input=create();
  const first=await api.request(read,signal);
  assert.deepEqual(first,initial);
  first.order.pop();
  const pending=api.request(input,signal),duplicate=api.request(input,signal);
  input.draft.title="Changed";
  input.revision=7;
  const result=await pending;
  assert.deepEqual(result,created);
  await assert.rejects(duplicate,failure(409));
  result.created[0].title="Changed";
  result.retries.push("h-1");
  assert.deepEqual(await api.request(retry(1),signal),retried);
  await assert.rejects(api.request(retry(2),signal),failure(409));
  assert.deepEqual(await api.request(move(2,"retry-1",0),signal),moved);
  const last=await api.request(move(3,"retry-1",14),signal);
  assert.deepEqual(last,{...retried,revision:4});
  const middle=await api.request(move(4,"new-1",2),signal);
  assert.deepEqual(middle.order,[...order.slice(0,2),"new-1",...order.slice(2),"retry-1"]);
  assert.deepEqual(await sampleTasks().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
});

test("model options, fast mode and Unicode limits match the pilot catalogue",async()=>{
  for(const model of ["Astra","Astra-mini","Opus","Sonnet","Neon","Flash","ollama/local","opencode-go/orbit","ember:7b"]) {
    for(const effort of ["","low","medium","high","xhigh","max"]) for(const fast of [true,false]) {
      const input=create(0,{model,effort,fast,project:"Beacon",title:"𐐀".repeat(120),description:"𐐀".repeat(1200)});
      const pending=sampleTasks().request(input,signal);
      const allowed=effort==="" || (effort==="xhigh" ? model==="Astra" : effort==="max" ? model==="Opus" :
        ["Astra","Opus","Sonnet","Neon"].includes(model));
      if(allowed && (!fast || model==="Astra" || model==="Opus"))
        assert.deepEqual((await pending).created,[input.draft]);
      else await assert.rejects(pending,failure(400));
    }
  }
  const short=create(0,{title:"X",description:""});
  assert.deepEqual((await sampleTasks().request(short,signal)).created,[short.draft]);
});

test("every history number is checked, and a full mixed queue still allows moves",async()=>{
  for(let n=1;n<=380;n++) {
    const pending=sampleTasks().request(retry(0,"h-"+n),signal);
    if(n%5===1) assert.equal((await pending).order.at(-1),"retry-"+n);
    else await assert.rejects(pending,failure(409));
  }
  const api=sampleTasks();
  await api.request(retry(0,"h-376"),signal);
  for(let i=1;i<40;i++) assert.equal((await api.request(create(i),signal)).order.at(-1),"new-"+i);
  for(const input of [create(40),retry(40)]) await assert.rejects(api.request(input,signal),failure(409));
  const result=await api.request(move(40,"pilot-notes",52),signal);
  assert.equal(result.order.length,53);
  assert.equal(result.order.at(-1),"pilot-notes");
  assert.equal(result.revision,41);
});

const badNumbers=[-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,"1",null,true];
test("both transports refuse malformed input and invalid transitions before any side effect",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const invalid=[null,[],{},Object.create(read),{...read,revision:0},{...read,[Symbol()]:1},
    {action:"run",revision:0},{...create(),url:"/other"},{...retry(),index:0},{...move(),agent:"local"},
    {...move(),action:["move"]},{...create(),draft:null},{...create(),draft:[]},create(0,{provider:"codex"}),
    create(0,{project:"atlas"}),create(0,{model:"Astra-preview"}),create(0,{model:["Astra"]}),
    create(0,{effort:["xhigh"]}),create(0,{fast:1}),create(0,{description:null}),create(0,{title:1}),
    create(0,{description:"𐐀".repeat(1201)}),create(0,{toJSON:()=>draft}),
    ...[""," "," a","a\u00a0","\ufeffa","a\nb","𐐀".repeat(121)].map(title=>create(0,{title})),
    ...["\0","\t","\r","\x0b","\x1f","\x7f","\udfff","\ud800"].flatMap(c=>[
      create(0,{title:"a"+c+"b"}),create(0,{description:c})]),
    ...["h-0","h-01","h-381","h-1\n","q-1",1,["h-1"]].map(id=>retry(0,id)),
    ...["q-0","q-01","q-13","h-1","new-41","retry-2","retry-381",null,["q-1"]].map(id=>move(0,id)),
    ...badNumbers.flatMap(n=>[move(0,"q-1",n),create(n)]),move(0,"q-1",53)];
  for(const key of Object.keys(draft)) {
    const input=create();
    delete input.draft[key];
    invalid.push(input);
  }
  for(const api of [sampleTasks(),signed()]) {
    for(const input of invalid) await assert.rejects(api.request(input,signal),failure(400));
    for(const input of [create(1),retry(0,"h-380"),move(0,"q-1",1),move(0,"new-40",1),
      move(0,"retry-376",1),move(0,"q-1",13),move(Number.MAX_SAFE_INTEGER)])
      await assert.rejects(api.request(input,signal),failure(409));
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("only the task grant enables requests and it must survive the response",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(initial));
  delete markers["huo-tasks"];
  assert.equal(createTaskWorkspace(),undefined);
  for(const grant of ["","bad header","bad\nheader","x".repeat(257)]) {
    markers["huo-tasks"]=grant;
    assert.equal(createTaskWorkspace(),undefined);
  }
  const api=signed();
  delete markers["huo-tasks"];
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(fetch.mock.callCount(),0);
  markers["huo-tasks"]=csrf;
  const pending=api.request(read,signal);
  markers["huo-tasks"]="changed";
  await assert.rejects(pending,failure(0));
  assert.equal(fetch.mock.callCount(),1);
});

test("signed operations post only checked fields and match the exact server acknowledgement",async t=>{
  const api=signed();
  const replies=[initial,created,retried,moved,moved];
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(replies.shift()));
  for(const input of [read,create(),retry(1),move(2,"retry-1",0),read]) {
    const expected=replies[0],copy=structuredClone(input);
    Object.setPrototypeOf(copy,{toJSON:()=>({url:"/other"})});
    if(copy.draft) Object.setPrototypeOf(copy.draft,{toJSON:()=>({agent:"local"})});
    const pending=api.request(copy,signal);
    if(copy.draft) copy.draft.title="Changed";
    const result=await pending;
    assert.deepEqual(result,expected);
    result.order.pop();
    if(result.created[0]) result.created[0].title="Changed";
    const [url,{body,...options}]=fetch.mock.calls.at(-1).arguments;
    assert.equal(url,"/pilot/api/tasks");
    assert.deepEqual(JSON.parse(body),input);
    assert.deepEqual(options,{method:"POST",mode:"same-origin",credentials:"same-origin",cache:"no-store",
      redirect:"error",referrerPolicy:"no-referrer",signal,headers:{...headers,Accept:"application/json","X-Baton-CSRF":csrf}});
  }
  assert.equal(fetch.mock.callCount(),5);
});

test("reject malformed snapshots, duplicate keys and impossible queue membership",async t=>{
  const api=signed();
  let response;
  t.mock.method(globalThis,"fetch",async()=>response);
  const invalid=[null,[],{...initial,agent:"local"},{...initial,order:{}},{...initial,retries:null},
    {...initial,created:undefined},{...initial,order:order.slice(1)},{...initial,order:[...order.slice(1),"q-1"]},
    {...created,revision:0},{...created,created:[{...draft,provider:"codex"}]},{...created,created:[null]},
    {...created,created:[{...draft,title:"\ud800"}]},{...created,order:[...order,"new-2"]},
    {...retried,retries:["h-2"],order:[...created.order,"retry-2"]},{...retried,retries:["h-6"]},
    {...retried,retries:["h-1","h-1"],order:[...retried.order,"retry-1"],revision:3},
    {revision:41,created:Array(41).fill(draft),retries:[],order:[...order,...Array.from({length:41},(_,i)=>"new-"+(i+1))]},
    ...badNumbers.map(revision=>({...initial,revision}))];
  for(const item of invalid) {
    response=json(item);
    await assert.rejects(api.request(read,signal),failure(502));
  }
  const raw=JSON.stringify(created);
  for(const body of [raw.replace('{"revision"','{"r\\u0065vision":9,"revision"'),
    raw.replace('"title":','"title":"other","title":'),raw.replace('"fast":','"fast":{"a":1},"fast":')]) {
    response=new Response(body,{headers});
    await assert.rejects(api.request(read,signal),failure(502));
  }
  response=json(initial);
  assert.deepEqual(await api.request(read,signal),initial);
});

test("reject partial, unrelated or replayed acknowledgements without advancing local state",async t=>{
  const api=signed();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  for(reply of [initial,{...created,revision:2},{...created,created:[{...draft,title:"Other"}]},
    {...created,order:["new-1",...order]}]) await assert.rejects(api.request(create(),signal),failure(502));
  reply=created;
  await api.request(create(),signal);
  for(reply of [created,{...retried,created:[{...draft,description:"Changed"}]},
    {...retried,retries:["h-6"],order:[...created.order,"retry-6"]}])
    await assert.rejects(api.request(retry(1),signal),failure(502));
  reply=retried;
  await api.request(retry(1),signal);
  reply={...moved,order:["retry-1",...created.order.toReversed()]};
  await assert.rejects(api.request(move(2,"retry-1",0),signal),failure(502));
  reply=moved;
  assert.deepEqual(await api.request(move(2,"retry-1",0),signal),moved);
});

test("duplicate submissions and delayed reads cannot overwrite a signed write",async t=>{
  const api=signed(),late=Promise.withResolvers(),ack=Promise.withResolvers();
  const replies=[late.promise,ack.promise,json({...created,created:[{...draft,title:"Changed"}]}),json(retried)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  const pending=api.request(read,signal),write=api.request(create(),signal);
  await assert.rejects(api.request(create(),signal),failure(409));
  ack.resolve(json(created));
  assert.deepEqual(await write,created);
  late.resolve(json(initial));
  await assert.rejects(pending,failure(409));
  await assert.rejects(api.request(create(),signal),failure(409));
  await assert.rejects(api.request(read,signal),failure(502));
  assert.deepEqual(await api.request(retry(1),signal),retried);
  await assert.rejects(api.request(retry(2),signal),failure(409));
  assert.equal(fetch.mock.callCount(),4);
});

test("cross-tab reads preserve both append logs and account for each required move",async t=>{
  const api=signed();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  const mixed={revision:4,created:[draft,draft],retries:["h-6","h-1"],
    order:[...order,"retry-6","new-1","new-2","retry-1"]};
  for(reply of [{...initial,revision:1},{...created,revision:2},{...initial,revision:1,order:order.toReversed()},
    {...mixed,order:[...order,"new-2","new-1","retry-6","retry-1"]},
    {...mixed,order:[...order,"retry-1","new-1","new-2","retry-6"]}])
    await assert.rejects(api.request(read,signal),failure(502));
  reply=mixed;
  assert.deepEqual(await api.request(read,signal),mixed);
  const updated={...mixed,revision:5,order:["new-2",...order,"retry-6","new-1","retry-1"]};
  for(reply of [{...updated,revision:4},{...updated,retries:["h-1","h-6"]},
    {...updated,created:[draft,{...draft,project:"Beacon"}]},{...retried,revision:8}])
    await assert.rejects(api.request(read,signal),failure(502));
  reply=updated;
  assert.deepEqual(await api.request(read,signal),updated);
  // A move may swap freshly appended rows from different logs.
  reply={...retried,revision:3};
  assert.deepEqual(await signed().request(read,signal),reply);
});

test("allow forty maximum drafts, bound streamed bytes and expose only error statuses",async t=>{
  let response;
  const api=signed();
  t.mock.method(globalThis,"fetch",async()=>{
    if(!response) throw new TypeError(csrf);
    return response;
  });
  await assert.rejects(api.request(create(),signal),failure(0));
  for(const status of [400,403,404,409,422,500]) {
    response=json({detail:csrf},status);
    await assert.rejects(api.request(create(),signal),failure(status));
    assert.equal(response.bodyUsed,false);
  }
  const oversized=new ReadableStream({start(controller) {
    controller.enqueue(new Uint8Array(256*1024).fill(32));
    controller.enqueue(new TextEncoder().encode(JSON.stringify(initial)));
    controller.close();
  }});
  for(response of [Object.defineProperty(json(initial),"redirected",{value:true}),
    Object.defineProperty(json(initial),"url",{value:location.origin+"/api/tasks"}),json(initial,201),
    json(initial,200,{"Content-Type":"text/plain"}),new Response(null,{headers}),new Response("{",{headers}),
    new Response(new Uint8Array([255]),{headers}),new Response(oversized,{headers})])
    await assert.rejects(api.request(read,signal),failure(502));
  const full={revision:40,retries:[],created:Array(40).fill({...draft,title:"𐐀".repeat(120),description:"𐐀".repeat(1200)}),
    order:[...order,...Array.from({length:40},(_,i)=>"new-"+(i+1))]};
  response=json(full);
  assert.deepEqual(await api.request(read,signal),full);
  await assert.rejects(api.request(retry(40),signal),failure(409));
});

test("abort before dispatch, publication, headers or body completion leaves no local change",async t=>{
  const api=signed(),offline=sampleTasks();
  const waiting=Promise.withResolvers(),reading=Promise.withResolvers();
  const stream=new ReadableStream({pull(){reading.resolve();}},{highWaterMark:0});
  const replies=[waiting.promise,new Response(stream,{headers}),json(created)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  for(const source of [api,offline]) await assert.rejects(source.request(create(),AbortSignal.abort()),{name:"AbortError"});
  const local=new AbortController(),first=new AbortController(),second=new AbortController();
  const change=offline.request(create(),local.signal);
  local.abort();
  await assert.rejects(change,{name:"AbortError"});
  assert.deepEqual(await offline.request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
  const late=api.request(create(),first.signal);
  first.abort();
  waiting.resolve(json(created));
  await assert.rejects(late,{name:"AbortError"});
  const pending=api.request(create(),second.signal);
  await reading.promise;
  second.abort();
  await assert.rejects(pending,{name:"AbortError"});
  assert.deepEqual(await api.request(create(),signal),created);
});

test("a changed release invalidates the signed session while the sample remains available",async t=>{
  const api=signed(),changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(initial,200,{"X-Huo-Build":"other"}));
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(changed.mock.callCount(),1);
  assert.equal(isStale(),true);
  assert.equal(createTaskWorkspace(),undefined);
  await assert.rejects(api.request(read,signal),failure(0));
  assert.deepEqual(await sampleTasks().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),1);
});
