import assert from "node:assert/strict";
import {after,test} from "node:test";
import {build} from "esbuild";

// pilotSession captures the build on import. Do not allow even unexpected requests to leave Node.
const originalFetch=globalThis.fetch;
globalThis.fetch=()=>assert.fail("Unexpected request");
const digest="a".repeat(64),server="dev-terminal",csrf="test_csrf-42";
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
const {createTerminalWorkspace,sampleTerminalWorkspace,TerminalFailure}=await import("../src/terminalWorkspace.ts");
const {isStale,updateEvent}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const failure=status=>error=>error instanceof TerminalFailure && error.status===status;
const headers={"X-Huo-Build":server,"X-Huo-Pilot":digest,"Content-Type":"application/json"};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
function workspace() {
  markers["huo-terminal"]=csrf;
  return createTerminalWorkspace();
}
const first="pilot-a",second="pilot-b";
const open={action:"open",cols:80,rows:24};
const input=(id,text)=>({action:"input",id,text});
const size=id=>({action:"size",id,cols:500,rows:4});
const close=id=>({action:"close",id});
const clear=id=>({action:"clear",id});
const banner="Atlas · sandbox\nType help for commands.";
const empty={thread:first,revision:"1".repeat(64),terminals:[]};
const id="0123456789abCD-_";
const entry={id,number:1,cols:80,rows:24,ended:false,code:null,text:banner,history:[]};
const opened={...empty,revision:"2".repeat(64),terminals:[entry]};

test("a specific valid grant is required and a removed or replaced grant cannot authorize a request",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(empty));
  markers["huo-pulls"]=csrf;
  assert.equal(createTerminalWorkspace(),undefined);
  for(const token of ["","bad token","bad\nheader","x".repeat(257)]) {
    markers["huo-terminal"]=token;
    assert.equal(createTerminalWorkspace(),undefined);
  }
  const api=workspace();
  assert.equal(fetch.mock.callCount(),0);
  const current=await api.read(first,signal);
  delete markers["huo-terminal"];
  await assert.rejects(api.read(first,signal),failure(0));
  markers["huo-terminal"]="other";
  await assert.rejects(api.act(current,open),failure(0));
  assert.equal(fetch.mock.callCount(),1);
});

test("the portable export omits transport, grants and persistence",async()=>{
  const {outputFiles}=await build({
    stdin:{contents:'export {sampleTerminalWorkspace,TerminalFailure} from "../src/terminalWorkspace.ts";',
      resolveDir:import.meta.dirname},
    bundle:true,format:"esm",target:"es2022",minify:true,write:false,
  });
  assert.match(outputFiles[0].text,/sampleTerminalWorkspace/);
  assert.doesNotMatch(outputFiles[0].text,/\/api\/|\bfetch\b|huo-terminal|X-Baton-CSRF|X-Huo-|localStorage|sessionStorage/);
});

