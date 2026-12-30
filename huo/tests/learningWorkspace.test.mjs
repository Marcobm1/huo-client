import assert from "node:assert/strict";
import {after,test} from "node:test";

const originalFetch=globalThis.fetch;
globalThis.fetch=()=>assert.fail("Unexpected request");
const digest="a".repeat(64),server="dev-learning",csrf="test_csrf-42",marker="huo-learning";
const markers={"huo-pilot":"huo-pilot-v1:"+digest,"huo-build":server,"huo-automations":csrf};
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
const {createLearning,sampleLearning,LearningFailure,validText,correctChoice}=await import("../src/learningWorkspace.ts");
const {isStale,updateEvent}=await import("../src/pilotSession.ts");
const {signal}=new AbortController();
const headers={"X-Huo-Build":server,"X-Huo-Pilot":digest,"Content-Type":"application/json"};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
const failure=status=>error=>error instanceof LearningFailure && error.status===status && !error.message.includes(csrf);
function signed() {
  markers[marker]=csrf;
  return createLearning();
}
const initial={revision:0,current:"lists",seen:[],passed:[],review:["mean"],
  notes:{lists:"",copies:"",mean:"",median:""},python:"new",readings:[
    {id:"p1",title:"Python",text:"Lists",done:false,note:""},
    {id:"p2",title:"Data",text:"Median",done:true,note:""},
  ]};
const read={action:"read"};
const mark=(revision=0,lesson="copies")=>({action:"mark",revision,lesson});
const answer=(revision,lesson,choice)=>({action:"answer",revision,lesson,choice});
const note=(revision,value)=>({action:"note",revision,lesson:"lists",note:value});
const solution="return items + [item]";
const attempt=(revision,code=solution)=>({action:"check",revision,code});
const add=(revision=0,title="Arrays",text='First:\t"A"\r\n\\B')=>({action:"add",revision,title,text});
const reading=(revision,id,done=true,note="")=>({action:"reading",revision,id,done,note});
const marked={...initial,revision:1,current:"copies",seen:["copies"]};
const astral="\u{10400}",badNumbers=[-1,null,"0",true,1.1,Number.MAX_SAFE_INTEGER+1];
const maximum=add(0,astral.repeat(100),astral.repeat(2000));

test("sample isolates tabs and snapshots, checks revisions at publication and never fetches",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const api=sampleLearning(),input=mark();
  assert.deepEqual(await api.request(read,signal),initial);
  const first=api.request(input,signal),second=api.request(mark(),signal);
  input.lesson="mean";
  const result=await first;
  assert.deepEqual(result,marked);
  await assert.rejects(second,failure(409));
  result.notes.lists="changed";
  result.readings.pop();
  result.seen.length=0;
  assert.deepEqual(await api.request(read,signal),marked);
  assert.deepEqual(await sampleLearning().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
});

test("marks, answers and notes preserve independent progress and ordered unique lists",async()=>{
  const api=sampleLearning(),send=input=>api.request(input,signal);
  assert.deepEqual(correctChoice,{lists:1,copies:2,mean:0,median:1});
  await send(mark());
  await send(mark(1,"lists"));
  await send(mark(2));
  assert.deepEqual(await send(mark(3)),{...marked,revision:4,seen:["copies","lists"]});
  await send(answer(4,"lists",0));
  await send(answer(5,"lists",2));
  assert.deepEqual((await send(answer(6,"copies",1))).review,["mean","lists","copies"]);
  await send(answer(7,"mean",0));
  await send(answer(8,"copies",2));
  await send(answer(9,"median",1));
  await send(answer(10,"lists",1));
  await send(answer(11,"lists",1));
  await send(answer(12,"copies",0));
  const result=await send(answer(13,"mean",2));
  assert.deepEqual(result,{...marked,revision:14,seen:["copies","lists"],
    passed:["mean","copies","median","lists"],review:["copies","mean"]});
  const value=" \r\n\tbody \t";
  assert.deepEqual((await send(note(14,value))).notes,{...initial.notes,lists:value});
  assert.deepEqual(await send(note(15,"")),{...result,revision:16});
});

