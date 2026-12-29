import assert from "node:assert/strict";
import {after,test} from "node:test";
import {build} from "esbuild";

// Capture a synthetic signed-in build on import and leave no fallback to real fetch.
const originalFetch=globalThis.fetch;
globalThis.fetch=()=>assert.fail("Unexpected request");
const digest="a".repeat(64),server="dev-browser",csrf="test_csrf-42";
const markers={"huo-pilot":"huo-pilot-v1:"+digest,"huo-build":server,"huo-terminal":csrf};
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
const {browserAddress,validBrowserRequest,browserWorkspace,BrowserFailure}=await import("../src/browserWorkspace.ts");
const {isStale,updateEvent}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const headers={"X-Huo-Build":server,"X-Huo-Pilot":digest,"Content-Type":"application/json"};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
const failure=status=>error=>error instanceof BrowserFailure && error.status===status && !error.message.includes(csrf);
function workspace() {
  markers["huo-browser"]=csrf;
  return browserWorkspace();
}
const home="http://localhost:4173/",reports=home+"reports";
const base={thread:"pilot-a",url:home,width:320,height:1440,dark:false,point:null};
const pick={...base,point:{x:40,y:90}};
const other={thread:"pilot-b",url:reports,width:1440,height:320,dark:true,point:{x:1439,y:319}};
// One grey pixel, with a single DC and AC code.
const frame=Buffer.from([
  255,216,255,219,0,67,0,...Array(64).fill(1),
  255,192,0,11,8,0,1,0,1,1,1,17,0,
  255,196,0,38,0,1,...Array(16).fill(0),16,1,...Array(16).fill(0),
  255,218,0,8,1,1,0,0,63,0,63,255,217,
]).toString("base64");
const line={level:"log",text:'Atlas: "started"'};
const selection={selector:"main > h1",text:"Atlas",box:[20,70,200,40]};
const reply={...base,frame,title:"Atlas",lines:[line,{level:"warn",text:"Offline"}],selection:null};
const picked={...reply,...pick,selection};

test("only the six local spellings are mapped, without URL normalization",()=>{
  for(const input of ["localhost:4173","localhost:4173/","http://localhost:4173",home])
    assert.equal(browserAddress("  "+input+" "),home);
  for(const input of ["localhost:4173/reports",reports])
    assert.equal(browserAddress(input),reports);
  for(const input of [null,[home],{},"","//localhost:4173","https://localhost:4173","HTTP://localhost:4173",
    "localhost:4173@other","http://user@localhost:4173/","localhost.:4173","localhost:04173","localhost:4174",
    "127.0.0.1:4173","[::1]:4173","localhost:41\n73","localhost:4173\\reports",home+"?",home+"#",
    home+"/reports",home+"%72eports",home+"./reports",home+"x/../reports",reports+"/",reports+"?q=1"])
    assert.equal(browserAddress(input),undefined);
});

test("the portable helpers bundle without the endpoint, grant or network transport",async()=>{
  const {outputFiles}=await build({
    stdin:{contents:'export {browserAddress,validBrowserRequest,BrowserFailure} from "../src/browserWorkspace.ts";',
      resolveDir:import.meta.dirname},
    bundle:true,format:"esm",target:"es2022",minify:true,write:false,
  });
  assert.match(outputFiles[0].text,/validBrowserRequest/);
  assert.doesNotMatch(outputFiles[0].text,/\/api\/|\bfetch\b|huo-browser|X-Baton-CSRF|X-Huo-|localStorage|sessionStorage/);
});

test("the browser grant is required before dispatch and must still match after the response",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  delete markers["huo-browser"];
  assert.equal(browserWorkspace(),undefined);
  for(const token of ["","bad token","bad\nheader","x".repeat(257)]) {
    markers["huo-browser"]=token;
    assert.equal(browserWorkspace(),undefined);
  }
  const api=workspace();
  delete markers["huo-browser"];
  await assert.rejects(api.render(base,signal),failure(0));
  markers["huo-browser"]="other";
  await assert.rejects(api.render(base,signal),failure(0));
  assert.equal(fetch.mock.callCount(),0);
  markers["huo-browser"]=csrf;
  const pending=api.render(base,signal);
  delete markers["huo-browser"];
  await assert.rejects(pending,failure(0));
  assert.equal(fetch.mock.callCount(),1);
});

