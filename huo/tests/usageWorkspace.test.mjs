import assert from "node:assert/strict";
import {after,test} from "node:test";

const originalFetch=globalThis.fetch;
globalThis.fetch=()=>assert.fail("Unexpected request");
const digest="a".repeat(64),server="dev-usage",csrf="test_csrf-42",marker="huo-usage";
const markers={"huo-pilot":"huo-pilot-v1:"+digest,"huo-build":server,"huo-access":csrf};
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
const {UsageFailure,pilotUsage,sampleUsage}=await import("../src/usageWorkspace.ts");
const {RevisionBook}=await import("../src/revisionBook.ts");
const {isStale,updateEvent}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const headers={"X-Huo-Build":server,"X-Huo-Pilot":digest,"Content-Type":"application/json"};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
const failure=status=>error=>error instanceof UsageFailure && error.status===status && !error.message.includes(csrf);
function signed() {
  markers[marker]=csrf;
  return pilotUsage();
}
const initial={revision:0,prices:{},ratings:{
  j1:{fulfillment:9,correctness:8,rework:10,comment:""},
  j4:{fulfillment:7,correctness:8,rework:9,comment:""},
}};
const units={input:0.0003,output:10000};
const scores={fulfillment:1,correctness:10,rework:3,comment:'  "a:b"\\'+"\r\n\t\u0001 "};
const read={action:"read"};
const price=(revision=0,model="Astra")=>({action:"price",revision,model,...units});
const reset=(revision=0,model="Astra")=>({action:"reset",revision,model});
const rate=(revision=0,job="j2")=>({action:"rate",revision,job,...scores});
const priced={...initial,revision:1,prices:{Astra:units}};
const rated={...priced,revision:2,ratings:{...initial.ratings,j2:scores}};

test("sample isolates sessions, snapshots and pending input, and spends a revision only once",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const api=sampleUsage(),send=input=>api.request(input,signal);
  assert.deepEqual(await send(read),initial);
  const input=price(),first=send(input),second=send(input);
  input.input=88;
  const result=await first;
  assert.deepEqual(result,priced);
  result.prices.Astra.output=99;
  delete result.ratings.j1;
  await assert.rejects(second,failure(409));
  assert.deepEqual(await send(rate(1)),rated);
  assert.deepEqual(await send(reset(2)),{...rated,revision:3,prices:{}});
  await assert.rejects(send(reset(3)),failure(409));
  assert.deepEqual(await send({...rate(3,"j1"),comment:""}),{revision:4,prices:{},
    ratings:{...rated.ratings,j1:{...scores,comment:""}}});
  assert.deepEqual(await sampleUsage().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
});

