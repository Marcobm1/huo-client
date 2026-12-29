import assert from "node:assert/strict";
import {after,test} from "node:test";
import {build} from "esbuild";

// pilotSession reads the signed-in markers once, on module load.
const digest="a".repeat(64),server="dev-review";
const markers={"huo-pilot":"huo-pilot-v1:"+digest,"huo-build":server};
globalThis.location=new URL("http://127.0.0.1:8080/pilot/");
globalThis.document={querySelector(selector) {
  const name=/^meta\[name="(.+)"\]$/.exec(selector)?.[1];
  return Object.hasOwn(markers,name) ? {content:markers[name]} : null;
}};
globalThis.window=new EventTarget();
after(()=>{
  delete globalThis.location;
  delete globalThis.document;
  delete globalThis.window;
});
const {createReviewWorkspace,sampleReviewWorkspace,ReviewFailure}=await import("../src/reviewWorkspace.ts");
const {isStale,updateEvent}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const failure=status=>error=>error instanceof ReviewFailure && error.status===status;
const headers={"X-Huo-Build":server,"X-Huo-Pilot":digest,"Content-Type":"application/json"};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
const source="turn",revision="bc".repeat(32),path="src/a & b+#?.ts";
const file={path,status:"modified",added:1,removed:1};
const list={source,revision,files:[file]};
const hunk={kind:"hunk",old:0,new:0,text:"@@ -1,2 +1,2 @@"};
const context={kind:"context",old:1,new:1,text:""};
const remove={kind:"remove",old:2,new:0,text:"  before"};
const add={kind:"add",old:0,new:2,text:"  after"};
const patch={source,revision,path,lines:[hunk,context,remove,add]};
function workspace() {
  markers["huo-review"]="1";
  return createReviewWorkspace();
}

test("review requires the exact opt-in and does not fetch at startup",t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail("Unexpected request"));
  delete markers["huo-review"];
  assert.equal(createReviewWorkspace(),undefined);
  for(const value of ["","true","01","1 ","0"]) {
    markers["huo-review"]=value;
    assert.equal(createReviewWorkspace(),undefined);
  }
  assert.ok(workspace());
  assert.equal(fetch.mock.callCount(),0);
});

test("the portable import drops both signed-in endpoints and fetch",async()=>{
  const {outputFiles}=await build({
    stdin:{contents:'export {sampleReviewWorkspace} from "../src/reviewWorkspace.ts";',resolveDir:import.meta.dirname},
    bundle:true,format:"esm",target:"es2022",minify:true,write:false,
  });
  assert.match(outputFiles[0].text,/sampleReviewWorkspace/);
  assert.doesNotMatch(outputFiles[0].text,/\/api\/|\bfetch\b|huo-review/);
});

function checkRanges(lines) {
  let old=0,next=0,oldEnd=0,nextEnd=0;
  for(const line of lines) {
    if(line.kind==="hunk") {
      assert.equal(old,oldEnd);
      assert.equal(next,nextEnd);
      const [,a,b,c,d]=/^@@ -(\d+),(\d+) \+(\d+),(\d+) @@$/.exec(line.text);
      old=Number(a);
      next=Number(c);
      oldEnd=old+Number(b);
      nextEnd=next+Number(d);
      assert.equal(line.old,0);
      assert.equal(line.new,0);
    } else {
      assert.equal(line.old,line.kind==="add" ? 0 : old++);
      assert.equal(line.new,line.kind==="remove" ? 0 : next++);
    }
  }
  assert.equal(old,oldEnd);
  assert.equal(next,nextEnd);
}

