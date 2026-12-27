import test from "node:test";
import assert from "node:assert/strict";
import {card, history, messages, Missing, rows} from "../src/adapter.ts";

test("map only the fields displayed in the pilot", () => {
  const thread = {id:"a", title:"  Notes ", agent:"gemini", model:"Neon", folder_label:"Atlas", msg_count:1,
    session_id:"internal", folder_key:"private", unrelated:"omit", updated_at:123.75, since:100,
    pinned:true, state:"running", branch:"layout", machine:"Laptop", group_id:"g", effort:"high",
    pull:{number:4,state:"draft",repo:"unused"}, found:{text:"Relevant words",at:9}};
  assert.deepEqual(rows({threads:[thread],groups:[{id:"g",name:"Design"}]}),[
    {id:"a",title:"Notes",project:"Atlas",agent:"gemini",model:"Neon",count:1,
      updated:123.75,since:100,pinned:true,archived:false,done:false,snoozedUntil:0,group:"Design",
      state:"running",branch:"layout",machine:"Laptop",effort:"high",pull:{number:4,state:"draft"},
      found:"Relevant words"}
  ]);
  assert.deepEqual(messages("a",{id:"a",messages:[{id:1,role:"user",content:"<b>hi</b>",reasoning:"omit"}]}),
    [{id:1,role:"user",text:"<b>hi</b>",at:0}]);
  assert.deepEqual(messages("a",{id:"a",messages:[]}),[]);
  assert.deepEqual(rows({threads:[]}),[]);
});

test("separate archived, snoozed and settled rows including resumed work", () => {
  const list = rows({
    threads:[{id:"a",state:"approval",done:true},{id:"b",waits:"helpers",snoozed_until:60},
      {id:"c",back:true,snoozed_until:60},{id:"d",archived:true}],
    snoozed:[{id:"e",snoozed_until:42}],
    done:[{id:"f",done:true}],
  });
  assert.equal(list[1].state,"waiting");
  assert.deepEqual(list.filter(t => t.archived).map(t => t.id), ["d"]);
  assert.deepEqual(list.filter(t => t.snoozedUntil).map(t => [t.id,t.snoozedUntil]), [["e",42]]);
  assert.deepEqual(list.filter(t => t.done).map(t => t.id), ["f"]);
  const [row] = rows({threads:[{id:"x",updated_at:Infinity,msg_count:-10,pinned:"false",pull:{number:-2}}]});
  assert.equal(row.updated,0);
  assert.equal(row.count,0);
  assert.equal(row.pinned,false);
  assert.equal(row.pull,null);
});

test("keep only card text and up to three GitHub pull numbers, never arbitrary URLs", () => {
  const said = {role:"assistant",text:"<b>Plain text</b>"};
  const item = {title:"Notes",url:"https://github.com/org/repo/pull/42",merged:true};
  assert.deepEqual(card({said:null,pulls:[]}),{said:null,pulls:[]});
  assert.deepEqual(card({said:{...said,reasoning:"private"},pulls:[
    {...item,url:"javascript:alert(1)"}, {...item,url:"https://github.com.evil/org/repo/pull/1"}, item,
  ]}),{said,pulls:[{number:42,title:"Notes",merged:true}]});
  assert.equal(card({said,pulls:Array(4).fill(item)}).pulls.length,3);
  assert.throws(() => card({said:{role:"system",text:"private"},pulls:[]}));
  assert.throws(() => card({said:null,pulls:{}}));
});

test("reject malformed, ambiguous or crossed data", () => {
  for (const id of ["../agents", "a?archive", "x/y", "x#2", "", null]) {
    assert.throws(() => rows({threads:[{id}]}));
  }
  assert.throws(() => rows({threads:[{id:"a"},{id:"a"}]}));
  assert.throws(() => rows({threads:[{id:"a"}],snoozed:[{id:"a"}]}));
  assert.throws(() => rows({threads:[],groups:[{id:"g"},{id:"g"}]}));
  assert.throws(() => messages("a",{id:"b",messages:[]}));
  assert.throws(() => messages("a",{id:"a",messages:[{id:1,role:"user"}]}));
  assert.throws(() => messages("a",{id:"a",messages:[{id:1,role:"system",content:"hello"}]}));
});

test("use same-origin history GETs, encode searches, reject redirects and respect cancellation", async t => {
  const control = new AbortController();
  const {signal} = control;
  const calls = [];
  t.mock.method(globalThis,"fetch", async (path,options) => {
    calls.push(path);
    assert.equal(options.signal,signal);
    assert.equal(options.redirect,"error");
    assert.equal(options.mode,"same-origin");
    assert.equal(options.method ?? "GET","GET");
    assert.equal(options.cache,"no-store");
    if (path.endsWith("/missing")) return new Response(null,{status:404});
    if (path.endsWith("/card")) return Response.json({said:null,pulls:[]});
    return Response.json({threads:[{id:"a"}],done_n:3,archived:5});
  });
  let counts;
  await history.list(signal,false,false,value => counts=value);
  assert.deepEqual(counts,{doneCount:3,archivedCount:5});
  await history.list(signal,true);
  await history.list(signal,false,true);
  assert.deepEqual(await history.search("  ",signal),[]);
  assert.equal((await history.search("  a &b/é?  ",signal))[0].id,"a");
  await assert.rejects(() => history.search("x".repeat(201),signal));
  assert.deepEqual(await history.card("a",signal),{said:null,pulls:[]});
  await assert.rejects(() => history.read("missing",signal),Missing);
  await assert.rejects(() => history.read("../admin",signal));
  await assert.rejects(() => history.card("../admin",signal));
  control.abort();
  await assert.rejects(() => history.card("a",signal),{name:"AbortError"});
  assert.deepEqual(calls,["/api/chat-threads","/api/chat-threads?archived=true","/api/chat-threads?done=1000",
    "/api/chat-threads?q=a+%26b%2F%C3%A9%3F","/api/chat-threads/a/card","/api/chat-threads/missing"]);
});

test("an abort during decoding cannot publish stale results or counts", async t => {
  const control = new AbortController();
  let published = false;
  t.mock.method(globalThis,"fetch", async () => ({
    ok:true, async json() { control.abort(); return {threads:[{id:"late"}]}; },
  }));
  await assert.rejects(() => history.list(control.signal,false,false,() => published=true),{name:"AbortError"});
  assert.equal(published,false);
});

test("do not send a history query outside loopback", async t => {
  const request = t.mock.method(globalThis,"fetch", async () => Response.json({threads:[]}));
  const location = Object.getOwnPropertyDescriptor(globalThis,"location");
  try {
    Object.defineProperty(globalThis,"location",{value:new URL("https://127.0.0.1.example/"),configurable:true});
    await assert.rejects(() => history.search("example",new AbortController().signal),/loopback/);
    assert.equal(request.mock.callCount(),0);
  } finally {
    if (location) Object.defineProperty(globalThis,"location",location);
    else delete globalThis.location;
  }
});