test("both sources reject extra evidence, invalid IDs and malformed values before dispatch",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const invalid=[null,[],{},Object.create(read),{...read,revision:0},{...price(),[Symbol()]:true},
    {...read,toJSON:()=>price()},{action:["read"]},{...rate(),action:"evidence"},
    ...[price(),reset(),rate()].flatMap(input=>[
      {...input,evidence:1},...Object.keys(input).map(key=>{
        const copy={...input};
        delete copy[key];
        return copy;
      }),
    ]),
    ...[-1,null,"0",true,1.1,Number.MAX_SAFE_INTEGER+1].map(n=>price(n)),
    ...["Local","astra","__proto__","Astra\n",["Astra"],null].flatMap(id=>[price(0,id),reset(0,id)]),
    ...["j0","j7","j01","constructor",["j1"],null].map(id=>rate(0,id)),
    ...["input","output"].flatMap(key=>[-1,10000.0001,0.00001,0.30000000000000004,NaN,Infinity,"1",null,true]
      .map(value=>({...price(),[key]:value}))),
    ...["fulfillment","correctness","rework"].flatMap(key=>[0,11,1.5,"1",null,true,NaN]
      .map(value=>({...rate(),[key]:value}))),
    ...[null,1,["ok"],"a\0b","\ud800","\udfff","\u{1f30d}".repeat(250)+"x"].map(comment=>({...rate(),comment}))];
  for(const api of [sampleUsage(),signed()]) {
    for(const input of invalid) await assert.rejects(api.request(input,signal),failure(400));
    for(const input of [price(1),rate(1),reset()]) await assert.rejects(api.request(input,signal),failure(409));
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("pinned POST matches the sample, including reordered maps and six fully escaped comments",async t=>{
  const api=signed(),sample=sampleUsage();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>reply);
  const comment="\u{1f30d}".repeat(250);
  for(const input of [read,price(0,"Orbit"),{...price(1),input:0,output:9999.9999},price(2,"Neon"),price(3,"Opus"),
    rate(4),...Array.from({length:6},(_,i)=>({...rate(i+5,"j"+(i+1)),comment})),reset(11),read]) {
    const expected=await sample.request(input,signal);
    const reversed=Object.fromEntries(Object.entries(expected.prices).reverse());
    const raw=JSON.stringify({...expected,prices:reversed}).replaceAll("\u{1f30d}","\\ud83c\\udf0d");
    reply=new Response(raw,{headers});
    const copy=Object.setPrototypeOf({...input},{toJSON:()=>read});
    const waiting=api.request(copy,signal);
    copy.action="bad";
    const result=await waiting;
    assert.deepEqual(result,expected);
    result.ratings.j1.comment="changed";
    const [url,{body,...options}]=fetch.mock.calls.at(-1).arguments;
    assert.equal(url,"/pilot/api/usage");
    assert.deepEqual(JSON.parse(body),input);
    assert.deepEqual(options,{method:"POST",mode:"same-origin",credentials:"same-origin",cache:"no-store",
      redirect:"error",referrerPolicy:"no-referrer",signal,headers:{...headers,Accept:"application/json","X-Baton-CSRF":csrf}});
  }
});

test("malformed snapshots, duplicate keys and mismatched acknowledgements never publish",async t=>{
  const api=signed();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>reply);
  for(const data of [null,[],{...initial,history:[]},...[-1,"0",null,1.1,Number.MAX_SAFE_INTEGER+1]
    .map(revision=>({...initial,revision})),
    ...[null,[],{Local:units},{Astra:null},{Opus:{...units,input:0.00001}},{Orbit:{...units,extra:1}}]
      .map(prices=>({...priced,prices})),
    ...[null,[],{},{...initial.ratings,j7:scores},
      ...[null,{...scores,comment:"\ud800"},{...scores,comment:"x".repeat(501)},{...scores,rework:0},{...scores,evidence:3}]
        .map(j2=>({...initial.ratings,j2}))].map(ratings=>({...initial,revision:1,ratings}))]) {
    reply=json(data);
    await assert.rejects(api.request(read,signal),failure(502));
  }
  const raw=JSON.stringify(rated);
  for(const body of [raw.replace('"revision":','"revis\\u0069on":1,"revision":'),
    raw.replace('"j2":','"j2":null,"j2":'),raw.replace('"input":','"input":0,"input":')]) {
    reply=new Response(body,{headers});
    await assert.rejects(api.request(read,signal),failure(502));
  }
  for(const data of [initial,{...priced,revision:2},{...priced,prices:{Opus:units}},{...priced,ratings:rated.ratings}]) {
    reply=json(data);
    await assert.rejects(api.request(price(),signal),failure(502));
  }
  reply=json(priced);
  assert.deepEqual(await api.request(price(),signal),priced);
  reply=json({...rated,ratings:{...rated.ratings,j2:{...scores,comment:scores.comment.trim()}}});
  await assert.rejects(api.request(rate(1),signal),failure(502));
  reply=json({...priced,revision:2});
  await assert.rejects(api.request(reset(1),signal),failure(502));
});

test("reads allow changes from other tabs only within the revision gap and retain ratings",async t=>{
  const api=signed();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  for(reply of [{...rated,revision:1},{...priced,revision:0}])
    await assert.rejects(api.request(read,signal),failure(502));
  reply=rated;
  assert.deepEqual(await api.request(read,signal),rated);
  for(reply of [{...rated,prices:{}},{...priced,revision:4}])
    await assert.rejects(api.request(read,signal),failure(502));
  reply={...rated,prices:{},revision:3};
  assert.deepEqual(await api.request(read,signal),reply);
});

