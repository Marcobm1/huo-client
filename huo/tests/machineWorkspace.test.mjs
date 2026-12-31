import assert from "node:assert/strict";
import {after,test} from "node:test";

const originalFetch=globalThis.fetch;
globalThis.fetch=()=>assert.fail("Unexpected request");
const digest="a".repeat(64),server="dev-machines",csrf="test_csrf-42",marker="huo-machines";
const markers={"huo-pilot":"huo-pilot-v1:"+digest,"huo-build":server,"huo-usage":csrf};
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
const {MachineFailure,pilotMachines,sampleMachines}=await import("../src/machineWorkspace.ts");
const {isStale,updateEvent}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const headers={"X-Huo-Build":server,"X-Huo-Pilot":digest,"Content-Type":"application/json"};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
const ticket="0123456789abcdef".repeat(2);
const failure=status=>error=>error instanceof MachineFailure && error.status===status &&
  !error.message.includes(csrf) && !error.message.includes(ticket);
function signed() {
  markers[marker]=csrf;
  return pilotMachines();
}
const initial={revision:0,worker:true,tool:true,mcp:false,cache:true,ticket:null};
const stopped={...initial,revision:1,worker:false};
const read={action:"read"};
const prepare=(operation="stop",revision=0)=>({action:"prepare",revision,operation});
const confirm=(token=ticket,operation="stop",revision=0)=>({action:"confirm",revision,operation,ticket:token});
const cancel={...confirm(),action:"cancel"};

test("sample applies all six operations once and never exposes a pending ticket on read",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const api=sampleMachines(),send=input=>api.request(input,signal);
  let state={...initial};
  for(const [operation,field] of [["stop","worker"],["clean","cache"],["enableMcp","mcp"],
    ["disableTool","tool"],["disableMcp","mcp"],["enableTool","tool"]]) {
    const {revision}=state;
    const input=prepare(operation,revision),pending=send(input);
    input.operation="bad";
    const result=await pending;
    assert.match(result.ticket,/^[a-f0-9]{32}$/);
    assert.deepEqual(result,{...state,ticket:result.ticket});
    result.worker=!result.worker;
    assert.deepEqual(await send(read),state);
    const apply=confirm(result.ticket,operation,revision);
    const first=send(apply),again=send(apply);
    state={...state,[field]:!state[field],revision:revision+1};
    assert.deepEqual(await first,state);
    await assert.rejects(again,failure(409));
    await assert.rejects(send({...apply,revision:state.revision}),failure(409));
    await assert.rejects(send(prepare(operation,state.revision)),failure(409));
    await assert.rejects(send(prepare("clean",revision)),failure(409));
    assert.deepEqual(await send(read),state);
  }
  assert.deepEqual(await sampleMachines().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
});

test("tickets are session-bound, replaced on prepare and consumed by cancel",async()=>{
  const api=sampleMachines(),send=input=>api.request(input,signal);
  const old=await send(prepare()),fresh=await send(prepare());
  assert.notEqual(fresh.ticket,old.ticket);
  await assert.rejects(send(confirm(old.ticket)),failure(409));
  await assert.rejects(send(confirm(fresh.ticket,"clean")),failure(409));
  await assert.rejects(send(confirm(fresh.ticket,"stop",1)),failure(409));
  await assert.rejects(sampleMachines().request(confirm(fresh.ticket),signal),failure(409));
  const drop={...cancel,ticket:fresh.ticket};
  assert.deepEqual(await send(drop),initial);
  await assert.rejects(send(drop),failure(409));
  await assert.rejects(send(confirm(fresh.ticket)),failure(409));
  assert.deepEqual(await send(read),initial);
});

test("a monotonic clock expires both confirm and cancel at exactly 60 seconds",async()=>{
  let now=1234;
  const api=sampleMachines(()=>now),send=input=>api.request(input,signal);
  const first=await send(prepare());
  now+=59999;
  assert.deepEqual(await send(read),initial);
  now++;
  await assert.rejects(send(confirm(first.ticket)),failure(409));
  await assert.rejects(send({...cancel,ticket:first.ticket}),failure(409));
  assert.deepEqual(await send(read),initial);
  const fresh=await send(prepare());
  now+=59999;
  assert.deepEqual(await send(confirm(fresh.ticket)),stopped);
});

