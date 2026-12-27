import assert from "node:assert/strict";
import test from "node:test";
import {isProvider, models, providers, readModels} from "../src/models.ts";
import {sampleModels} from "../src/sampleModels.ts";

const signal = new AbortController().signal;
const catalogue = {
  profile:{agent:"codex", sessions:[{id:"ignore"}], start:null, strings:{}},
  groups:[
    {provider:"fav", models:["Astra"], fav:true, homes:{Astra:"other"}},
    {provider:"codex", models:["Mini", "Preview"]},
  ],
  labels:{Astra:"Astra", Mini:"Astra Mini", Preview:"Astra Preview"},
  efforts:{Astra:["low", "medium", "high", "xhigh"], Mini:[], Preview:[]},
  fav:["Astra"], fast:["Astra"], new:["Mini"], disabled:["Preview"],
};

test("offline catalogues and local choices are independent and never fetch", async t => {
  const calls = t.mock.method(globalThis, "fetch", () => { throw new Error("Unexpected request"); });
  assert.deepEqual(providers, ["codex", "claude-code", "gemini", "opencode", "local"]);
  const [codex, claude, gemini, open, local] = await Promise.all(providers.map(p => sampleModels.list(p, signal)));
  assert.deepEqual(codex.map(row => row.label), ["Astra", "Astra Mini", "Astra Preview"]);
  assert.deepEqual(codex[0], {id:"Astra", label:"Astra", efforts:["low", "medium", "high", "xhigh"],
    favorite:true, disabled:false, fast:true});
  assert.equal(codex[2].disabled, true);
  assert.deepEqual(claude.map(row => [row.label, row.fast, row.efforts.at(-1)]),
    [["Opus", true, "max"], ["Sonnet", false, "high"]]);
  assert.deepEqual(gemini.map(row => [row.label, row.fast, row.efforts.length]),
    [["Neon", false, 3], ["Flash", false, 0]]);
  assert.deepEqual(open.map(row => row.id), ["ollama/local", "opencode-go/orbit"]);
  assert.deepEqual(local.map(row => [row.id, row.disabled]), [["ember:7b", false], ["ember:32b", true]]);
  assert.ok([...open, ...local].every(row => !row.fast && !row.efforts.length));
  assert.deepEqual(await models.list("local", signal), local);
  codex[0].efforts.length = 0;
  assert.equal((await sampleModels.list("codex", signal))[0].efforts.length, 4);
  for (const source of [models, sampleModels]) {
    await assert.rejects(() => source.list("local", AbortSignal.abort()), {name:"AbortError"});
    for (const bad of [null, "__proto__", "toString", "codex&keep=other", "local/elsewhere"]) {
      assert.equal(isProvider(bad), false);
      await assert.rejects(() => source.list(bad, signal), /provider/);
    }
  }
  assert.equal(calls.mock.callCount(), 0);
});

test("only listed choices and supported controls cross the composer boundary", () => {
  const rows = readModels("codex", catalogue);
  assert.deepEqual(rows[1], {id:"Mini", label:"Astra Mini", efforts:[], fast:false, disabled:false, favorite:false});
  assert.ok(rows[0].favorite && rows[0].fast && rows[2].disabled);
  const gemini = {
    profile:{agent:"gemini"}, groups:[{provider:"gemini", models:["Neon", "constructor"]}],
    labels:{Neon:"Neon"}, efforts:{Neon:["future", "low"]}, fav:[], fast:["Neon"],
  };
  const [neon, fallback] = readModels("gemini", gemini);
  assert.deepEqual(neon.efforts, ["low"]);
  assert.equal(neon.fast, false);
  assert.equal(fallback.label, "constructor");
  assert.deepEqual(fallback.efforts, []);
  const open = {
    profile:{agent:"opencode"}, groups:[{provider:"ollama", models:["ollama/orbit:7b"]}],
    labels:{}, efforts:null, fav:[], fast:[],
  };
  assert.deepEqual(readModels("opencode", open)[0].efforts, []);
  assert.throws(() => readModels("opencode", {...open, groups:[{provider:"other", models:["ollama/orbit:7b"]}]}));
  assert.deepEqual(readModels("opencode", {...open, groups:[]}), []);
});

test("catalogues reject crossed providers, malformed groups, invalid flags and oversized choices", () => {
  assert.throws(() => readModels("gemini", catalogue));
  assert.throws(() => readModels("local", {...catalogue, profile:{agent:"local"}}));
  for (const change of [
    d => d.profile = null,
    d => d.groups[1].provider = "claude-code",
    d => d.groups[1].models.push("Mini"),
    d => d.groups[1].models.push("Astra"),
    d => d.groups[1].models.push("../other"),
    d => d.groups[1].models.push("bad\nname"),
    d => d.groups[1].models.push("a".repeat(121)),
    d => d.groups = Array(257).fill({provider:"codex", models:[]}),
    d => d.groups[1].models = Array.from({length:2000}, (_,i) => "model"+i),
    d => d.labels.Astra = "A".repeat(201),
    d => d.labels.Astra = "A\0B",
    d => d.labels.extra = "Other",
    d => d.efforts = null,
    d => d.efforts.Mini = ["low", "low"],
    d => d.efforts.Mini = ["not a level"],
    d => d.efforts.Mini = ["a".repeat(25)],
    d => d.efforts.Mini = [false],
    d => d.fav = [],
    d => d.fast = true,
    d => d.disabled = ["missing"],
  ]) {
    const bad = structuredClone(catalogue);
    change(bad);
    assert.throws(() => readModels("codex", bad), undefined, String(change));
  }
});

test("loopback model reads reject redirects, errors, crossed replies and late cancellation", async t => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "location");
  const location = url => Object.defineProperty(globalThis, "location", {value:new URL(url), configurable:true});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, "location", previous);
    else delete globalThis.location;
  });
  const controller = new AbortController();
  const list = () => models.list("codex", controller.signal);
  const calls = t.mock.method(globalThis, "fetch", async (path, options) => {
    assert.equal(path, "/api/agent-models?agent=codex&composer=1");
    assert.equal(options.signal, controller.signal);
    assert.equal(options.method ?? "GET", "GET");
    assert.equal(options.mode, "same-origin");
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    assert.equal(options.cache, "no-store");
    return Response.json(catalogue);
  });
  for (const url of ["https://127.0.0.1.invalid/", "file://localhost/index.html"]) {
    location(url);
    await assert.rejects(list, /loopback/);
  }
  assert.equal(calls.mock.callCount(), 0);
  location("http://127.0.0.1:1234/chat/pilot-a");
  assert.deepEqual(await list(), readModels("codex", catalogue));
  calls.mock.mockImplementationOnce(async () => new Response(null, {status:409}));
  await assert.rejects(list, /409/);
  calls.mock.mockImplementationOnce(async () => Response.json({...catalogue, profile:{agent:"gemini"}}));
  await assert.rejects(list, /provider/);
  calls.mock.mockImplementationOnce(async () => new Response(new Uint8Array(2 * 1024 * 1024 + 1)));
  await assert.rejects(list, /too large/);
  calls.mock.mockImplementationOnce(async () => new Response(new ReadableStream({
    start(stream) {
      stream.enqueue(new TextEncoder().encode(JSON.stringify(catalogue)));
      controller.abort();
      stream.close();
    },
  })));
  await assert.rejects(list, {name:"AbortError"});
  await assert.rejects(list, {name:"AbortError"});
  assert.equal(calls.mock.callCount(), 5);
});