test("RevisionBook refreshes a conflict once without replaying the write",async t=>{
  const replies=[json({},409),json(priced)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  const book=new RevisionBook({source:signed(),read,channel:"usage",failure:error=>String(error.status)});
  const refreshed=Promise.withResolvers();
  const unsubscribe=book.subscribe(()=>{
    if(book.get().data) refreshed.resolve(book.get());
  });
  assert.equal(await book.write(rate()),undefined);
  assert.deepEqual(await refreshed.promise,{data:priced,error:"409"});
  assert.deepEqual(fetch.mock.calls.map(call=>JSON.parse(call.arguments[1].body)),[rate(),read]);
  unsubscribe();
});

test("concurrent writes are rejected and a late read cannot overwrite a newer revision",async t=>{
  const api=signed(),late=Promise.withResolvers(),ack=Promise.withResolvers();
  const replies=[late.promise,ack.promise,json(priced)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  const earlier=api.request(read,signal),write=api.request(price(),signal);
  await assert.rejects(api.request(rate(),signal),failure(409));
  ack.resolve(json(priced));
  assert.deepEqual(await write,priced);
  late.resolve(json(initial));
  await assert.rejects(earlier,failure(409));
  await assert.rejects(api.request(price(),signal),failure(409));
  assert.deepEqual(await api.request(read,signal),priced);
  assert.equal(fetch.mock.callCount(),3);
});

test("a usage grant is required before dispatch, at headers and after streaming",async t=>{
  const waiting=Promise.withResolvers(),ready=Promise.withResolvers();
  let controller;
  const stream=new ReadableStream({pull(value){controller=value;ready.resolve();}},{highWaterMark:0});
  const replies=[waiting.promise,new Response(stream,{headers})];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  delete markers[marker];
  assert.equal(pilotUsage(),undefined);
  for(const value of ["","bad header","bad\nheader","x".repeat(257)]) {
    markers[marker]=value;
    assert.equal(pilotUsage(),undefined);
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
  const body=api.request(price(),signal);
  await ready.promise;
  delete markers[marker];
  controller.enqueue(new TextEncoder().encode(JSON.stringify(priced)));
  controller.close();
  await assert.rejects(body,failure(0));
});

test("abort stops publication and releases the write lock",async t=>{
  const api=signed(),sample=sampleUsage(),ready=Promise.withResolvers();
  const stream=new ReadableStream({pull(){ready.resolve();}},{highWaterMark:0});
  const replies=[new Response(stream,{headers}),json(priced)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  for(const source of [api,sample]) await assert.rejects(source.request(price(),AbortSignal.abort()),{name:"AbortError"});
  const local=new AbortController(),remote=new AbortController();
  const first=sample.request(price(),local.signal);
  local.abort();
  await assert.rejects(first,{name:"AbortError"});
  assert.deepEqual(await sample.request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
  const waiting=api.request(price(),remote.signal);
  await ready.promise;
  remote.abort();
  await assert.rejects(waiting,{name:"AbortError"});
  assert.deepEqual(await api.request(price(),signal),priced);
});

test("transport errors are bounded and sanitized without retries",async t=>{
  const api=signed();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>{
    if(!reply) throw new TypeError(csrf);
    return reply;
  });
  await assert.rejects(api.request(price(),signal),failure(0));
  for(const status of [400,403,409,500]) {
    reply=json({detail:csrf},status);
    await assert.rejects(api.request(price(),signal),failure(status));
    assert.equal(reply.bodyUsed,false);
  }
  assert.equal(fetch.mock.callCount(),5);
  const oversized=new ReadableStream({start(controller) {
    controller.enqueue(new Uint8Array(24*1024).fill(32));
    controller.enqueue(new TextEncoder().encode(JSON.stringify(initial)));
    controller.close();
  }});
  for(reply of [Object.defineProperty(json(initial),"redirected",{value:true}),
    Object.defineProperty(json(initial),"url",{value:location.origin+"/api/other"}),json(initial,201),
    json(initial,200,{"Content-Type":"text/plain"}),new Response(null,{headers}),new Response("{",{headers}),
    new Response(new Uint8Array([255]),{headers}),new Response(oversized,{headers})])
    await assert.rejects(api.request(read,signal),failure(502));
});

test("an expired session disables signed requests and leaves the sample available",async t=>{
  const api=signed(),changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json({detail:csrf},401));
  await assert.rejects(api.request(read,signal),failure(401));
  assert.equal(isStale(),true);
  assert.equal(changed.mock.callCount(),1);
  assert.equal(pilotUsage(),undefined);
  await assert.rejects(api.request(read,signal),failure(0));
  assert.deepEqual(await sampleUsage().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),1);
});
