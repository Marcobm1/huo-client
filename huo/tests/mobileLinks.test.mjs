import assert from "node:assert/strict";
import test from "node:test";
import {noticeTarget} from "../src/mobileLinks.ts";

test("only known notice destinations become a chat ID, never a URL",()=>{
  const read=link=>noticeTarget({type:"huo-notice",notice:{link,title:"a".repeat(900)}});
  for(const id of ["pilot-a","pilot-b","pilot-empty"]){
    assert.deepEqual(read("/chat?thread="+id),{chat:id,title:"a".repeat(120),tag:""});
  }
  for(const value of [null,{},[],4,"","/chat?thread=other","//example.org/chat?thread=pilot-a",
    "/chat?thread=pilot-b&thread=pilot-a","/chat?thread=pilot-b#danger","/chat?thread=pilot-b\n","javascript:void(0)"]){
    assert.equal(read(value),undefined);
  }
  assert.equal(noticeTarget({type:"huo-again",notice:{link:"/chat?thread=pilot-a"}}),undefined);
});
