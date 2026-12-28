import assert from "node:assert/strict";
import test from "node:test";
import {history,snapshot} from "../src/adapter.ts";
import {follow,Turn} from "../src/live.ts";
import {networkFeed} from "../src/networkFeed.ts";
import {stitch,prefixBefore} from "../src/recovery.ts";

const frame=(seq,text,extra={})=>({id:String(seq),event:"message",data:JSON.stringify({seq,type:"text",text,...extra})});
const session={id:"agent-a",after:3};
const setup=t=>{
  const before=Object.getOwnPropertyDescriptor(globalThis,"location");
  const visit=url=>Object.defineProperty(globalThis,"location",{value:new URL(url),configurable:true});
  t.after(()=>{if (before) Object.defineProperty(globalThis,"location",before);else delete globalThis.location;});
  visit("http://127.0.0.1:8000");
  return visit;
};

test("live is opt-in, sessions belong to one thread and an idle tail stays closed",async t=>{
  const raw={id:"a",messages:[],msg_count:0};
  const live={...session,thread_id:"a",busy:false,alive:true,events:3};
  const read=changes=>snapshot("a",{...raw,live:{...live,...changes}});
  assert.equal(read({}).session,undefined);
  assert.deepEqual(read({busy:true}).session,session);
  assert.deepEqual(read({events:4}).session,session);
  for (const invalid of [{thread_id:"b"},{id:"../b"},{after:-1},{after:4},{events:2.5},{alive:1}]) {
    assert.throws(()=>read({busy:true,...invalid}));
  }
  assert.throws(()=>snapshot("a",{...raw,msg_count:-1}));
  setup(t);
  const mock=t.mock.method(globalThis,"fetch",async()=>Response.json({threads:[]}));
  let counts;
  const list=()=>history.list(new AbortController().signal,false,false,x=>counts=x);
  await list();
  assert.equal(counts.live,undefined);
  mock.mock.mockImplementationOnce(async()=>Response.json({threads:[]},{headers:{"X-Huo-Pilot-Live":"1"}}));
  await list();
  assert.equal(counts.live,true);
});

test("strict ids, duplicate suppression, correction, tool updates and no raw thought",()=>{
  const turn=new Turn(session);
  assert.equal(turn.accept(frame(2,"old")),"duplicate");
  turn.accept(frame(3,"hello world"));
  turn.accept(frame(3,"duplicate"));
  assert.throws(()=>turn.accept(frame(5,"gap")),/Missing/);
  assert.throws(()=>turn.accept({...frame(4,"wrong"),id:"3"}));
  assert.throws(()=>turn.accept(frame(4,"other",{chat_id:"agent-b"})));
  assert.throws(()=>turn.accept(frame(4,"invalid",{undo:99})));
  assert.equal(turn.next,4);
  turn.accept(frame(4,"atlas",{undo:5}));
  turn.accept(frame(5,"private",{type:"thought"}));
  turn.accept(frame(6,"",{type:"tool",id:"a",title:"Read files",status:"pending",input:"private"}));
  turn.accept(frame(7,"",{type:"tool",id:"a",status:"completed"}));
  assert.equal(turn.preview().text,"hello atlas");
  assert.deepEqual(turn.preview().work,[{kind:"tool",label:"Read files",detail:"completed"}]);
  assert.equal(turn.accept({event:"ping",data:"{}"}),"ping");
  assert.equal(turn.accept({event:"idle",data:"{}"}),"idle");
  assert.equal(turn.next,8);
});

test("a correction counts Python characters even across UTF-16 pairs",()=>{
  const turn=new Turn(session);
  turn.accept(frame(3,"abc\u{1D11E}x"));
  assert.throws(()=>turn.accept(frame(4,"bad",{undo:6})));
  assert.equal(turn.next,4);
  turn.accept(frame(4,"d",{undo:2}));
  assert.equal(turn.text,"abcd");
});