test("both callers reject noncanonical or malformed requests before any POST",async t=>{
  const api=workspace(),fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  const invalid=[null,[],{},Object.create(base),{...base,point:undefined},{...base,[Symbol()]:1},
    {...base,action:"click"},{...base,toJSON:()=>base},{...base,thread:"pilot-c"}];
  for(const url of ["localhost:4173",home+" ",home+"#","http://localhost:4173",[home]])
    invalid.push({...base,url});
  for(const size of [319,1441,320.5,NaN,Infinity,"320",null,true])
    invalid.push({...base,width:size},{...base,height:size});
  for(const dark of ["false",0,null]) invalid.push({...base,dark});
  for(const point of [false,{},[0,0],{x:0},{x:-1,y:0},{x:0,y:-1},{x:320,y:0},{x:0,y:1440},
    {x:"0",y:0},{x:0,y:0.2},{x:0,y:0,extra:true},Object.create(pick.point)]) invalid.push({...base,point});
  for(const input of invalid) {
    assert.equal(validBrowserRequest(input),false);
    await assert.rejects(api.render(input,signal),failure(400));
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("one pinned POST per render, including edge points, no hits and immutable request echoes",async t=>{
  const api=workspace();
  let response;
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(response));
  for(const input of [base,pick,other,{...base,point:{x:0,y:0}}]) {
    assert.equal(validBrowserRequest(input),true);
    response=input===pick ? picked : {...reply,...input};
    const copy=structuredClone(input);
    Object.setPrototypeOf(copy,{toJSON:()=>other});
    if(copy.point) Object.setPrototypeOf(copy.point,{toJSON:()=>null});
    const pending=api.render(copy,signal);
    copy.url="other";
    if(copy.point) copy.point.x=-1;
    assert.deepEqual(await pending,response);
    const [url,{body,...options}]=fetch.mock.calls.at(-1).arguments;
    assert.equal(url,"/pilot/api/browser");
    assert.deepEqual(JSON.parse(body),input);
    assert.deepEqual(options,{method:"POST",mode:"same-origin",credentials:"same-origin",cache:"no-store",
      redirect:"error",referrerPolicy:"no-referrer",signal,headers:{...headers,Accept:"application/json","X-Baton-CSRF":csrf}});
  }
  assert.equal(fetch.mock.callCount(),4);
});

test("all six echoes, nested fields and duplicate JSON keys are checked",async t=>{
  const api=workspace();
  let response;
  t.mock.method(globalThis,"fetch",async()=>response);
  for(const change of [{thread:"pilot-b"},{url:reports},{url:"localhost:4173"},{width:321},{height:1439},
    {dark:0},{dark:true},{point:null},{point:{x:41,y:90}},{point:{x:40,y:91}},{point:{...pick.point,z:0}},
    {title:"Other"},{html:"<h1>"},{selection:undefined},{lines:[{...line,href:home}]},
    {selection:{...selection,command:"run"}}]) {
    response=json({...picked,...change});
    await assert.rejects(api.render(pick,signal),failure(502));
  }
  response=json({...reply,selection});
  await assert.rejects(api.render(base,signal),failure(502));
  const raw=JSON.stringify(picked);
  for(const body of [raw.replace('{"thread"','{"thr\\u0065ad":"pilot-b","thread"'),
    raw.replace('"x":40','"x":0,"x":40'),raw.replace('"level":','"level":"error","level":')]) {
    response=new Response(body,{headers});
    await assert.rejects(api.render(pick,signal),failure(502));
  }
});

test("console and selection limits use UTF-16 units and viewport coordinates",async t=>{
  const api=workspace();
  let response;
  t.mock.method(globalThis,"fetch",async()=>json(response));
  const pair="\u{10400}";
  response={...picked,lines:Array(30).fill({level:"error",text:pair.repeat(250)}),
    selection:{selector:"x".repeat(400),text:pair.repeat(150),box:[0,0,320,1440]}};
  assert.deepEqual(await api.render(pick,signal),response);
  const invalid=[{lines:{}},{lines:[null]},{lines:Array(31).fill(line)},{lines:[{...line,level:"debug"}]},
    {lines:[{...line,text:pair.repeat(251)}]},{selection:false},{selection:{...selection,selector:"x".repeat(401)}},
    {selection:{...selection,text:pair.repeat(151)}}];
  for(const text of [null,12,"\ud800","a\0b","\x1b[31m","<a>","http://127.0.0.1:3000","C:\\private","C:/private","/tmp/private","//example.org","javascript:go()"])
    invalid.push({lines:[{...line,text}]},{selection:{...selection,text}},{selection:{...selection,selector:text}});
  for(const box of [null,[0,0,1],[0,0,1,1,1],[-1,0,1,1],[0,-1,1,1],[0,0,0,1],[0,0,1,0],
    [0,0,1,0.5],[319,0,2,1],[0,1439,1,2],["0",0,1,1]]) invalid.push({selection:{...selection,box}});
  for(const change of invalid) {
    response={...picked,...change};
    await assert.rejects(api.render(pick,signal),failure(502));
  }
});

test("only bounded canonical base64 JPEG frames are accepted on the signed-in path",async t=>{
  const api=workspace();
  let response;
  t.mock.method(globalThis,"fetch",async()=>json(response));
  const bytes=Buffer.from(frame,"base64");
  const oversized=Buffer.concat([bytes.subarray(0,-2),Buffer.alloc(2_250_000),bytes.subarray(-2)]).toString("base64");
  for(const bad of [null,[],0,"","data:image/jpeg;base64,"+frame,
    "iVBORw0KGgo=","/9j/AAAA/9k=",frame.slice(0,-4),
    frame.slice(0,8)+"    "+frame.slice(8),frame.replace(/.{4}$/,"!!!!"),oversized]) {
    response={...reply,frame:bad};
    await assert.rejects(api.render(base,signal),failure(502));
  }
});

test("reject redirects, malformed bodies and excessive streamed data without retry or diagnostics",async t=>{
  const api=workspace();
  let response;
  const fetch=t.mock.method(globalThis,"fetch",async()=>{
    if(!response) throw new TypeError(csrf);
    return response;
  });
  await assert.rejects(api.render(base,signal),failure(0));
  assert.equal(fetch.mock.callCount(),1);
  for(const status of [400,403,404,409,422,500]) {
    response=json({detail:csrf},status);
    await assert.rejects(api.render(base,signal),failure(status));
  }
  const bytes=new TextEncoder().encode(JSON.stringify(reply));
  bytes[JSON.stringify(reply).indexOf("started")]=255;
  const oversized=new ReadableStream({start(controller) {
    controller.enqueue(new Uint8Array(4*1024*1024).fill(32));
    controller.enqueue(new TextEncoder().encode(JSON.stringify(reply)));
    controller.close();
  }});
  for(response of [Object.defineProperty(json(reply),"redirected",{value:true}),
    Object.defineProperty(json(reply),"url",{value:home}),json(reply,201),
    json(reply,200,{"Content-Type":"text/plain"}),new Response(null,{headers}),new Response("{",{headers}),
    new Response(bytes,{headers}),new Response(oversized,{headers})])
    await assert.rejects(api.render(base,signal),failure(502));
});

test("abort before dispatch, while awaiting headers and while streaming the body",async t=>{
  const api=workspace();
  const waiting=Promise.withResolvers(),reading=Promise.withResolvers();
  const stream=new ReadableStream({pull(){reading.resolve();}},{highWaterMark:0});
  const responses=[waiting.promise,new Response(stream,{headers})];
  const fetch=t.mock.method(globalThis,"fetch",async()=>responses.shift());
  await assert.rejects(api.render(base,AbortSignal.abort()),{name:"AbortError"});
  assert.equal(fetch.mock.callCount(),0);
  const first=new AbortController(),second=new AbortController();
  const late=api.render(base,first.signal);
  first.abort();
  waiting.resolve(json(reply));
  await assert.rejects(late,{name:"AbortError"});
  const pending=api.render(base,second.signal);
  await reading.promise;
  second.abort();
  await assert.rejects(pending,{name:"AbortError"});
});

test("a mismatched release pin invalidates the shared pilot session and prevents further POSTs",async t=>{
  const api=workspace(),changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(reply,200,{"X-Huo-Pilot":"b".repeat(64)}));
  await assert.rejects(api.render(base,signal),failure(0));
  assert.equal(changed.mock.callCount(),1);
  assert.equal(isStale(),true);
  assert.equal(browserWorkspace(),undefined);
  await assert.rejects(api.render(base,signal),failure(0));
  assert.equal(fetch.mock.callCount(),1);
});
