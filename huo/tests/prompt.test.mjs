import {test} from "node:test";
import assert from "node:assert/strict";
import {accepts,serializePrompt} from "../src/prompt.ts";
import {mention,splitPromptIntoComposerSegments} from "../src/references.ts";

test("the prompt stays plain and file mentions match Huo's quoted paths",async()=>{
  const text=["Read",mention("src/app.ts"),mention("docs/my notes.md"),"a@b.test"].join(" ");
  assert.equal(text,'Read @src/app.ts @"docs/my notes.md" a@b.test');
  assert.throws(()=>mention('broken"'));
  const prompt=await serializePrompt(text,[],"context\nline 2");
  assert.equal(prompt.text,"> context\n> line 2\n\n"+text);
  assert.deepEqual(prompt.references,["src/app.ts","docs/my notes.md"]);
  const segments=splitPromptIntoComposerSegments(text);
  assert.equal(segments.map(s=>s.source??s.text).join(""),text);
  assert.deepEqual(segments.filter(s=>s.type==="mention").map(s=>s.path),prompt.references);
});

test("in-memory attachments project to images, text and strictly local binary handles",async()=>{
  const files=[
    new File(["pic"],"pic.png",{type:"image/png"}),
    new File(["document"],"a.txt"),
    new File(["data"],"b.bin"),
  ];
  assert.deepEqual(await serializePrompt("",files),{
    text:"",references:[],images:["data:image/png;base64,cGlj"],
    documents:[{name:"a.txt",kind:"text",text:"document"}],
    files:[{name:"b.bin",token:"tab-2",size:4}],
  });
  assert.equal((await serializePrompt("",Array(6).fill(files[1]))).documents.length,5);
});

test("reject unreadable, oversized and excessive attachments without dropping the rest",async()=>{
  assert.equal(accepts([{type:"",size:50*1024*1024}]),true);
  assert.equal(accepts([{type:"",size:50*1024*1024+1}]),false);
  assert.equal(accepts([{type:"image/webp",size:4*1024*1024+1}]),false);
  await assert.rejects(serializePrompt("  ",[]));
  await assert.rejects(serializePrompt("text",Array(11).fill(new File(["a"],"a"))));
  await assert.rejects(serializePrompt("draft",[{name:"a.txt",size:3,text:async()=>{throw Error("disk")}}]),/disk/);
});
