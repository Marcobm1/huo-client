import test from "node:test";
import assert from "node:assert/strict";
import {Comparison,ReviewBook,displayRows,treeRows} from "../src/reviewBook.ts";
import {sampleReviewWorkspace} from "../src/reviewWorkspace.ts";
import {parsePlace,href} from "../src/routes.ts";

const signal=new AbortController().signal;
test("only fixed scope names can travel in a review route",()=>{
  for(const id of ["turn","task"]) {
    const place={view:"changes",id};
    assert.deepEqual(parsePlace(new URL("file:///sample.html"+href(place))),place);
  }
  for(const suffix of ["/file","/task/notes","/..","/turn%2Fname"])
    assert.equal(parsePlace(new URL("file:///sample.html#changes"+suffix)).view,"missing");
});

test("folding uses upstream folder order without matching sibling prefixes",()=>{
  const paths=["src/z.ts","a.txt","src/second.ts","src/lib/x.ts","src2/f.ts"];
  const list=fold=>treeRows(paths,new Set(fold)).rows.map(row=>row.path);
  assert.deepEqual(list([]),["src/","src/z.ts","src/second.ts","src/lib/","src/lib/x.ts","a.txt","src2/","src2/f.ts"]);
  assert.deepEqual(list(["src/"]),["src/","a.txt","src2/","src2/f.ts"]);
});

test("a split replacement preserves both targets, even when spacing is hidden",async()=>{
  const api=sampleReviewWorkspace(),list=await api.list("task",signal);
  const {lines}=await api.patch("task",list.revision,"src/atlas.ts",signal);
  const normal=displayRows(lines,true,false,new Set());
  const hidden=displayRows(lines,true,true,new Set());
  const space=hidden.rows.find(pair=>pair.muted);
  assert.equal(normal.changes.length,hidden.changes.length+1);
  assert.equal(lines[space.left].kind,"remove");
  assert.equal(lines[space.right].kind,"add");
  for(const row of [space.left,space.right]) {
    const comments=displayRows(lines,false,true,new Set([row]));
    assert(comments.rows.some(r=>r.unified===row && !r.muted));
    assert.deepEqual(comments.changes,displayRows(lines,false,false,new Set()).changes);
  }
});

test("one lazy query per visited file, bounded cache and revision replacement",async()=>{
  const api=sampleReviewWorkspace(),view=new Comparison(),seen=[];
  const patch=api.patch;
  api.patch=async(...args)=>{seen.push(args[2]);return patch(...args);};
  const list=await api.list("task",signal);
  assert.equal(view.accept(api,list),false);
  assert.equal(seen.length,0);
  assert.equal(view.query(100),null);
  const first=view.query(0);
  await first(signal);
  assert.equal(view.accept(api,await api.list("task",signal)),false);
  assert.equal(view.query(0),first);
  await view.query(0)(signal);
  assert.deepEqual(seen,["src/atlas.ts"]);
  for(let i=1;i<=8;i++) await view.query(i)(signal);
  await first(signal);
  assert.equal(seen.length,10);
  view.notes.push({path:view.path,revision:list.revision,row:2,line:2,text:"Check this",draft:true});
  assert.equal(view.accept(api,{...list,revision:"f".repeat(64)}),true);
  assert.notEqual(view.query(0),first);
  assert.notEqual(view.notes[0].revision,view.list.revision);
  assert.equal(view.notes[0].text,"Check this");
});

test("failed, aborted and late results cannot poison another read",async()=>{
  const api=sampleReviewWorkspace(),book=new ReviewBook(api);
  let requests=0;
  const controller=new AbortController();
  const patch=api.patch;
  api.patch=async(...args)=>{
    if(++requests===1) throw Error("offline");
    if(requests===2) controller.abort();
    return patch(...args.slice(0,3),signal);
  };
  book.views.task.accept(api,await api.list("task",signal));
  const read=book.views.task.query(0);
  await assert.rejects(read(signal),/offline/);
  await assert.rejects(read(controller.signal),{name:"AbortError"});
  await read(signal);
  assert.equal(requests,3);
  assert.equal(book.pending(),false);
  book.views.task.notes.push({text:"Draft",draft:true});
  assert.equal(book.pending(),true);
  assert.equal(book.views.turn.notes.length,0);
});
