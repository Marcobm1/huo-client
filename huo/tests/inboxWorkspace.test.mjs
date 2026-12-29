import assert from "node:assert/strict";
import {after,test} from "node:test";

const originalFetch=globalThis.fetch;
globalThis.fetch=()=>assert.fail("Unexpected request");
const digest="a".repeat(64),server="dev-inbox",csrf="test_csrf-42";
const markers={"huo-pilot":"huo-pilot-v1:"+digest,"huo-build":server,"huo-projects":csrf};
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
const {createInboxWorkspace,sampleInbox,InboxFailure}=await import("../src/inboxWorkspace.ts");
const {isStale,updateEvent}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const headers={"X-Huo-Build":server,"X-Huo-Pilot":digest,"Content-Type":"application/json"};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
const failure=status=>error=>error instanceof InboxFailure && error.status===status && !error.message.includes(csrf);
function signed() {
  markers["huo-inbox"]=csrf;
  return createInboxWorkspace();
}
const now=1_800_000_000_000,hour=3_600_000;
const read={action:"read"},notify={action:"notify",revision:0};
const ids=["permission","question","proposal","task","reply","debate"];
const initial={revision:0,now,claimed:false,items:ids.map(id=>({id,seen:id==="debate",until:0,result:""}))};
const arrival={id:"arrival",seen:false,until:0,result:""};
const notified={...initial,revision:1,items:[...initial.items,arrival]};
const claimed={...notified,revision:2,claimed:true};
const write=(action,revision,id)=>id===undefined ? {action,revision} : {action,revision,id};
const row=(state,id)=>state.items.find(item=>item.id===id);
const sample=()=>sampleInbox(()=>now);

test("portable state, inputs and returned rows are isolated and never need a connection",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const api=sample();
  const first=await api.request(read,signal);
  assert.deepEqual(first,initial);
  first.items[0].result="deny";
  const input={...notify};
  const pending=api.request(input,signal);
  input.action="markAll";
  const result=await pending;
  assert.deepEqual(result,notified);
  result.items.pop();
  result.items[0].seen=true;
  assert.deepEqual(await api.request(read,signal),notified);
  assert.deepEqual(await sample().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
});

test("only one unseen arrival can be claimed, independently of read state",async()=>{
  const api=sample();
  const send=(...args)=>api.request(write(...args),signal);
  await assert.rejects(send("claim",0),failure(409));
  await assert.rejects(send("seen",0,"arrival"),failure(409));
  await assert.rejects(send("notify",1),failure(409));
  await assert.rejects(send("notify",Number.MAX_SAFE_INTEGER),failure(409));
  assert.deepEqual(await send("notify",0),notified);
  await assert.rejects(send("notify",1),failure(409));
  assert.ok((await send("markAll",1)).items.every(item=>item.seen));
  await assert.rejects(send("claim",2),failure(409));
  const unread=await send("unread",2,"arrival");
  const one=send("claim",3),two=send("claim",3);
  assert.deepEqual(await one,{...unread,revision:4,claimed:true});
  await assert.rejects(two,failure(409));
  await assert.rejects(send("claim",4),failure(409));
  await assert.rejects(send("seen",2,"arrival"),failure(409));
  for(const [revision,action] of ["seen","seen","unread","unread","markAll","markAll"].entries()) {
    const current=await send(action,4+revision,action==="markAll" ? undefined : "arrival");
    assert.equal(current.revision,5+revision);
    assert.equal(current.claimed,true);
    assert.equal(row(current,"arrival").seen,action!=="unread");
  }
});

