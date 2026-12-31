import assert from "node:assert/strict";
import {after,test} from "node:test";

const originalFetch=globalThis.fetch;
globalThis.fetch=()=>assert.fail("Unexpected request");
const digest="a".repeat(64),server="dev-access",csrf="test_csrf-42",marker="huo-access";
const markers={"huo-pilot":"huo-pilot-v1:"+digest,"huo-build":server,"huo-learning":csrf};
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
const {AccessFailure,createAccess,sampleAccess}=await import("../src/accessWorkspace.ts");
const {RevisionBook}=await import("../src/revisionBook.ts");
const {isStale,updateEvent}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const headers={"X-Huo-Build":server,"X-Huo-Pilot":digest,"Content-Type":"application/json"};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
const failure=status=>error=>error instanceof AccessFailure && error.status===status && !error.message.includes(csrf);
function signed() {
  markers[marker]=csrf;
  return createAccess();
}
const device=(n,mode="full")=>({id:"d"+n,mode});
const devices=[device(1),device(2,"read"),device(3)];
const initial={revision:0,serial:3,devices,pending:null};
const pending={...initial,revision:1,serial:4,pending:device(4,"read")};
const accepted={revision:2,serial:4,devices:[...devices,pending.pending],pending:null};
const read={action:"read"};
const pair=(revision=0,mode="read")=>({action:"pair",revision,mode});
const act=(action,revision,id="d4")=>({action,revision,id});

test("sample copies inputs and snapshots, isolates sessions and spends a pair exactly once",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const api=sampleAccess(),send=input=>api.request(input,signal);
  assert.deepEqual(await send(read),initial);
  const input=pair(),first=send(input),second=send(input);
  input.mode="full";
  const result=await first;
  assert.deepEqual(result,pending);
  result.pending.mode="full";
  result.devices.pop();
  await assert.rejects(second,failure(409));
  await assert.rejects(send(pair(1)),failure(409));
  await assert.rejects(send(act("accept",1,"d5")),failure(409));
  await assert.rejects(send(act("revoke",1)),failure(409));
  assert.deepEqual(await send(act("accept",1)),accepted);
  for(const action of ["accept","cancel","expire"]) await assert.rejects(send(act(action,2)),failure(409));
  assert.deepEqual(await send(act("revoke",2)),{...initial,serial:4,revision:3});
  await assert.rejects(send(act("revoke",3)),failure(409));
  assert.deepEqual(await sampleAccess().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
});

test("cancel and simulated expiry discard only the current pending ID and never recycle it",async()=>{
  const api=sampleAccess(),send=input=>api.request(input,signal);
  await send(pair());
  for(const [revision,action,id] of [[1,"cancel","d4"],[3,"expire","d5"]]) {
    const serial=Number(id.slice(1));
    await assert.rejects(send(act(action,revision,"d3")),failure(409));
    assert.deepEqual(await send(act(action,revision,id)),{...initial,serial,revision:revision+1});
    await assert.rejects(send(act("accept",revision+1,id)),failure(409));
    const next=await send(pair(revision+1,"full"));
    assert.deepEqual(next.pending,device(serial+1));
    await assert.rejects(send(act("accept",revision+2,id)),failure(409));
  }
  assert.deepEqual((await send(act("accept",5,"d6"))).devices,[...devices,device(6)]);
});

