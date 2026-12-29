import assert from "node:assert/strict";
import {test} from "node:test";
import {PullBook} from "../src/pullBook.ts";
import {PullFailure,samplePullWorkspace} from "../src/pullWorkspace.ts";
import {address,parsePlace} from "../src/routes.ts";

test("only fixed rehearsal entries can be opened by number, on disk or signed in",()=>{
  for(const pilot of [true,false]){
    const parse=path=>parsePlace(new URL(path,pilot?"http://localhost/pilot/":"file:///Huo.html"));
    for(const place of [{view:"pulls",id:"42"},{view:"issues",id:"51"}])
      assert.deepEqual(parse(address(place,pilot)),place);
    for(const hash of ["pulls/51","issues/46","issues/54","pulls/046","pulls/46/x","pulls/46?merge","issues/-1"])
      assert.deepEqual(parse("#"+hash),{view:"missing"});
  }
});

test("old reads and detached reads cannot replace the last visible result",async()=>{
  const reads=[];
  const book=new PullBook({read:(_,signal)=>new Promise(resolve=>reads.push({resolve,signal}))});
  const item=book.item(46),off=item.subscribe(()=>{});
  const old=item.load(),fresh=item.load();
  assert.ok(reads[0].signal.aborted);
  reads[1].resolve("new");
  await fresh;
  reads[0].resolve("old");
  await old;
  assert.deepEqual(item.get(),{data:"new"});
  const pending=item.load();
  off();
  assert.ok(reads[2].signal.aborted);
  reads[2].resolve("detached");
  await pending;
  assert.deepEqual(item.get(),{data:"new"});
});

test("double submission, navigation and refresh cannot reapply a comment or clear another draft",async()=>{
  const source=samplePullWorkspace();
  const book=new PullBook(source);
  const item=book.item(46),issue=book.item(51);
  const off=item.subscribe(()=>{});
  await Promise.all([item.load(),issue.load(),book.lists.pr.load()]);
  const before=item.get().data,draft=book.draft(before),other=book.draft(issue.get().data);
  draft.comment="Just once";
  draft.review="For later";
  other.comment="Separate";
  const send=()=>book.act(before,{action:"comment",text:draft.comment});
  const pending=send();
  assert.equal(item.get().pending,"comment");
  off();
  await Promise.all([send(),item.load(),pending]);
  const after=item.get().data;
  assert.equal(after.commentCount,before.commentCount+1);
  assert.equal(book.lists.pr.get().data.find(row=>row.number===46).commentCount,after.commentCount);
  assert.equal(draft.comment,"");
  assert.equal(other.comment,"Separate");
  assert.equal(draft.review,"For later");
  assert.ok(book.pending());
  await book.act(before,{action:"merge"});
  assert.equal(item.get().data,after);
  draft.review=other.comment="";
  assert.equal(book.pending(),false);
});

test("new commits invalidate a verdict without transferring review text to the new head",async()=>{
  const book=new PullBook(samplePullWorkspace()),item=book.item(46);
  await item.load();
  const one=item.get().data,draft=book.draft(one);
  draft.event="approve";
  draft.review="Only this version";
  const next={...one,sha:"a".repeat(40)};
  assert.equal(book.draft(next).head,one.sha);
  assert.equal(draft.review,"Only this version");
  draft.review="";
  assert.equal(book.draft(next).event,"comment");
  assert.equal(draft.head,next.sha);
});

test("an ambiguous result requires a manual refresh and never repeats a write",async()=>{
  for(const [status,label] of [[409,"prStale"],[403,"prRefused"],[0,"prUnknown"]]){
    let calls=0;
    const book=new PullBook({...samplePullWorkspace(),act:async()=>{
      calls++;
      throw new PullFailure(status);
    }});
    const item=book.item(46);
    await item.load();
    const before=item.get().data;
    const draft=book.draft(before);
    draft.comment="Check before retrying";
    const submit=()=>book.act(before,{action:"comment",text:draft.comment});
    await submit();
    item.open();
    await submit();
    assert.equal(item.get().error,label);
    assert.equal(calls,1);
    await item.load();
    assert.equal(item.get().error,undefined);
    assert.equal(book.draft(item.get().data).comment,"Check before retrying");
    assert.equal(calls,1);
  }
});
