import assert from "node:assert/strict";
import {after,test} from "node:test";
import {build} from "esbuild";

// pilotSession captures the build on import. All requests in this suite are synthetic.
const digest="a".repeat(64),server="dev-git",csrf="test_csrf-42";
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
const {createGitWorkspace,sampleGitWorkspace,validBranch,GitFailure}=await import("../src/gitWorkspace.ts");
const {isStale,updateEvent}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const failure=status=>error=>error instanceof GitFailure && error.status===status;
const headers={"X-Huo-Build":server,"X-Huo-Pilot":digest,"Content-Type":"application/json"};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
function workspace() {
  markers["huo-git"]=csrf;
  return createGitWorkspace();
}
const script={action:"script"},setup={action:"setup"},remove={action:"remove"};
const copy={action:"copy",branch:"work/one",base:"layout"};
const commit={action:"commit",message:"Update guide",paths:["docs/guide.md"]};
const switchTo=branch=>({action:"switch",branch});
const create=branch=>({action:"create",branch});
const atlas=await sampleGitWorkspace().read("atlas",signal);
const {revision,local}=atlas;

test("branch names use bounded ASCII segments and exclude reserved refs",()=>{
  for(const name of ["main","a","A1/0.1/Q_test-2","a".repeat(80),"release/atlas"])
    assert.equal(validBranch(name),true);
  for(const name of [null,1,["main"],"","HEAD","-b","_a","a//b","/a","a/","a/-b","a/_b",".git",
    "a/.b","a..b","a.","a./b","a.lock","a.lock/b","a.LOCK","example/Head","a b","a\\b","a@{","a\n","a\0","é","a".repeat(81)])
    assert.equal(validBranch(name),false);
});

test("signed-in Git requires a bounded CSRF grant and never reads or runs on startup",t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail("Unexpected request"));
  delete markers["huo-git"];
  assert.equal(createGitWorkspace(),undefined);
  for(const token of ["","bad token","bad\nheader","x".repeat(257)]) {
    markers["huo-git"]=token;
    assert.equal(createGitWorkspace(),undefined);
  }
  assert.ok(workspace());
  assert.equal(fetch.mock.callCount(),0);
});

test("the portable import drops the API, transport and write grant",async()=>{
  const {outputFiles}=await build({
    stdin:{contents:'export {sampleGitWorkspace,validBranch,GitFailure} from "../src/gitWorkspace.ts";',
      resolveDir:import.meta.dirname},
    bundle:true,format:"esm",target:"es2022",minify:true,write:false,
  });
  assert.match(outputFiles[0].text,/sampleGitWorkspace/);
  assert.doesNotMatch(outputFiles[0].text,/\/api\/|\bfetch\b|huo-git|X-Baton-CSRF|localStorage|sessionStorage/);
});

test("projects and factories own independent snapshots and folders have no Git actions",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail("Unexpected request"));
  const demo=sampleGitWorkspace();
  const first=await demo.read("atlas",signal);
  assert.deepEqual(first,atlas);
  assert.equal(first.local.branch,"layout");
  assert.deepEqual(first.local.branches.sort(),["layout","main","release/atlas"]);
  assert.deepEqual(first.local.files.map(f=>f.path),["src/atlas.ts","docs/guide.md"]);
  assert.match(first.revision,/^[a-f0-9]{64}$/);
  assert.match(first.local.head,/^[a-f0-9]{40}$/);
  first.local.files[0].path="other";
  first.local.branches.push("other");
  assert.deepEqual(await demo.read("atlas",signal),atlas);
  const beacon=await demo.read("beacon",signal);
  assert.equal(beacon.local.branch,"arrivals");
  assert.deepEqual(beacon.local.branches.sort(),["arrivals","main"]);
  assert.deepEqual(beacon.local.files,[]);
  const folder=await demo.read("folder",signal);
  assert.deepEqual(folder,{project:"folder",revision:folder.revision,local:null,copy:null,setup:"none",checks:0});
  await assert.rejects(demo.act("folder",folder.revision,"local",script),failure(403));
  await assert.rejects(demo.act("beacon",revision,"local",script),failure(409));
  const result=await demo.act("atlas",revision,"local",script);
  assert.deepEqual(result,{...atlas,revision:result.revision,checks:1});
  result.local.files.length=0;
  assert.deepEqual((await demo.read("atlas",signal)).local,local);
  assert.deepEqual(await sampleGitWorkspace().read("atlas",signal),atlas);
  assert.equal((await demo.read("beacon",signal)).checks,0);
  assert.equal(fetch.mock.callCount(),0);
});

