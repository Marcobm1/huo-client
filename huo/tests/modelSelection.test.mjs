import assert from "node:assert/strict";
import test from "node:test";
import {candidate, canPick, defaultChoice, existingChoice, resolveChoice, sameChoice} from "../src/modelSelection.ts";

const model={id:"Astra",label:"Astra",efforts:["high","low"],fast:true,disabled:false,favorite:true};
const prior={...defaultChoice,effort:"high",fast:true};

test("a draft carries only controls supported by exactly the same model",()=>{
  assert.deepEqual(candidate("codex",model,prior),prior);
  assert.deepEqual(candidate("codex",{...model,efforts:[],fast:false},prior),defaultChoice);
  assert.deepEqual(candidate("claude-code",model,prior),{...defaultChoice,provider:"claude-code"});
  assert.equal(candidate("codex",{...model,disabled:true},prior),undefined);
  assert.equal(canPick(prior,model),true);
  assert.equal(canPick(prior,{...model,fast:false}),false);
  assert.equal(canPick(prior,{...model,efforts:[]}),false);
  assert.equal(canPick(prior,{...model,disabled:true}),false);
  assert.equal(canPick(prior),false);
  assert.equal(sameChoice(prior,defaultChoice),false);
  assert.equal(sameChoice(prior,{...prior,fast:false}),false);
});

test("only unambiguous legacy names resolve to a model id",()=>{
  const existing=existingChoice("opencode","Local","");
  const row={...model,id:"ollama/local",label:"Local",efforts:[],fast:false};
  const other={...row,id:"other/local"};
  assert.ok(sameChoice(resolveChoice(existing,[row]),candidate("opencode",row)));
  assert.equal(resolveChoice(existing,[row,other]),existing);
  assert.equal(resolveChoice(existing,[row,{...other,id:"Local"}]),existing);
  assert.equal(existingChoice("other","Local",""),undefined);
  assert.equal(existingChoice("local-ai","Ember 7B","").provider,"local");
  assert.equal(existingChoice("claude","Opus","").provider,"claude-code");
});