test("both sources reject malformed, forbidden and conflicting requests before dispatch",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const invalid=[null,[],{},Object.create(read),{...read,revision:0},{...pair(),[Symbol()]:true},
    {...read,toJSON:()=>pair()},{action:["read"]},{...pair(),action:"other"},
    ...[pair(),...["accept","cancel","expire","revoke"].map(action=>act(action,0))].flatMap(input=>{
      const {revision,...missing}=input;
      return [missing,{...input,extra:1}];
    }),
    ...[-1,null,"0",true,1.1,Number.MAX_SAFE_INTEGER+1].map(n=>pair(n)),
    ...["Full","",null,["read"],"read\n"].map(mode=>pair(0,mode)),
    ...["d0","d01","d1000","D4","d2\n",["d2"],null,1].map(id=>act("accept",0,id)),
    {...act("accept",0),mode:"full"},{...pair(),id:"d4"}];
  for(const api of [sampleAccess(),signed()]) {
    for(const input of invalid) await assert.rejects(api.request(input,signal),failure(400));
    for(const input of [pair(1),act("revoke",0,"d999"),act("accept",0),act("cancel",0),act("expire",0)])
      await assert.rejects(api.request(input,signal),failure(409));
    await assert.rejects(api.request(act("revoke",0,"d1"),signal),failure(403));
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("eight devices block pairing until revocation and serial 999 is final",async t=>{
  const sample=sampleAccess();
  let rev=0,reply;
  for(let n=4;n<=8;n++) {
    await sample.request(pair(rev++),signal);
    reply=await sample.request(act("accept",rev++,"d"+n),signal);
  }
  const api=signed(),fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  assert.equal(reply.devices.length,8);
  assert.deepEqual(await api.request(read,signal),reply);
  for(const source of [sample,api]) await assert.rejects(source.request(pair(rev),signal),failure(422));
  await sample.request(act("revoke",rev++,"d2"),signal);
  for(let n=9;n<=999;n++) {
    await sample.request(pair(rev++),signal);
    reply=await sample.request(act("expire",rev++,"d"+n),signal);
  }
  assert.equal(reply.serial,999);
  assert.deepEqual(await api.request(read,signal),reply);
  for(const source of [sample,api]) await assert.rejects(source.request(pair(rev),signal),failure(422));
  assert.equal(fetch.mock.callCount(),2);
});

test("signed transport sends only copied fields and matches the sample for every action",async t=>{
  const api=signed(),sample=sampleAccess();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  for(const input of [read,pair(),act("revoke",1,"d2"),act("accept",2),pair(3,"full"),act("cancel",4,"d5"),
    pair(5),act("expire",6,"d6"),act("revoke",7),read]) {
    reply=await sample.request(input,signal);
    const copy=Object.setPrototypeOf({...input},{toJSON:()=>read});
    const waiting=api.request(copy,signal);
    copy.action="bad";
    const result=await waiting;
    assert.deepEqual(result,reply);
    result.devices.length=0;
    if(result.pending) result.pending.mode="full";
    const [url,{body,...options}]=fetch.mock.calls.at(-1).arguments;
    assert.equal(url,"/pilot/api/access");
    assert.deepEqual(JSON.parse(body),input);
    assert.deepEqual(options,{method:"POST",mode:"same-origin",credentials:"same-origin",cache:"no-store",
      redirect:"error",referrerPolicy:"no-referrer",signal,headers:{...headers,Accept:"application/json","X-Baton-CSRF":csrf}});
  }
});

test("reads across tabs preserve modes and spent IDs while allowing unseen pairs and revocations",async t=>{
  const api=signed();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  const refresh=async data=>{
    reply=data;
    assert.deepEqual(await api.request(read,signal),data);
  };
  const reject=async data=>{
    reply=data;
    await assert.rejects(api.request(read,signal),failure(502));
  };
  await refresh(pending);
  await reject({...pending,pending:device(4)});
  await reject({...accepted,devices:[...devices,device(4)]});
  await reject({...accepted,revision:3});
  await reject({...pending,revision:2,devices:[device(1),device(2)]});
  await reject({...accepted,revision:4,serial:5,devices:[...devices,device(4),device(5)]});
  const later={revision:7,serial:6,devices:[device(1),device(3),device(4,"read")],pending:device(6)};
  // Accept d4, revoke d2, pair and accept d5, revoke d5, then pair d6.
  await reject({...later,revision:5});
  await reject({...later,revision:8});
  await refresh(later);
  await refresh(later);
  for(const rows of [[...devices,device(4,"read")],[...later.devices,device(5)],[device(1),device(3),device(4)]])
    await reject({...later,revision:9,serial:7,devices:rows,pending:device(7)});
  const discarded={...later,revision:8,pending:null};
  await refresh(discarded);
  await reject({...later,revision:9});
  await reject({...discarded,revision:10,serial:7,devices:[...later.devices,device(6)]});
  await refresh({...discarded,revision:10,serial:7});
});

test("invalid snapshots, duplicate keys and mismatched acknowledgements never publish",async t=>{
  const api=signed();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>reply);
  const full=Array.from({length:8},(_,i)=>devices[i]??device(i+1));
  for(const data of [null,[],{...initial,extra:1},...[-1,"0",null,1.1,Number.MAX_SAFE_INTEGER+1].flatMap(n=>
    [{...initial,revision:n},{...initial,serial:n}]),
    {...initial,revision:1},{...initial,serial:2},{...initial,serial:1000,revision:1994},
    {...initial,pending:device(3)},{...pending,pending:device(5)},{...pending,pending:{...device(4),extra:1}},
    {...pending,pending:device(4,"Read")},{...pending,pending:false},
    ...[null,[],[device(2,"read"),device(3)],[device(1,"read"),...devices.slice(1)],
      [device(1),device(3),device(2,"read")],[...devices,device(3)],[...devices,device(4)],
      [device(1),{id:"d02",mode:"read"},device(3)],[{...device(1),extra:1},...devices.slice(1)]]
      .map(rows=>({...initial,devices:rows})),
    {revision:12,serial:9,devices:[...full,device(9)],pending:null},
    {revision:12,serial:9,devices:full,pending:null},{revision:11,serial:9,devices:full,pending:device(9)}]) {
    reply=json(data);
    await assert.rejects(api.request(read,signal),failure(502));
  }
  const raw=JSON.stringify(pending);
  for(const body of [raw.replace('"serial":','"s\\u0065rial":3,"serial":'),raw.replace('"mode":','"mode":"read","mode":')]) {
    reply=new Response(body,{headers});
    await assert.rejects(api.request(read,signal),failure(502));
  }
  for(const data of [initial,{...pending,pending:device(4)},accepted]) {
    reply=json(data);
    await assert.rejects(api.request(pair(),signal),failure(502));
  }
  reply=json(pending);
  assert.deepEqual(await api.request(pair(),signal),pending);
  reply=json({...accepted,devices});
  await assert.rejects(api.request(act("accept",1),signal),failure(502));
  reply=json(accepted);
  assert.deepEqual(await api.request(act("accept",1),signal),accepted);
});

test("RevisionBook refreshes a conflict once without replaying the write",async t=>{
  const replies=[json({},409),json(pending)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  const book=new RevisionBook({source:signed(),read,channel:"access",failure:error=>String(error.status)});
  const refreshed=Promise.withResolvers();
  const unsubscribe=book.subscribe(()=>{
    if(book.get().data) refreshed.resolve(book.get());
  });
  assert.equal(await book.write(pair()),undefined);
  assert.deepEqual(await refreshed.promise,{data:pending,error:"409"});
  assert.deepEqual(fetch.mock.calls.map(call=>JSON.parse(call.arguments[1].body)),[pair(),read]);
  unsubscribe();
});

test("concurrent writes are rejected and a late read cannot overwrite a newer revision",async t=>{
  const api=signed(),late=Promise.withResolvers(),ack=Promise.withResolvers();
  const replies=[late.promise,ack.promise,json(pending)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  const earlier=api.request(read,signal),write=api.request(pair(),signal);
  await assert.rejects(api.request(pair(),signal),failure(409));
  ack.resolve(json(pending));
  assert.deepEqual(await write,pending);
  late.resolve(json(initial));
  await assert.rejects(earlier,failure(409));
  await assert.rejects(api.request(pair(),signal),failure(409));
  assert.deepEqual(await api.request(read,signal),pending);
  assert.equal(fetch.mock.callCount(),3);
});

test("an access grant is required before dispatch, at headers and after streaming",async t=>{
  const waiting=Promise.withResolvers(),ready=Promise.withResolvers();
  let controller;
  const stream=new ReadableStream({pull(value){controller=value;ready.resolve();}},{highWaterMark:0});
  const replies=[waiting.promise,new Response(stream,{headers})];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  delete markers[marker];
  assert.equal(createAccess(),undefined);
  for(const value of ["","bad header","bad\nheader","x".repeat(257)]) {
    markers[marker]=value;
    assert.equal(createAccess(),undefined);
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
  const body=api.request(pair(),signal);
  await ready.promise;
  delete markers[marker];
  controller.enqueue(new TextEncoder().encode(JSON.stringify(pending)));
  controller.close();
  await assert.rejects(body,failure(0));
});

test("abort stops publication and releases the write lock",async t=>{
  const api=signed(),sample=sampleAccess(),ready=Promise.withResolvers();
  const stream=new ReadableStream({pull(){ready.resolve();}},{highWaterMark:0});
  const replies=[new Response(stream,{headers}),json(pending)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  for(const source of [api,sample]) await assert.rejects(source.request(pair(),AbortSignal.abort()),{name:"AbortError"});
  const local=new AbortController(),remote=new AbortController();
  const first=sample.request(pair(),local.signal);
  local.abort();
  await assert.rejects(first,{name:"AbortError"});
  assert.deepEqual(await sample.request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
  const waiting=api.request(pair(),remote.signal);
  await ready.promise;
  remote.abort();
  await assert.rejects(waiting,{name:"AbortError"});
  assert.deepEqual(await api.request(pair(),signal),pending);
});

test("transport errors are bounded and sanitized without retries",async t=>{
  const api=signed();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>{
    if(!reply) throw new TypeError(csrf);
    return reply;
  });
  await assert.rejects(api.request(pair(),signal),failure(0));
  for(const status of [400,403,409,422,500]) {
    reply=json({detail:csrf},status);
    await assert.rejects(api.request(pair(),signal),failure(status));
    assert.equal(reply.bodyUsed,false);
  }
  assert.equal(fetch.mock.callCount(),6);
  const oversized=new ReadableStream({start(controller) {
    controller.enqueue(new Uint8Array(4096).fill(32));
    controller.enqueue(new TextEncoder().encode(JSON.stringify(initial)));
    controller.close();
  }});
  for(reply of [Object.defineProperty(json(initial),"redirected",{value:true}),
    Object.defineProperty(json(initial),"url",{value:location.origin+"/api/other"}),json(initial,201),
    json(initial,200,{"Content-Type":"text/plain"}),new Response(null,{headers}),new Response("{",{headers}),
    new Response(new Uint8Array([255]),{headers}),new Response(oversized,{headers})])
    await assert.rejects(api.request(read,signal),failure(502));
});

test("a changed release disables signed requests and leaves the sample available",async t=>{
  const api=signed(),changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(initial,200,{"X-Huo-Build":"other"}));
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(isStale(),true);
  assert.equal(changed.mock.callCount(),1);
  assert.equal(createAccess(),undefined);
  await assert.rejects(api.request(read,signal),failure(0));
  assert.deepEqual(await sampleAccess().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),1);
});
