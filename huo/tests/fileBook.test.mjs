import test from "node:test";
import assert from "node:assert/strict";
import {FileBook,dirty} from "../src/fileBook.ts";
import {FileFailure} from "../src/fileWorkspace.ts";

const item = {text:"start",kind:"text",mark:"original",size:5,cut:false};
const source = {read:async path=>({...item,path})};

test("a save belongs to the submitted revision, including after switching files", async()=>{
  const send=Promise.withResolvers(),calls=[];
  const book=new FileBook({...source,save:(...args)=>{calls.push(args);return send.promise;}});
  const first=book.open("pilot-guide");
  await Promise.resolve();
  first.text="first edit";
  const request=book.save(first);
  first.text="newer edit";
  await book.save(first);
  book.close(first);
  const second=book.open("pilot-keys");
  assert.ok(book.pending());
  assert.equal(book.tabs.length,2);
  assert.deepEqual(calls,[[first.path,"first edit","original"]]);
  send.resolve({mark:"second"});
  await request;
  assert.equal(first.body.mark,"second");
  assert.equal(first.body.text,"first edit");
  assert.equal(first.text,"newer edit");
  assert.ok(dirty(first));
  assert.equal(book.active,second.id);
  assert.ok(!dirty(second));
  assert.equal(book.contentVersion,1);
});

test("a failed refresh never drops a draft, and retrying an obsolete mark is blocked",async()=>{
  let sends=0,stale=false;
  const book=new FileBook({
    async read(path) {if(stale) throw new Error("offline");return {...item,path};},
    async save() {sends++;throw new FileFailure(409);},
  });
  const entry=book.open("pilot-guide");
  await Promise.resolve();
  stale=true;
  entry.text="mine";
  await book.save(entry);
  assert.equal(entry.failure,"changed");
  await book.save(entry);
  assert.equal(sends,1);
  await book.read(entry);
  assert.equal(entry.failure,"read");
  assert.equal(entry.text,"mine");
  assert.ok(book.pending());
});

test("a closed file cannot be repopulated by a late read, even when reopened",async()=>{
  const late=Promise.withResolvers();
  let signal;
  const book=new FileBook({read:async (path,abort)=>{
    if(!signal) {signal=abort;return late.promise;}
    return {...item,path};
  }});
  const id=book.handle("src/atlas.ts");
  assert.ok(!id.includes("atlas"));
  assert.equal(book.open("../outside"),undefined);
  const entry=book.open(id);
  book.close(entry);
  assert.equal(signal.aborted,true);
  const current=book.open(id);
  late.resolve({...item,text:"old"});
  await late.promise;
  assert.equal(current.text,"start");
  assert.equal(entry.body,undefined);
  assert.equal(book.tabs.length,1);
});
