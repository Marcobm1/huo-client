import assert from "node:assert/strict";
import {after,test} from "node:test";

const originalFetch=globalThis.fetch;
globalThis.fetch=()=>assert.fail("Unexpected request");
const digest="a".repeat(64),server="dev-projects",csrf="test_csrf-42";
const markers={"huo-pilot":"huo-pilot-v1:"+digest,"huo-build":server,"huo-browser":csrf};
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
const {signedProjects,sampleProjects,ProjectFailure}=await import("../src/projectWorkspace.ts");
const {isStale,updateEvent}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const headers={"X-Huo-Build":server,"X-Huo-Pilot":digest,"Content-Type":"application/json"};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
const failure=status=>error=>error instanceof ProjectFailure && error.status===status && !error.message.includes(csrf);
function signed() {
  markers["huo-projects"]=csrf;
  return signedProjects();
}
const read={repo:"atlas",action:"read"};
const empty={agent:"",model:"",effort:"",place:""};
const initial={repo:"atlas",revision:0,defaults:empty,keys:[]};
const defaults={agent:"codex",model:"Astra",effort:"high",place:"copy"};
const save={repo:"atlas",action:"defaults",defaults,revision:0};
const create={repo:"atlas",action:"create",revision:0,name:"DEMO_MAP"};
const key={name:"DEMO_MAP",version:1};
const created={...initial,revision:1,keys:[key]};

test("the sample isolates projects, instances, inputs and returned snapshots without network access",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const api=sampleProjects();
  assert.deepEqual(await api.request(read,signal),initial);
  const input=structuredClone(save);
  const pending=api.request(input,signal);
  input.defaults.model="Opus";
  input.repo="beacon";
  const saved=await pending;
  assert.deepEqual(saved,{...initial,revision:1,defaults});
  saved.defaults.place="";
  const added=await api.request({...create,revision:1},signal);
  assert.deepEqual(added,{...created,revision:2,defaults});
  added.keys[0].version=99;
  added.keys.push({name:"DEMO_BUILD",version:1});
  assert.deepEqual(await api.request(read,signal),{...created,revision:2,defaults});
  assert.deepEqual(await api.request({...read,repo:"beacon"},signal),{...initial,repo:"beacon"});
  assert.deepEqual(await sampleProjects().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
});

test("only successful mutations advance revision, and recreating a removed name starts at one",async()=>{
  const api=sampleProjects();
  const send=change=>api.request({...create,...change},signal);
  for(const action of ["rotate","remove"]) await assert.rejects(send({action}),failure(404));
  const first=send({}),second=send({name:"DEMO_REPORTS"});
  assert.deepEqual(await first,created);
  await assert.rejects(second,failure(409));
  await assert.rejects(api.request(save,signal),failure(409));
  await assert.rejects(send({revision:2,action:"rotate"}),failure(409));
  await assert.rejects(send({revision:1}),failure(409));
  assert.deepEqual(await send({revision:1,action:"rotate"}),{...created,revision:2,keys:[{...key,version:2}]});
  assert.deepEqual(await send({revision:2,action:"remove"}),{...initial,revision:3});
  assert.deepEqual(await send({revision:3}),{...created,revision:4});
});

test("each allowed pair supports all pilot efforts and places, including a reset",async()=>{
  const api=sampleProjects();
  let revision=0;
  for(const [agent,model] of [["codex","Astra"],["claude-code","Opus"],["gemini","Neon"],["",""]]) {
    for(const effort of agent ? ["","low","medium","high"] : [""]) {
      for(const place of ["folder","copy",""]) {
        const defaults={agent,model,effort,place};
        const result=await api.request({...save,revision,defaults},signal);
        assert.deepEqual(result,{...initial,defaults,revision:++revision});
      }
    }
  }
});

const badDefaults=[null,[],{},Object.create(defaults),{...defaults,extra:"x"},{...defaults,model:"Opus"},
  {...defaults,agent:"gemini"},{...defaults,effort:"xhigh"},{...defaults,place:"local"},
  {...empty,effort:"low"},{...empty,model:"Neon"},{...empty,agent:"codex"}];
