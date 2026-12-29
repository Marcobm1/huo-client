import assert from "node:assert/strict";
import test from "node:test";
import {readDetails} from "../src/details.ts";
import {sampleDetails} from "../src/sampleDetails.ts";
import {SampleTurns} from "../src/sampleTurns.ts";
import {parseTurns} from "../src/turnApi.ts";
import {allowed} from "../src/turns.ts";

const signal=new AbortController().signal;
const details=await sampleDetails.read("pilot-a",signal);
const user=text=>({role:"user",text});
const assistant=text=>({role:"assistant",text});

test("the snapshot review has a report and still needs a decision",async()=>{
  const {workers}=readDetails("pilot-a",details);
  assert.equal(workers.length,5);
  const [review,access]=workers;
  for (const w of [review,access]) {
    assert.equal(w.lineage.report,"available");
    assert.deepEqual(w.lineage.messages,[user(w.request),assistant(w.summary)]);
  }
  assert.equal(review.id,"pilot-review");
  assert.equal(review.lineage.execution,"done");
  assert.equal(access.id,"pilot-access");
  assert.equal(access.lineage.execution,"waiting");
  assert.ok(access.decision);
  const [notes]=(await sampleDetails.read("pilot-b",signal)).workers;
  assert.equal(notes.lineage.report,"pending");
  assert.deepEqual(notes.lineage.messages,[user(notes.request)]);
});

test("optional worker history rejects invalid or contradictory facts and strips actions",()=>{
  const copy=structuredClone(details);
  delete copy.workers[0].lineage;
  copy.workers[1].lineage.messages.push({role:"system",text:"A note",action:"approve"});
  const parsed=readDetails(copy.id,copy);
  assert.equal(parsed.workers[0].lineage,undefined);
  assert.deepEqual(parsed.workers[1].lineage.messages.at(-1),{role:"system",text:"A note"});
  for(const change of [
    w=>w.lineage=null,
    w=>w.lineage.kind="helper",
    w=>w.lineage.branch="another",
    w=>w.lineage.report="done",
    w=>w.lineage.execution="done",
    w=>w.lineage.messages=[{role:"tool",text:"execute"}],
    w=>w.lineage.messages=[assistant("bad\0text")],
    w=>w.lineage.messages=Array(129).fill(user("many")),
    w=>{w.status=w.lineage.execution="idle";w.decision="";},
  ]){
    const bad=structuredClone(details);
    change(bad.workers[1]);
    assert.throws(()=>readDetails(bad.id,bad));
  }
});

const parse=data=>parseTurns("beacon",{...data,csrf:"test"});
function rehearsal(seed=[user("original request"),assistant("original reply")]) {
  const turns=new SampleTurns(()=>seed.map((m,id)=>({...m,id,at:id})));
  turns.start();
  return async(action,text="",target="")=>{
    const view=turns.page.data;
    const intent={action,text,target,revision:view.revision,once:crypto.randomUUID()};
    await turns.apply(view,intent,signal);
    await turns.apply(view,intent,signal);
    const data=await turns.read("beacon",signal);
    assert.deepEqual(parse(data).relations,data.relations);
    return data;
  };
}

test("helpers stay in their own version, with separate history and stop authority",async()=>{
  const act=rehearsal();
  const prompt="x".repeat(8000);
  const running=await act("helper",prompt);
  const [h]=running.relations;
  assert.equal(h.id,running.helpers[0].id);
  assert.equal(h.model,"");
  assert.equal(h.agent,"");
  assert.deepEqual(h.lineage,{kind:"helper",execution:"running",report:"pending",messages:[user(prompt)]});
  assert.equal(allowed(running,"stopHelper",h.id),true);
  const waiting=structuredClone(running);
  waiting.relations[0].status=waiting.relations[0].lineage.execution="waiting";
  assert.equal(parse(waiting).relations[0].decision,"");
  const fork=await act("fork");
  assert.equal(fork.relations.length,1);
  assert.equal(allowed(fork,"stopHelper",h.id),false);
  await act("switch","","main");
  const stopped=await act("stopHelper","",h.id);
  assert.equal(stopped.helpers.length,0);
  assert.equal(stopped.relations[0].id,h.id);
  assert.deepEqual(stopped.relations[0].lineage,{...h.lineage,execution:"stopped",report:"none"});
  assert.equal(allowed(stopped,"stopHelper",h.id),false);
  assert.equal(h.lineage.execution,"running");
  const failed=structuredClone(stopped);
  const row=failed.relations[0];
  row.status=row.lineage.execution="failed";
  row.summary="Partial findings";
  row.lineage.report="available";
  row.lineage.messages.push(assistant(row.summary));
  assert.deepEqual(parse(failed).relations[0],row);
});

