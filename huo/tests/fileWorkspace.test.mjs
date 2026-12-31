import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {after,test} from "node:test";
import {sampleResources} from "../src/sampleResources.ts";

// pilotSession captures the build markers once, when this page loads.
const digest="a".repeat(64),server="dev-files",csrf="test_csrf-42";
const markers={"huo-pilot":"huo-pilot-v1:"+digest,"huo-build":server};
const pilot=new URL("http://127.0.0.1:8080/pilot/");
globalThis.location=pilot;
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
const {createFileWorkspace,sampleFileWorkspace,FileFailure}=await import("../src/fileWorkspace.ts");
const {isStale,updateEvent,pilotRead,readPath}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const markOf=text=>createHash("sha256").update(text).digest("hex");
const failure=status=>error=>error instanceof FileFailure && error.status===status;
const json=(value,status=200,extra={})=>Response.json(value,{status,
  headers:{"X-Huo-Build":server,"X-Huo-Pilot":digest,...extra}});
const path="src/atlas.ts",mark=markOf("ready");
const body={path,kind:"text",text:"ready",size:5,cut:false,mark};
function workspace() {
  markers["huo-files"]=csrf;
  return createFileWorkspace();
}

test("only the portable entry chooses the sample, and the session requires an explicit file grant",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail("Unexpected request"));
  for(const token of [undefined,"","bad token","bad\nheader","x".repeat(257)]) {
    if(token===undefined) delete markers["huo-files"];
    else markers["huo-files"]=token;
    assert.equal(createFileWorkspace(),undefined);
  }
  globalThis.location=new URL("file:///preview/index.html");
  try {
    const files=createFileWorkspace();
    assert.deepEqual((await files.tree("",signal)).entries.map(e=>e.name),["data","docs","src"]);
    const sample=await sampleResources.list(signal);
    for(const {path,excerpt} of sample.files) {
      assert.equal((await files.read(path,signal)).text,excerpt);
    }
    const guide=await files.read("docs/guide.md",signal);
    await files.save(guide.path,"Changed",guide.mark);
    assert.equal((await files.read(guide.path,signal)).text,"Changed");
    assert.deepEqual(await createFileWorkspace().read(guide.path,signal),guide);
    assert.equal(fetch.mock.callCount(),0);
  } finally {globalThis.location=pilot;}
});

test("sample search is literal, bounded and reports file names and one-based lines",async()=>{
  const files=sampleFileWorkspace();
  const long=await files.read("docs/long.md",signal);
  assert.equal(long.text.split("\n").length,200);
  assert.equal(long.mark,markOf(long.text));
  assert.deepEqual((await files.search("waypoint 180",signal)).hits,[{path:long.path,line:180,text:"Waypoint 180"}]);
  const all=await files.search("Waypoint",signal);
  assert.equal(all.more,true);
  assert.equal(all.hits.length,100);
  assert.deepEqual((await files.search("atlas.ts",signal)).hits,[{path,line:0,text:""}]);
  assert.equal((await files.search("READY",signal)).hits.find(hit=>hit.path===path).line,2);
  assert.deepEqual(await files.search(".*[",signal),{more:false,hits:[]});
  await files.save(long.path,".*[ é",long.mark);
  assert.deepEqual((await files.search(".*[",signal)).hits,[{path:long.path,line:1,text:".*[ é"}]);
  assert.equal((await files.read(long.path,signal)).size,6);
  await assert.rejects(files.tree("unknown",signal),failure(404));
  await assert.rejects(files.read("missing",signal),failure(404));
});

