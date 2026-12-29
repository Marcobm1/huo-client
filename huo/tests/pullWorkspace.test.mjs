import assert from "node:assert/strict";
import {after,test} from "node:test";
import {build} from "esbuild";
import {sampleDetails} from "../src/sampleDetails.ts";

// pilotSession captures the build on import. Even an unexpected request cannot reach the network.
const originalFetch=globalThis.fetch;
globalThis.fetch=()=>assert.fail("Unexpected request");
const digest="a".repeat(64),server="dev-pulls",csrf="test_csrf-42";
const markers={"huo-pilot":"huo-pilot-v1:"+digest,"huo-build":server};
globalThis.location=new URL("http://127.0.0.1:8080/pilot/");
globalThis.document={querySelector(selector) {
  const name=/^meta\[name="(.+)"\]$/.exec(selector)?.[1];
  return Object.hasOwn(markers,name) ? {content:markers[name]} : null;
}};
globalThis.window=new EventTarget();
after(()=>{
  globalThis.fetch=originalFetch;
  delete globalThis.location;
  delete globalThis.document;
  delete globalThis.window;
});
const {createPullWorkspace,samplePullWorkspace,PullFailure}=await import("../src/pullWorkspace.ts");
const {isStale,updateEvent}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const failure=status=>error=>error instanceof PullFailure && error.status===status;
const headers={"X-Huo-Build":server,"X-Huo-Pilot":digest,"Content-Type":"application/json"};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
function workspace() {
  markers["huo-pulls"]=csrf;
  return createPullWorkspace();
}
const merge={action:"merge"},watch={action:"watch",watching:true};
const link=thread=>({action:"link",thread});
const comment=text=>({action:"comment",text});
const review=(event,text="")=>({action:"review",event,text});
const demo=samplePullWorkspace();
const prs=await demo.list("pr",signal),issues=await demo.list("issue",signal);
const green=await demo.read(46,signal),issue=await demo.read(51,signal);

test("only a signed-in grant enables pulls and creation sends nothing",t=>{
  const fetch=t.mock.method(globalThis,"fetch");
  assert.equal(createPullWorkspace(),undefined);
  for(const token of ["","bad token","bad\nheader","x".repeat(257)]) {
    markers["huo-pulls"]=token;
    assert.equal(createPullWorkspace(),undefined);
  }
  assert.ok(workspace());
  assert.equal(fetch.mock.callCount(),0);
});

test("the portable export drops the API, fetch, storage and write grant",async()=>{
  const {outputFiles}=await build({
    stdin:{contents:'export {samplePullWorkspace,PullFailure} from "../src/pullWorkspace.ts";',
      resolveDir:import.meta.dirname},
    bundle:true,format:"esm",target:"es2022",minify:true,write:false,
  });
  assert.match(outputFiles[0].text,/samplePullWorkspace/);
  assert.doesNotMatch(outputFiles[0].text,/\/api\/|\bfetch\b|huo-pulls|X-Baton-CSRF|X-Huo-|localStorage|sessionStorage/);
});

