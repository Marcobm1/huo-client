import assert from "node:assert/strict";
import {after,test} from "node:test";

const originalFetch=globalThis.fetch;
globalThis.fetch=()=>assert.fail("Unexpected request");
const digest="a".repeat(64),server="dev-helpers",csrf="test_csrf-42";
const markers={"huo-pilot":"huo-pilot-v1:"+digest,"huo-build":server,"huo-tasks":csrf};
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
const {createHelperWorkspace,sampleHelpers,HelperFailure,validNote}=await import("../src/helperWorkspace.ts");
const {isStale,updateEvent}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const headers={"X-Huo-Build":server,"X-Huo-Pilot":digest,"Content-Type":"application/json"};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
const failure=status=>error=>error instanceof HelperFailure && error.status===status && !error.message.includes(csrf);
function signed() {
  markers["huo-helpers"]=csrf;
  return createHelperWorkspace();
}

const read={action:"read",helper:"reviewer"};
const writer={action:"read",helper:"writer"};
const initial={helper:"reviewer",revision:0,alerts:false,skills:[],notes:[],suggestion:"pending",shift:"pending"};
const other={...initial,helper:"writer"};
const alerts={...read,action:"alerts",revision:0,enabled:true};
const skill=(revision,id,enabled=true)=>({...read,action:"skill",revision,id,enabled});
const text='Review: "one" \\ : <tag>';
const add=(revision=0,value=text)=>({...read,action:"note",revision,text:value});
const change=(revision,action="remove",id="reviewer-1")=>({...read,action,revision,id});
const decide=(revision,value,kind="suggestion")=>({...read,action:"decide",revision,kind,value});
const note={id:"reviewer-1",text,removed:false};
const added={...initial,revision:1,notes:[note]};
const removed={...added,revision:2,notes:[{...note,removed:true}]};
const astral="\u{10400}";

test("the sample isolates helpers, clients, input and returned notes without network access",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const api=sampleHelpers(),input=add();
  assert.deepEqual(await api.request(read,signal),initial);
  const pending=api.request(input,signal),duplicate=api.request(input,signal);
  input.text="Changed";
  input.helper="writer";
  const result=await pending;
  assert.deepEqual(result,added);
  await assert.rejects(duplicate,failure(409));
  result.notes[0].text="Changed";
  result.skills.push("focus");
  assert.deepEqual(await api.request(writer,signal),other);
  const written=await api.request({...add(),helper:"writer"},signal);
  assert.deepEqual(written,{...other,revision:1,notes:[{...note,id:"writer-1"}]});
  assert.deepEqual(await api.request(change(1),signal),removed);
  for(const request of [change(2),add(2),change(2,"restore","reviewer-2")])
    await assert.rejects(api.request(request,signal),failure(409));
  assert.deepEqual(await api.request(change(2,"restore"),signal),{...added,revision:3});
  await assert.rejects(api.request(change(3,"restore"),signal),failure(409));
  assert.deepEqual((await api.request(add(3,text.toLowerCase()),signal)).notes[1],
    {id:"reviewer-2",text:text.toLowerCase(),removed:false});
  assert.deepEqual(await api.request(writer,signal),written);
  assert.deepEqual(await sampleHelpers().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
});

test("skill order, alerts and both reversible decisions are independent for each helper",async()=>{
  const api=sampleHelpers();
  for(const [helper,a,b] of [["reviewer","focus","contrast"],["writer","links","headings"]]) {
    const send=request=>api.request({...request,helper},signal);
    assert.equal((await send(alerts)).alerts,true);
    await assert.rejects(send({...alerts,revision:1}),failure(409));
    assert.deepEqual((await send(skill(1,a))).skills,[a]);
    await assert.rejects(send(skill(2,a)),failure(409));
    assert.deepEqual((await send(skill(2,b))).skills,[a,b]);
    assert.deepEqual((await send(skill(3,a,false))).skills,[b]);
    assert.deepEqual((await send(skill(4,a))).skills,[b,a]);
    await send(decide(5,"kept"));
    await send(decide(6,"dismissed","shift"));
    for(const kind of ["suggestion","shift"]) for(const value of ["kept","dismissed"])
      await assert.rejects(send(decide(7,value,kind)),failure(409));
    assert.deepEqual(await send(decide(7,"pending")),{...initial,helper,revision:8,alerts:true,skills:[b,a],shift:"dismissed"});
    await send(decide(8,"pending","shift"));
    assert.deepEqual(await send({...alerts,revision:9,enabled:false}),{...initial,helper,revision:10,skills:[b,a]});
  }
});

