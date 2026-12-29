import test from "node:test";
import assert from "node:assert/strict";
import {HelperBook} from "../src/helperBook.ts";
import {sampleHelpers} from "../src/helperWorkspace.ts";

function ready(scope){
  return new Promise(resolve=>{
    const stop=scope.subscribe(()=>{
      const view=scope.get();
      if(view.data && !view.busy){stop();resolve(view.data);}
    });
    scope.refresh();
  });
}

test("late replies cannot clear a different helper's draft or allow a duplicate save",async()=>{
  const inner=sampleHelpers();
  const calls=[];
  let release;
  const gate=new Promise(resolve=>{release=resolve;});
  const books=new HelperBook({async request(input,signal){
    if(input.action==="note"){
      calls.push(input.helper);
      await gate;
    }
    return inner.request(input,signal);
  }});
  const {reviewer,writer}=books;
  const [a,b]=await Promise.all([ready(reviewer),ready(writer)]);
  const note={action:"note",text:"A note"};
  reviewer.draft.text=writer.draft.text=note.text;
  const pending=reviewer.change(a,note);
  assert.equal(books.pending(),true);
  assert.equal(await reviewer.change(a,note),undefined);
  assert.equal(await writer.change(a,note),undefined);
  assert.equal((await writer.change(b,{action:"alerts",enabled:true})).alerts,true);
  release();
  assert.equal((await pending).notes[0].text,note.text);
  assert.deepEqual(calls,["reviewer"]);
  assert.equal(books.pending(),false);
  assert.equal(reviewer.draft.text,"");
  assert.equal(writer.draft.text,note.text);
  assert.deepEqual(writer.get().data.notes,[]);
  assert.equal(reviewer.get().data.alerts,false);
});

test("reconciliation preserves newer edits and rejects detached views",async()=>{
  const {reviewer}=new HelperBook(sampleHelpers());
  const before=await ready(reviewer);
  const pending=reviewer.change(before,{action:"note",text:"Original"});
  reviewer.draft.text="A new draft";
  await pending;
  assert.equal(reviewer.draft.text,"A new draft");
  assert.equal(await reviewer.change(before,{action:"alerts",enabled:true}),undefined);
  assert.equal(reviewer.get().data.alerts,false);
});

test("teardown forgets both drafts and drops outstanding snapshots",async()=>{
  const books=new HelperBook(sampleHelpers());
  const stop=books.start();
  const a=await ready(books.reviewer);
  books.reviewer.draft.text="Unsent";
  books.writer.draft.text="Another";
  const pending=books.reviewer.change(a,{action:"skill",id:"focus",enabled:true});
  stop();
  await pending;
  for(const scope of [books.reviewer,books.writer]){
    assert.equal(scope.draft.text,"");
    assert.deepEqual(scope.get(),{});
  }
});
