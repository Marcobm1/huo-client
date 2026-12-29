import test from "node:test";
import assert from "node:assert/strict";
import catalogue from "../src/catalogue.json" with {type:"json"};
import {initial,records,scheduled,matches,status,models} from "../src/hallHistory.ts";
import {total} from "../src/debates.ts";

for(const t of [catalogue.en,catalogue.es]){
  test(t.dhHistory+" retains partial turns and dissent without an executable plan",()=>{
    const items=records(t);
    const byId=id=>items.find(row=>row.id===id);
    const partial=byId("offline");
    assert.equal(total(partial.run),4);
    assert.equal(partial.run.entries.length,3);
    assert.equal(status(partial),"hallStopped");
    assert.equal(partial.run.summary,"");
    assert.equal(status(byId("inspector")),"hallFailed");
    assert.equal(byId("inspector").run.entries.length,total(byId("inspector").run));
    assert.deepEqual(byId("navigation").dissent,[1,4]);
    for(const entry of items.filter(i=>i.kind==="debate")){
      assert.equal(entry.run.once,"");
      assert.deepEqual(entry.dissent.map(index=>entry.run.entries[index].speaker),
        entry.dissent.map(()=>1));
      assert.ok(entry.run.entries.every(e=>e.text && entry.run.people[e.speaker]));
    }
    assert.equal(status(byId("keyboard")),"dhWaiting");
    assert.equal(status(byId("guide")),"hallDone");
  });
}
test("history searches the transcript and combines model, project, type and outcome",()=>{
  const list=records(catalogue.es);
  const filter=f=>list.filter(i=>matches(i,{...initial,...f})).map(i=>i.id);
  assert.deepEqual(filter({query:" DIVIDIDA ",model:"Sonnet",state:"hallDone"}),["navigation"]);
  assert.deepEqual(filter({query:"conexion",project:"Beacon",kind:"debate"}),["offline"]);
  assert.deepEqual(filter({kind:"goal",state:"hallDone"}),["guide"]);
  assert.deepEqual(filter({kind:"goal",query:"conexion"}),[]);
  assert.deepEqual(filter({project:"Atlas",model:"Opus"}),[]);
});
test("a simulation reflects the saved panel, including moderator and exact topic",()=>{
  const data={id:"run-6",schedule:"sc-1",name:"Weekly",topic:"Keep <tags> as text",hours:1,window:"",
    people:["Opus","Neon","Astra","Flash"],moderator:2};
  const item=scheduled(catalogue.en,data);
  assert.deepEqual(models(item),data.people);
  assert.equal(item.run.topic,data.topic);
  assert.equal(item.run.moderator,2);
  assert.equal(item.run.entries.length,total(item.run));
  assert.ok(matches(item,{...initial,query:"weekly"}));
  assert.deepEqual(item.dissent,[]);
});
