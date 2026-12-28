import test from "node:test";
import assert from "node:assert/strict";
import {intake,sharedDraft,messageText} from "../src/intake.ts";
import {TurnSession} from "../src/turns.ts";
import {turnApi} from "../src/turnApi.ts";
import {SampleTurns} from "../src/sampleTurns.ts";

test("clipboard and share input is inert, deduplicated and bounded",()=>{
  assert.equal(intake("a\r\nb\u202ec").text,"a\nbc");
  assert.ok(intake("a\u200bb").hidden);
  assert.equal(intake("x".repeat(120001)),"pasteLimit");
  assert.equal(intake("API_"+"KEY = "+"example".repeat(4)),"pasteSensitive");
  assert.equal(sharedDraft({title:"Short",text:"Short",url:"",files:[]}).text,"Short");
  assert.equal(sharedDraft({title:"",text:"",url:"",files:["bad"]}),"sharedLost");
  assert.equal(sharedDraft(null),"sharedLost");
});

test("recovery strips exactly the automatic file labels",()=>{
  const files=[new File(["abc"],"a"),new File(["b"],"b")];
  const labels="[a]\n[b]";
  assert.equal(messageText(labels,files),"");
  assert.equal(messageText(labels+"\n"+labels,files),labels);
  assert.equal(messageText("Keep [a]",files),"Keep [a]");
  assert.equal(messageText(labels),labels);
});

test("one local file follows its queued message and never a reviewed handoff",async()=>{
  const source=new SampleTurns(()=>[]);
  const session=new TurnSession(source,"beacon");
  source.start();
  await session.refresh();
  const file=new File(["data"],"a.txt");
  const act=(action,text="",target="",files)=>session.submit(session.snapshot().data,action,text,target,undefined,files);
  await act("send","start");
  await act("queue","[a.txt]","",[file]);
  const key=source.page.data.queue[0].attachmentId;
  assert.ok(key);
  await act("finish","done");
  assert.equal(source.page.messages.at(-1).attachmentId,key);
  assert.equal(session.files(key)[0],file);
  await act("finish","done");
  await act("handoff","note","claude-code");
  assert.equal(source.page.messages[0].attachmentId,undefined);
  assert.equal(new TurnSession(source,"other").files(key),undefined);
});

test("an unsupported route or too-large file cannot silently turn into a text send",async()=>{
  const source=new SampleTurns(()=>[]);
  const session=new TurnSession(source,"beacon");
  source.start();
  await session.refresh();
  for(const [action,size] of [["helper",5],["send",4*1024*1024+1]]) {
    await session.submit(session.snapshot().data,action,"message","",undefined,[{size}]);
    assert.equal(session.snapshot().error,"turnInvalid");
    assert.equal(source.page.data.revision,1);
  }
});

test("a mismatched file digest cannot clear a pending request",async t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,"location");
  t.after(()=>{if(previous) Object.defineProperty(globalThis,"location",previous);else delete globalThis.location;});
  globalThis.location=new URL("http://127.0.0.1:3333");
  const file=new File(["abc"],"a.txt");
  const intent={action:"send",target:"",revision:1,text:"[a.txt]",once:crypto.randomUUID(),files:[file]};
  t.mock.method(globalThis,"fetch",async()=>Response.json({thread:"a",
    receipt:{...intent,files:[{name:file.name,digest:"different"}]}}));
  await assert.rejects(turnApi.confirmed("a",intent,new AbortController().signal));
});