test("only unresolved questions and proposals may sleep, expire, sleep again or wake",async()=>{
  for(const id of ids) {
    let time=now;
    const api=sampleInbox(()=>time);
    const send=(action,revision)=>api.request(write(action,revision,id),signal);
    await assert.rejects(send("wake",0),failure(409));
    if(id!=="question" && id!=="proposal") {
      await assert.rejects(send("snooze",0),failure(409));
      continue;
    }
    const sleeping=await send("snooze",0);
    assert.deepEqual(row(sleeping,id),{id,seen:false,result:"",until:now+hour});
    time+=hour-1;
    await assert.rejects(send("snooze",1),failure(409));
    time++;
    assert.deepEqual(await api.request(read,signal),{...sleeping,now:time});
    assert.equal(row(await send("snooze",1),id).until,now+2*hour);
    time+=hour+1;
    assert.equal(row(await send("wake",2),id).until,0);
    await send("snooze",3);
    assert.equal(row(await send("wake",4),id).until,0);
  }
});

for(const [id,actions] of [["permission",["allow","deny"]],["question",["compact","wide"]],["proposal",["accept","dismiss"]]]) {
  test(id+" decisions resolve exactly once, clear sleep and permit later read changes",async()=>{
    for(const action of actions) {
      const api=sample();
      let revision=0;
      const send=(action,target=id)=>api.request(write(action,revision,target),signal);
      for(const other of ids) if(other!==id) await assert.rejects(send(action,other),failure(409));
      await assert.rejects(send("restore"),failure(409));
      if(id!=="permission") {
        await send("snooze");
        revision++;
      }
      const result=await send(action);
      assert.equal(result.revision,++revision);
      assert.deepEqual(row(result,id),{id,seen:true,until:0,result:action});
      for(const invalid of [...actions,"snooze","wake"]) await assert.rejects(send(invalid),failure(409));
      assert.deepEqual(row(await send("unread"),id),{id,seen:false,until:0,result:action});
      revision++;
      assert.deepEqual(row(await send("seen"),id),row(result,id));
      revision++;
      if(action==="dismiss") {
        assert.deepEqual(await send("restore"),{...initial,revision:revision+1});
        revision++;
        await assert.rejects(send("restore"),failure(409));
        assert.equal(row(await send("accept"),id).result,"accept");
      } else await assert.rejects(send("restore"),failure(409));
    }
  });
}

const badNumbers=[-1,1.5,NaN,Infinity,Number.MAX_SAFE_INTEGER+1,"1",null,true];
test("both transports reject malformed requests before posting or publishing",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const seen=write("seen",0,"task");
  const invalid=[null,[],{},Object.create(read),{...read,revision:0},{...read,[Symbol()]:1},
    {...read,toJSON:()=>notify},{...seen,url:"/other"},{...seen,text:"test"},write("claim",0,"arrival"),
    write("markAll",0,"task"),write("notify",0,"arrival"),write("seen",0),write("seen",0,["task"]),
    write("seen",0,"other"),write(["seen"],0,"task"),write("constructor",0,"task"),write("run",0,"task"),
    Object.defineProperty({...seen},"hidden",{value:true}),
    ...[undefined,...badNumbers].map(revision=>({...seen,revision}))];
  for(const api of [sample(),signed()])
    for(const input of invalid) await assert.rejects(api.request(input,signal),failure(400));
  assert.equal(fetch.mock.callCount(),0);
});

test("only the inbox grant enables signed requests and it must survive the response",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(initial));
  delete markers["huo-inbox"];
  assert.equal(createInboxWorkspace(),undefined);
  for(const grant of ["","bad header","bad\nheader","x".repeat(257)]) {
    markers["huo-inbox"]=grant;
    assert.equal(createInboxWorkspace(),undefined);
  }
  const api=signed();
  delete markers["huo-inbox"];
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(fetch.mock.callCount(),0);
  markers["huo-inbox"]=csrf;
  const pending=api.request(read,signal);
  markers["huo-inbox"]="other";
  await assert.rejects(pending,failure(0));
  assert.equal(fetch.mock.callCount(),1);
});