test("Atlas lists and validated details agree with the existing worker history",async t=>{
  assert.deepEqual(prs.map(p=>p.number),[46,44,45,47,48,42,43]);
  assert.deepEqual(issues.map(p=>p.number),[51,52,53]);
  assert.equal(green.title,"Keep map labels readable");
  assert.equal(green.thread,"pilot-b");
  assert.equal(green.watching,false);
  assert.ok(green.canReview && green.canMerge && green.comments.length);
  assert.ok(green.reviews.some(r=>r.event==="approve" && r.sha===green.sha));
  assert.equal(issue.title,"Keyboard focus on mobile");
  assert.equal(issue.thread,"pilot-a");
  assert.match(issue.comments[0].text,/<b>focus<\/b>/);
  assert.equal(issues[1].thread,null);
  assert.equal(issues[2].state,"closed");
  const {workers}=await sampleDetails.read("pilot-a",signal);
  for(const {pull,added,removed} of workers.filter(w=>w.pull)) {
    const d=await demo.read(pull.number,signal);
    assert.deepEqual([d.title,d.checks,d.state,d.added,d.removed,d.thread],
      [pull.title,pull.checks,pull.merged?"merged":"open",added,removed,"pilot-a"]);
  }
  let reply;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  const api=workspace();
  for(const list of [prs,issues]) {
    reply=list;
    assert.deepEqual(await api.list(list[0].kind,signal),list);
    for(const item of list) {
      reply=await demo.read(item.number,signal);
      assert.deepEqual(await api.read(item.number,signal),reply);
      assert.deepEqual(Object.fromEntries(Object.keys(item).map(k=>[k,reply[k]])),item);
      assert.match(reply.revision,/^[a-f0-9]{64}$/);
      if(item.kind==="pr") {
        assert.match(reply.sha,/^[a-f0-9]{40}$/);
        assert.ok(reply.jobs[0].name);
      } else {
        assert.equal(reply.sha,"");
        assert.equal(reply.canComment,reply.state==="open");
      }
    }
  }
});

test("lists, nested records, action results and separate tabs never share mutable state",async()=>{
  const api=samplePullWorkspace();
  const list=await api.list("pr",signal);
  list[0].labels.push("changed");
  list.pop();
  const copy=await api.read(46,signal);
  copy.comments[0].text="other";
  copy.jobs[0].state="failed";
  copy.reviews.length=0;
  assert.deepEqual(await api.read(46,signal),green);
  assert.deepEqual(await api.list("pr",signal),prs);
  const updated=await api.act(issue,comment("  Reproduced.\n "));
  assert.equal(updated.comments.at(-1).text,"Reproduced.");
  updated.comments.pop();
  assert.equal((await api.read(51,signal)).comments.length,2);
  assert.equal((await api.list("issue",signal))[0].commentCount,2);
  assert.deepEqual(await demo.read(51,signal),issue);
});

test("reviews pin the head, comments keep change requests and approval only clears review blockers",async()=>{
  const api=samplePullWorkspace();
  const changes=await api.act(green,review("changes","  Raise contrast.  "));
  assert.equal(changes.reason,"changes");
  assert.equal(changes.canMerge,false);
  assert.deepEqual(changes.reviews.at(-1),{author:"You",text:"Raise contrast.",event:"changes",sha:green.sha});
  await assert.rejects(api.act(changes,merge),failure(422));
  const note=await api.act(changes,review("comment","On the hill layer."));
  assert.equal(note.canMerge,false);
  const ready=await api.act(note,review("approve"));
  assert.equal(ready.canMerge,true);
  const watched=await api.act(ready,watch);
  const merged=await api.act(watched,merge);
  assert.equal(merged.state,"merged");
  assert.equal(merged.reason,"ended");
  assert.ok(!merged.canReview && !merged.canComment && !merged.canMerge && !merged.watching);
  for(const [number,reason] of [[44,"checks"],[45,"running"],[47,"conflicts"]]) {
    const blocked=await api.act(await api.read(number,signal),review("approve"));
    assert.equal(blocked.reason,reason);
    await assert.rejects(api.act({...blocked,canMerge:true,reason:""},merge),failure(422));
  }
});

test("links include ended items, watches require a unique open pull per thread",async()=>{
  const api=samplePullWorkspace();
  const failed=await api.read(44,signal),pending=await api.read(45,signal);
  assert.ok(failed.watching);
  await assert.rejects(api.act(pending,watch),failure(422));
  assert.deepEqual(await api.read(45,signal),pending);
  assert.deepEqual(await api.read(44,signal),failed);
  const moved=await api.act(failed,link("pilot-b"));
  assert.equal(moved.watching,false);
  const watched=await api.act(pending,watch);
  assert.equal(watched.watching,true);
  const unlinked=await api.act(watched,link(null));
  assert.equal(unlinked.watching,false);
  await assert.rejects(api.act(unlinked,watch),failure(422));
  const linked=await api.act(unlinked,link("pilot-a"));
  const stopped=await api.act(await api.act(linked,watch),{action:"watch",watching:false});
  assert.equal(stopped.watching,false);
  for(const number of [42,51,52,53]) {
    const item=await api.act(await api.read(number,signal),link("pilot-b"));
    assert.equal(item.thread,"pilot-b");
    await assert.rejects(api.act(item,watch),failure(422));
    await assert.rejects(api.act(item,review("approve")),failure(403));
    await assert.rejects(api.act(item,merge),failure(422));
    if(item.state!=="open") await assert.rejects(api.act({...item,canComment:true},comment("Test")),failure(403));
  }
});