const invalidText=[null,false,1,["a"],""," "," a","a\u00a0","\ufeffa","a\nb",astral.repeat(401),"a".repeat(401),
  ...["\0","\t","\r","\x0b","\x1f","\x7f","\udfff","\ud800"].map(c=>"a"+c+"b")];
test("notes count Unicode code points and keep removed rows in the twenty-note limit",async()=>{
  for(const value of invalidText) assert.equal(validNote(value),false);
  for(const value of ["x",text,astral.repeat(400),"a".repeat(400)]) assert.equal(validNote(value),true);
  const api=sampleHelpers();
  for(let i=0;i<20;i++) {
    const value=astral.repeat(399)+String.fromCharCode(65+i);
    const result=await api.request(add(i,value),signal);
    assert.deepEqual(result.notes[i],{id:"reviewer-"+(i+1),text:value,removed:false});
  }
  await api.request(change(20,"remove","reviewer-20"),signal);
  await assert.rejects(api.request(add(21),signal),failure(409));
  assert.equal((await api.request(change(21,"restore","reviewer-20"),signal)).notes.length,20);
});

const badNumbers=[-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,"1",null,true];
test("both clients reject malformed requests, foreign IDs and conflicts before dispatch",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const invalid=[null,[],{},Object.create(read),{...read,revision:0},{...read,[Symbol()]:1},
    {action:"read"},{...read,helper:["reviewer"]},{...read,helper:"__proto__"},{...read,helper:"reviewer "},
    {...alerts,enabled:1},{...alerts,action:"run"},{...alerts,text:"a"},{...skill(0,"focus"),enabled:null},
    skill(0,"links"),skill(0,"headings"),skill(0,["focus"]),skill(0,"other"),{...skill(0,"focus"),helper:"writer"},
    {...add(),scope:"global"},{...add(),toJSON:()=>read},{...change(0),action:["remove"]},
    ...["writer-1","reviewer-0","reviewer-01","reviewer-21","reviewer-1\n",1,["reviewer-1"]].map(id=>change(0,"restore",id)),
    decide(0,"accepted"),decide(0,["kept"]),decide(0,"kept","other"),{...decide(0,"kept"),text:"a"},
    ...invalidText.map(value=>add(0,value)),...badNumbers.map(revision=>add(revision))];
  for(const api of [sampleHelpers(),signed()]) {
    for(const input of invalid) await assert.rejects(api.request(input,signal),failure(400));
    for(const input of [add(1),add(Number.MAX_SAFE_INTEGER),{...alerts,enabled:false},skill(0,"focus",false),
      change(0),change(0,"restore","reviewer-20"),decide(0,"pending")])
      await assert.rejects(api.request(input,signal),failure(409));
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("the helper grant is required before dispatch and must survive the response",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(initial));
  delete markers["huo-helpers"];
  assert.equal(createHelperWorkspace(),undefined);
  for(const value of ["","bad header","bad\nheader","x".repeat(257)]) {
    markers["huo-helpers"]=value;
    assert.equal(createHelperWorkspace(),undefined);
  }
  const api=signed();
  delete markers["huo-helpers"];
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(fetch.mock.callCount(),0);
  markers["huo-helpers"]=csrf;
  const pending=api.request(read,signal);
  markers["huo-helpers"]="changed";
  await assert.rejects(pending,failure(0));
  assert.equal(fetch.mock.callCount(),1);
});

