import assert from "node:assert/strict";
import {test} from "node:test";

import {PreviewBook,overview,previewPoint,reports,viewportSize} from "../src/previewBook.ts";
import {BrowserFailure} from "../src/browserWorkspace.ts";
import {sampleBrowser} from "../src/sampleBrowser.ts";
import {resolveBrowserViewportLayout,resizeFreeformViewport,lockedViewportAspectRatio} from "../src/source/browserLayout.ts";

const size={width:390,height:844,dark:true};
const deferred=()=>{
  const jobs=[];
  const book=new PreviewBook("pilot-a",{render(request,signal){
    const job=Promise.withResolvers();
    jobs.push({request,signal,...job,accept:()=>job.resolve({...request,title:"Atlas",lines:[],selection:null,frame:null})});
    return job.promise;
  }});
  return {book,jobs};
};

test("navigation only records accepted pages and truncates forward history",async()=>{
  const book=new PreviewBook("pilot-a",sampleBrowser);
  await book.resize(size);
  await book.go(reports);
  await book.refresh();
  await book.move(-1);
  assert.equal(book.get().snapshot.url,overview);
  await book.go("localhost:4173/unknown");
  assert.equal(book.get().error,"webBlocked");
  assert.equal(book.get().index,0);
  assert.deepEqual(book.get().history,[overview,reports]);
  await book.move(1);
  await book.go(overview);
  await book.move(-1);
  await book.move(-1);
  await book.go(reports);
  assert.deepEqual(book.get().history,[overview,reports]);
  assert.equal(book.get().index,1);
});

test("latest render wins when a previous response ignores its abort",async()=>{
  const {book,jobs}=deferred();
  const first=book.resize(size);
  const second=book.go(reports);
  assert.equal(jobs[0].signal.aborted,true);
  jobs[1].accept();
  await second;
  jobs[0].accept();
  await first;
  assert.equal(book.get().snapshot.url,reports);
  assert.equal(book.get().busy,false);
  assert.deepEqual(book.get().history,[overview,reports]);
});

test("Stop, rejection of a destination and detach invalidate work without a new request",async()=>{
  const {book,jobs}=deferred();
  for(const action of [book.stop,()=>book.go("file:///bad"),book.detach]){
    const pending=book.resize(size),job=jobs.at(-1);
    action();
    assert.equal(job.signal.aborted,true);
    job.accept();
    await pending;
    assert.equal(book.get().busy,false);
    assert.equal(book.get().snapshot,undefined);
  }
  await book.refresh();
  assert.equal(jobs.length,3);
});

test("lost authorization never leaves a visible snapshot",async()=>{
  const {book,jobs}=deferred();
  const first=book.resize(size);
  jobs[0].accept();
  await first;
  const second=book.go(reports);
  jobs[1].reject(new BrowserFailure(403));
  await second;
  assert.equal(book.get().error,"webDenied");
  assert.equal(book.get().snapshot,undefined);
  assert.deepEqual(book.get().history,[overview]);
});

test("offline selections match fixed fixture regions and honor cleared logs",async()=>{
  const book=new PreviewBook("pilot-b",sampleBrowser);
  await book.resize(size);
  book.clearConsole();
  await book.pick({x:40,y:90});
  assert.equal(book.get().snapshot.thread,"pilot-b");
  assert.deepEqual(book.get().snapshot.selection.box,[20,72,350,32]);
  assert.deepEqual(book.get().snapshot.lines,[]);
  await book.pick({x:0,y:130});
  assert.equal(book.get().error,"webMiss");
  await book.go(reports);
  assert.equal(book.get().snapshot.selection,null);
  assert.equal(book.get().error,undefined);
  await book.pick({x:40,y:90});
  assert.equal(book.get().snapshot.selection.text,"Reports");
});

test("the fitted viewport and client coordinates agree across orientation and scale",()=>{
  for(const dimensions of [size,{...size,width:844,height:390},{...size,width:1440,height:900}]){
    const box=resolveBrowserViewportLayout({width:320,height:540},{...dimensions,_tag:"freeform"});
    const bounds={width:box.viewportWidth,height:box.viewportHeight,left:10+box.viewportX,top:15+box.viewportY};
    assert.deepEqual(previewPoint(bounds,dimensions,bounds.left+40.5*box.viewportScale,bounds.top+90.5*box.viewportScale),{x:40,y:90});
    assert.deepEqual(previewPoint(bounds,dimensions,0,5000),{x:0,y:dimensions.height-1});
  }
});

test("device size limits also apply to aspect-locked edits",()=>{
  assert.equal(viewportSize(1),320);
  assert.equal(viewportSize(2000),1440);
  const ratio=size.width/size.height;
  const dimensions=resizeFreeformViewport(size,{x:2000,y:0},1,"east",ratio);
  assert.ok(dimensions.height<=1440 && dimensions.width>=320);
  assert.equal(lockedViewportAspectRatio(ratio,{...dimensions,_tag:"freeform"}),ratio);
});