test("mock check compares one line, keeps success and never includes the body in the result",async()=>{
  const api=sampleLearning();
  let rev=0;
  for(const code of [" ","\t\r\n","returnitems+[item]","re turn i\ttems+[item]","return items\n+ [item]",solution+"\npass",solution+" #",
    "return\u00a0items+[item]","Return items + [item]","return items+[items]"," \n"+solution]) {
    assert.deepEqual(await api.request(attempt(rev++,code),signal),{...initial,revision:rev,python:"retry"});
  }
  for(const code of [solution,"\r\n\t return\titems +[ item ] \n\r","return items+[item]"])
    assert.deepEqual(await sampleLearning().request(attempt(0,code),signal),{...initial,revision:1,python:"passed"});
  await api.request(attempt(rev++),signal);
  assert.deepEqual(await api.request(attempt(rev++,"wrong"),signal),{...initial,revision:rev,python:"passed"});
});

test("limits count Unicode code points and reject isolated surrogates, controls and edge whitespace",()=>{
  for(const [kind,limit] of Object.entries({title:100,text:2000,note:800,code:600})) {
    assert.equal(validText(astral.repeat(limit),kind),true);
    assert.equal(validText(astral.repeat(limit)+"a",kind),false);
    assert.equal(validText("",kind),kind==="note");
    assert.equal(validText("a\t\r\nb",kind),kind!=="title");
    for(const value of [" x","x ","\uFEFFx","x\u00a0","\u2028x"])
      assert.equal(validText(value,kind),kind==="note" || kind==="code");
    for(const value of [null,1,["ok"],"x\ud800","x\udfff","a\0b","a\vb","a\fb","a\x1fb","a\x7fb"])
      assert.equal(validText(value,kind),false);
  }
});

