import assert from "node:assert/strict";
import test from "node:test";
import {GitBook} from "../src/gitBook.ts";
import {sampleGitWorkspace} from "../src/gitWorkspace.ts";
import {parsePlace,href} from "../src/routes.ts";

test("the address contains only the exercise ID",()=>{
  for(const id of ["atlas","beacon","folder"]) {
    const place={view:"git",id};
    assert.deepEqual(parsePlace(new URL("file:///sample.html"+href(place))),place);
  }
  for(const id of ["unknown","constructor","atlas/more","../atlas","%2fother"])
    assert.equal(parsePlace(new URL("file:///sample.html#git/"+id)).view,"missing");
});

test("rooms isolate target, pending commit, duplicate click and late completion",async()=>{
  const mock=sampleGitWorkspace();
  let requests=0;
  const gate=Promise.withResolvers();
  const book=new GitBook({...mock,async act(...args){
    requests++;
    await gate.promise;
    return mock.act(...args);
  }});
  const atlas=book.room("atlas"),beacon=book.room("beacon");
  await Promise.all([atlas.refresh(),beacon.refresh()]);
  const {revision}=atlas.get().state;
  atlas.edit("local:layout","Update");
  assert.equal(book.pending(),true);
  assert.equal(beacon.draft("local:layout"),"");
  assert.equal(atlas.draft("copy:layout"),"");
  const input={action:"commit",paths:["docs/guide.md"],message:"Update"};
  const pending=atlas.apply(revision,"local",input);
  await atlas.apply(revision,"local",input);
  assert.equal(requests,1);
  gate.resolve();
  await pending;
  assert.equal(book.pending(),false);
  assert.equal(atlas.get().state.local.subject,"Update");
  assert.equal(beacon.get().state.local.branch,"arrivals");
  await atlas.apply(revision,"local",input);
  assert.equal(requests,1);
});

test("a stale write requires a fresh read and an explicit new action",async()=>{
  const mock=sampleGitWorkspace(),atlas=new GitBook(mock).room("atlas");
  await atlas.refresh();
  const {revision}=atlas.get().state;
  await mock.act("atlas",revision,"local",{action:"script"});
  await atlas.apply(revision,"local",{action:"script"});
  assert.equal(atlas.get().error,"gitStale");
  await atlas.refresh();
  assert.equal(atlas.get().state.checks,1);
  assert.equal(atlas.get().error,undefined);
});

test("an interrupted refresh after a conflict resumes on return without replaying the command",async()=>{
  const mock=sampleGitWorkspace(),atlas=new GitBook(mock).room("atlas");
  const off=atlas.subscribe(()=>{});
  await atlas.refresh();
  const {revision}=atlas.get().state;
  await mock.act("atlas",revision,"local",{action:"script"});
  await atlas.apply(revision,"local",{action:"script"});
  const pending=atlas.refresh();
  off();
  await pending;
  const done=Promise.withResolvers();
  const release=atlas.subscribe(()=>{if(!atlas.get().busy) done.resolve();});
  atlas.open();
  await done.promise;
  assert.equal(atlas.get().error,undefined);
  assert.equal(atlas.get().state.checks,1);
  release();
});

test("the last reader leaving cancels a read, not a pending write",async()=>{
  const mock=sampleGitWorkspace(),gate=Promise.withResolvers();
  const atlas=new GitBook({...mock,async read(project,signal){
    await gate.promise;
    return mock.read(project,signal);
  }}).room("atlas");
  const off=atlas.subscribe(()=>{});
  const pending=atlas.refresh();
  off();
  gate.resolve();
  await pending;
  assert.deepEqual(atlas.get(),{target:"local",busy:undefined});
  await atlas.refresh();
  const unsub=atlas.subscribe(()=>{});
  const applying=atlas.apply(atlas.get().state.revision,"local",{action:"script"});
  unsub();
  await applying;
  assert.equal(atlas.get().state.checks,1);
});
