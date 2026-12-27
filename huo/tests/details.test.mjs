import assert from "node:assert/strict";
import test from "node:test";
import {details, readDetails} from "../src/details.ts";
import {sampleDetails} from "../src/sampleDetails.ts";

const sample = await sampleDetails.read("pilot-a",new AbortController().signal);

test("offline details keep all four pulls and each decision on its own worker", async t => {
  const calls = t.mock.method(globalThis,"fetch",async ()=>{throw new Error("Unexpected request");});
  const controller = new AbortController();
  const read = async id => readDetails(id,await sampleDetails.read(id,controller.signal));
  const first = await read("pilot-a");
  assert.deepEqual(first,sample);
  assert.deepEqual(first.pulls.map(p=>p.number),[42,43,44,45]);
  assert.deepEqual([first.added,first.removed],[158,48]);
  const [done,waiting] = first.workers;
  assert.equal(done.pull.checks,"passed");
  assert.equal(done.decision,"");
  assert.equal(waiting.pull,null);
  assert.equal(waiting.status,"waiting");
  assert.equal(waiting.decision,"Approve the updated mobile snapshots?");
  const second = await read("pilot-b");
  assert.deepEqual(second.pulls,[]);
  assert.deepEqual(second.workers.map(w=>w.id),["pilot-notes"]);
  const id = "pilot-empty";
  assert.deepEqual(await read(id),{id,pulls:[],workers:[],added:0,removed:0});
  controller.abort();
  await assert.rejects(()=>read(id),{name:"AbortError"});
  assert.equal(calls.mock.callCount(),0);
});

test("details reject a crossed thread, stale pulls, invalid counters and decisions", () => {
  const extra = {url:"https://invalid.example",action:"approve",options:["approve"]};
  const copy = {...sample,...extra,pulls:sample.pulls.map(p=>({...p,...extra})),
    workers:sample.workers.map(w=>({...w,...extra,pull:w.pull ? {...w.pull,...extra}:null}))};
  assert.deepEqual(readDetails(sample.id,copy),sample);
  assert.throws(()=>readDetails("pilot-b",sample));
  for (const change of [
    d=>d.workers[1].id = d.workers[0].id,
    d=>d.workers[0].id = "../worker",
    d=>d.workers[1].pull = d.pulls[0],
    d=>d.workers[1].status = "done",
    d=>d.workers[1].decision = "",
    d=>d.workers[0].added = -1,
    d=>d.workers[0].removed = 0.5,
    d=>d.added++,
    d=>d.pulls[0].merged = 1,
    d=>d.pulls[0].checks = "failed",
    d=>d.pulls[0].checks = "unverified",
    d=>d.pulls.pop(),
  ]) {
    // JSON gives the list and the worker independent copies of each pull.
    const bad = JSON.parse(JSON.stringify(sample));
    change(bad);
    assert.throws(()=>readDetails(sample.id,bad));
  }
});

test("details use an abortable, loopback-only read and verify the response identity", async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis,"location");
  function location(url) {
    Object.defineProperty(globalThis,"location",{value:new URL(url),configurable:true});
  }
  t.after(()=>{
    if (previous) Object.defineProperty(globalThis,"location",previous);
    else delete globalThis.location;
  });
  const control = new AbortController();
  const read = (id = sample.id) => details.read(id,control.signal);
  const calls = t.mock.method(globalThis,"fetch",async (path,options)=>{
    assert.equal(path,"/api/pilot-details/pilot-a");
    assert.equal(options.signal,control.signal);
    assert.equal(options.method ?? "GET","GET");
    assert.equal(options.mode,"same-origin");
    assert.equal(options.redirect,"error");
    assert.equal(options.cache,"no-store");
    assert.equal(options.credentials,"omit");
    return Response.json(sample);
  });
  for (const url of ["https://127.0.0.1.invalid/","file://127.0.0.1/index.html"]) {
    location(url);
    await assert.rejects(()=>read(),/loopback/);
  }
  location("http://127.0.0.1/chat/pilot-a");
  for (const id of ["../","pilot-a?cmd=run","pilot-a#approval",null]) {
    await assert.rejects(()=>read(id),/details ID/);
  }
  assert.equal(calls.mock.callCount(),0);
  assert.deepEqual(await read(),sample);
  calls.mock.mockImplementationOnce(async ()=>Response.json({...sample,id:"pilot-b"}));
  await assert.rejects(()=>read(),/thread details/);
  calls.mock.mockImplementationOnce(async ()=>new Response(null,{status:503}));
  await assert.rejects(()=>read(),/503/);
  calls.mock.mockImplementationOnce(async ()=>({
    ok:true,async json(){control.abort();return sample;},
  }));
  await assert.rejects(()=>read(),{name:"AbortError"});
  await assert.rejects(()=>read(),{name:"AbortError"});
  assert.equal(calls.mock.callCount(),4);
});
