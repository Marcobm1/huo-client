import test from "node:test";
import assert from "node:assert/strict";
import {historyRows,queueRows,matching,moves,taskChoice} from "../src/taskRows.ts";
import {sampleTasks} from "../src/taskWorkspace.ts";
import catalogue from "../src/catalogue.json" with {type:"json"};

const t=catalogue.es;
const history=historyRows(t);
const state=()=>sampleTasks().request({action:"read"},new AbortController().signal);

test("history is stable, accent-insensitive and searchable across project and status",()=>{
  assert.equal(new Set(history.map(row=>row.id)).size,381);
  assert.equal(history.at(-1).number,1);
  assert.equal(history[0].thread,"pilot-a");
  assert.equal(matching(history,t,"#381","Atlas","finished")[0].id,"pilot-review");
  assert.equal(matching(history,t,"#381","Beacon","finished").length,0);
  assert.equal(matching(history,t,"","","failed").length,76);
  assert.ok(matching(history,t,"posicion","","").length);
  assert.equal(matching(history,t,"Error","","finished").length,0);
});

test("each menu anchor yields exactly one adjacent move, including the last row",async()=>{
  const {order}=await state();
  assert.equal(order.length,13);
  for(const [index] of order.entries()){
    const [up,down]=moves(order,index,t);
    assert.equal(up.target,index-1);
    assert.equal(down.target,index===12?-1:index+1);
  }
});

test("a retry keeps its model and original link through subsequent moves",async()=>{
  const source=sampleTasks(),signal=new AbortController().signal;
  await source.request({action:"retry",revision:0,id:"h-1"},signal);
  const data=await source.request({action:"move",revision:1,id:"retry-1",index:0},signal);
  const [retry,notes]=queueRows(t,data,history);
  assert.equal(retry.original,history[1].id);
  assert.deepEqual(taskChoice(retry),taskChoice(history[1]));
  assert.equal(retry.title,history[1].title);
  assert.equal(retry.status,"queued");
  assert.equal(notes.thread,"pilot-b");
});
