import test from "node:test";
import assert from "node:assert/strict";
import {decisionApi,parseReview} from "../src/decisionApi.ts";
import {offered,Outdated,Refused} from "../src/decisions.ts";
import {ReviewSession} from "../src/reviewSession.ts";
import {SampleReplay} from "../src/sampleLive.ts";

const permission={kind:"permission",id:"p1",title:"Run command",detail:"git status",offer:{id:"exact",label:"This command"}};
const initial={thread:"atlas",chat:"c1",revision:7,csrf:"test-only",write:true,busy:true,mode:"confirm",
  modes:["host","confirm"],level:"each",levels:["each","edits"],goal:{text:"Check",paused:false},
  cards:[permission,{kind:"plan",id:"p2",round:3,title:"Plan",detail:"Check the preview."},
    {kind:"worker",id:"p3",title:"Review",detail:"",choices:[{agent:"local",model:"test",effort:""}]}]};
const accepted={...initial,revision:8,cards:initial.cards.slice(1)};
const allow={kind:"permission",id:"p1",payload:{allow:true}};
const stop={kind:"cancel",id:"c1",payload:{}};

test("decision snapshots have bounded typed offers, one parent and unique IDs",()=>{
  assert.deepEqual(parseReview("atlas",{...initial,actionUrl:"ignored"}),initial);
  for (const change of [{thread:"other"},{chat:"../other"},{revision:-1},{revision:1.2},{write:"yes"},
      {busy:1},{modes:["host"]},{levels:["other"]},{cards:[permission,permission]},
      {cards:[{...permission,kind:"something"}]},{cards:[{...permission,offer:{id:"a/b",label:"no"}}]},
      {cards:[{...permission,detail:"a".repeat(32769)}]},{cards:[{...permission,kind:"plan",round:0}]},
      {cards:[{...permission,kind:"question",questions:[]}]},{goal:{text:"Goal",paused:1}}]) {
    assert.throws(()=>parseReview("atlas",{...initial,...change}));
  }
});

test("only actions for the displayed offers, round, goal and mode are enabled",()=>{
  assert.ok(offered(initial,allow));
  assert.ok(offered(initial,{...allow,payload:{allow:true,always:"exact"}}));
  const mode={kind:"mode",id:"c1",payload:{mode:"host"}};
  for (const action of [mode,{...allow,id:"p2"},{...allow,payload:{allow:true,always:"all"}},
      {kind:"plan",id:"p2",payload:{round:2,action:"approve"}},
      {kind:"worker",id:"p3",payload:{action:"approve",agent:"codex",model:"test",effort:""}},
      {kind:"asks",id:"c1",payload:{level:"auto"}},{kind:"goal",id:"c1",payload:{action:"resume"}},
      {...stop,id:"c2"}]) assert.equal(offered(initial,action),false);
  assert.ok(offered({...initial,busy:false},mode));
  assert.equal(offered({...initial,write:false},stop),false);
});

test("only same-origin loopback accepts requests, with an explicit token and no ambient authority",async t=>{
  const calls=[];
  const location=Object.getOwnPropertyDescriptor(globalThis,"location");
  t.after(()=>{if (location) Object.defineProperty(globalThis,"location",location);else delete globalThis.location;});
  let status=200;
  t.mock.method(globalThis,"fetch",async(path,options)=>{
    calls.push({path,options});
    return Response.json(options.method==="POST"?{ok:true}:initial,{status});
  });
  const signal=new AbortController().signal;
  for (const origin of ["file:///tmp/sample","https://example.com","http://localhost.example:5555"]) {
    globalThis.location=new URL(origin);
    await assert.rejects(decisionApi.read("atlas",signal));
  }
  globalThis.location=new URL("http://127.0.0.1:1234/");
  await assert.rejects(decisionApi.read("../other",signal));
  await assert.rejects(decisionApi.apply({...initial,write:false},allow,signal),Refused);
  assert.equal(calls.length,0);
  const review=await decisionApi.read("atlas",signal);
  await decisionApi.apply(review,allow,signal);
  assert.equal(calls.length,2);
  assert.equal(calls[0].options.headers["X-Baton-CSRF"],undefined);
  const {path,options}=calls[1];
  assert.equal(path,"/api/pilot-decisions/atlas");
  assert.deepEqual(JSON.parse(options.body),{chat:initial.chat,revision:7,...allow});
  assert.equal(options.headers["X-Baton-CSRF"],initial.csrf);
  assert.equal(options.mode,"same-origin");
  assert.equal(options.redirect,"error");
  assert.equal(options.credentials,"omit");
  assert.equal(options.referrerPolicy,"no-referrer");
  status=403;
  await assert.rejects(decisionApi.apply(review,allow,signal),Refused);
  status=409;
  await assert.rejects(decisionApi.apply(review,allow,signal),Outdated);
  status=404;
  assert.equal(await decisionApi.read("atlas",signal),null);
});