test("one concurrent action wins and stale heads or revisions cannot update the record",async()=>{
  const api=samplePullWorkspace();
  const [first,again]=await Promise.allSettled([api.act(green,watch),api.act(green,merge)]);
  assert.equal(first.status,"fulfilled");
  assert.ok(failure(409)(again.reason));
  const saved=first.value;
  for(const stale of [green,{...saved,sha:"a".repeat(40)},{...saved,revision:"b".repeat(64)}]) {
    for(const action of [merge,review("approve"),comment("Text"),link(null),watch])
      await assert.rejects(api.act(stale,action),failure(409));
  }
  assert.deepEqual(await api.read(46,signal),saved);
});

test("both adapters reject malformed selectors, inputs and forged grants before transport",async t=>{
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  for(const api of [workspace(),samplePullWorkspace()]) {
    const badSelectors=fetch.mock.callCount();
    for(const kind of [null,["pr"],"pr&other=1","pull"])
      await assert.rejects(api.list(kind,signal),failure(400));
    for(const number of [null,"46","46/do/merge",0,-1,46.1,49,Number.MAX_SAFE_INTEGER+1])
      await assert.rejects(api.read(number,signal),failure(400));
    await assert.rejects(api.list("pr",AbortSignal.abort()),{name:"AbortError"});
    await assert.rejects(api.read(46,AbortSignal.abort()),{name:"AbortError"});
    assert.equal(fetch.mock.callCount(),badSelectors);
    reply=green;
    const valid=await api.read(46,signal);
    reply=await demo.read(48,signal);
    const own=await api.read(48,signal);
    const before=fetch.mock.callCount();
    own.canReview=own.canMerge=true;
    own.reason="";
    await assert.rejects(api.act(own,review("approve")),failure(403));
    await assert.rejects(api.act(own,merge),failure(403));
    for(const detail of [null,{},Object.create(valid),{...valid,number:"46"},{...valid,kind:"issue"},
      {...valid,revision:"A".repeat(64)},{...valid,sha:"a".repeat(41)},{...valid,extra:1}])
      await assert.rejects(api.act(detail,merge),failure(400));
    for(const action of [null,{},Object.create(merge),{action:"close"},{...merge,sha:"other"},
      {...watch,revision:"other"},{...link(null),number:46},{...comment("Hello"),event:"approve"},
      {action:"review",event:"approve"},review("other","Text"),review("changes"),review("comment"),
      {action:"watch",watching:1},link("other"),link(["pilot-a"]),link(""),link(undefined)])
      await assert.rejects(api.act(valid,action),failure(400));
    for(const text of [null,["text"],""," \n ","a\0","\ud800","x".repeat(2001),"𐐀".repeat(1001)]) {
      await assert.rejects(api.act(valid,comment(text)),failure(400));
      await assert.rejects(api.act(valid,review("changes",text)),failure(400));
    }
    await assert.rejects(api.act({...valid,sha:"a".repeat(40)},merge),failure(409));
    assert.equal(fetch.mock.callCount(),before);
  }
  assert.equal((await samplePullWorkspace().act(green,comment("𐐀".repeat(1000)))).comments.at(-1).text.length,2000);
});