test("both sources reject unknown fields, actions, operations and invalid values before dispatch",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const invalid=[null,[],{},Object.create(read),{...read,revision:0},{...prepare(),[Symbol()]:true},
    {...read,toJSON:()=>prepare()},{action:["read"]},{...confirm(),action:"apply"},
    ...[prepare(),confirm(),cancel].flatMap(input=>[
      {...input,extra:1},...Object.keys(input).map(key=>{
        const copy={...input};
        delete copy[key];
        return copy;
      }),
    ]),
    ...[-1,null,"0",true,1.1,Number.MAX_SAFE_INTEGER+1].map(n=>prepare("stop",n)),
    ...["restart","Stop","__proto__","constructor","stop\n",["stop"],null].map(id=>prepare(id))];
  for(const api of [sampleMachines(),signed()]) {
    for(const input of invalid) await assert.rejects(api.request(input,signal),failure(400));
    for(const input of [prepare("stop",1),prepare("enableTool"),prepare("disableMcp"),
      ...[null,true,1,"",ticket.toUpperCase(),ticket+"a",[ticket]].map(value=>confirm(value))])
      await assert.rejects(api.request(input,signal),failure(409));
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("signed POST matches the sample, sends only copied primitives and keeps reads ticket-free",async t=>{
  const api=signed(),sample=sampleMachines();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  async function send(input) {
    reply=await sample.request(input,signal);
    const copy=Object.setPrototypeOf({...input},{toJSON:()=>read});
    const waiting=api.request(copy,signal);
    copy.action="bad";
    const result=await waiting;
    assert.deepEqual(result,reply);
    result.worker=!result.worker;
    const [url,{body,...options}]=fetch.mock.calls.at(-1).arguments;
    assert.equal(url,"/pilot/api/machines");
    assert.deepEqual(JSON.parse(body),input);
    assert.deepEqual(options,{method:"POST",mode:"same-origin",credentials:"same-origin",cache:"no-store",
      redirect:"error",referrerPolicy:"no-referrer",signal,headers:{...headers,Accept:"application/json","X-Baton-CSRF":csrf}});
    return result;
  }
  await send(read);
  const first=await send(prepare());
  await send(read);
  await send({...cancel,ticket:first.ticket});
  const fresh=await send(prepare());
  await send(confirm(fresh.ticket));
  await send(read);
});

test("malformed snapshots and inconsistent acknowledgements never publish",async t=>{
  const api=signed();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>reply);
  for(const data of [null,[],{...initial,extra:1},{...initial,ticket},{...initial,ticket:undefined},
    ...[-1,0.5,"0",null,Number.MAX_SAFE_INTEGER+1].map(revision=>({...initial,revision})),
    ...["worker","tool","mcp","cache"].map(key=>({...initial,[key]:1})),
    {...initial,revision:1},{...stopped,cache:false},{...stopped,revision:0}]) {
    reply=json(data);
    await assert.rejects(api.request(read,signal),failure(502));
  }
  reply=new Response('{"revis\\u0069on":1,'+JSON.stringify(initial).slice(1),{headers});
  await assert.rejects(api.request(read,signal),failure(502));
  for(const data of [initial,{...initial,ticket:"bad"},{...stopped,ticket},{...initial,ticket,cache:false}]) {
    reply=json(data);
    await assert.rejects(api.request(prepare(),signal),failure(502));
  }
  reply=json({...initial,ticket});
  await api.request(prepare(),signal);
  for(const [input,data] of [[cancel,stopped],[cancel,{...initial,ticket}],[confirm(),initial],
    [confirm(),{...initial,cache:false,revision:1}],[confirm(),{...stopped,ticket}]]) {
    reply=json(data);
    await assert.rejects(api.request(input,signal),failure(502));
  }
  const changed={...stopped,revision:4,cache:false};
  reply=json(changed);
  assert.deepEqual(await api.request(read,signal),changed);
  for(const key of ["worker","cache"]) {
    reply=json({...changed,revision:5,[key]:true});
    await assert.rejects(api.request(read,signal),failure(502));
  }
});

test("in-flight writes exclude other writes and late reads cannot roll back confirmations",async t=>{
  const api=signed(),late=Promise.withResolvers(),ack=Promise.withResolvers();
  const replies=[json({...initial,ticket}),late.promise,ack.promise];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  await api.request(prepare(),signal);
  const earlier=api.request(read,signal),write=api.request(confirm(),signal);
  await assert.rejects(api.request(cancel,signal),failure(409));
  ack.resolve(json(stopped));
  assert.deepEqual(await write,stopped);
  late.resolve(json(initial));
  await assert.rejects(earlier,failure(409));
  await assert.rejects(api.request(confirm(),signal),failure(409));
  assert.equal(fetch.mock.callCount(),3);
});

test("the machine grant must remain valid through headers and streaming",async t=>{
  const waiting=Promise.withResolvers(),ready=Promise.withResolvers();
  let controller;
  const stream=new ReadableStream({pull(value){controller=value;ready.resolve();}},{highWaterMark:0});
  const replies=[waiting.promise,new Response(stream,{headers})];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  delete markers[marker];
  assert.equal(pilotMachines(),undefined);
  for(const value of ["","bad header","bad\nheader","x".repeat(257)]) {
    markers[marker]=value;
    assert.equal(pilotMachines(),undefined);
  }
  const api=signed();
  delete markers[marker];
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(fetch.mock.callCount(),0);
  markers[marker]=csrf;
  const earlier=api.request(read,signal);
  markers[marker]="other";
  waiting.resolve(json(initial));
  await assert.rejects(earlier,failure(0));
  markers[marker]=csrf;
  const body=api.request(prepare(),signal);
  await ready.promise;
  delete markers[marker];
  controller.enqueue(new TextEncoder().encode(JSON.stringify({...initial,ticket})));
  controller.close();
  await assert.rejects(body,failure(0));
});

test("abort stops publication and releases the write lock",async t=>{
  const api=signed(),sample=sampleMachines(),ready=Promise.withResolvers();
  const stream=new ReadableStream({pull(){ready.resolve();}},{highWaterMark:0});
  const replies=[new Response(stream,{headers}),json({...initial,ticket})];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  for(const source of [api,sample]) await assert.rejects(source.request(prepare(),AbortSignal.abort()),{name:"AbortError"});
  const local=new AbortController(),remote=new AbortController();
  const first=await sample.request(prepare(),signal);
  const pending=sample.request(confirm(first.ticket),local.signal);
  local.abort();
  await assert.rejects(pending,{name:"AbortError"});
  assert.deepEqual(await sample.request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
  const waiting=api.request(prepare(),remote.signal);
  await ready.promise;
  remote.abort();
  await assert.rejects(waiting,{name:"AbortError"});
  assert.deepEqual(await api.request(prepare(),signal),{...initial,ticket});
});

test("transport errors are bounded and sanitized without retries",async t=>{
  const api=signed();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>{
    if(!reply) throw new TypeError(csrf+ticket);
    return reply;
  });
  await assert.rejects(api.request(prepare(),signal),failure(0));
  for(const status of [400,403,409,500]) {
    reply=json({detail:csrf+ticket},status);
    await assert.rejects(api.request(prepare(),signal),failure(status));
    assert.equal(reply.bodyUsed,false);
  }
  assert.equal(fetch.mock.callCount(),5);
  for(reply of [Object.defineProperty(json(initial),"redirected",{value:true}),
    Object.defineProperty(json(initial),"url",{value:location.origin+"/api/other"}),json(initial,201),
    json(initial,200,{"Content-Type":"text/plain"}),new Response(null,{headers}),new Response("{",{headers}),
    new Response(new Uint8Array([255]),{headers}),new Response(" ".repeat(1024)+JSON.stringify(initial),{headers})])
    await assert.rejects(api.request(read,signal),failure(502));
});

test("an expired session disables signed requests and leaves the sample available",async t=>{
  const api=signed(),changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json({detail:csrf},401));
  await assert.rejects(api.request(read,signal),failure(401));
  assert.equal(isStale(),true);
  assert.equal(changed.mock.callCount(),1);
  assert.equal(pilotMachines(),undefined);
  await assert.rejects(api.request(read,signal),failure(0));
  assert.deepEqual(await sampleMachines().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),1);
});