test("stopping one helper keeps the parent and sibling running",async()=>{
  const act=rehearsal();
  const parent=await act("send","private parent prompt","local");
  const first=await act("helper","first");
  const both=await act("helper","second");
  const [a,b]=both.helpers;
  assert.equal(first.helpers[0].id,a.id);
  const stopped=await act("stopHelper","",a.id);
  assert.equal(stopped.chat,parent.chat);
  assert.equal(stopped.busy,true);
  assert.deepEqual(stopped.helpers,[b]);
  assert.deepEqual(stopped.relations.map(h=>h.status),["stopped","working"]);
  assert.doesNotMatch(JSON.stringify(stopped.relations),/private parent prompt/);
  assert.equal(allowed(stopped,"stopHelper",b.id),true);
  assert.equal(allowed(stopped,"stop",""),true);
  assert.equal(allowed({...stopped,write:false},"stopHelper",b.id),false);
});

test("handoffs expose only approved text, and local turns do not change version owners",async()=>{
  const act=rehearsal();
  const handoff=await act("handoff","  Approved\r\nnote  ","claude-code");
  const [version]=handoff.relations;
  assert.equal(version.id,"version-"+handoff.branch);
  assert.equal(version.request,"Approved\nnote");
  assert.deepEqual(version.lineage,{kind:"handoff",from:"codex",to:"claude-code",branch:handoff.branch,
    execution:"idle",report:"none",messages:[user(version.request)]});
  const local=await act("send","private prompt","local");
  assert.equal(local.relations[0].agent,"local");
  assert.equal(local.relations[0].lineage.execution,"running");
  assert.equal((await act("stop")).relations[0].lineage.execution,"stopped");
  await act("resume");
  const answered=await act("finish","private reply");
  assert.equal(answered.relations[0].status,"idle");
  assert.equal(answered.relations[0].lineage.report,"none");
  const fork=await act("fork");
  assert.equal(fork.relations[1].lineage.from,"claude-code");
  assert.equal(fork.relations[1].lineage.to,"claude-code");
  assert.deepEqual(fork.relations[1].lineage.messages,answered.relations[0].lineage.messages);
  const rewind=await act("rewind");
  assert.deepEqual(rewind.relations.map(r=>r.lineage.messages),[[],[],[user(version.request)]]);
  const main=await act("switch","","main");
  assert.doesNotMatch(JSON.stringify(main.relations),/private|Approved|original request/);
  const restored=await act("switch","",handoff.branch);
  assert.deepEqual(restored.relations[0],answered.relations[0]);
  assert.equal(allowed(restored,"switch",version.id),false);
  assert.equal(allowed({...restored,write:false},"switch",fork.branch),false);
});

test("the portable sample keeps the server's helper limits per version",async()=>{
  const act=rehearsal();
  const first=await act("helper","First");
  const second=await act("helper","Second");
  await assert.rejects(act("helper","Third"),{reason:"turnInvalid"});
  await act("stopHelper","",first.helpers[0].id);
  await act("stopHelper","",second.helpers[1].id);
  for(let i=2;i<60;i++) {
    const next=await act("helper","Helper "+i);
    await act("stopHelper","",next.helpers[0].id);
  }
  await assert.rejects(act("helper","Beyond the history limit"),{reason:"turnInvalid"});
  await act("fork");
  assert.equal((await act("helper","Fresh")).helpers.length,1);
});

test("version history is bounded and excludes attachment and work metadata",async()=>{
  const seed=Array.from({length:60},(_,i)=>({...assistant(String(i)),attachmentId:"private",work:[]}));
  const fork=await rehearsal(seed)("fork");
  assert.deepEqual(fork.relations[0].lineage.messages,seed.slice(-48).map(m=>assistant(m.text)));
});

test("turn relations cannot cross versions, impersonate active helpers or supply capabilities",async()=>{
  const act=rehearsal();
  await act("fork");
  await act("handoff","Only the note","claude-code");
  const data=await act("helper","check");
  const copy=structuredClone(data);
  copy.relations[0].write=true;
  copy.relations[1].lineage.command="stop";
  assert.deepEqual(parse(copy).relations,data.relations);
  for (const change of [
    r=>r.push(r[0]),
    r=>r.pop(),
    r=>r[0].id="other",
    r=>r[0].added=1,
    r=>r[0].request="different prompt",
    r=>r[0].lineage.branch="main",
    r=>{r[0].status=r[0].lineage.execution="idle";},
    r=>r[1].lineage.messages=[user("private")],
    r=>r[1].request="private",
    r=>r[1].lineage.branch="wrong",
    r=>r[2].lineage.from="unknown",
    r=>r[2].lineage.to="codex",
    r=>r[2].lineage.kind="fork",
    r=>{r[2].status=r[2].lineage.execution="done";},
  ]) {
    const bad=structuredClone(data);
    change(bad.relations);
    assert.throws(()=>parse(bad));
  }
});