test("Atlas copies a committed tip even when dirty and setup requires explicit attempts",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail("Unexpected request"));
  const demo=sampleGitWorkspace();
  for(const action of [create("new"),switchTo("main"),{...copy,base:"missing"},{...copy,branch:"main"}])
    await assert.rejects(demo.act("atlas",revision,"local",action),failure(422));
  const pending=await demo.act("atlas",revision,"local",copy);
  assert.equal(pending.setup,"pending");
  assert.equal(pending.checks,0);
  assert.deepEqual(pending.local.files,local.files);
  assert.deepEqual(pending.copy,{...local,branches:[...local.branches,copy.branch],branch:copy.branch,files:[]});
  assert.deepEqual(pending.local.branches,pending.copy.branches);
  await assert.rejects(demo.act("atlas",pending.revision,"local",{...copy,branch:"other"}),failure(422));
  await assert.rejects(demo.act("atlas",pending.revision,"copy",script),failure(422));
  await assert.rejects(demo.act("atlas",pending.revision,"copy",commit),failure(422));
  const failed=await demo.act("atlas",pending.revision,"copy",setup);
  assert.deepEqual(failed,{...pending,revision:failed.revision,setup:"failed"});
  await assert.rejects(demo.act("atlas",failed.revision,"copy",script),failure(422));
  await assert.rejects(demo.act("atlas",pending.revision,"copy",setup),failure(409));
  const ready=await demo.act("atlas",failed.revision,"copy",setup);
  assert.equal(ready.setup,"ready");
  await assert.rejects(demo.act("atlas",ready.revision,"copy",setup),failure(422));
  const checked=await demo.act("atlas",ready.revision,"copy",script);
  assert.deepEqual(checked,{...ready,revision:checked.revision,checks:1});
  const removed=await demo.act("atlas",checked.revision,"copy",remove);
  assert.deepEqual(removed,{...checked,revision:removed.revision,setup:"none",copy:null});
  assert.ok(removed.local.branches.includes(copy.branch));
  assert.equal(fetch.mock.callCount(),0);
});

test("Beacon can branch from the current tip, copy another base and switch only after removal",async()=>{
  const demo=sampleGitWorkspace();
  let state=await demo.read("beacon",signal);
  const act=async(action,target="local")=>state=await demo.act("beacon",state.revision,target,action);
  const arrivals=state.local.head;
  for(const action of [switchTo("arrivals"),switchTo("unknown"),create("main"),create("main/topic")])
    await assert.rejects(act(action),failure(422));
  await act(create("feature"));
  assert.equal(state.local.head,arrivals);
  assert.equal(state.local.branch,"feature");
  await act({...copy,base:"main"});
  const main=state.copy.head;
  assert.notEqual(main,arrivals);
  await act(setup,"copy");
  assert.equal(state.setup,"ready");
  await act(script,"copy");
  assert.equal(state.checks,1);
  await assert.rejects(act(switchTo(copy.branch)),failure(422));
  await act(create("another"));
  assert.deepEqual(state.local.branches,state.copy.branches);
  await act(remove,"copy");
  await assert.rejects(act(remove,"copy"),failure(422));
  await assert.rejects(act(create(copy.branch)),failure(422));
  await act(switchTo(copy.branch));
  assert.equal(state.local.head,main);
  await act(switchTo("arrivals"));
  assert.equal(state.local.head,arrivals);
});

test("partial commits are atomic, stale clicks cannot repeat them and tips survive switching",async()=>{
  const demo=sampleGitWorkspace();
  const other={...commit,message:"Check maps",paths:["src/atlas.ts"]};
  await assert.rejects(demo.act("atlas",revision,"local",{...commit,paths:[...commit.paths,"missing"]}),failure(422));
  assert.deepEqual(await demo.read("atlas",signal),atlas);
  const [first,second]=await Promise.allSettled([commit,other].map(a=>demo.act("atlas",revision,"local",a)));
  assert.equal(first.status,"fulfilled");
  assert.ok(failure(409)(second.reason));
  const saved=first.value;
  assert.deepEqual(saved.local.files,[local.files[0]]);
  assert.notEqual(saved.local.head,local.head);
  assert.equal(saved.local.subject,commit.message);
  await assert.rejects(demo.act("atlas",saved.revision,"local",commit),failure(422));
  const clean=await demo.act("atlas",saved.revision,"local",other);
  assert.deepEqual(clean.local.files,[]);
  assert.notEqual(clean.local.head.slice(0,7),saved.local.head.slice(0,7));
  const main=await demo.act("atlas",clean.revision,"local",switchTo("main"));
  const restored=await demo.act("atlas",main.revision,"local",switchTo("layout"));
  assert.deepEqual(restored.local,clean.local);
});