test("each signed operation posts only checked primitives and validates against server time",async t=>{
  let time=now,reply;
  const api=signed(),serverState=sampleInbox(()=>time);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  const requests=[read,notify,write("claim",1),write("seen",2,"reply"),write("unread",3,"task"),
    write("snooze",4,"question"),write("snooze",5,"question"),write("wake",6,"question"),
    write("wide",7,"question"),write("allow",8,"permission"),write("dismiss",9,"proposal"),
    write("restore",10,"proposal"),write("accept",11,"proposal"),write("markAll",12)];
  for(const input of requests) {
    if(input.revision===5) time+=hour;
    reply=await serverState.request(input,signal);
    const copy=Object.setPrototypeOf({...input},{toJSON:()=>({url:"/other"})});
    const pending=api.request(copy,signal);
    copy.action="deny";
    const result=await pending;
    assert.deepEqual(result,reply);
    result.items[0].result="deny";
    const [url,{body,...options}]=fetch.mock.calls.at(-1).arguments;
    assert.equal(url,"/pilot/api/inbox");
    assert.deepEqual(JSON.parse(body),input);
    assert.deepEqual(options,{method:"POST",mode:"same-origin",credentials:"same-origin",cache:"no-store",
      redirect:"error",referrerPolicy:"no-referrer",signal,headers:{...headers,Accept:"application/json","X-Baton-CSRF":csrf}});
  }
  assert.equal(fetch.mock.callCount(),requests.length);
});

test("reject malformed rows, impossible metadata, duplicate keys and untrusted fields",async t=>{
  const api=signed();
  let response;
  t.mock.method(globalThis,"fetch",async()=>response);
  const {items}=initial;
  const changed=(index,fields)=>items.map((item,i)=>index===i ? {...item,...fields} : item);
  const invalid=[{extra:true},{claimed:1},{claimed:true},{items:undefined},{items:{}},{items:items.slice(1)},
    {items:items.toReversed()},{items:[...items,arrival,arrival]},{items:[...items,items[0]]},
    {items:[null,...items.slice(1)]},{items:changed(0,{id:"task"})},{items:changed(0,{result:"accept"})},
    {items:changed(1,{result:"open"})},{items:changed(1,{result:["wide"]})},{items:changed(0,{until:now})},
    {items:changed(2,{until:now+hour+1})},{items:changed(2,{until:now,result:"accept"})},
    {items:changed(0,{seen:1})},{items:changed(0,{url:"/other"})},{items:changed(0,{seen:undefined})},
    {revision:0,items:changed(0,{seen:true})},{revision:0,items:notified.items},{...claimed,revision:1},
    ...badNumbers.flatMap(n=>[{revision:n},{now:n},{items:changed(1,{until:n})}])];
  for(const change of invalid) {
    response=json({...initial,revision:5,...change});
    await assert.rejects(api.request(read,signal),failure(502));
  }
  const raw=JSON.stringify(initial);
  for(const body of [raw.replace('{"revision"','{"r\\u0065vision":9,"revision"'),
    raw.replace('"id":','"id":"other","id":'),raw.replace('"seen":','"seen":true,"seen":')]) {
    response=new Response(body,{headers});
    await assert.rejects(api.request(read,signal),failure(502));
  }
  response=json(initial);
  assert.deepEqual(await api.request(read,signal),initial);
});

test("acknowledgements must advance once, reflect the exact action and preserve other rows",async t=>{
  const api=signed();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  for(const [input,bad] of [[notify,initial],[notify,{...notified,revision:2}],[notify,{...initial,revision:1}],
    [write("claim",1),{...notified,revision:2}],[write("markAll",1),claimed],
    [write("allow",0,"permission"),notified],[write("seen",0,"task"),{...initial,revision:1}]]) {
    reply=bad;
    await assert.rejects(api.request(input,signal),failure(502));
  }
  reply=claimed;
  await api.request(read,signal);
  const sleeping=structuredClone({...claimed,revision:3});
  row(sleeping,"question").until=now+hour;
  for(const change of [{until:now+hour-1},{seen:true}]) {
    reply=structuredClone(sleeping);
    Object.assign(row(reply,"question"),change);
    await assert.rejects(api.request(write("snooze",2,"question"),signal),failure(502));
  }
  reply=sleeping;
  assert.deepEqual(await api.request(write("snooze",2,"question"),signal),sleeping);
  reply={...sleeping,revision:4,claimed:false};
  await assert.rejects(api.request(read,signal),failure(502));
});