for(const field of Object.keys(defaults)) {
  const partial={...defaults};
  delete partial[field];
  badDefaults.push(partial,{...defaults,[field]:null},{...defaults,[field]:[defaults[field]]});
}
const badNumbers=[-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,"1",null,true];
test("both adapters reject malformed or extra fields before posting or changing the sample",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const invalid=[null,[],{},Object.create(read),{...read,repo:"folder"},{...read,repo:["atlas"]},
    {...read,action:"list"},{...read,revision:0},{...read,[Symbol()]:1},{...read,toJSON:()=>create},
    {...create,value:"x"},{...create,name:"demo_map"},{...create,name:["DEMO_MAP"]},{...create,action:"get"},
    {...create,revision:undefined},{...save,name:key.name},Object.defineProperty({...create},"hidden",{value:true}),
    ...badDefaults.map(defaults=>({...save,defaults})),...badNumbers.map(revision=>({...create,revision}))];
  for(const api of [sampleProjects(),signed()]) {
    for(const input of invalid) await assert.rejects(api.request(input,signal),failure(400));
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("a separate project grant is mandatory and must still match when the response arrives",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(initial));
  delete markers["huo-projects"];
  assert.equal(signedProjects(),undefined);
  for(const grant of ["","bad header","bad\nheader","x".repeat(257)]) {
    markers["huo-projects"]=grant;
    assert.equal(signedProjects(),undefined);
  }
  const api=signed();
  delete markers["huo-projects"];
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(fetch.mock.callCount(),0);
  markers["huo-projects"]=csrf;
  const pending=api.request(read,signal);
  markers["huo-projects"]="other";
  await assert.rejects(pending,failure(0));
  assert.equal(fetch.mock.callCount(),1);
});

test("every signed operation sends one pinned POST with a fresh copy of the exact request",async t=>{
  const api=signed(),sample=sampleProjects();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  const requests=[read,save,{...create,revision:1},{...create,revision:2,name:"DEMO_REPORTS"},
    {...create,action:"rotate",revision:3},{...create,action:"remove",revision:4},
    {...create,repo:"beacon",name:"DEMO_BUILD"}];
  for(const input of requests) {
    reply=await sample.request(input,signal);
    const copy=structuredClone(input);
    Object.setPrototypeOf(copy,{toJSON:()=>({value:"x"})});
    if(copy.defaults) Object.setPrototypeOf(copy.defaults,{toJSON:()=>empty});
    const pending=api.request(copy,signal);
    copy.repo="other";
    if(copy.defaults) copy.defaults.model="";
    assert.deepEqual(await pending,reply);
    const [url,{body,...options}]=fetch.mock.calls.at(-1).arguments;
    assert.equal(url,"/pilot/api/projects");
    assert.deepEqual(JSON.parse(body),input);
    assert.deepEqual(options,{method:"POST",mode:"same-origin",credentials:"same-origin",cache:"no-store",
      redirect:"error",referrerPolicy:"no-referrer",signal,headers:{...headers,Accept:"application/json","X-Baton-CSRF":csrf}});
  }
  assert.equal(fetch.mock.callCount(),requests.length);
});

test("responses must have exact fields, a matching repo, unique names and valid counters",async t=>{
  const api=signed();
  let response;
  t.mock.method(globalThis,"fetch",async()=>response);
  for(const change of [{repo:"beacon"},{keys:undefined},{keys:{}},{extra:"x"},{revision:0},
    {revision:0,keys:[],defaults},{revision:2,keys:[key,key]},{keys:[null]},{keys:[{...key,value:"x"}]},
    {keys:[{name:"OTHER",version:1}]},{keys:[{name:key.name}]},
    ...badDefaults.map(defaults=>({defaults})),...badNumbers.map(revision=>({revision})),
    ...[0,2,...badNumbers].map(version=>({keys:[{...key,version}]}))]) {
    response=json({...created,...change});
    await assert.rejects(api.request(read,signal),failure(502));
  }
  const raw=JSON.stringify(created);
  for(const body of [raw.replace('{"repo"','{"r\\u0065po":"beacon","repo"'),
    raw.replace('"agent":','"agent":"codex","agent":'),raw.replace('"name":','"name":"OTHER","name":')]) {
    response=new Response(body,{headers});
    await assert.rejects(api.request(read,signal),failure(502));
  }
});

