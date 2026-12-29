import test from "node:test";
import assert from "node:assert/strict";
import {sessionBuild,readPath} from "../src/pilotSession.ts";
import {parsePlace,address} from "../src/routes.ts";

const digest="a".repeat(64),mark="huo-pilot-v1:"+digest;
const origin="http://127.0.0.1:8080";
const url=path=>new URL(path,origin);

test("only the explicit loopback entry and supported contract can opt in",()=>{
  assert.deepEqual(sessionBuild(url("/pilot/"),mark,"dev-123"),{digest,server:"dev-123"});
  for(const entry of ["/","/chat","/other/pilot/","file:///pilot/","https://example.org/pilot/"])
    assert.equal(sessionBuild(url(entry),mark,"dev-123"),undefined);
  for(const marker of ["",mark+"0","huo-pilot-v2:"+digest])
    assert.equal(sessionBuild(url("/pilot/"),marker,"dev-123"),undefined);
  assert.equal(sessionBuild(url("/pilot/"),mark,""),undefined);
});

test("signed-in requests are restricted to history and the private projections",()=>{
  for(const path of ["/api/chat-threads","/api/chat-threads/alpha/card","/api/chat-threads?q=one+two%26*"])
    assert.equal(readPath(path),path);
  for(const path of ["/api/pilot-details/a","/api/pilot-resources","/api/chat-threads/a/messages?before=7",
                     "/api/agent-models?agent=codex&composer=1","/api/pilot-accounts?agent=codex&target=pc"])
    assert.equal(readPath(path),"/pilot"+path);
  for(const path of ["https://example.org","//localhost","/api/pilot-turns/a","/api/chat-threads/../agents","/logout"])
    assert.throws(()=>readPath(path));
});

test("login and rollback retain only the selected chat ID, including after a switch",()=>{
  const place={view:"chat",id:"pilot-b"};
  assert.equal(address(place,false),"#chat/pilot-b");
  const target=url(address(place,true));
  assert.deepEqual(parsePlace(target),place);
  target.hash="";
  assert.deepEqual(parsePlace(target),place);
  assert.equal(parsePlace(url("/pilot/?thread=..%2F..")).view,"missing");
  assert.equal(address({view:"settings"},true),"/pilot/#settings");
});
