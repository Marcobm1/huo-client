import test from "node:test";
import assert from "node:assert/strict";
import {ownStream} from "../src/ownership.ts";

// Each simulated window has its own visibility state. The browser shares
// locks by key and forwards messages to other channels of that name.
function browser() {
  const held = new Map(), requests = [], channels = new Set(), sent = [];
  const locks = {
    request(key,{signal},callback) {
      const previous = held.get(key) ?? Promise.resolve();
      const done = previous.then(()=>{
        signal.throwIfAborted();
        return callback();
      });
      requests.push({key,signal,done});
      held.set(key,done.catch(()=>{}));
      return done;
    },
  };
  class Channel {
    constructor(key) {
      this.key = key;
      channels.add(this);
    }
    postMessage(data) {
      assert.ok(channels.has(this));
      sent.push(data);
      for (const other of channels) {
        if (other !== this && other.key === this.key) other.onmessage({data});
      }
    }
    close() { channels.delete(this); }
  }
  function tab(name,options={}) {
    const view = Object.assign(new EventTarget(),{
      navigator:{locks},BroadcastChannel:Channel,...options,
      document:Object.assign(new EventTarget(),{hidden:!!options.hidden}),
    });
    const visibility = [], streams = [], received = [];
    function start(publish) {
      const stream = {publish,stops:0};
      streams.push(stream);
      return ()=>stream.stops++;
    }
    const page = event=>view.dispatchEvent(new Event(event));
    const hide = hidden=>{
      view.document.hidden = hidden;
      view.document.dispatchEvent(new Event("visibilitychange"));
    };
    globalThis.window = view;
    try {
      const stop = ownStream(name,start,event=>received.push(event),shown=>visibility.push(shown));
      return {page,hide,visibility,streams,received,stop};
    } finally { delete globalThis.window; }
  }
  return {tab,requests,channels,sent};
}

test("visible peers share one stream and only exchange known invalidations",async()=>{
  const {tab,requests,channels,sent} = browser();
  const a = tab("workspace"), b = tab("workspace"), chat = tab("chat:pilot-a");
  await Promise.resolve();
  assert.equal(a.streams.length,1);
  assert.equal(b.streams.length,0);
  assert.equal(chat.streams.length,1);
  assert.match(requests[0].key,/^huo-pilot-/);
  const names = ["ready","tasks","marks","approvals","chats","pulse","down","refresh","idle"];
  const publish = a.streams[0].publish;
  for (const name of names) publish(name);
  for (const value of ["text", {type:"chats"}, ["idle"], "__proto__", null]) {
    publish(value);
    for (const channel of channels) channel.onmessage({data:value});
  }
  assert.deepEqual(sent,names);
  assert.deepEqual(a.received,names);
  assert.deepEqual(b.received,names);
  assert.deepEqual(chat.received,[]);
  a.hide(true);
  assert.equal(a.streams[0].stops,1);
  assert.ok(requests[0].signal.aborted);
  await requests[0].done;
  await Promise.resolve();
  assert.equal(b.streams.length,1);
  publish("idle");
  b.streams[0].publish("refresh");
  assert.deepEqual(sent,[...names,"refresh"]);
  assert.deepEqual(a.received,names);
  assert.deepEqual(b.received,sent);
  for (const tab of [a,b,chat]) tab.stop();
  assert.equal(channels.size,0);
});

test("hidden and restored pages abort their queued request and reject stale grants",async()=>{
  const {tab,channels} = browser();
  const pending = [];
  const locks = {request(key,{signal},grant) {
    const ticket = Promise.withResolvers();
    pending.push({signal,grant,...ticket});
    return ticket.promise;
  }};
  const a = tab("chat:pilot-a",{navigator:{locks},hidden:true});
  assert.equal(pending.length,0);
  a.hide(false);
  a.page("pageshow");
  const oldMessage = [...channels][0].onmessage;
  a.page("pagehide");
  a.hide(false);
  assert.equal(channels.size,0);
  assert.equal(pending.length,1);
  assert.ok(pending[0].signal.aborted);
  a.page("pageshow");
  a.hide(true);
  a.hide(false);
  assert.equal(pending.length,3);
  assert.deepEqual(a.visibility,[false,true,false,true,false,true]);
  oldMessage({data:"idle"});
  pending[0].grant();
  pending[1].reject(new Error("Late refusal"));
  await Promise.resolve();
  assert.deepEqual(a.received,[]);
  assert.equal(a.streams.length,0);
  const released = pending[2].grant();
  assert.equal(a.streams.length,1);
  a.stop();
  a.stop();
  await released;
  a.page("pageshow");
  a.hide(false);
  a.streams[0].publish("refresh");
  assert.deepEqual(a.received,[]);
  assert.equal(a.streams[0].stops,1);
  assert.equal(channels.size,0);
  assert.equal(pending.length,3);
});

test("a missing or denied sharing API leaves a single connection for this visible tab",async t=>{
  const warning = t.mock.method(console,"warn",()=>{});
  const {tab,channels,sent} = browser();
  for (const options of [
    {navigator:{}},
    {BroadcastChannel:undefined},
    {BroadcastChannel:class {constructor(){throw new Error("storage");}}},
    {navigator:{locks:{request:()=>Promise.reject(new Error("denied"))}}},
  ]) {
    const a = tab("workspace",options);
    await Promise.resolve();
    a.page("pageshow");
    assert.equal(a.streams.length,1);
    a.streams[0].publish("ready");
    a.hide(true);
    a.streams[0].publish("down");
    assert.deepEqual(a.received,["ready"]);
    assert.equal(a.streams[0].stops,1);
    assert.deepEqual(a.visibility,[true,false]);
    a.stop();
  }
  assert.equal(warning.mock.callCount(),2);
  assert.equal(channels.size,0);
  assert.deepEqual(sent,[]);
});