test("signed requests send just the validated fields and require precise acknowledgements",async t=>{
  const api=signed(),sample=sampleHelpers();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  for(const input of [read,add(),change(1),change(2,"restore"),skill(3,"focus"),decide(4,"kept","shift"),
    {...alerts,helper:"writer"},writer,read]) {
    reply=await sample.request(input,signal);
    const copy=Object.setPrototypeOf({...input},{toJSON:()=>({url:"/other"})});
    const pending=api.request(copy,signal);
    copy.helper="changed";
    const result=await pending;
    assert.deepEqual(result,reply);
    result.notes.pop();
    result.skills.pop();
    const [url,{body,...options}]=fetch.mock.calls.at(-1).arguments;
    assert.equal(url,"/pilot/api/helpers");
    assert.deepEqual(JSON.parse(body),input);
    assert.deepEqual(options,{method:"POST",mode:"same-origin",credentials:"same-origin",cache:"no-store",
      redirect:"error",referrerPolicy:"no-referrer",signal,headers:{...headers,Accept:"application/json","X-Baton-CSRF":csrf}});
  }
});

test("malformed snapshots, duplicate keys and unrelated acknowledgements never advance state",async t=>{
  const api=signed();
  let response;
  t.mock.method(globalThis,"fetch",async()=>response);
  const invalid=[null,[],other,{...initial,helper:undefined},{...initial,extra:0},{...initial,alerts:0},
    {...initial,skills:{}},{...initial,skills:["links"],revision:1},{...initial,skills:["focus","focus"],revision:2},
    {...initial,notes:null},{...initial,suggestion:"keep"},{...initial,shift:["pending"]},
    ...badNumbers.map(revision=>({...initial,revision})),
    ...[null,{...note,removed:1},{...note,extra:"x"},{...note,id:"writer-1"},{...note,id:"reviewer-2"},
      ...invalidText.map(text=>({...note,text}))].map(item=>({...added,notes:[item]})),
    {...removed,revision:3,notes:[...removed.notes,{...note,id:"reviewer-2"}]},
    {...added,revision:21,notes:Array.from({length:21},(_,i)=>({...note,id:"reviewer-"+(i+1),text:String(i)}))}];
  for(const item of invalid) {
    response=json(item);
    await assert.rejects(api.request(read,signal),failure(502));
  }
  const raw=JSON.stringify(added);
  for(const body of [raw.replace('"revision":','"r\\u0065vision":9,"revision":'),
    raw.replace('"text":','"text":"other","text":')]) {
    response=new Response(body,{headers});
    await assert.rejects(api.request(read,signal),failure(502));
  }
  for(const item of [initial,{...added,revision:3},{...added,notes:[{...note,text:"Other"}]},{...added,alerts:true}]) {
    response=json(item);
    await assert.rejects(api.request(add(),signal),failure(502));
  }
  response=json({...added,notes:[{text,removed:false,id:note.id}]});
  assert.deepEqual(await api.request(add(),signal),added);
});

