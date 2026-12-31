import test from "node:test";
import assert from "node:assert/strict";
import {reports,windows,ranking,priceNumber,estimate} from "../src/usageData.ts";
import {sampleUsage} from "../src/usageWorkspace.ts";
import {href,parsePlace} from "../src/routes.ts";

test("report destinations are exact and do not accept state from the URL",()=>{
  for(const view of ["quotas","models","ranking"]){
    for(const entry of ["file:///offline.html","https://example.test/pilot/"]){
      assert.deepEqual(parsePlace(new URL(entry+href({view}))),{view});
      for(const suffix of ["/edit","?save=yes","//","/?x","?"]){
        assert.equal(parsePlace(new URL(entry+"#"+view+suffix)).view,"missing");
      }
    }
    assert.deepEqual(parsePlace(new URL("https://example.test/"+view)),{view});
  }
  assert.deepEqual(parsePlace(new URL("file:///example.html#usage")),{view:"quotas"});
  assert.deepEqual(parsePlace(new URL("file:///example.html#settings/models")),{view:"settings",id:"models"});
});

test("incomplete reports never become a zero series, free usage or a fresh quota",()=>{
  for(const metric of ["tokens","cost"]){
    assert.deepEqual(reports(7,"gemini",metric).totals,[]);
    const rows=reports(14,"all",metric);
    assert.equal(rows.daily.length,14);
    for(const row of rows.daily){
      assert.equal(row.byProvider.has("opencode"),metric==="tokens");
      assert.equal(row.byProvider.has("gemini"),false);
    }
  }
  const orbit=reports(7,"opencode","tokens");
  assert.equal(orbit.totals[0].cents,undefined);
  assert.equal(orbit.daily[0].byProvider.get("opencode").costUsd,undefined);
  assert.equal(windows.find(w=>w.waiting).remaining,undefined);
  assert.equal(windows.find(w=>w.renewed).remaining,100);
  assert.equal(windows.find(w=>w.provider==="claude-code" && !w.weekly).remaining,5);
});

test("provider, range, totals and daily figures agree without changing reported cost",()=>{
  const week=reports(7,"codex","tokens");
  assert.equal(week.totals.length,1);
  assert.equal(week.daily[0].day,"2026-12-25");
  const row=week.totals[0];
  assert.equal(row.input+row.output,768900);
  assert.equal(row.cents,311);
  assert.equal(week.daily.reduce((sum,d)=>sum+d.byProvider.get("codex").totalTokens,0),768900);
  assert.equal(estimate({input:10,output:10},row),7.689);
  assert.equal(reports(7,"codex","cost").totals[0].cents,311);
});
test("prices accept a decimal comma or point and reject unsafe or ambiguous values",()=>{
  assert.equal(priceNumber(" 1,0234 "),1.0234);
  assert.equal(priceNumber("0.00"),0);
  assert.equal(priceNumber("10000"),10000);
  for(const value of ["","-2","+3","1,4.5","9.99991","0x1","10e2","NaN","10000.1","1."]){
    assert.equal(priceNumber(value),undefined);
  }
});

test("combined averages use only pairs, filtered by origin with separate evidence",async()=>{
  const source=sampleUsage();
  const read=input=>source.request(input,new AbortController().signal);
  const {ratings}=await read({action:"read"});
  const astra=ranking("all",ratings).models[0];
  assert.equal(astra.count,2);
  assert.equal(astra.agent,(28/3+7)/2);
  assert.equal(astra.human,9);
  assert.equal(astra.both,(28/3+9)/2);
  const tasks=ranking("task",ratings);
  assert.equal(tasks.rows.length,3);
  assert.equal(tasks.models.find(m=>m.model==="Astra").both,undefined);
  const next=await read({action:"rate",job:"j5",revision:0,fulfillment:8,correctness:7,rework:9,comment:"checked"});
  const local=ranking("delegation",next.ratings).models.find(m=>m.model==="Ember 7B");
  assert.equal(local.human,8);
  assert.equal(local.agent,undefined);
  assert.equal(local.both,undefined);
  assert.deepEqual(ranking("task",next.ratings),tasks);
});