test("both sources reject invalid shapes, IDs and stale writes before dispatch",async t=>{
  const fetch=t.mock.method(globalThis,"fetch",()=>assert.fail());
  const invalid=[null,[],{},Object.create(read),{...read,revision:0},{...mark(),[Symbol()]:true},
    {...read,toJSON:()=>mark()},{action:["read"]},{...mark(),action:"unknown"},
    ...[mark(),answer(0,"mean",1),note(0,""),attempt(0),add(),reading(0,"p1")].flatMap(input=>{
      const {revision,...missing}=input;
      return [missing,{...input,extra:1}];
    }),
    ...badNumbers.map(revision=>mark(revision)),...["constructor","__proto__",["mean"],null,"Mean"].map(id=>mark(0,id)),
    ...[...badNumbers,3,"1"].map(choice=>answer(0,"lists",choice)),
    ...["p01","p0","p1\n","p1000","P2",1,["p1"]].map(id=>reading(0,id)),
    reading(0,"p1",1),reading(0,"p1",false,"\0"),note(0,null),note(0,"n".repeat(801)),
    attempt(0,""),attempt(0,"x".repeat(601)),add(0," hi"),add(0,"a\tb"),add(0,"ok","x\n"),
    add(0,"ok","\ud800"),add(0,["bad"]),add(0,"ok","x".repeat(2001))];
  for(const api of [sampleLearning(),signed()]) {
    for(const input of invalid) await assert.rejects(api.request(input,signal),failure(400));
    for(const id of ["p3","p999"]) await assert.rejects(api.request(reading(0,id),signal),failure(404));
    for(const input of [reading(1,"p999"),mark(1),attempt(3),add(2)])
      await assert.rejects(api.request(input,signal),failure(409));
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("readings retain immutable content and both sources handle a full escaped snapshot",async t=>{
  const api=sampleLearning(),send=input=>api.request(input,signal);
  let result=await send(add());
  assert.deepEqual(result.readings,[...initial.readings,{id:"p3",title:add().title,text:add().text,done:false,note:""}]);
  const original=result.readings[2];
  result=await send(reading(1,"p3",true," \t\r\n"));
  assert.deepEqual(result.readings[2],{...original,done:true,note:" \t\r\n"});
  assert.deepEqual((await send(reading(2,"p3",false))).readings[2],original);
  let revision=3;
  for(let i=4;i<=20;i++) await send({...maximum,revision:revision++});
  for(let i=1;i<=20;i++) await send(reading(revision++,"p"+i,true,astral.repeat(800)));
  for(const lesson of Object.keys(correctChoice)) await send({...note(revision++,astral.repeat(800)),lesson});
  const full=await send(read);
  assert.equal(full.readings.length,20);
  assert.equal(full.revision,revision);
  const escaped=JSON.stringify(full).replaceAll(astral,"\\ud801\\udc00");
  const fetch=t.mock.method(globalThis,"fetch",async()=>new Response(escaped,{headers}));
  const remote=signed();
  assert.deepEqual(await remote.request(read,signal),full);
  for(const source of [api,remote]) await assert.rejects(source.request(add(revision),signal),failure(422));
  assert.deepEqual(await send(read),full);
  assert.equal(fetch.mock.callCount(),1);
});

test("signed sessions need their own grant before dispatch and through body publication",async t=>{
  const waiting=Promise.withResolvers(),ready=Promise.withResolvers();
  let controller;
  const stream=new ReadableStream({pull(value){controller=value;ready.resolve();}},{highWaterMark:0});
  const replies=[waiting.promise,new Response(stream,{headers})];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  delete markers[marker];
  assert.equal(createLearning(),undefined);
  for(const value of ["","bad header","bad\nheader","x".repeat(257)]) {
    markers[marker]=value;
    assert.equal(createLearning(),undefined);
  }
  const api=signed();
  delete markers[marker];
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(fetch.mock.callCount(),0);
  markers[marker]=csrf;
  const pending=api.request(read,signal);
  markers[marker]="other";
  waiting.resolve(json(initial));
  await assert.rejects(pending,failure(0));
  markers[marker]=csrf;
  const body=api.request(mark(),signal);
  await ready.promise;
  delete markers[marker];
  controller.enqueue(new TextEncoder().encode(JSON.stringify(marked)));
  controller.close();
  await assert.rejects(body,failure(0));
});

test("signed requests send only copied fields and verify every operation against the sample",async t=>{
  const api=signed(),sample=sampleLearning();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(reply));
  for(const input of [read,mark(),answer(1,"mean",0),answer(2,"mean",2),note(3,'a: "b" \\'),
    attempt(4,"wrong"),attempt(5),add(6),reading(7,"p3",true," \n"),{...maximum,revision:8},read]) {
    reply=await sample.request(input,signal);
    const copy=Object.setPrototypeOf({...input},{toJSON:()=>read});
    const pending=api.request(copy,signal);
    copy.action="bad";
    const result=await pending;
    assert.deepEqual(result,reply);
    result.readings.pop();
    result.notes.lists="changed";
    const [url,{body,...options}]=fetch.mock.calls.at(-1).arguments;
    assert.equal(url,"/pilot/api/learning");
    assert.deepEqual(JSON.parse(body),input);
    assert.ok(new TextEncoder().encode(body).length<=32768);
    assert.deepEqual(options,{method:"POST",mode:"same-origin",credentials:"same-origin",cache:"no-store",
      redirect:"error",referrerPolicy:"no-referrer",signal,headers:{...headers,Accept:"application/json","X-Baton-CSRF":csrf}});
  }
});

test("stale writes, competing writes and a delayed read cannot overwrite newer progress",async t=>{
  const api=signed(),late=Promise.withResolvers(),ack=Promise.withResolvers();
  const next={...marked,revision:2,python:"passed"};
  const replies=[json({},409),json(marked),late.promise,ack.promise,json(next)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  await assert.rejects(api.request(mark(),signal),failure(409));
  assert.deepEqual(await api.request(read,signal),marked);
  await assert.rejects(api.request(mark(),signal),failure(409));
  const pending=api.request(read,signal),write=api.request(attempt(1),signal);
  await assert.rejects(api.request(add(1),signal),failure(409));
  ack.resolve(json(next));
  assert.deepEqual(await write,next);
  late.resolve(json(marked));
  await assert.rejects(pending,failure(409));
  assert.deepEqual(await api.request(read,signal),next);
  assert.equal(fetch.mock.callCount(),5);
});

test("malformed snapshots, duplicate keys and incorrect acknowledgements never publish",async t=>{
  const api=signed();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>reply);
  const added={...initial,revision:1,readings:[...initial.readings,{...initial.readings[0],id:"p3"}]};
  const invalid=[null,[],{...initial,code:solution},...badNumbers.map(revision=>({...initial,revision})),
    {...initial,current:["lists"]},{...initial,python:"done"},{...initial,readings:{}},
    {...initial,notes:null},{...initial,notes:{lists:""}},{...initial,notes:{...initial.notes,extra:""}},
    ...[null,"\ud800","x".repeat(801)].map(lists=>({...initial,revision:1,notes:{...initial.notes,lists}})),
    ...["seen","passed","review"].flatMap(key=>[null,"lists",["mean","mean"],[["lists"]],["constructor"]]
      .map(value=>({...initial,revision:9,[key]:value}))),
    {...initial,revision:30,readings:Array.from({length:21},(_,i)=>({...initial.readings[0],id:"p"+(i+1)}))},
    ...[null,{id:"p03"},{id:"p1"},{done:1},{text:""},{title:" x"},{note:"\x7f"},{code:""}]
      .map(row=>({...added,readings:[...initial.readings,row && {...added.readings[2],...row}]}))];
  for(const item of invalid) {
    reply=json(item);
    await assert.rejects(api.request(read,signal),failure(502));
  }
  const raw=JSON.stringify(initial);
  for(const body of [raw.replace('"revision":','"r\\u0065vision":9,"revision":'),
    raw.replace('"lists":','"lists":"other","lists":'),raw.replace('"done":','"done":true,"done":')]) {
    reply=new Response(body,{headers});
    await assert.rejects(api.request(read,signal),failure(502));
  }
  for(const value of [initial,added,{...marked,revision:2},{...marked,current:"lists",seen:["lists"]}]) {
    reply=json(value);
    await assert.rejects(api.request(mark(),signal),failure(502));
  }
  reply=json({...marked,notes:{median:"",mean:"",copies:"",lists:""}});
  assert.deepEqual(await api.request(mark(),signal),marked);
});

test("refreshes enforce progress, review order, immutable readings and minimum revision costs",async t=>{
  const api=signed(),sample=sampleLearning();
  let reply;
  t.mock.method(globalThis,"fetch",async()=>reply);
  const reject=async data=>{
    reply=json(data);
    await assert.rejects(api.request(read,signal),failure(502));
  };
  for(const data of [{...marked,revision:0},{...marked,current:"lists"},{...initial,current:"mean",revision:5},
    {...initial,review:[],revision:5},{...initial,review:["copies","mean"],revision:5},
    {...initial,passed:["mean"],revision:1},{...initial,revision:1,notes:{...initial.notes,mean:"x"},python:"retry"},
    {...initial,revision:1,readings:[...initial.readings,{...initial.readings[1],id:"p3"}]}]) await reject(data);
  let saved;
  for(const input of [mark(),mark(1,"lists"),mark(2),answer(3,"copies",2),answer(4,"mean",0),
    answer(5,"copies",0),answer(6,"mean",2),attempt(7),add(8),reading(9,"p3",true,"ok"),note(10,"x")])
    saved=await sample.request(input,signal);
  await reject({...saved,revision:10});
  reply=json(saved);
  assert.deepEqual(await api.request(read,signal),saved);
  for(const changes of [{seen:["copies"]},{seen:["lists","copies"]},{passed:["mean","copies"]},{passed:[]},
    {python:"retry"},{python:"new"},{readings:initial.readings},
    {readings:saved.readings.map(row=>({...row,text:"changed"}))},
    {review:["mean","copies"],revision:12},{notes:initial.notes,revision:11}])
    await reject({...saved,revision:15,...changes});
  await sample.request(answer(11,"copies",2),signal);
  const reordered=await sample.request(answer(12,"copies",0),signal);
  reply=json(reordered);
  assert.deepEqual(await api.request(read,signal),reordered);
});

test("transport errors stay bounded and sanitized without retries",async t=>{
  const api=signed();
  let reply;
  const fetch=t.mock.method(globalThis,"fetch",async()=>{
    if(!reply) throw new TypeError(csrf);
    return reply;
  });
  await assert.rejects(api.request(mark(),signal),failure(0));
  for(const status of [400,403,404,409,422,500]) {
    reply=json({detail:csrf},status);
    await assert.rejects(api.request(mark(),signal),failure(status));
    assert.equal(reply.bodyUsed,false);
  }
  assert.equal(fetch.mock.callCount(),7);
  const oversized=new ReadableStream({start(controller) {
    controller.enqueue(new Uint8Array(768*1024).fill(32));
    controller.enqueue(new TextEncoder().encode(JSON.stringify(initial)));
    controller.close();
  }});
  for(reply of [Object.defineProperty(json(initial),"redirected",{value:true}),
    Object.defineProperty(json(initial),"url",{value:location.origin+"/api/other"}),json(initial,201),
    json(initial,200,{"Content-Type":"text/plain"}),new Response(null,{headers}),new Response("{",{headers}),
    new Response(new Uint8Array([255]),{headers}),new Response(oversized,{headers})])
    await assert.rejects(api.request(read,signal),failure(502));
});

test("aborts before dispatch or publication preserve state and release the write lock",async t=>{
  const api=signed(),offline=sampleLearning();
  const waiting=Promise.withResolvers(),reading=Promise.withResolvers();
  const stream=new ReadableStream({pull(){reading.resolve();}},{highWaterMark:0});
  const replies=[waiting.promise,new Response(stream,{headers}),json(marked)];
  const fetch=t.mock.method(globalThis,"fetch",async()=>replies.shift());
  for(const source of [api,offline]) await assert.rejects(source.request(mark(),AbortSignal.abort()),{name:"AbortError"});
  const local=new AbortController(),first=new AbortController(),second=new AbortController();
  const pending=offline.request(mark(),local.signal);
  local.abort();
  await assert.rejects(pending,{name:"AbortError"});
  assert.deepEqual(await offline.request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),0);
  const late=api.request(mark(),first.signal);
  first.abort();
  waiting.resolve(json(marked));
  await assert.rejects(late,{name:"AbortError"});
  const body=api.request(mark(),second.signal);
  await reading.promise;
  second.abort();
  await assert.rejects(body,{name:"AbortError"});
  assert.deepEqual(await api.request(mark(),signal),marked);
});

test("a changed release disables signed requests while the sample stays available",async t=>{
  const api=signed(),changed=t.mock.fn();
  window.addEventListener(updateEvent,changed);
  const fetch=t.mock.method(globalThis,"fetch",async()=>json(initial,200,{"X-Huo-Build":"other"}));
  await assert.rejects(api.request(read,signal),failure(0));
  assert.equal(changed.mock.callCount(),1);
  assert.equal(isStale(),true);
  assert.equal(createLearning(),undefined);
  await assert.rejects(api.request(read,signal),failure(0));
  assert.deepEqual(await sampleLearning().request(read,signal),initial);
  assert.equal(fetch.mock.callCount(),1);
});
