import assert from "node:assert/strict";
import test from "node:test";
import {history, messages, Missing} from "../src/adapter.ts";
import {earlierCount, findEarlier, samplePage} from "../src/sampleTimeline.ts";

const id = "pilot-a";
const updated = 1_798_344_000;

test("the portable sample generates a recent tail and twelve disjoint older pages", ()=>{
  const recent = Array.from({length:16}, (_,index)=>"Recent message "+index);
  let rows = samplePage(id,recent,updated);
  assert.deepEqual(rows.map(m=>m.content),recent);
  assert.equal(rows.at(-1).created_at,updated);
  assert.equal(rows[0].id,1201);
  assert.equal(earlierCount(id),1200);
  for (let i=0; i<12; i++) {
    const page = samplePage(id,recent,updated,rows[0].id);
    assert.equal(page.length,100);
    rows = [...page,...rows];
  }
  assert.deepEqual(rows.map(m=>m.id),Array.from({length:1216},(_,i)=>i+1));
  assert.equal(rows[0].content,"Where did we put the amber lighthouse?");
  assert.equal(findEarlier(id,"amber lighthouse"),rows[0].content);
  assert.equal(findEarlier("pilot-b","amber lighthouse"),undefined);
  assert.deepEqual(samplePage(id,recent,updated,1),[]);
  assert.deepEqual(samplePage("pilot-empty",[],updated),[]);
  assert.equal(samplePage("pilot-b",["Hello","Hi"],updated,2)[0].content,"Hello");
  assert.throws(()=>samplePage("pilot-b",["Hello","Hi"],updated,1201));
});

test("saved message IDs must be positive and increasing, with optional times in seconds", ()=>{
  const item = {id:3,role:"assistant",content:"Hello",created_at:updated+0.125};
  const page = list=>messages(id,{id,messages:list});
  assert.deepEqual(page([item]),[{id:3,role:"assistant",text:"Hello",at:updated+0.125}]);
  assert.equal(page([{...item,created_at:Infinity}])[0].at,0);
  assert.equal(page([item,{...item,id:17}]).length,2);
  for (const key of [0,-5,2.4,Number.MAX_SAFE_INTEGER+1]) assert.throws(()=>page([{...item,id:key}]));
  for (const key of [2,3]) assert.throws(()=>page([item,{...item,id:key}]));
});

test("older reads accept only the selected cursor and conversation, respecting cancellation", async t=>{
  const control = new AbortController();
  const {signal} = control;
  const item = {id:17,role:"user",content:"Hello",created_at:updated};
  const page = {id,before:19,messages:[item]};
  const fetch = t.mock.method(globalThis,"fetch",async (path,options)=>{
    assert.equal(path,"/api/chat-threads/pilot-a/messages?before=19");
    assert.equal(options.signal,signal);
    assert.equal(options.mode,"same-origin");
    assert.equal(options.method ?? "GET","GET");
    assert.equal(options.redirect,"error");
    assert.equal(options.cache,"no-store");
    return Response.json(page);
  });
  const read = ()=>history.older(id,19,signal);
  for (const bad of [0,-1,1.2,"19&limit=200",Number.MAX_SAFE_INTEGER+1]) {
    await assert.rejects(()=>history.older(id,bad,signal));
  }
  await assert.rejects(()=>history.older("a/card",19,signal));
  assert.equal(fetch.mock.callCount(),0);
  assert.deepEqual(await read(),[{id:17,role:"user",text:"Hello",at:updated}]);
  for (const change of [{id:"other"},{before:30},{messages:[{...item,id:19}]},
    {messages:[{...item,id:20}]},{messages:Array(101).fill(item)}]) {
    fetch.mock.mockImplementationOnce(async ()=>Response.json({...page,...change}));
    await assert.rejects(read);
  }
  fetch.mock.mockImplementationOnce(async ()=>new Response(null,{status:404}));
  await assert.rejects(read,Missing);
  fetch.mock.mockImplementationOnce(async ()=>({ok:true,async json(){control.abort();return page;}}));
  await assert.rejects(read,{name:"AbortError"});
  await assert.rejects(read,{name:"AbortError"});
  assert.equal(fetch.mock.callCount(),8);
});