test("only fixed commands produce output, clear preserves history and exit ends input and sizing",async()=>{
  const api=sampleTerminalWorkspace();
  let state=await api.read(first,signal);
  assert.deepEqual(state.terminals,[]);
  state=await api.act(state,open);
  const terminal=state.terminals[0];
  assert.match(terminal.id,/^[\w-]{16}$/);
  assert.deepEqual(terminal,{...entry,id:terminal.id});
  const run=async action=>{
    const previous=state.revision;
    state=await api.act(state,action);
    assert.match(state.revision,/^[0-9a-f]{64}$/);
    assert.notEqual(state.revision,previous);
    return state.terminals[0];
  };
  const send=text=>run(input(terminal.id,text));
  const history=[];
  let transcript=banner;
  for(const [text,output] of [
    [" help ","help  pwd  ls  git status  clear  exit"],["pwd","/workspace/atlas"],["pwd","/workspace/atlas"],
    ["ls","README.md  src  tests"],["git status","On branch main\nWorking tree clean"],
    ["ls && pwd","Unknown command. Type help."],["HELP","Unknown command. Type help."],
    ["<b>hello</b>","Unknown command. Type help."],["constructor","Unknown command. Type help."],
  ]) {
    if(history.at(-1)!==text) history.push(text);
    transcript+="\n$ "+text+"\n"+output;
    const item=await send(text);
    assert.equal(item.text,transcript);
    assert.deepEqual(item.history,history);
  }
  const resized=await run(size(terminal.id));
  assert.deepEqual(resized,{...terminal,cols:500,rows:4,history,text:transcript});
  assert.deepEqual(await run(clear(terminal.id)),{...resized,text:""});
  assert.deepEqual(await send("clear"),{...resized,text:"",history:[...history,"clear"]});
  const ended=await send(" exit ");
  assert.deepEqual(ended,{...resized,text:"\n$  exit \nProcess exited (0)",ended:true,code:0,
    history:[...history,"clear"," exit "]});
  for(const action of [input(terminal.id,"help"),size(terminal.id)])
    await assert.rejects(api.act(state,action),failure(422));
  assert.deepEqual(await run(clear(terminal.id)),{...ended,text:""});
  await run(close(terminal.id));
  assert.deepEqual(state.terminals,[]);
});

test("four slots per thread, lowest free number at the end and no mutable data across copies or tabs",async()=>{
  const api=sampleTerminalWorkspace();
  const initial=await api.read(first,signal);
  let state=initial;
  for(let n=1;n<=4;n++) state=await api.act(state,open);
  const ids=state.terminals.map(t=>t.id);
  assert.equal(new Set(ids).size,4);
  await assert.rejects(api.act(state,open),failure(422));
  const other=await api.act(await api.read(second,signal),{action:"open",cols:20,rows:300});
  assert.equal(other.terminals.length,1);
  await assert.rejects(api.act(other,close(ids[1])),failure(404));
  state=await api.act(state,close(ids[1]));
  state=await api.act(state,open);
  assert.deepEqual(state.terminals.map(t=>t.number),[1,3,4,2]);
  assert.ok(!ids.includes(state.terminals.at(-1).id));
  await assert.rejects(api.act(state,close(ids[1])),failure(404));
  const copy=await api.read(first,signal);
  state.terminals[0].history.push("exit");
  state.terminals.pop();
  assert.deepEqual(await api.read(first,signal),copy);
  copy.terminals[1].text="corrupted";
  assert.equal((await api.read(first,signal)).terminals[1].text,banner);
  assert.deepEqual(await api.read(second,signal),other);
  assert.deepEqual((await sampleTerminalWorkspace().read(first,signal)).terminals,[]);
});

test("the transcript and history keep bounded tails without splitting Unicode pairs",async()=>{
  const api=sampleTerminalWorkspace();
  let state=await api.act(await api.read(first,signal),open);
  const commands=[];
  let transcript=banner;
  for(let i=0;i<100;i++) {
    const text=String(i).padStart(2,"0")+"𐐀".repeat(255);
    commands.push(text);
    transcript+="\n$ "+text+"\nUnknown command. Type help.";
    state=await api.act(state,input(state.terminals[0].id,text));
    const item=state.terminals[0];
    assert.ok(item.text.length<=32768 && item.text.isWellFormed() && transcript.endsWith(item.text));
    assert.deepEqual(item.history,commands.slice(-50));
  }
  assert.ok(state.terminals[0].text.length>=32767);
});