test("Atlas lists only metadata and each patch agrees with its summary and hunk ranges",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail("Unexpected request"));
  const demo=sampleReviewWorkspace();
  const paths=["src/atlas.ts","docs/guide.md","src/shortcuts.ts","data/sample.bin"];
  for(const source of ["task","turn"]) {
    const snapshot=await demo.list(source,signal);
    assert.equal(snapshot.source,source);
    const {revision,files}=snapshot;
    assert.match(revision,/^[a-f0-9]{64}$/);
    assert.equal(files.length,source==="task" ? 100 : 3);
    assert.deepEqual(files.slice(0,4).map(f=>f.path),paths.slice(0,files.length));
    assert.equal(new Set(files.map(f=>f.path)).size,files.length);
    if(source==="task") assert.deepEqual(new Set(files.map(f=>f.status)),new Set(["modified","binary","added","deleted"]));
    for(const file of files) {
      const {path,status,added,removed}=file;
      assert.deepEqual(file,{path,status,added,removed});
      const result=await demo.patch(source,revision,path,signal);
      const {lines}=result;
      assert.deepEqual(result,{source,revision,path,lines});
      assert.equal(lines.length===0,status==="binary");
      assert.equal(lines.filter(l=>l.kind==="add").length,added);
      assert.equal(lines.filter(l=>l.kind==="remove").length,removed);
      checkRanges(lines);
      if(path===paths[0]) {
        assert.equal(lines.filter(l=>l.kind==="hunk").length,2);
        assert.ok(lines.some(l=>l.kind==="add" && l.text.includes("complete.length === items.length")));
        const compact=text=>text.replace(/\s/g,"");
        assert.ok(lines.some((l,i)=>l.kind==="remove" && lines[i+1]?.kind==="add" &&
          l.text!==lines[i+1].text && compact(l.text)===compact(lines[i+1].text)));
      }
    }
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("task and last turn have distinct revisions and entries never share mutable results",async()=>{
  const demo=sampleReviewWorkspace();
  const task=await demo.list("task",signal),turn=await demo.list("turn",signal);
  assert.notEqual(task.revision,turn.revision);
  for(const {path} of turn.files) {
    const original=await demo.patch("task",task.revision,path,signal);
    const last=await demo.patch("turn",turn.revision,path,signal);
    assert.notDeepEqual(original.lines,last.lines);
    original.lines[0].text="mutated";
    assert.notEqual((await demo.patch("task",task.revision,path,signal)).lines[0].text,"mutated");
    await assert.rejects(demo.patch("task",turn.revision,path,signal),failure(409));
    await assert.rejects(demo.patch("turn",task.revision,path,signal),failure(409));
  }
  task.files[0].path="mutated";
  assert.equal((await demo.list("task",signal)).files[0].path,"src/atlas.ts");
  await assert.rejects(demo.patch("turn",turn.revision,"data/sample.bin",signal),failure(404));
});

test("the pilot issues only scoped GETs, escapes the path and projects known fields",async t=>{
  const api=workspace();
  const replies=[{...list,files:[{...file,lines:[add]}]}, {...patch,action:"unused",
    lines:patch.lines.map(l=>({...l,html:"unused"}))}, {...patch,lines:[]}];
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(replies.shift()));
  assert.deepEqual(await api.list(source,signal),list);
  assert.equal(fetch.mock.callCount(),1);
  assert.deepEqual(await api.patch(source,revision,path,signal),patch);
  assert.deepEqual(await api.patch(source,revision,path,signal),{...patch,lines:[]});
  const url="/pilot/api/review/patch?source=turn&revision="+revision+"&path=src%2Fa+%26+b%2B%23%3F.ts";
  assert.deepEqual(fetch.mock.calls.map(c=>c.arguments[0]),["/pilot/api/review/list?source=turn",url,url]);
  for(const {arguments:[,options]} of fetch.mock.calls) {
    assert.deepEqual(options,{method:"GET",mode:"same-origin",credentials:"same-origin",cache:"no-store",
      redirect:"error",referrerPolicy:"no-referrer",headers:{Accept:"application/json","X-Huo-Pilot":digest},signal});
  }
});