test("mutation results must acknowledge the change and advance exactly one revision",async t=>{
  const api=signed();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  for(const [input,result] of [[create,initial],[create,{...created,revision:2}],[save,{...initial,revision:1}],
    [create,{...initial,revision:1}],[{...create,action:"remove",revision:1},{...created,revision:2}],
    [{...create,action:"rotate",revision:1},{...created,revision:2}]]) {
    reply=result;
    await assert.rejects(api.request(input,signal),failure(502));
  }
});

test("a known revision pins the next key version and preserves unrelated fields",async t=>{
  const api=signed();
  const current={...initial,revision:6,keys:[{...key,version:2}]};
  const rotate={...create,action:"rotate",revision:6};
  const rotated={...current,revision:7,keys:[{...key,version:3}]};
  let reply=current;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  const result=await api.request(read,signal);
  result.keys[0].version=8;
  for(reply of [{...rotated,keys:current.keys},{...rotated,keys:[{...key,version:4}]},
    {...rotated,defaults},{...rotated,keys:[...rotated.keys,{name:"DEMO_BUILD",version:1}]}])
    await assert.rejects(api.request(rotate,signal),failure(502));
  reply=rotated;
  assert.deepEqual(await api.request(rotate,signal),rotated);
});

test("a late read cannot roll back an acknowledged mutation or authorize an old write",async t=>{
  const api=signed(),late=Promise.withResolvers();
  const replies=[late.promise,json(created),json({...initial,repo:"beacon"})];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  const pending=api.request(read,signal);
  assert.deepEqual(await api.request(create,signal),created);
  late.resolve(json(initial));
  await assert.rejects(pending,failure(409));
  await assert.rejects(api.request(save,signal),failure(409));
  assert.deepEqual(await api.request({...read,repo:"beacon"},signal),{...initial,repo:"beacon"});
  assert.equal(fetch.mock.callCount(),3);
});

test("reject malformed or oversized streams and expose only a status for network and HTTP errors",async t=>{
  const api=signed();
  let response;
  const fetch=t.mock.method(globalThis,"fetch",async()=>{
    if(!response) throw new TypeError(csrf);
    return response;
  });
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(fetch.mock.callCount(),1);
  for(const status of [400,403,404,409,422,500]) {
    response=json({detail:csrf},status);
    await assert.rejects(api.request(create,signal),failure(status));
    assert.equal(response.bodyUsed,false);
  }
  const oversized=new ReadableStream({start(controller) {
    controller.enqueue(new Uint8Array(4096).fill(32));
    controller.enqueue(new TextEncoder().encode(JSON.stringify(initial)));
    controller.close();
  }});
  for(response of [Object.defineProperty(json(initial),"redirected",{value:true}),
    Object.defineProperty(json(initial),"url",{value:location.origin+"/api/projects"}),json(initial,201),
    json(initial,200,{"Content-Type":"text/plain"}),new Response(null,{headers}),new Response("{",{headers}),
    new Response(new Uint8Array([255]),{headers}),new Response(oversized,{headers})])
    await assert.rejects(api.request(read,signal),failure(502));
});

test("abort before dispatch, before local publication, awaiting headers and while streaming",async t=>{
  const api=signed(),sample=sampleProjects();
  const waiting=Promise.withResolvers(),reading=Promise.withResolvers();
  const stream=new ReadableStream({pull(){reading.resolve();}},{highWaterMark:0});
  const replies=[waiting.promise,new Response(stream,{headers})];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  for(const source of [api,sample]) await assert.rejects(source.request(create,AbortSignal.abort()),{name:"AbortError"});
  const local=new AbortController(),first=new AbortController(),second=new AbortController();
  const change=sample.request(create,local.signal);
  local.abort();
  await assert.rejects(change,{name:"AbortError"});
  assert.deepEqual(await sample.request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
  const late=api.request(read,first.signal);
  first.abort();
  waiting.resolve(json(initial));
  await assert.rejects(late,{name:"AbortError"});
  const pending=api.request(read,second.signal);
  await reading.promise;
  second.abort();
  await assert.rejects(pending,{name:"AbortError"});
});

test("a changed release invalidates the signed session while the sample remains available",async t=>{
  const api=signed(),changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(initial,200,{"X-Huo-Pilot":"b".repeat(64)}));
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(changed.mock.callCount(),1);
  assert.equal(isStale(),true);
  assert.equal(signedProjects(),undefined);
  await assert.rejects(api.request(read,signal),failure(0));
  assert.deepEqual(await sampleProjects().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),1);
});