test("both implementations reject malformed selectors, inputs and stale or forged authority",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(opened));
  for(const api of [workspace(),sampleTerminalWorkspace()]) {
    const count=fetch.mock.callCount();
    for(const thread of [null,"pilot-c","pilot-a&x=1",["pilot-a"],"../pilot-b"])
      await assert.rejects(api.read(thread,signal),failure(400));
    await assert.rejects(api.read(first,AbortSignal.abort()),{name:"AbortError"});
    await assert.rejects(api.act(empty,open),failure(409));
    assert.equal(fetch.mock.callCount(),count);
    let state=await api.read(first,signal);
    if(!state.terminals.length) state=await api.act(state,open);
    const key=state.terminals[0].id;
    const before=fetch.mock.callCount();
    for(const bad of [null,{},Object.create(state),{...state,thread:"other"},{...state,extra:1},
      {...state,revision:"A".repeat(64)},{...state,terminals:[{...entry,code:0}]}])
      await assert.rejects(api.act(bad,open),failure(400));
    for(const action of [null,{},Object.create(open),{...open,id:key},{...open,thread:second},
      {...open,toJSON:()=>open},{...open,cols:19},{...open,rows:301},{...open,cols:21.5},{...open,rows:"4"},
      {...size(key),cols:501},{...size(key),rows:3},{...size(key),rows:NaN},{...clear(key),text:"x"},
      {action:"run",id:key},{action:"close"},close(key+"/"),clear("x".repeat(15)),close([key]),
      {...input(key,"hello"),revision:state.revision}])
      await assert.rejects(api.act(state,action),failure(400));
    for(const text of [null,["pwd"],"", "   ","a\nb","a\rb","\t","a\0","\x1b[31m","a\x7f","\ud800",
      "x".repeat(513),"𐐀".repeat(257)])
      await assert.rejects(api.act(state,input(key,text)),failure(400));
    await assert.rejects(api.act({...state,revision:"f".repeat(64)},open),failure(409));
    await assert.rejects(api.act({...state,terminals:[{...entry,id:"Z".repeat(16)}]},close("Z".repeat(16))),failure(404));
    assert.equal(fetch.mock.callCount(),before);
  }
});

test("GET and the five actions use exact pinned requests and isolated revisions",async t=>{
  const api=workspace(),remote=sampleTerminalWorkspace();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  const policy={mode:"same-origin",credentials:"same-origin",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer"};
  const base={Accept:"application/json","X-Huo-Pilot":digest,"X-Huo-Build":server};
  const get={...policy,method:"GET",headers:base,signal};
  const post={...policy,method:"POST",headers:{...base,"Content-Type":"application/json","X-Baton-CSRF":csrf}};
  const last=()=>fetch.mock.calls.at(-1).arguments;
  for(const thread of [first,second]) {
    reply=await remote.read(thread,signal);
    let current=await api.read(thread,signal);
    assert.deepEqual(last(),["/pilot/api/terminals?thread="+thread,get]);
    const act=async action=>{
      const {revision}=current;
      reply=await remote.act(current,action);
      const previous=current;
      current=await api.act(current,action);
      assert.deepEqual(current,reply);
      const [url,{body,...options}]=last();
      assert.equal(url,"/pilot/api/terminals");
      assert.deepEqual(options,post);
      assert.deepEqual(JSON.parse(body),{thread,revision,...action});
      await assert.rejects(api.act(previous,open),failure(409));
    };
    await act(open);
    const key=current.terminals[0].id;
    await act(size(key));
    await act(input(key,"  git status "));
    await act(input(key,"exit"));
    current.terminals[0].ended=false;
    current.terminals[0].code=null;
    await assert.rejects(api.act(current,input(key,"pwd")),failure(422));
    await act(clear(key));
    await act(close(key));
  }
  assert.equal(fetch.mock.callCount(),14);
});

test("malformed snapshots cannot grant access, including duplicate slots and unsafe replay",async t=>{
  const api=workspace();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>json(reply));
  const invalid=[null,{},[],{...opened,thread:second},{...opened,extra:true},{...opened,revision:"A".repeat(64)},
    {...opened,revision:1},{...opened,terminals:{}},{...opened,terminals:[null]},
    {...opened,terminals:[entry,{...entry,id:"Z".repeat(16)}]},
    {...opened,terminals:[entry,{...entry,number:2}]},{...opened,terminals:Array(5).fill(entry)}];
  for(const bad of [{id:"X".repeat(17)},{id:"?".repeat(16)},{number:0},{number:5},{number:1.5},
    {rows:3},{cols:"80"},{ended:0},{code:0},{ended:true},{ended:true,code:1},{shell:"other"},
    {text:"\x1b[2J"},{text:"a\rb"},{text:"\udc00"},{text:"\x7f"},{text:"A".repeat(32769)},{text:null},
    {history:null},{history:[""]},{history:["ls\n"]},{history:["a","a"]},{history:["𐐀".repeat(257)]},
    {history:Array.from({length:51},(_,i)=>String(i))}])
    invalid.push({...opened,terminals:[{...entry,...bad}]});
  for(reply of invalid) await assert.rejects(api.read(first,signal),failure(502));
  await assert.rejects(api.act(opened,clear(id)),failure(409));
});