test("the portable sample refuses partial, binary and stale edits, including simultaneous saves",async()=>{
  const files=sampleFileWorkspace();
  const large=await files.read("data/large.txt",signal),bin=await files.read("data/sample.bin",signal);
  assert.ok(large.cut && large.size>400_000 && large.text.length===400_000);
  assert.equal(bin.kind,"binary");
  assert.equal(bin.text,"");
  for(const file of [large,bin]) {
    assert.equal(file.mark,"");
    await assert.rejects(files.save(file.path,"edit",mark),failure(403));
  }
  const original=await files.read(path,signal);
  const saves=await Promise.allSettled(["left","right"].map(text=>files.save(path,text,original.mark)));
  assert.equal(saves.filter(r=>r.status==="fulfilled").length,1);
  assert.ok(failure(409)(saves.find(r=>r.status==="rejected").reason));
  const saved=await files.read(path,signal);
  assert.equal(saved.mark,markOf(saved.text));
  assert.deepEqual(saves.find(r=>r.status==="fulfilled").value,{mark:saved.mark});
  await assert.rejects(files.save(path,"stale",original.mark),failure(409));
  assert.deepEqual(await files.read(path,signal),saved);
});

test("the session uses three fixed reads and a single authenticated save with no generic POST",async t=>{
  const files=workspace();
  const updated=markOf("new");
  const entry={name:"src",dir:true,ignored:false},hit={path,line:2,text:"ready"};
  const responses=[{path:"",more:false,entries:[{...entry,url:"unused"}]},{...body,action:"unused"},
    {more:true,hits:[{...hit,url:"unused"}]},{mark:updated,extra:"unused"}];
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(responses.shift()));
  assert.deepEqual(await files.tree("",signal),{path:"",more:false,entries:[entry]});
  assert.deepEqual(await files.read(path,signal),body);
  assert.deepEqual(await files.search("a & b+#?",signal),{more:true,hits:[hit]});
  assert.deepEqual(await files.save(path,"new",mark),{mark:updated});
  assert.deepEqual(fetch.mock.calls.map(c=>c.arguments[0]),[
    "/pilot/api/files/tree?path=","/pilot/api/files/read?path=src%2Fatlas.ts",
    "/pilot/api/files/search?q=a+%26+b%2B%23%3F","/pilot/api/files/save",
  ]);
  for(const [index,call] of fetch.mock.calls.entries()) {
    const [,options]=call.arguments,headers=new Headers(options.headers);
    assert.equal(options.credentials,"same-origin");
    assert.equal(options.mode,"same-origin");
    assert.equal(options.cache,"no-store");
    assert.equal(options.redirect,"error");
    assert.equal(options.referrerPolicy,"no-referrer");
    assert.equal(headers.get("X-Huo-Pilot"),digest);
    assert.equal(headers.get("X-Huo-Build"),server);
    if(index===3) {
      assert.equal(options.method,"POST");
      assert.equal(headers.get("x-baton-csrf"),csrf);
      assert.equal(headers.get("Content-Type"),"application/json");
      assert.deepEqual(JSON.parse(options.body),{path,text:"new",mark});
    } else {
      assert.equal(options.method,"GET");
      assert.equal(options.signal,signal);
      assert.equal(options.body,undefined);
      assert.equal(headers.has("x-baton-csrf"),false);
    }
  }
  assert.throws(()=>readPath("/pilot/api/files/save"));
  await assert.rejects(pilotRead("/pilot/status",{method:"POST"}));
  assert.equal(fetch.mock.callCount(),4);
});

