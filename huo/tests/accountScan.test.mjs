import test from "node:test";
import assert from "node:assert/strict";
import {AccountScan,busy} from "../src/accountScan.ts";

function fixture() {
  const calls=[];
  const scan=new AccountScan({
    read(agent,target,signal) {
      return new Promise((resolve,reject)=>calls.push({agent,target,signal,resolve,reject}));
    },
  });
  return {scan,calls};
}

test("no subscription reads, duplicate probes or cross-provider retry",async()=>{
  const {scan,calls}=fixture();
  const updates=[];
  const stop=scan.subscribe(()=>updates.push(scan.read()));
  assert.equal(calls.length,0);
  scan.check();
  scan.check();
  scan.check("gemini");
  assert.equal(calls.length,6);
  assert.equal(scan.progress(),0);
  assert.equal(updates.length,1);
  assert.equal(scan.read().codex.sandbox.state,"checking");
  const pair=calls.filter(call=>call.agent==="gemini");
  pair[1].resolve({state:"unavailable"});
  pair[0].reject(new Error("not for display"));
  await Promise.resolve();
  assert.deepEqual(scan.read().gemini,{pc:{state:"error"},sandbox:{state:"unavailable"}});
  assert.equal(busy(scan.read().codex),true);
  assert.equal(Math.round(scan.progress()),33);
  stop();
  scan.check("gemini");
  assert.equal(calls.length,8);
  assert.equal(scan.progress(),0);
  assert.deepEqual(calls.slice(6).map(call=>call.agent),["gemini","gemini"]);
  assert.equal(updates.length,3);
  scan.cancel();
  assert.equal(calls.filter(call=>call.signal.aborted).length,6);
});

test("cancel retains completed results and invalidates late replies after reopening",async()=>{
  const {scan,calls}=fixture();
  scan.check("claude-code");
  calls[0].resolve({state:"ready",quota:{remaining:5,resetMinutes:35}});
  await Promise.resolve();
  scan.cancel();
  assert.equal(scan.read()["claude-code"].sandbox.state,"idle");
  assert.equal(scan.read()["claude-code"].pc.quota.remaining,5);
  scan.check("claude-code");
  assert.equal(scan.read()["claude-code"].pc.quota,undefined);
  calls[3].resolve({state:"signed-out"});
  calls[1].resolve({state:"ready"});
  calls[2].resolve({state:"unknown"});
  await Promise.resolve();
  assert.deepEqual(scan.read()["claude-code"],{pc:{state:"unknown"},sandbox:{state:"signed-out"}});
});

test("an unresponsive check becomes retryable even if the source ignores abort",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const {scan,calls}=fixture();
  scan.check("codex");
  calls[0].resolve({state:"ready"});
  await Promise.resolve();
  t.mock.timers.tick(15000);
  assert.equal(calls[1].signal.aborted,true);
  assert.equal(scan.progress(),100);
  assert.equal(scan.read().codex.pc.state,"ready");
  assert.equal(scan.read().codex.sandbox.state,"error");
  scan.check("codex");
  assert.equal(calls.length,4);
  scan.cancel();
});