test("only one decision can be sent while a newer workspace read supersedes the first confirmation",async()=>{
  const first=Promise.withResolvers(),newest=Promise.withResolvers(),started=Promise.withResolvers();
  let reads=0,posts=0;
  const session=new ReviewSession({
    read:async()=>{if (++reads===1) return initial;started.resolve();return reads===2?first.promise:newest.promise;},
    apply:async()=>{posts++;},
  },"atlas");
  await session.refresh();
  const saving=session.submit(initial,allow);
  await started.promise;
  const replacement=session.refresh();
  first.resolve(initial);
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(session.snapshot().pending);
  await session.submit(initial,allow);
  newest.resolve(accepted);
  await Promise.all([replacement,saving]);
  await session.submit(initial,allow);
  assert.equal(posts,1);
  assert.equal(session.snapshot().status,"decisionSaved");
  assert.equal(session.snapshot().review,accepted);
});

test("Stop preempts an unconfirmed decision and cannot be overwritten by a late denial",async()=>{
  const blocked=Promise.withResolvers(),sent=[];
  let current=initial;
  const session=new ReviewSession({
    read:async()=>current,
    apply:async(_,action)=>{
      sent.push(action);
      if (action===allow) return blocked.promise;
      current={...accepted,busy:false,cards:[]};
    },
  },"atlas");
  await session.refresh();
  const first=session.submit(initial,allow);
  await session.submit(initial,stop);
  blocked.reject(new Outdated());
  await first;
  assert.deepEqual(sent,[allow,stop]);
  assert.equal(session.snapshot().status,"decisionStopped");
  assert.equal(session.snapshot().review.busy,false);
});

test("failed refresh blocks actions and recovery never posts again",async()=>{
  let posts=0,read=0;
  const session=new ReviewSession({
    read:async()=>{if(++read===2) throw new Error("offline");return read===3?accepted:initial;},
    apply:async()=>{posts++;throw new Error("no reply");},
  },"atlas");
  await session.refresh();
  await session.submit(initial,allow);
  assert.ok(session.snapshot().stale);
  await session.submit(initial,allow);
  await session.refresh();
  assert.equal(session.snapshot().status,"decisionUnknown");
  assert.equal(session.snapshot().stale,false);
  await session.refresh();
  assert.ok(session.snapshot().stale);
  assert.equal(session.snapshot().review,accepted);
  assert.equal(posts,1);
});

test("switching parent cancels work and late acknowledgements cannot repopulate the old view",async()=>{
  const pending=Promise.withResolvers();
  let request,reads=0;
  const session=new ReviewSession({
    read:async()=>{reads++;return initial;},
    apply:async(_,action,signal)=>{request=signal;return pending.promise;},
  },"atlas");
  const close=session.subscribe(()=>{});
  await session.refresh();
  const saving=session.submit(initial,allow);
  close();
  assert.ok(request.aborted);
  pending.resolve();
  await saving;
  assert.deepEqual(session.snapshot(),{});
  assert.equal(reads,1);
});

test("offline Stop keeps only the visible fragment and never adds an empty turn",async()=>{
  const replay=new SampleReplay();
  replay.start("first","second");
  replay.stop();
  assert.equal(replay.added,0);
  replay.start("first","second");
  const cursor=replay.page([],0).session;
  const controller=new AbortController();
  const stream=replay.feed({...cursor,next:0},controller.signal,()=>{});
  replay.stop();
  controller.abort();
  await stream;
  assert.deepEqual(replay.page([],0).messages.map(m=>m.text),["first"]);
  assert.equal(replay.added,1);
});