test("invalid scopes, revisions, paths and pre-cancelled reads never reach transport",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail("Unexpected request"));
  for(const api of [workspace(),sampleReviewWorkspace()]) {
    for(const bad of ["","pilot-a","task&source=turn",null,["turn"]]) {
      await assert.rejects(api.list(bad,signal),failure(400));
      await assert.rejects(api.patch(bad,revision,path,signal),failure(400));
    }
    for(const bad of [null,"",revision.toUpperCase(),revision+"a",revision.slice(1),"z".repeat(64)])
      await assert.rejects(api.patch(source,bad,path,signal),failure(400));
    for(const bad of [null,"","..","../a","/a","a//b","a/./b","a/.Git/config","C:/win","a\\b",
      "a\0","a\n","\ud800","x".repeat(1001)])
      await assert.rejects(api.patch(source,revision,bad,signal),failure(400));
    const aborted=AbortSignal.abort();
    await assert.rejects(api.list(source,aborted),{name:"AbortError"});
    await assert.rejects(api.patch(source,revision,path,aborted),{name:"AbortError"});
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("malformed or mismatched lists and patches fail closed",async t=>{
  const api=workspace();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  for(reply of [null,[],{...list,source:"task"},{...list,revision:"bad"},{...list,files:null},
    {...list,files:[file,file]},{...list,files:Array.from({length:1001},(_,i)=>({...file,path:String(i)}))}])
    await assert.rejects(api.list(source,signal),failure(502));
  for(const bad of [{path:"../path"},{status:"renamed"},{status:"added"},{status:"deleted"},{status:"binary"},
    {removed:0.1},{added:-1},{removed:10001},{added:"1"}]) {
    reply={...list,files:[{...file,...bad}]};
    await assert.rejects(api.list(source,signal),failure(502));
  }
  for(const bad of [{source:"task"},{revision:digest},{path:"other"},{lines:null},
    {lines:Array(10001).fill(context)},{lines:Array(41).fill({...context,text:"x".repeat(10000)})}]) {
    reply={...patch,...bad};
    await assert.rejects(api.patch(source,revision,path,signal),failure(502));
  }
  for(const bad of [null,{...add,kind:"html"},{...hunk,old:1},{...hunk,text:"not a hunk"},
    {...context,new:0},{...remove,new:1},{...add,old:1},{...add,new:0},{...add,new:-1},{...add,new:1.5},
    {...add,new:2**53},...[null,"a\0","a\r","a\n","\udfff","x".repeat(16385)].map(text=>({...add,text}))]) {
    reply={...patch,lines:[bad]};
    await assert.rejects(api.patch(source,revision,path,signal),failure(502));
  }
});

test("HTTP errors preserve status, stale revisions allow retry and oversized JSON is rejected",async t=>{
  const api=workspace();
  let response;
  t.mock.method(globalThis,"fetch",async()=>response);
  for(const status of [403,404,409,413,500]) {
    response=json({},status);
    await assert.rejects(api.patch(source,revision,path,signal),failure(status));
    assert.equal(isStale(),false);
  }
  for(response of [json(list,201),json(list,200,{"Content-Type":"text/plain"}),
    new Response("{",{headers}),json({...list,unused:"x".repeat(2*1024*1024)})])
    await assert.rejects(api.list(source,signal),failure(502));
  response=json(list);
  assert.deepEqual(await api.list(source,signal),list);
});

test("cancellation during the body read and an interrupted sample read keep their abort reason",async t=>{
  const controller=new AbortController();
  const {promise,resolve}=Promise.withResolvers();
  const stream=new ReadableStream({pull(){resolve();}},{highWaterMark:0});
  t.mock.method(globalThis,"fetch",async()=>new Response(stream,{headers}));
  const read=workspace().list(source,controller.signal);
  await promise;
  const demo=sampleReviewWorkspace();
  const pending=demo.list(source,controller.signal);
  const detail=demo.patch(source,revision,path,controller.signal);
  controller.abort();
  for(const op of [read,pending,detail]) await assert.rejects(op,{name:"AbortError"});
});

test("a changed server invalidates the signed-in reader and blocks subsequent requests",async t=>{
  const api=workspace(),changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(list,200,{"X-Huo-Build":"other"}));
  await assert.rejects(api.list(source,signal),failure(0));
  assert.equal(changed.mock.callCount(),1);
  assert.equal(isStale(),true);
  assert.equal(createReviewWorkspace(),undefined);
  await assert.rejects(api.patch(source,revision,path,signal),failure(0));
  assert.equal(fetch.mock.callCount(),1);
});