test("parallel helpers can write while duplicate writes and late reads fail only in their scope",async t=>{
  const api=signed(),late=Promise.withResolvers(),ack=Promise.withResolvers();
  const replies=[late.promise,ack.promise,json({...other,revision:1,alerts:true}),json(removed)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  const pending=api.request(read,signal),write=api.request(add(),signal);
  await assert.rejects(api.request(alerts,signal),failure(409));
  assert.equal((await api.request({...alerts,helper:"writer"},signal)).alerts,true);
  ack.resolve(json(added));
  assert.deepEqual(await write,added);
  late.resolve(json(initial));
  await assert.rejects(pending,failure(409));
  await assert.rejects(api.request(add(),signal),failure(409));
  assert.deepEqual(await api.request(change(1),signal),removed);
  assert.equal(fetch.mock.callCount(),4);
});

test("cross-tab snapshots preserve note history and account for each toggle, append and decision",async t=>{
  const api=signed();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  const before={...added,revision:4,skills:["focus","contrast"],suggestion:"kept"};
  const after={...removed,revision:9,skills:["contrast","focus"],suggestion:"dismissed"};
  for(reply of [{...initial,revision:1},{...added,revision:0},{...removed,revision:1}])
    await assert.rejects(api.request(read,signal),failure(502));
  reply=before;
  assert.deepEqual(await api.request(read,signal),before);
  for(reply of [{...before,alerts:true},{...before,notes:[],revision:8},{...before,notes:[{...note,text:"New"}]},
    {...after,revision:7},{...after,revision:10}]) await assert.rejects(api.request(read,signal),failure(502));
  reply={...after,revision:11};
  assert.deepEqual(await api.request(read,signal),reply);
});

test("bound streamed bytes, accept maximum notes and report failures without leaking content or retrying",async t=>{
  const api=signed();
  let response;
  const fetch=t.mock.method(globalThis,"fetch",async()=>{
    if(!response) throw new TypeError(csrf);
    return response;
  });
  await assert.rejects(api.request(add(),signal),failure(0));
  for(const status of [400,403,404,409,422,500]) {
    response=json({detail:csrf},status);
    await assert.rejects(api.request(add(),signal),failure(status));
    assert.equal(response.bodyUsed,false);
  }
  assert.equal(fetch.mock.callCount(),7);
  const oversized=new ReadableStream({start(controller) {
    controller.enqueue(new Uint8Array(64*1024).fill(32));
    controller.enqueue(new TextEncoder().encode(JSON.stringify(initial)));
    controller.close();
  }});
  for(response of [Object.defineProperty(json(initial),"redirected",{value:true}),
    Object.defineProperty(json(initial),"url",{value:location.origin+"/api/helpers"}),json(initial,201),
    json(initial,200,{"Content-Type":"text/plain"}),new Response(null,{headers}),new Response("{",{headers}),
    new Response(new Uint8Array([255]),{headers}),new Response(oversized,{headers})])
    await assert.rejects(api.request(read,signal),failure(502));
  const full={...initial,revision:20,notes:Array.from({length:20},(_,i)=>({
    id:"reviewer-"+(i+1),text:astral.repeat(399)+String.fromCodePoint(0x10400+i),removed:false,
  }))};
  response=json(full);
  assert.deepEqual(await api.request(read,signal),full);
  await assert.rejects(api.request(add(20),signal),failure(409));
});

test("aborting before dispatch, publication, headers or body completion leaves no local change",async t=>{
  const api=signed(),offline=sampleHelpers();
  const waiting=Promise.withResolvers(),reading=Promise.withResolvers();
  const stream=new ReadableStream({pull(){reading.resolve();}},{highWaterMark:0});
  const replies=[waiting.promise,new Response(stream,{headers}),json(added)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  for(const source of [api,offline]) await assert.rejects(source.request(add(),AbortSignal.abort()),{name:"AbortError"});
  const local=new AbortController(),first=new AbortController(),second=new AbortController();
  const pending=offline.request(add(),local.signal);
  local.abort();
  await assert.rejects(pending,{name:"AbortError"});
  assert.deepEqual(await offline.request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
  const late=api.request(add(),first.signal);
  first.abort();
  waiting.resolve(json(added));
  await assert.rejects(late,{name:"AbortError"});
  const body=api.request(add(),second.signal);
  await reading.promise;
  second.abort();
  await assert.rejects(body,{name:"AbortError"});
  assert.deepEqual(await api.request(add(),signal),added);
});

test("a changed release invalidates the signed session while the sample stays available",async t=>{
  const api=signed(),changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(initial,200,{"X-Huo-Build":"other"}));
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(changed.mock.callCount(),1);
  assert.equal(isStale(),true);
  assert.equal(createHelperWorkspace(),undefined);
  await assert.rejects(api.request(writer,signal),failure(0));
  assert.deepEqual(await sampleHelpers().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),1);
});