test("both adapters reject malformed actions, paths and targets before any transport",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail("Unexpected request"));
  for(const api of [workspace(),sampleGitWorkspace()]) {
    for(const project of [null,["atlas"],"","atlas&project=folder","other"]) {
      await assert.rejects(api.read(project,signal),failure(400));
      await assert.rejects(api.act(project,revision,"local",script),failure(400));
    }
    await assert.rejects(api.act("folder",revision,"local",script),failure(403));
    for(const bad of [null,revision.toUpperCase(),"x".repeat(64),revision.slice(1),revision+"a"])
      await assert.rejects(api.act("atlas",bad,"local",script),failure(400));
    for(const bad of [null,"","remote",["local"]])
      await assert.rejects(api.act("atlas",revision,bad,script),failure(400));
    for(const action of [setup,remove,null,[],{}, {action:"push"}, {...script,command:"other"},
      {...script,target:"copy"},{...script,revision:"other"},{...script,project:"beacon"},
      Object.create(script),{...copy,base:"../main"},{...copy,branch:copy.base},create("HEAD"),switchTo(""),
      {...commit,paths:[]},{...commit,paths:null},{...commit,paths:["a","a"]},
      {...commit,paths:Array.from({length:1001},(_,i)=>String(i))}])
      await assert.rejects(api.act("atlas",revision,"local",action),failure(400));
    for(const action of [copy,create("other"),switchTo("main")])
      await assert.rejects(api.act("atlas",revision,"copy",action),failure(400));
    for(const message of [null,["subject"],"","  ","a\nb","a\rb","a\0","\ud800","x".repeat(201)])
      await assert.rejects(api.act("atlas",revision,"local",{...commit,message}),failure(400));
    for(const path of [null,"","..","../a","/a","a//b","a/./b","a/.Git/config","C:/win","a\\b",
      "a\0","a\n","\ud800","x".repeat(1001)])
      await assert.rejects(api.act("atlas",revision,"local",{...commit,paths:[path]}),failure(400));
    await assert.rejects(api.read("atlas",AbortSignal.abort()),{name:"AbortError"});
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("GET and flat POST use fixed same-origin options with CSRF only on writes",async t=>{
  const api=workspace(),demo=sampleGitWorkspace();
  // Use independent 64-character object IDs and dirty copy data from the signed-in fixture.
  const path="src/a & b+#?.ts";
  const tip={...local,head:"e".repeat(64),branches:["layout","main","other"]};
  const dirty={...atlas,local:tip,copy:{...tip,branch:"other",branches:[...tip.branches].reverse(),
    files:[{path,status:"added"},{path:"gone",status:"deleted"}]},setup:"ready"};
  const partial={action:"commit",paths:[path],message:"Add file"};
  const updated={...dirty,revision:"c".repeat(64),copy:{...dirty.copy,head:"d".repeat(64),
    files:dirty.copy.files.slice(1),subject:partial.message}};
  const replies=[dirty,await demo.read("beacon",signal),await demo.read("folder",signal)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(replies.shift()));
  for(const project of ["atlas","beacon","folder"]) {
    const expected=replies[0];
    assert.deepEqual(await api.read(project,signal),expected);
  }
  replies.push(updated);
  assert.deepEqual(await api.act("atlas",revision,"copy",partial),updated);
  const created=await demo.act("atlas",revision,"local",copy);
  replies.push(created);
  assert.deepEqual(await api.act("atlas",revision,"local",copy),created);
  assert.deepEqual(fetch.mock.calls.map(c=>c.arguments[0]),["/pilot/api/git?project=atlas",
    "/pilot/api/git?project=beacon","/pilot/api/git?project=folder","/pilot/api/git","/pilot/api/git"]);
  const policy={mode:"same-origin",credentials:"same-origin",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer"};
  const base={Accept:"application/json","X-Huo-Pilot":digest,"X-Huo-Build":server};
  for(const [index,call] of fetch.mock.calls.entries()) {
    const [,options]=call.arguments;
    if(index<3) assert.deepEqual(options,{...policy,method:"GET",headers:base,signal});
    else {
      const {body,...rest}=options;
      assert.deepEqual(rest,{...policy,method:"POST",
        headers:{...base,"Content-Type":"application/json","X-Baton-CSRF":csrf}});
      assert.deepEqual(JSON.parse(body),{project:"atlas",revision,target:index===3 ? "copy" : "local",
        ...(index===3 ? partial : copy)});
    }
  }
});

test("invalid or inconsistent snapshots never reach callers",async t=>{
  const api=workspace();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  const created=await sampleGitWorkspace().act("atlas",revision,"local",copy);
  for(reply of [null,[],{...atlas,extra:1},{...atlas,project:"beacon"},{...atlas,revision:"short"},
    {...atlas,local:null},{...atlas,setup:"ready"},{...atlas,checks:-1},{...atlas,checks:1.1},
    {...atlas,checks:2**53},{...created,setup:"none"},{...created,setup:"unknown"},
    {...created,copy:created.local},{...created,local},{...created,copy:{...created.copy,head:"a".repeat(64)}}])
    await assert.rejects(api.read("atlas",signal),failure(502));
  reply={...atlas,project:"folder"};
  await assert.rejects(api.read("folder",signal),failure(502));
  for(const bad of [{extra:1},{head:"a".repeat(41)},{head:"F".repeat(40)},{branch:"HEAD"},{subject:"a\nb"},
    {branches:[]},{branches:["layout","layout"]},{branches:["layout","a..b"]},{branches:["main"]},
    {branches:["layout",...Array.from({length:1000},(_,i)=>String(i))]},{files:null},
    {files:[local.files[0],local.files[0]]},{files:Array.from({length:1001},(_,i)=>({path:String(i),status:"added"}))},
    {files:[null]},{files:[{path:"a",status:"unknown"}]},{files:[{path:"../file",status:"added"}]},
    {files:[{...local.files[0],extra:1}]}]) {
    reply={...atlas,local:{...local,...bad}};
    await assert.rejects(api.read("atlas",signal),failure(502));
  }
  reply={...atlas,project:"beacon"};
  await assert.rejects(api.act("atlas",revision,"local",script),failure(502));
});

test("invalid bodies are bounded and HTTP or transport failures never trigger a retry",async t=>{
  const api=workspace();
  let response;
  const fetch=t.mock.method(globalThis,"fetch",async()=>{
    if(!response) throw new TypeError("disconnected");
    return response;
  });
  const act=()=>api.act("atlas",revision,"local",commit);
  for(const status of [403,409,422,500]) {
    response=json({},status);
    await assert.rejects(act(),failure(status));
    assert.equal(isStale(),false);
  }
  response=null;
  await assert.rejects(act(),failure(0));
  assert.equal(fetch.mock.callCount(),5);
  for(response of [json(atlas,201),json(atlas,200,{"Content-Type":"text/plain"}),
    new Response("{",{headers}),new Response(null,{headers}),
    new Response(" ".repeat(2*1024*1024)+JSON.stringify(atlas),{headers})])
    await assert.rejects(api.read("atlas",signal),failure(502));
  response=json(atlas);
  Object.defineProperty(response,"redirected",{value:true});
  await assert.rejects(api.read("atlas",signal),failure(502));
});

test("cancellation during streaming or a sample read preserves the abort reason",async t=>{
  const controller=new AbortController();
  const {promise,resolve}=Promise.withResolvers();
  const stream=new ReadableStream({pull(){resolve();}},{highWaterMark:0});
  t.mock.method(globalThis,"fetch",async()=>new Response(stream,{headers}));
  const read=workspace().read("atlas",controller.signal);
  await promise;
  const pending=sampleGitWorkspace().read("atlas",controller.signal);
  controller.abort();
  for(const op of [read,pending]) await assert.rejects(op,{name:"AbortError"});
});

test("a changed build invalidates the signed-in workspace and blocks subsequent actions",async t=>{
  const api=workspace(),changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(atlas,200,{"X-Huo-Build":"other"}));
  await assert.rejects(api.act("atlas",revision,"local",script),failure(0));
  assert.equal(changed.mock.callCount(),1);
  assert.equal(isStale(),true);
  assert.equal(createGitWorkspace(),undefined);
  await assert.rejects(api.read("atlas",signal),failure(0));
  await assert.rejects(api.act("atlas",revision,"local",script),failure(0));
  assert.equal(fetch.mock.callCount(),1);
});
