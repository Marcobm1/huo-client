import assert from "node:assert/strict";
import {test} from "node:test";

import {TerminalBook,dimensions,recall} from "../src/terminalBook.ts";
import {sampleTerminalWorkspace,TerminalFailure} from "../src/terminalWorkspace.ts";
import {resolveTerminalDrawerMaxHeight,clampDrawerHeight} from "../src/source/terminalLayout.ts";

const open={action:"open",cols:100,rows:30};
async function ready(source=sampleTerminalWorkspace()){
  const book=new TerminalBook("pilot-a",source);
  book.show();
  await book.refresh();
  return book;
}
test("creation and split groups follow active panes, then close toward the nearest sibling",async()=>{
  const book=await ready(),layout=()=>book.get().layout;
  assert.equal(book.get().data.terminals.length,0);
  await book.act(open);
  const a=layout().activeTerminalId;
  await book.act(open,"horizontal");
  const b=layout().activeTerminalId;
  book.activate(a);
  await book.act(open,"vertical");
  const c=layout().activeTerminalId;
  assert.deepEqual(layout().terminalGroups[0].terminalIds,[a,c,b]);
  assert.equal(layout().terminalGroups[0].splitDirection,"vertical");
  await book.act(open);
  const d=layout().activeTerminalId;
  assert.equal(layout().terminalGroups.length,2);
  book.cycle(true);
  assert.equal(layout().activeTerminalId,a);
  book.cycle(false);
  assert.equal(layout().activeTerminalId,d);
  book.activate(c);
  await book.act({action:"close",id:c});
  assert.equal(layout().activeTerminalId,b);
  await book.refresh();
  assert.deepEqual(layout().terminalGroups.map(g=>g.terminalIds),[[a,b],[d]]);
});

test("reopening during a submitted open keeps the acknowledged ID and never creates another session",async()=>{
  const source=sampleTerminalWorkspace();
  const gate=Promise.withResolvers();
  let calls=0;
  const book=await ready({...source,act:async(...data)=>{calls++;await gate.promise;return source.act(...data);}});
  const pending=book.act(open);
  assert.equal(book.pending(),true);
  book.hide();
  book.show();
  await book.refresh();
  assert.equal(await book.act(open),false);
  book.hide();
  gate.resolve();
  await pending;
  assert.equal(book.get().layout.terminalOpen,false);
  const key=book.get().layout.activeTerminalId;
  book.show();
  await book.refresh();
  assert.ok(key);
  assert.equal(book.get().layout.activeTerminalId,key);
  assert.equal(calls,1);
});

test("a measurement during a refresh is applied to the acknowledged terminal once",async()=>{
  const source=sampleTerminalWorkspace(),writes=[];
  const book=await ready({...source,act(snapshot,action){
    writes.push(action);
    return source.act(snapshot,action);
  }});
  await book.act(open);
  const entry=book.get().data.terminals[0];
  const pending=book.refresh();
  book.measure(entry,{cols:90,rows:18});
  book.measure(entry,{cols:82,rows:17});
  await pending;
  assert.deepEqual(writes,[open,{action:"size",id:entry.id,cols:82,rows:17}]);
});

test("a stale read after switching chats is ignored even when the source ignores abort",async()=>{
  const stale=Promise.withResolvers();
  const source=sampleTerminalWorkspace();
  let first=true;
  const book=new TerminalBook("pilot-a",{...source,read(...args){
    if(!first) return source.read(...args);
    first=false;
    return stale.promise;
  }});
  book.show();
  const pending=book.refresh();
  book.detach();
  await book.refresh();
  await book.act(open);
  const actual=book.get();
  stale.reject(new TerminalFailure(409));
  await pending;
  assert.equal(book.get(),actual);
});

test("a lost acknowledgement keeps a draft and blocks writes until explicit recovery",async()=>{
  const source=sampleTerminalWorkspace();
  const book=await ready({...source,act:async(s,a)=>{
    const next=await source.act(s,a);
    if(a.action==="input") throw new TerminalFailure(0);
    return next;
  }});
  await book.act(open);
  const id=book.get().layout.activeTerminalId;
  book.drafts.set(id,"ls");
  await book.act({action:"input",id,text:"ls"});
  assert.equal(book.get().error,"termFailed");
  assert.equal(await book.act(open),false);
  await book.refresh();
  assert.deepEqual(book.get().data.terminals[0].history,["ls"]);
  assert.equal(book.drafts.get(id),"ls");
  assert.ok(book.pending());
  await book.act({action:"close",id});
  assert.equal(book.pending(),false);
  assert.equal(book.get().layout.terminalIds.length,0);
});

test("only the latest dimensions per live pane wait behind a write",async()=>{
  const source=sampleTerminalWorkspace();
  const sizes=[];
  const book=await ready({...source,act:async(s,a)=>{
    if(a.action==="size") sizes.push(a.cols);
    return source.act(s,a);
  }});
  await book.act(open);
  const entry=book.get().data.terminals[0];
  const gate=Promise.withResolvers();
  const unsubscribe=book.subscribe(()=>{
    if(book.get().data.terminals[0].cols===120) gate.resolve();
  });
  const writing=book.act({action:"input",id:entry.id,text:"help"});
  for(const cols of [90,100,120]) book.measure(entry,{cols,rows:10});
  await writing;
  await gate.promise;
  unsubscribe();
  assert.deepEqual(sizes,[120]);
  assert.equal(book.get().data.terminals[0].rows,10);
});

test("history leaves the unsent line intact and drawer bounds leave room for the composer",()=>{
  assert.deepEqual(recall(["pwd","ls"],"new",2,-1),{position:1,text:"ls"});
  assert.deepEqual(recall(["pwd","ls"],"new",1,1),{position:2,text:"new"});
  assert.deepEqual(recall([],"new",0,-1),{position:0,text:"new"});
  assert.equal(clampDrawerHeight(900,resolveTerminalDrawerMaxHeight({
    viewportHeight:700,chatColumnHeight:600,headerHeight:50,composerHeight:180,
  })),370);
  assert.deepEqual(dimensions(100,50,8,20),{cols:20,rows:4});
  assert.deepEqual(dimensions(800,200,8,20),{cols:100,rows:10});
});
