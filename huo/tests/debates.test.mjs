import test from "node:test";
import assert from "node:assert/strict";
import {DebateRoom,plan,valid} from "../src/debates.ts";
import {unpackDebate} from "../src/debateIntent.ts";
import {sampleDebates} from "../src/sampleDebates.ts";
import {parseBoard} from "../src/debateApi.ts";

const words="Astra, Sonnet: Safe recovery";
const yes=()=>true;
const unexpected=()=>assert.fail("Unexpected acknowledgement");
const create=async(source=sampleDebates())=>{
  const room=new DebateRoom(source,"pilot-a","main","codex");
  await room.refresh();
  return room;
};
test("uncertain response is reconciled by reading the same receipt without a second write",async()=>{
  const source=sampleDebates();
  let writes=0,accepted=0;
  const room=await create({...source,async apply(...args){
    await source.apply(...args);
    writes++;
    throw new Error("Dropped reply");
  }});
  await Promise.all(Array.from({length:3},()=>room.prepare(words,false,yes,()=>accepted++)));
  await room.refresh();
  assert.equal(accepted,1);
  assert.equal(writes,1);
  assert.equal(room.get().board.runs.length,1);
  assert.equal(room.get().error,undefined);
});
test("failed read-back keeps the receipt until a fresh snapshot resolves it",async()=>{
  const source=sampleDebates();
  let online=true,accepted=0;
  const room=await create({...source,async apply(...args){
    await source.apply(...args);
    online=false;
    throw new Error("Disconnect");
  },async read(...args) {
    if(!online) throw new Error("Offline");
    return source.read(...args);
  }});
  await room.prepare(words,false,yes,()=>accepted++);
  assert.equal(accepted,0);
  assert.equal(room.get().error,"hallUnavailable");
  online=true;
  await room.prepare(words,false,yes,unexpected);
  assert.equal(accepted,1);
  assert.equal(room.get().board.runs.length,1);
});
test("automatic refresh cannot erase a write failure or clear the draft",async()=>{
  const room=await create({...sampleDebates(),async apply(){throw new Error("Refused");}});
  await room.prepare(words,false,yes,unexpected);
  await room.refresh();
  assert.equal(room.get().error,"hallUnavailable");
  assert.deepEqual(room.get().board.runs,[]);
  await room.retry();
  assert.equal(room.get().error,undefined);
});
test("a stale edit, explicit review and a changed branch cannot trigger a start",async()=>{
  const room=await create();
  await room.prepare(words,false,()=>false,unexpected);
  const review=await room.prepare(words,true,yes,unexpected);
  assert.equal(review.proposal.topic,"Safe recovery");
  assert.deepEqual(room.get().board.runs,[]);
  const other=await create({...sampleDebates(),async read(){return {...review.board,branch:"other"};}});
  assert.equal(other.get().error,"turnStale");
  assert.equal(other.get().board,undefined);
});
test("different effort cannot disguise a duplicate and costs need confirmation",()=>{
  const p=plan(unpackDebate(words));
  assert.equal(valid(p),true);
  assert.equal(valid({...p,people:[p.people[0],{...p.people[0],effort:"high"}]}),false);
  const paid={...p,people:[p.people[0],{provider:"opencode",model:"ollama/local"}]};
  assert.equal(valid(paid),false);
  assert.equal(valid({...paid,confirm_cost:true}),true);
  assert.equal(valid({...p,moderator:2}),false);
  assert.equal(valid({...p,rounds:4}),false);
  assert.equal(valid({...p,turns:31}),false);
});
test("sensitive or hidden text is rejected before preparation and after editing",async()=>{
  let posts=0;
  const room=await create({...sampleDebates(),async prepare(){posts++;throw new Error("Unexpected request");}});
  for(const text of ["private\u200btext","password="+"example".repeat(2)]) {
    await room.prepare(words+text,false,yes,unexpected);
    assert.equal(room.get().error,"hallSensitive");
    assert.equal(valid({...plan(unpackDebate(words)),topic:text}),false);
  }
  assert.equal(posts,0);
});
test("reject malformed speakers, cloned receipts and premature conclusions",async()=>{
  const room=await create();
  await room.prepare(words,false,yes,()=>{});
  const board={...room.get().board,csrf:"sample"};
  const [run]=board.runs;
  assert.equal(parseBoard("pilot-a",board),board);
  for(const runs of [[run,{...run,id:"another"}],[{...run,summary:"too soon"}],
    [{...run,entries:[{speaker:2,text:"No such participant"}]}],[{...run,state:"done",summary:"too soon"}]]) {
    assert.throws(()=>parseBoard("pilot-a",{...board,runs}));
  }
  assert.throws(()=>parseBoard("pilot-b",board));
});