test("late reads cannot roll back a write or the clock at the same revision",async t=>{
  const api=signed(),late=Promise.withResolvers();
  const replies=[late.promise,json(notified),json({...notified,now:now-1}),json({...initial,revision:1}),json(claimed)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  const pending=api.request(read,signal);
  assert.deepEqual(await api.request(notify,signal),notified);
  late.resolve(json(initial));
  await assert.rejects(pending,failure(409));
  await assert.rejects(api.request(notify,signal),failure(409));
  await assert.rejects(api.request(read,signal),failure(409));
  await assert.rejects(api.request(read,signal),failure(502));
  assert.deepEqual(await api.request(write("claim",1),signal),claimed);
  await assert.rejects(api.request(write("claim",2),signal),failure(409));
  assert.equal(fetch.mock.callCount(),5);
});

test("reject redirects, malformed streams and excess bytes, exposing only error statuses",async t=>{
  const api=signed();
  let response;
  t.mock.method(globalThis,"fetch",async()=>{
    if(!response) throw new TypeError(csrf);
    return response;
  });
  await assert.rejects(api.request(read,signal),failure(0));
  for(const status of [400,403,404,409,422,500]) {
    response=json({detail:csrf},status);
    await assert.rejects(api.request(notify,signal),failure(status));
    assert.equal(response.bodyUsed,false);
  }
  const oversized=new ReadableStream({start(controller) {
    controller.enqueue(new Uint8Array(4096).fill(32));
    controller.enqueue(new TextEncoder().encode(JSON.stringify(initial)));
    controller.close();
  }});
  for(response of [Object.defineProperty(json(initial),"redirected",{value:true}),
    Object.defineProperty(json(initial),"url",{value:location.origin+"/api/inbox"}),json(initial,201),
    json(initial,200,{"Content-Type":"text/plain"}),new Response(null,{headers}),new Response("{",{headers}),
    new Response(new Uint8Array([255]),{headers}),new Response(oversized,{headers})])
    await assert.rejects(api.request(read,signal),failure(502));
});

test("aborting before dispatch, publication, headers or body completion leaves no local change",async t=>{
  const api=signed(),offline=sample();
  const waiting=Promise.withResolvers(),reading=Promise.withResolvers();
  const stream=new ReadableStream({pull(){reading.resolve();}},{highWaterMark:0});
  const replies=[waiting.promise,new Response(stream,{headers}),json(initial)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  for(const source of [api,offline]) await assert.rejects(source.request(notify,AbortSignal.abort()),{name:"AbortError"});
  const local=new AbortController(),first=new AbortController(),second=new AbortController();
  const change=offline.request(notify,local.signal);
  local.abort();
  await assert.rejects(change,{name:"AbortError"});
  assert.deepEqual(await offline.request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
  const late=api.request(notify,first.signal);
  first.abort();
  waiting.resolve(json(notified));
  await assert.rejects(late,{name:"AbortError"});
  const pending=api.request(read,second.signal);
  await reading.promise;
  second.abort();
  await assert.rejects(pending,{name:"AbortError"});
  assert.deepEqual(await api.request(read,signal),initial);
});

test("a changed release invalidates the signed session while the sample remains available",async t=>{
  const api=signed(),changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(initial,200,{"X-Huo-Pilot":"b".repeat(64)}));
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(changed.mock.callCount(),1);
  assert.equal(isStale(),true);
  assert.equal(createInboxWorkspace(),undefined);
  await assert.rejects(api.request(read,signal),failure(0));
  assert.deepEqual(await sample().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),1);
});