test("SSE decodes split UTF-8, ignores comments and never accepts a partial final event",async t=>{
  const visit=setup(t);
  const data=new TextEncoder().encode(':keepalive\r\n\r\nid: 3\r\ndata: {"seq":3,\r\ndata: "text":"cañón","type":"text"}\r\n\r\nid: 4\ndata: {}');
  const get=t.mock.method(globalThis,"fetch",async(url,options)=>{
    assert.equal(url,"/api/agents/agent-a/events?after=3");
    assert.equal(options.headers["Last-Event-ID"],"2");
    assert.equal(options.credentials,"omit");
    assert.equal(options.redirect,"error");
    assert.equal(options.mode,"same-origin");
    return new Response(new ReadableStream({start(stream){
      for (const byte of data) stream.enqueue(Uint8Array.of(byte));
      stream.close();
    }}),{headers:{"Content-Type":"text/event-stream; charset=utf-8"}});
  });
  const result=new Turn(session);
  const read=cursor=>networkFeed(cursor,new AbortController().signal,f=>result.accept(f));
  await read(result);
  assert.equal(result.next,4);
  assert.equal(result.text,"cañón");
  await assert.rejects(read({id:"a/b",next:1}));
  await assert.rejects(read({id:"a",next:-1}));
  visit("https://127.0.0.1.invalid");
  await assert.rejects(read(result));
  assert.equal(get.mock.callCount(),1);
});

test("a bad MIME type or oversized frame is never displayed",async t=>{
  setup(t);
  const mock=t.mock.method(globalThis,"fetch",async()=>new Response("data: private\n\n"));
  const events=[];
  const read=()=>networkFeed(undefined,new AbortController().signal,f=>events.push(f));
  await assert.rejects(read(),/unavailable/);
  mock.mock.mockImplementationOnce(async()=>new Response("data: "+"x".repeat(1_048_576),{headers:{"Content-Type":"text/event-stream"}}));
  await assert.rejects(read(),/Oversized/);
  assert.deepEqual(events,[]);
});

test("a silent transport resumes at the next event and cannot publish after cleanup",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const requests=[];
  const feed=(cursor,signal,receive)=>new Promise(resolve=>requests.push({cursor,signal,receive,resolve}));
  const turn=new Turn(session);
  let failures=0;
  const stop=follow(feed,turn,f=>turn.accept(f),()=>failures++);
  requests[0].receive(frame(3,"A"));
  t.mock.timers.tick(39_999);
  requests[0].receive({event:"ping",data:"{}"});
  t.mock.timers.tick(39_999);
  assert.equal(failures,0);
  t.mock.timers.tick(1);
  assert.equal(failures,1);
  assert.ok(requests[0].signal.aborted);
  t.mock.timers.tick(500);
  assert.deepEqual(requests[1].cursor,{id:"agent-a",next:4});
  requests[0].receive(frame(4,"late"));
  requests[1].receive(frame(4,"B"));
  requests[1].receive({event:"idle",data:"{}"});
  assert.ok(requests[1].signal.aborted);
  for (const req of requests) req.resolve();
  await Promise.resolve();
  t.mock.timers.tick(90_000);
  assert.equal(requests.length,2);
  stop();
  requests[1].receive(frame(5,"stale"));
  assert.equal(turn.text,"AB");
});

test("after a long sleep stitch the missing history with bounded, exclusive pages",async()=>{
  const all=Array.from({length:380},(_,i)=>({id:3*i+1,role:"assistant",text:"entry "+i,at:0}));
  const older=async(id,before)=>all.filter(m=>m.id<before).slice(-100);
  const signal=new AbortController().signal;
  const old={total:150,messages:all.slice(102,150)};
  const next={total:380,messages:all.slice(-48)};
  const combined=await stitch("a",old,next,older,signal);
  assert.deepEqual(combined.messages,all.slice(102));
  assert.equal(combined.messages[0],old.messages[0]);
  assert.deepEqual(prefixBefore(all.slice(2,106),combined.messages,380),all.slice(2,102));
  await assert.rejects(stitch("a",old,next,async()=>[],signal),/bridge/);
  await assert.rejects(stitch("a",old,next,older,AbortSignal.abort()),{name:"AbortError"});
  const stable=await stitch("a",combined,next,older,signal);
  assert.equal(stable.messages,combined.messages);
});