test("GET and all five POST verbs use pinned same-origin requests and exact bodies",async t=>{
  const api=workspace(),remote=samplePullWorkspace();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  const policy={mode:"same-origin",credentials:"same-origin",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer"};
  const base={Accept:"application/json","X-Huo-Pilot":digest,"X-Huo-Build":server};
  const get={...policy,method:"GET",headers:base,signal};
  const post={...policy,method:"POST",headers:{...base,"Content-Type":"application/json","X-Baton-CSRF":csrf}};
  const last=()=>fetch.mock.calls.at(-1).arguments;
  for(const [kind,number,actions] of [
    ["pr",46,[comment("  Map\nlabels. "),review("changes","More contrast."),review("approve"),watch,merge]],
    ["issue",51,[link(null),link("pilot-b"),comment("Text")]],
  ]) {
    reply=await remote.list(kind,signal);
    assert.deepEqual(await api.list(kind,signal),reply);
    assert.deepEqual(last(),["/pilot/api/pulls/list?kind="+kind,get]);
    reply=await remote.read(number,signal);
    let detail=await api.read(number,signal);
    assert.deepEqual(last(),["/pilot/api/pulls/"+number,get]);
    for(const input of actions) {
      const {action,...fields}=input;
      if("text" in fields) fields.text=fields.text.trim();
      const {revision,sha}=detail;
      reply=await remote.act(detail,input);
      const old=detail;
      detail=await api.act(detail,input);
      assert.deepEqual(detail,reply);
      const [url,{body,...options}]=last();
      assert.equal(url,"/pilot/api/pulls/"+number+"/do/"+action);
      assert.deepEqual(options,post);
      assert.deepEqual(JSON.parse(body),{revision,sha,...fields});
      await assert.rejects(api.act(old,input),failure(409));
    }
  }
  assert.equal(fetch.mock.callCount(),12);
});

test("malformed, cross-kind and inconsistent responses are refused",async t=>{
  const api=workspace();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  const item=prs[0],job=green.jobs[0],approval=green.reviews[0];
  for(reply of [null,{},issues,[green],[null],[item,item],[{...item,number:51}],[{...item,number:"46"}],
    [{...item,labels:[1]}],[{...item,author:""}],[{...item,commentCount:-1}],[{...item,state:"unknown"}],
    [{...item,checks:null}],[{...item,thread:"other"}],[{...item,watching:true,thread:null}],
    [prs[1],{...prs[2],watching:true}]])
    await assert.rejects(api.list("pr",signal),failure(502));
  for(const bad of [{extra:1},{number:44},{kind:"issue"},{revision:"short"},{sha:"A".repeat(40)},
    {base:""},{branch:green.base},{body:[]},{added:-1},{removed:0.1},{comments:[]},{comments:[null]},
    {comments:[{author:"A",text:"x",extra:true}]},{reviews:[]},{reviews:[{...approval,sha:"a".repeat(40)}]},
    {reviews:[{...approval,event:"unknown"}]},{reviews:[approval,{...approval,event:"changes"}]},
    {reviews:[{...approval,event:"changes"}, {...approval,author:"Other"}]},
    {jobs:[]},{jobs:[{...job,name:""}]},{jobs:[{...job,state:"failed"}]},{jobs:[{...job,extra:true}]},
    {conflict:true},{reason:"permission"},{reason:"failed",canMerge:false},{state:"merged"},{canComment:1}]) {
    reply={...green,...bad};
    await assert.rejects(api.read(46,signal),failure(502));
  }
  for(const bad of [{checks:"passed"},{jobs:[job]},{reviews:[approval]},{base:"main"},{sha:green.sha},
    {added:1},{removed:1},{reason:"ended"},{state:"merged"},{canMerge:true},{canReview:true},{watching:true},
    {conflict:true},{state:"closed",canComment:true}]) {
    reply={...issue,...bad};
    await assert.rejects(api.read(51,signal),failure(502));
  }
  await assert.rejects(api.act(green,merge),failure(409));
});

test("an action reply must match the requested item, head, revision change and effect",async t=>{
  let reply=green;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  const watched=await samplePullWorkspace().act(green,watch);
  const api=workspace();
  const original=await api.read(46,signal);
  for(reply of [green,{...watched,revision:green.revision},{...watched,watching:false},
    {...watched,number:44},{...watched,thread:"pilot-a"},{...watched,branch:"other"},
    {...watched,comments:[{author:"Tess",text:"Rewritten"}]},
    {...watched,sha:"a".repeat(40),reviews:watched.reviews.map(r=>({...r,sha:"a".repeat(40)}))}])
    await assert.rejects(api.act(original,watch),failure(502));
  reply=await samplePullWorkspace().act(green,comment("Unrelated"));
  await assert.rejects(api.act(original,comment("Requested")),failure(502));
  reply=await samplePullWorkspace().act(green,review("approve","Looks good"));
  await assert.rejects(api.act(original,review("comment","Looks good")),failure(502));
  reply=watched;
  await assert.rejects(api.act(original,merge),failure(502));
});

test("overlapping clicks send one write and a late read cannot restore pre-merge permissions",async t=>{
  const api=workspace();
  const late=Promise.withResolvers(),write=Promise.withResolvers();
  const replies=[json(green),late.promise,write.promise];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  const detail=await api.read(46,signal);
  const old=api.read(46,signal);
  const pending=api.act(detail,merge);
  await assert.rejects(api.act(detail,merge),failure(409));
  write.resolve(json(await samplePullWorkspace().act(green,merge)));
  const merged=await pending;
  late.resolve(json(green));
  await assert.rejects(old,failure(409));
  await assert.rejects(api.act(detail,merge),failure(409));
  await assert.rejects(api.act(merged,merge),failure(422));
  assert.equal(fetch.mock.callCount(),3);
});

test("bounded JSON, HTTP refusals and connection failures never trigger a retry",async t=>{
  const api=workspace();
  let response=json(green);
  const fetch=t.mock.method(globalThis,"fetch",async()=>{
    if(!response) throw new TypeError("disconnected");
    return response;
  });
  const detail=await api.read(46,signal);
  for(const status of [400,403,409,422,500]) {
    response=json({},status);
    await assert.rejects(api.act(detail,merge),failure(status));
    assert.equal(isStale(),false);
  }
  response=null;
  await assert.rejects(api.act(detail,merge),failure(0));
  assert.equal(fetch.mock.callCount(),7);
  const redirected=json(green);
  Object.defineProperty(redirected,"redirected",{value:true});
  for(response of [redirected,json(green,201),json(green,200,{"Content-Type":"text/plain"}),
    new Response("{",{headers}),new Response(null,{headers}),
    new Response(" ".repeat(2*1024*1024)+JSON.stringify(green),{headers})])
    await assert.rejects(api.read(46,signal),failure(502));
});

test("streaming and portable reads preserve cancellation",async t=>{
  const controller=new AbortController();
  const {promise,resolve}=Promise.withResolvers();
  const stream=new ReadableStream({pull(){resolve();}},{highWaterMark:0});
  t.mock.method(globalThis,"fetch",async()=>new Response(stream,{headers}));
  const read=workspace().read(46,controller.signal);
  await promise;
  const pending=demo.read(46,controller.signal),list=demo.list("issue",controller.signal);
  controller.abort();
  for(const op of [read,pending,list]) await assert.rejects(op,{name:"AbortError"});
});

test("a mismatched build invalidates the signed-in workspace and blocks all future actions",async t=>{
  const api=workspace(),changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(green,200,{"X-Huo-Build":"other"}));
  await assert.rejects(api.read(46,signal),failure(0));
  assert.equal(changed.mock.callCount(),1);
  assert.equal(isStale(),true);
  assert.equal(createPullWorkspace(),undefined);
  await assert.rejects(api.list("pr",signal),failure(0));
  await assert.rejects(api.read(46,signal),failure(0));
  await assert.rejects(api.act(green,merge),failure(0));
  assert.equal(fetch.mock.callCount(),1);
  assert.deepEqual(await demo.read(46,signal),green);
});
