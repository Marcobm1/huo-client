import assert from "node:assert/strict";
import test from "node:test";
import {accountAgents, accounts} from "../src/accounts.ts";
import {sampleAccounts} from "../src/sampleAccounts.ts";

const signal = new AbortController().signal;
const examples = [
  ["codex", "pc", {state:"ready", quota:{remaining:72, resetMinutes:130}}],
  ["codex", "sandbox", {state:"ready"}],
  ["claude-code", "pc", {state:"ready", quota:{remaining:5, resetMinutes:35}}],
  ["claude-code", "sandbox", {state:"signed-out"}],
  ["gemini", "pc", {state:"unknown"}],
  ["gemini", "sandbox", {state:"unavailable"}],
];

function setOrigin(t, url = "http://127.0.0.1:1234/settings") {
  const prior = Object.getOwnPropertyDescriptor(globalThis, "location");
  t.after(() => {
    if (prior) Object.defineProperty(globalThis, "location", prior);
    else delete globalThis.location;
  });
  const visit = value => Object.defineProperty(globalThis, "location", {value:new URL(value), configurable:true});
  visit(url);
  return visit;
}

test("sample sessions are independent, abortable and offline", async t => {
  const requests = t.mock.method(globalThis, "fetch", () => { throw new Error("Unexpected request"); });
  assert.deepEqual(accountAgents, ["codex", "claude-code", "gemini"]);
  for (const [agent, target, expected] of examples) {
    const sample = await sampleAccounts.read(agent, target, signal);
    assert.deepEqual(sample, expected);
    if (sample.quota) sample.quota.remaining = 0;
    sample.state = "off";
    assert.deepEqual(await sampleAccounts.read(agent, target, signal), expected);
  }
  setOrigin(t);
  for (const source of [accounts, sampleAccounts]) {
    await assert.rejects(() => source.read("codex", "pc", AbortSignal.abort()), {name:"AbortError"});
    for (const bad of [null, "__proto__", "toString", "local", "codex&target=pc", "pc#sandbox"]) {
      await assert.rejects(() => source.read(bad, "pc", signal), /scope/);
      await assert.rejects(() => source.read("codex", bad, signal), /scope/);
    }
  }
  assert.equal(requests.mock.callCount(), 0);
});

test("loopback checks only request the chosen environment and discard unrelated fields", async t => {
  const visit = setOrigin(t);
  const calls = t.mock.method(globalThis, "fetch", async (path, options) => {
    assert.equal(options.signal, signal);
    assert.equal(options.method ?? "GET", "GET");
    assert.equal(options.mode, "same-origin");
    assert.equal(options.credentials, "omit");
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    assert.equal(options.referrerPolicy, "no-referrer");
    const [agent, target, expected] = examples.find(([a, b]) =>
      path === "/api/pilot-accounts?agent="+a+"&target="+b);
    const raw = {agent, target, ...expected, identity:"omit", text:"omit"};
    if (expected.quota) raw.quota = {...expected.quota, plan:"omit"};
    return Response.json(raw);
  });
  for (const url of ["https://127.0.0.1.invalid/", "https://example.invalid/", "file:///Huo.html"]) {
    visit(url);
    await assert.rejects(() => accounts.read("codex", "pc", signal), /loopback/);
  }
  assert.equal(calls.mock.callCount(), 0);
  visit("http://127.0.0.1:1234/chat");
  for (const [agent, target, expected] of examples) {
    assert.deepEqual(await accounts.read(agent, target, signal), expected);
  }
  assert.equal(calls.mock.callCount(), examples.length);
});

test("scope mismatches, unsupported states and invalid quotas cannot produce a ready row", async t => {
  setOrigin(t);
  const raw = {agent:"codex", target:"pc", state:"ready"};
  const calls = t.mock.method(globalThis, "fetch", async () => Response.json(raw));
  const read = (target = "pc") => accounts.read("codex", target, signal);
  for (const state of ["off", "missing", "unknown", "signed-out"]) {
    calls.mock.mockImplementationOnce(async () => Response.json({...raw, state}));
    assert.deepEqual(await read(), {state});
  }
  for (const change of [
    {agent:"gemini"}, {target:"sandbox"}, {target:undefined}, {state:"waiting"}, {state:["ready"]},
    {state:"unknown", quota:{remaining:95, resetMinutes:35}},
    {quota:null}, {quota:{remaining:81}}, {quota:{remaining:-1, resetMinutes:0}},
    {quota:{remaining:101, resetMinutes:10}}, {quota:{remaining:"5", resetMinutes:10}},
    {quota:{remaining:72, resetMinutes:1.5}}, {quota:{remaining:0, resetMinutes:-1}},
    {quota:{remaining:100, resetMinutes:31 * 24 * 60 + 1}},
  ]) {
    calls.mock.mockImplementationOnce(async () => Response.json({...raw, ...change}));
    await assert.rejects(() => read(), /account|quota/);
  }
  for (const quota of [{remaining:0, resetMinutes:0}, {remaining:100, resetMinutes:31 * 24 * 60}]) {
    calls.mock.mockImplementationOnce(async () => Response.json({...raw, quota}));
    assert.deepEqual(await read(), {state:"ready", quota});
    calls.mock.mockImplementationOnce(async () => Response.json({...raw, target:"sandbox", quota}));
    await assert.rejects(() => read("sandbox"), /quota/);
  }
});

test("a failed, malformed, oversized or cancelled read never relays the response text", async t => {
  setOrigin(t);
  const controller = new AbortController();
  const read = () => accounts.read("codex", "pc", controller.signal);
  const calls = t.mock.method(globalThis, "fetch", async () => new Response("private", {status:503}));
  await assert.rejects(read, {message:"Account read failed: 503"});
  calls.mock.mockImplementationOnce(async () => new Response("private"));
  await assert.rejects(read, {message:"Invalid account response"});
  calls.mock.mockImplementationOnce(async () => new Response(new ReadableStream({
    start(stream) {
      stream.enqueue(new Uint8Array(4096));
      stream.enqueue(new Uint8Array(1));
      stream.close();
    },
  })));
  await assert.rejects(read, /too large/);
  calls.mock.mockImplementationOnce(async () => {
    controller.abort();
    return Response.json({agent:"codex", target:"pc", state:"ready"});
  });
  await assert.rejects(read, {name:"AbortError"});
  await assert.rejects(read, {name:"AbortError"});
  assert.equal(calls.mock.callCount(), 4);
});
