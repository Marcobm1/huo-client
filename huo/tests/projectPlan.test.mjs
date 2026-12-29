import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {href,parsePlace} from "../src/routes.ts";
import {levels,projectFor,nextStep,newStep,setStep,stateOf,statusText,validPlan} from "../src/projectPlan.ts";

const {atlas,beacon}=JSON.parse(readFileSync(new URL("../src/projectMaps.json",import.meta.url),"utf8"));
test("STATUS aliases keep the selected panel and never forward query content",()=>{
  for(const name of ["atlas","beacon"]) {
    const url=new URL("https://example.test/p/sample/"+name+"?tab=map&value=discard");
    const place=parsePlace(url);
    assert.equal(place.id,"map");
    assert.equal(place.project.toLowerCase(),name);
    assert.doesNotMatch(href(place),/discard/);
    assert.deepEqual(parsePlace(new URL(href(place),url)),place);
    assert.doesNotMatch(href({...place,id:"discard"}),/discard/);
  }
});
test("an unrelated conversation with the same project label cannot grant access",()=>{
  const rows=[{id:"beacon",project:"Atlas"}];
  assert.equal(projectFor("Atlas",rows,true),undefined);
  assert.equal(projectFor("Beacon",rows,true),undefined);
  assert.equal(projectFor("Beacon",[],false),undefined);
});
test("only completed dependencies release work, including owner actions",()=>{
  assert.equal(nextStep(atlas).id,"WS-03");
  const release=atlas.tasks.find(t=>t.id==="RL-01");
  const revised=setStep(atlas,{...nextStep(atlas),done:true});
  assert.equal(stateOf(release,revised.tasks),"pjBlocked");
  const owner=revised.tasks.find(t=>t.owner);
  assert.equal(stateOf(owner,revised.tasks),"pjOwner");
  const done=setStep(revised,{...owner,done:true});
  assert.equal(stateOf(release,done.tasks),"pjReady");
  assert.equal(stateOf(release,atlas.tasks),"pjBlocked");
  assert.match(statusText("Atlas",done),/\[x\] \[WS-04\] \(Owner\)/);
  assert.doesNotMatch(statusText("Beacon",beacon),/WS-04/);
});
test("editing cannot add a missing edge or cycle, including an indirect one",()=>{
  const item=newStep(atlas,"RL");
  const expanded=setStep(atlas,{...item,title:"Audit",deps:["RL-03"]});
  assert.equal(expanded.tasks.at(-1).id,"RL-04");
  assert.equal(setStep(expanded,{...nextStep(atlas),deps:["RL-04"]}),undefined);
  assert.equal(setStep(expanded,{...nextStep(atlas),deps:["ZZ-01"]}),undefined);
  assert.ok(!validPlan([...atlas.tasks,atlas.tasks[0]]));
  assert.equal(setStep(atlas,item),undefined);
});

test("the dependency layout places each task after all of its prerequisites",()=>{
  for(const plan of [atlas,beacon]){
    const rows=levels(plan.tasks.toReversed());
    const seen=new Set();
    for(const row of rows) {
      for(const task of row) assert.ok(task.deps.every(id=>seen.has(id)));
      for(const task of row) seen.add(task.id);
    }
    assert.equal(seen.size,plan.tasks.length);
  }
  assert.deepEqual(levels([{...atlas.tasks[0],deps:["WS-01"]}]),[]);
});
