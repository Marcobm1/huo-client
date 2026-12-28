import test from "node:test";
import assert from "node:assert/strict";
import {TurnSession,Rejected,allowed} from "../src/turns.ts";
import {turnApi,parseTurns} from "../src/turnApi.ts";
import {SampleTurns} from "../src/sampleTurns.ts";

const initial={thread:"pilot-a",branch:"main",owner:"codex",agent:"codex",busy:false,write:true,
  queue:[],helpers:[],branches:[],canFork:true,canRewind:true,canResume:false,canSteer:false,
  csrf:"temporary",chat:"",revision:1};
const busy={...initial,chat:"turn-1",revision:2,busy:true,canSteer:true};
const receipt={revision:1,once:crypto.randomUUID(),action:"send",target:"",text:"An example"};
const signal=new AbortController().signal;
const create=async source=>{
  const session=new TurnSession(source,"pilot-a");
  await session.refresh();
  return session;
};

test("a queue entry and its turn cannot supply write capabilities",()=>{
  assert.deepEqual(parseTurns("pilot-a",initial),initial);
  for (const change of [{revision:1.5},{thread:"other"},{write:1},{busy:true},{csrf:""},{branch:"missing"},
    {branches:[{id:"main",action:"fork",agent:"codex"}]},{agent:"unknown"},{owner:"../"},
    {queue:[{id:"a",text:"hi"},{id:"a",text:"duplicate"}]},{helpers:[{id:"a",text:11}]}]){
    assert.throws(()=>parseTurns("pilot-a",{...initial,...change}));
  }
  assert.equal(allowed(initial,"queue",""),false);
  assert.equal(allowed(busy,"send",""),false);
  assert.equal(allowed(busy,"now","missing"),false);
  assert.equal(allowed({...busy,write:false},"stop",""),false);
  assert.equal(allowed(initial,"handoff","codex"),false);
  assert.equal(allowed(busy,"fork",""),false);
});

test("idempotent delivery, no ambient credentials or server-supplied URLs and a separate local path",async t=>{
  const urls=[];
  let status=202;
  const previous=Object.getOwnPropertyDescriptor(globalThis,"location");
  t.after(()=>{if(previous) Object.defineProperty(globalThis,"location",previous);else delete globalThis.location;});
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    urls.push(url);
    assert.equal(options.credentials,"omit");
    assert.equal(options.redirect,"error");
    assert.equal(options.mode,"same-origin");
    assert.equal(options.referrerPolicy,"no-referrer");
    if(options.method!=="POST"){
      assert.equal(options.headers["X-Huo-Pilot-Receipt"],receipt.once);
      return Response.json({thread:"pilot-a",receipt});
    }
    assert.equal(options.headers["X-Baton-CSRF"],initial.csrf);
    const body=JSON.parse(options.body);
    assert.equal(body.once,receipt.once);
    assert.equal(body.csrf,undefined);
    return Response.json({ok:true,once:body.once},{status});
  });
  for (const url of ["https://example.com","http://localhost.example","file:///tmp/sample"]) {
    globalThis.location=new URL(url);
    await assert.rejects(turnApi.apply(initial,receipt,signal));
  }
  globalThis.location=new URL("http://127.0.0.1:1234/");
  await assert.rejects(turnApi.apply({...initial,thread:"../a"},receipt,signal));
  await assert.rejects(turnApi.apply({...initial,write:false},receipt,signal),Rejected);
  await turnApi.apply(initial,receipt,signal);
  await turnApi.apply(initial,{...receipt,target:"local"},signal);
  assert.deepEqual(urls,["/api/pilot-turns/pilot-a","/api/pilot-turns/pilot-a/local"]);
  assert.ok(await turnApi.confirmed("pilot-a",receipt,signal));
  await assert.rejects(turnApi.confirmed("pilot-a",{...receipt,text:"other"},signal));
  for (const code of [403,409,422,503]) {
    status=code;
    await assert.rejects(turnApi.apply(initial,receipt,signal),Rejected);
  }
});

test("only one intent may leave a double submit and an old view cannot steer a new turn",async()=>{
  const pending=Promise.withResolvers(),calls=[];
  let current=initial,clears=0;
  const session=await create({read:async()=>current,apply:async(_,intent)=>{calls.push(intent);await pending.promise;}});
  const first=session.submit(initial,"send","A","",()=>clears++);
  await session.submit(initial,"send","A");
  current=busy;
  await session.refresh();
  await session.submit(busy,"queue","B");
  assert.equal(calls.length,1);
  pending.resolve();
  await first;
  await session.submit(initial,"send","A");
  assert.equal(calls.length,1);
  assert.equal(clears,1);
  assert.equal(session.snapshot().data,busy);
});