test("duplicate JSON keys, invalid UTF-8 and IDs already owned by another thread are rejected",async t=>{
  const api=workspace();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>reply);
  const raw=JSON.stringify(opened);
  for(const body of [raw.replace('{"thread"','{"thr\\u0065ad":"pilot-b","thread"'),
    raw.replace('"ended":false','"ended":true,"ended":false')]) {
    reply=new Response(body,{headers});
    await assert.rejects(api.read(first,signal),failure(502));
  }
  const bytes=new TextEncoder().encode(raw);
  bytes[raw.indexOf("Atlas")]=0xff;
  reply=new Response(bytes,{headers});
  await assert.rejects(api.read(first,signal),failure(502));
  const text='key: "x" \\ "nested": 1';
  const valid={...opened,terminals:[{...entry,text,history:[text]}]};
  reply=json(valid);
  assert.deepEqual(await api.read(first,signal),valid);
  reply=json({...opened,thread:second});
  await assert.rejects(api.read(second,signal),failure(502));
  const write=Promise.withResolvers();
  reply=write.promise;
  const pending=api.act(valid,close(id));
  reply=json({...opened,thread:second});
  await assert.rejects(api.read(second,signal),failure(502));
  write.resolve(json({...empty,revision:"3".repeat(64)}));
  assert.deepEqual((await pending).terminals,[]);
});

test("an accepted write must change revision and only affect the requested terminal",async t=>{
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  const api=workspace();
  const next={...opened,revision:"3".repeat(64)};
  const another={...entry,id:"Y".repeat(16),number:2};
  for(const [action,bad] of [
    [open,{...next,terminals:[entry,{...another,number:3}]}],
    [open,{...next,terminals:[another,entry]}],
    [open,{...next,terminals:[{...entry,text:"changed"},another]}],
    [close(id),next],[clear(id),next],[size(id),next],[input(id,"pwd"),next],
    [input(id,"ls"),{...next,terminals:[{...entry,history:["ls"],text:banner+"\n$ ls\nother"}]}],
    [close(id),{...empty,revision:opened.revision}],
    [close(id),{...empty,thread:second}],
  ]) {
    reply=opened;
    const state=await api.read(first,signal);
    reply=bad;
    await assert.rejects(api.act(state,action),failure(502));
    const count=fetch.mock.callCount();
    await assert.rejects(api.act(state,action),failure(409));
    assert.equal(fetch.mock.callCount(),count);
  }
});

