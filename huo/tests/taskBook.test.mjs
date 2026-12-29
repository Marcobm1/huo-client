import test from "node:test";
import assert from "node:assert/strict";
import {TaskBook} from "../src/taskBook.ts";
import {sampleTasks,TaskFailure} from "../src/taskWorkspace.ts";

const move={action:"move",id:"pilot-notes",index:2,revision:0};

test("a second submit in the same frame cannot reach the transport",async()=>{
  const calls=[],sample=sampleTasks();
  const book=new TaskBook({async request(input,signal){
    calls.push(input.action);
    return sample.request(input,signal);
  }});
  const first=book.write(move);
  assert.equal(book.pending(),true);
  assert.equal(await book.write(move),undefined);
  assert.equal((await first).revision,1);
  assert.deepEqual(calls,["move"]);
  assert.equal(book.pending(),false);
});

test("a stale write refreshes once and preserves the conflict notice without replay",async()=>{
  const calls=[],sample=sampleTasks();
  const snapshot=await sample.request(move,new AbortController().signal);
  const book=new TaskBook({async request(input){
    calls.push(input.action);
    if(input.action!=="read") throw new TaskFailure(409);
    return snapshot;
  }});
  assert.equal(await book.write(move),undefined);
  assert.deepEqual(calls,["move","read"]);
  assert.deepEqual(book.get().data,snapshot);
  assert.equal(book.get().error,"tkConflict");
});

test("cleanup discards replies from a previous mount, even for an uncooperative source",async()=>{
  const sample=sampleTasks();
  const book=new TaskBook({request(input){return sample.request(input,new AbortController().signal);}});
  const stop=book.start();
  const pending=book.write(move);
  stop();
  await pending;
  assert.deepEqual(book.get(),{});
  assert.equal(book.pending(),false);
});