test("receipt lookup can confirm a lost response after revocation without another write",async()=>{
  let posts=0,acks=0,revoked=false;
  const session=await create({read:async()=>revoked?{...busy,write:false}:initial,
    apply:async()=>{posts++;revoked=true;throw new Error("offline");},
    confirmed:async(id,request)=>id==="pilot-a" && request.text==="A"});
  await session.submit(initial,"send","A","",()=>acks++);
  await session.retry();
  assert.equal(session.snapshot().data.write,false);
  assert.equal(posts,1);
  assert.equal(acks,1);
});

test("lost receipts survive navigation and retry the same UUID and payload only on request",async()=>{
  let ack=0;
  const calls=[];
  const session=await create({read:async()=>calls.length?busy:initial,apply:async(_,request)=>{
    calls.push(request);
    if(calls.length===1) throw new Error("lost receipt");
  }});
  const close=session.subscribe(()=>{});
  await session.submit(initial,"send","first","",()=>ack++);
  close();
  await session.refresh();
  await session.submit(busy,"queue","new");
  assert.equal(session.snapshot().error,"turnUnknown");
  assert.equal(ack,0);
  assert.equal(calls.length,1);
  await Promise.all([session.retry(),session.retry()]);
  assert.deepEqual(calls,[calls[0],calls[0]]);
  assert.equal(ack,1);
  assert.equal(session.snapshot().error,undefined);
});

test("a definite launch failure keeps the draft, a new attempt gets its own key",async()=>{
  const calls=[];
  let ack=0;
  const session=await create({read:async()=>initial,apply:async(_,request)=>{
    calls.push(request.once);
    if(calls.length===1) throw new Rejected("turnFailed");
  }});
  await session.submit(initial,"send","x".repeat(8001));
  assert.equal(calls.length,0);
  await session.submit(initial,"send","text","",()=>ack++);
  assert.equal(session.snapshot().error,"turnFailed");
  assert.equal(ack,0);
  await session.submit(initial,"send","text","",()=>ack++);
  assert.equal(new Set(calls).size,2);
  assert.equal(ack,1);
});

test("old reads and failed refreshes never re-enable stale buttons",async()=>{
  let next=initial;
  const session=await create({read:async()=>next,apply:async()=>assert.fail()});
  const late=Promise.withResolvers();
  next=late.promise;
  const first=session.refresh();
  next=busy;
  await session.refresh();
  late.resolve(initial);
  await first;
  assert.equal(session.snapshot().data,busy);
  next=initial;
  await session.refresh();
  assert.ok(session.snapshot().stale);
  await session.submit(busy,"queue","test");
  assert.equal(session.snapshot().pending,undefined);
});

test("offline exercise runs one queued prompt and keeps the original when rewinding and handing off",async()=>{
  const sample=new SampleTurns(()=>[{id:1,text:"question",role:"user",at:1},{id:2,text:"answer",role:"assistant",at:2}]);
  assert.equal(await sample.read("beacon",signal),null);
  sample.start();
  async function act(action,text="",target=""){
    const state=sample.page.data;
    const intent={action,text,target,once:crypto.randomUUID(),revision:state.revision};
    await sample.apply(state,intent,signal);
    await sample.apply(state,intent,signal);
  }
  await act("send","first");
  await act("queue","second");
  await act("queue","third");
  await act("stop");
  await act("resume");
  await act("finish","reply");
  assert.equal(sample.page.data.busy,false);
  assert.equal(sample.page.data.queue.length,2);
  await act("now","",sample.page.data.queue[0].id);
  assert.equal(sample.page.messages.at(-1).text,"second");
  assert.equal(sample.page.data.queue.length,1);
  await act("remove","",sample.page.data.queue[0].id);
  await act("finish","final");
  await act("rewind");
  assert.equal(sample.page.messages.at(-1).text,"reply");
  await act("handoff","Only the summary","claude-code");
  assert.deepEqual(sample.page.messages.map(m=>m.text),["Only the summary"]);
  await act("switch","","main");
  assert.equal(sample.page.messages.at(-1).text,"final");
});