test("one write wins, pending and superseded reads cannot restore old revisions, other threads stay usable",async t=>{
  const api=workspace();
  const late=Promise.withResolvers(),write=Promise.withResolvers(),oldest=Promise.withResolvers();
  const other={...empty,thread:second,revision:"b".repeat(64)};
  const replies=[json(empty),late.promise,write.promise,json(other),oldest.promise,json(opened)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  const before=await api.read(first,signal);
  const old=api.read(first,signal);
  const pending=api.act(before,open);
  await assert.rejects(api.act(before,open),failure(409));
  await assert.rejects(api.read(first,signal),failure(409));
  assert.deepEqual(await api.read(second,signal),other);
  write.resolve(json(opened));
  assert.deepEqual(await pending,opened);
  late.resolve(json(empty));
  await assert.rejects(old,failure(409));
  const superseded=api.read(first,signal);
  assert.deepEqual(await api.read(first,signal),opened);
  oldest.resolve(json(empty));
  await assert.rejects(superseded,failure(409));
  await assert.rejects(api.act(before,open),failure(409));
  assert.equal(fetch.mock.callCount(),6);
  const sample=sampleTerminalWorkspace();
  const state=await sample.read(first,signal);
  const [winner,loser]=await Promise.allSettled([sample.act(state,open),sample.act(state,open)]);
  assert.equal(winner.value.terminals.length,1);
  assert.ok(failure(409)(loser.reason));
  assert.deepEqual(await sample.read(first,signal),winner.value);
});

test("a lost open invalidates the revision and older reads until explicit refresh, without retry",async t=>{
  const api=workspace();
  const late=Promise.withResolvers();
  const replies=[json(empty),late.promise,null,json(opened),json({...empty,revision:"3".repeat(64)})];
  const fetch=t.mock.method(globalThis,"fetch",async()=>{
    const response=replies.shift();
    if(!response) throw new TypeError(csrf);
    return response;
  });
  const before=await api.read(first,signal);
  const old=api.read(first,signal);
  await assert.rejects(api.act(before,open),error=>failure(0)(error) && !error.message.includes(csrf));
  late.resolve(json(empty));
  await assert.rejects(old,failure(409));
  await assert.rejects(api.act(before,open),failure(409));
  assert.equal(fetch.mock.callCount(),3);
  const recovered=await api.read(first,signal);
  assert.deepEqual(recovered,opened);
  assert.deepEqual((await api.act(recovered,close(id))).terminals,[]);
  assert.deepEqual(fetch.mock.calls.map(call=>call.arguments[1].method),["GET","GET","POST","GET","POST"]);
});

test("HTTP errors require refresh, and only bounded successful JSON is admitted",async t=>{
  const api=workspace();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>reply);
  for(const status of [400,403,404,409,422,500]) {
    reply=json(empty);
    const state=await api.read(first,signal);
    reply=json({detail:csrf},status);
    await assert.rejects(api.act(state,open),error=>failure(status)(error) && !error.message.includes(csrf));
    await assert.rejects(api.act(state,open),failure(409));
    assert.equal(isStale(),false);
  }
  assert.equal(fetch.mock.callCount(),12);
  const redirected=json(empty);
  Object.defineProperty(redirected,"redirected",{value:true});
  for(reply of [redirected,json(empty,201),json(empty,200,{"Content-Type":"text/plain"}),
    new Response("{",{headers}),new Response(null,{headers}),
    new Response(" ".repeat(2*1024*1024)+JSON.stringify(empty),{headers})])
    await assert.rejects(api.read(first,signal),failure(502));
});

test("aborting either read prevents publication, including during body transfer",async t=>{
  const controller=new AbortController();
  const {promise,resolve}=Promise.withResolvers();
  const stream=new ReadableStream({pull(){resolve();}},{highWaterMark:0});
  t.mock.method(globalThis,"fetch",async()=>new Response(stream,{headers}));
  const api=workspace();
  const read=api.read(first,controller.signal);
  await promise;
  const pending=sampleTerminalWorkspace().read(first,controller.signal);
  controller.abort();
  for(const op of [read,pending]) await assert.rejects(op,{name:"AbortError"});
  await assert.rejects(api.act(empty,open),failure(409));
});

test("a mismatched build invalidates the session and leaves the portable sample available",async t=>{
  const api=workspace(),changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(empty,200,{"X-Huo-Build":"other"}));
  await assert.rejects(api.read(first,signal),failure(0));
  assert.equal(changed.mock.callCount(),1);
  assert.equal(isStale(),true);
  assert.equal(createTerminalWorkspace(),undefined);
  await assert.rejects(api.read(first,signal),failure(0));
  await assert.rejects(api.act(empty,open),failure(0));
  assert.equal(fetch.mock.callCount(),1);
  assert.deepEqual((await sampleTerminalWorkspace().read(first,signal)).terminals,[]);
});