test("invalid inputs and cancellation stop before transport, including oversized UTF-8 saves",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",async()=>assert.fail("Unexpected request"));
  for(const files of [sampleFileWorkspace(),workspace()]) {
    for(const bad of [null,12,"/etc/passwd","C:/win","a\\b","a//b","..","./file","src/../file",
      ".GIT/config","file\0name","a".repeat(1001)]) {
      await assert.rejects(files.tree(bad,signal),failure(400));
      await assert.rejects(files.read(bad,signal),failure(400));
      await assert.rejects(files.save(bad,"x",mark),failure(400));
    }
    await assert.rejects(files.read("",signal),failure(400));
    for(const bad of [null,"",123,"short","a".repeat(65),"g".repeat(64)])
      await assert.rejects(files.save(path,"x",bad),failure(400));
    for(const bad of [null,"a\0b","\ud800",42]) await assert.rejects(files.save(path,bad,mark),failure(400));
    for(const bad of ["","  ",null,"a\nb","x".repeat(201)])
      await assert.rejects(files.search(bad,signal),failure(400));
    await assert.rejects(files.save(path,"é".repeat(1_000_001),mark),failure(413));
    const aborted=AbortSignal.abort();
    await assert.rejects(files.tree("",aborted),{name:"AbortError"});
    await assert.rejects(files.read(path,aborted),{name:"AbortError"});
    await assert.rejects(files.search("key",aborted),{name:"AbortError"});
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("byte limits allow normalized line endings and keep truncated previews read-only",async t=>{
  const files=workspace();
  let response=json({...body,text:"é\n",size:4,mark:markOf("é\r\n")});
  t.mock.method(globalThis,"fetch",async()=>response);
  assert.equal((await files.read(path,signal)).text,"é\n");
  response=json({...body,text:"é\n",size:5});
  await assert.rejects(files.read(path,signal),failure(502));
  response=json({...body,text:"a".repeat(399_999)+"\ufffd",size:400_001,cut:true,mark:""});
  assert.equal((await files.read(path,signal)).mark,"");
  response=json({...body,size:400_001,cut:true});
  await assert.rejects(files.read(path,signal),failure(502));
  const sample=sampleFileWorkspace();
  const original=await sample.read(path,signal);
  await assert.rejects(sample.save(path,"é".repeat(200_001),original.mark),failure(413));
  await sample.save(path,"é".repeat(200_000),original.mark);
  const large=await sample.read(path,signal);
  assert.equal(large.size,400_000);
  assert.equal(large.text.length,200_000);
  assert.ok(large.mark);
});

test("reject malformed and mismatched projections, preserve HTTP failures and check late cancellation",async t=>{
  const files=workspace();
  let response;
  t.mock.method(globalThis,"fetch",async()=>response);
  for(const patch of [{path:"elsewhere"},{kind:"unknown"},{kind:"binary"},{size:-1},{size:1.5},
    {size:400_001},{text:12},{text:"x".repeat(400_001)},{cut:1},{cut:true},{mark:"bad"},{mark:null}]) {
    response=json({...body,...patch});
    await assert.rejects(files.read(path,signal),failure(502));
  }
  response=json({path,kind:"binary",size:8,text:"",cut:false});
  assert.equal((await files.read(path,signal)).mark,"");
  const entry={name:"src",dir:true,ignored:false};
  for(const entries of [[{...entry,name:"../a"}],[{...entry,ignored:1}],[entry,entry],Array(1001).fill(entry)]) {
    response=json({path:"",entries,more:false});
    await assert.rejects(files.tree("",signal),failure(502));
  }
  const hit={path,line:0,text:""};
  for(const hits of [[{...hit,line:-1}],[{...hit,path:"../x"}],[{...hit,text:{}}],Array(101).fill(hit)]) {
    response=json({hits,more:false});
    await assert.rejects(files.search("atlas",signal),failure(502));
  }
  response=json({mark:""});
  await assert.rejects(files.save(path,"x",mark),failure(502));
  for(const status of [403,404,409,413,500]) {
    response=json({},status);
    await assert.rejects(files.save(path,"x",mark),failure(status));
    assert.equal(isStale(),false);
  }
  const controller=new AbortController();
  response=json(body);
  response.json=async()=>{controller.abort();return body;};
  await assert.rejects(files.read(path,controller.signal),{name:"AbortError"});
});

test("a server switch during a save invalidates the entire preview and prevents retries",async t=>{
  const files=workspace();
  const changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json({mark},200,{"X-Huo-Build":"other"}));
  await assert.rejects(files.save(path,"x",mark),FileFailure);
  assert.equal(changed.mock.callCount(),1);
  assert.equal(isStale(),true);
  assert.equal(createFileWorkspace(),undefined);
  await assert.rejects(files.read(path,signal),FileFailure);
  await assert.rejects(files.save(path,"x",mark),FileFailure);
  await assert.rejects(pilotRead("/pilot/status",{}));
  assert.equal(fetch.mock.callCount(),1);
});
