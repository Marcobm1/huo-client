import assert from "node:assert/strict";
import test from "node:test";
import {readResources,resources} from "../src/resources.ts";
import {sampleResources} from "../src/sampleResources.ts";

const sample = await sampleResources.list(new AbortController().signal);
const [file] = sample.files;
const [task] = sample.tasks;

test("offline resources have the same schema and perform no network reads", async t => {
  const fetch = t.mock.method(globalThis,"fetch",async () => { throw new Error("Unexpected request"); });
  const control = new AbortController();
  const copy = await sampleResources.list(control.signal);
  assert.deepEqual(readResources(copy),sample);
  assert.deepEqual(copy.tasks.map(t=>t.id),["pilot-review","pilot-notes"]);
  assert.deepEqual(copy.files.map(f=>f.id),["pilot-guide","pilot-keys"]);
  control.abort();
  await assert.rejects(() => sampleResources.list(control.signal),{name:"AbortError"});
  assert.equal(fetch.mock.callCount(),0);
});

test("only typed navigation data survives projection", () => {
  const action = {action:"run",url:"https://invalid.example",command:"run",extra:"ignored"};
  assert.deepEqual(readResources({
    tasks:[{...task,...action}],files:[{...file,...action}],commands:[action],
  }),{tasks:[task],files:[file]});
  assert.throws(() => readResources({...sample,tasks:[task,task]}));
  assert.throws(() => readResources({...sample,files:[file,file]}));
  assert.throws(() => readResources({...sample,tasks:[{...task,status:"run"}]}));
  assert.throws(() => readResources({...sample,tasks:[{...task,threadId:"../agents"}]}));
  assert.throws(() => readResources({...sample,files:[{...file,id:"x?path=y"}]}));
  assert.throws(() => readResources({...sample,files:[{...file,excerpt:"x".repeat(4097)}]}));
  for (const path of [null,"","..","docs/./file","docs//file","docs/../secret","/tmp/x","C:\\temp\\x",
    "https://invalid.example","docs%2Fsecret","x#frag","file?run"]) {
    assert.throws(() => readResources({...sample,files:[{...file,path}]}));
  }
});

test("loopback fetch has one fixed target and rejects cancellation before or during a read", async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis,"location");
  function location(url) {
    Object.defineProperty(globalThis,"location",{value:new URL(url),configurable:true});
  }
  t.after(() => {
    if (previous) Object.defineProperty(globalThis,"location",previous);
    else delete globalThis.location;
  });
  const controller = new AbortController();
  const {signal} = controller;
  const fetch = t.mock.method(globalThis,"fetch",async (path,options) => {
    assert.equal(path,"/api/pilot-resources");
    assert.equal(options.signal,signal);
    assert.equal(options.method ?? "GET","GET");
    assert.equal(options.mode,"same-origin");
    assert.equal(options.redirect,"error");
    assert.equal(options.cache,"no-store");
    assert.equal(options.credentials,"omit");
    return Response.json(sample);
  });
  for (const url of ["https://127.0.0.1.example/", "file://127.0.0.1/preview.html"]) {
    location(url);
    await assert.rejects(() => resources.list(signal),/loopback/);
  }
  assert.equal(fetch.mock.callCount(),0);
  location("http://127.0.0.1/chat/pilot-a");
  assert.deepEqual(await resources.list(signal),sample);
  fetch.mock.mockImplementationOnce(async () => new Response(null,{status:503}));
  await assert.rejects(() => resources.list(signal),/503/);
  fetch.mock.mockImplementationOnce(async () => ({
    ok:true, async json() {controller.abort(); return sample;},
  }));
  await assert.rejects(() => resources.list(signal),{name:"AbortError"});
  await assert.rejects(() => resources.list(signal),{name:"AbortError"});
  assert.equal(fetch.mock.callCount(),3);
});
