import test from "node:test";
import assert from "node:assert/strict";
import {connectWindows,pilotPopout,readWindowsState} from "../src/windowsBridge.ts";

const hello={shell:"desktop",os:"windows",version:"0.1.42"};
const current={state:"current",version:"",percent:0,error:""};
const reply=update=>JSON.stringify({...hello,update});
const look={dark:true,bar:"#131312",ink:"#E8E6DF",high:40};
const chats=["pilot-a","pilot-b","pilot-empty"];

function fixture(initial) {
  const sent=[],states=[],errors=[],listeners=[];
  function emit(data){ for(const listener of listeners) listener({data}); }
  const port={
    addEventListener(type,listener){ listeners.push(listener); assert.equal(type,"message"); },
    postMessage(text){
      sent.push(JSON.parse(text));
      if(initial && sent.length===1) emit(initial);
    }
  };
  const bridge=connectWindows(port,state=>states.push(state),(...args)=>errors.push(args));
  return {bridge,port,sent,states,errors,listeners,emit};
}

test("previous and current JSON replies expose only display-safe fields",()=>{
  assert.deepEqual(readWindowsState(JSON.stringify({...hello,extra:1})),{version:hello.version});
  const download={state:"downloading",version:"0.1.43",percent:40,error:""};
  assert.deepEqual(readWindowsState(reply(download)),{version:hello.version,update:download});
  const failed={...current,state:"failed"};
  assert.deepEqual(readWindowsState(reply({...failed,error:"https://example.invalid/private",got:true})),
    {version:hello.version,update:failed});
});

test("foreign, oversized and malformed replies cannot establish a connection",()=>{
  const {bridge,emit,sent,states,errors}=fixture();
  const invalidUpdates=[null,[],{},false,{...current,state:"unknown"},{...current,state:["current"]},
    {...current,error:null},{...current,version:"https://example.invalid"},{...current,version:1},
    ...[-1,101,2.5,"0",null].map(percent=>({...current,percent}))];
  for(const raw of [hello,null,undefined,"","{","null","[]","false",reply({...current,error:"x".repeat(8192)}),
    ...[{shell:"phone"},{os:"android"},{version:""},{version:1},{version:undefined},
      {version:"1".repeat(65)},{version:"<script>"}].map(change=>JSON.stringify({...hello,...change})),
    ...invalidUpdates.map(reply)]) {
    assert.equal(readWindowsState(raw),undefined);
    emit(raw);
  }
  bridge.options(); bridge.look(look); bridge.viewing("pilot-a"); bridge.check();
  assert.deepEqual(sent,[{do:"hello"}]);
  assert.deepEqual(states,[]);
  assert.deepEqual(errors,[]);
});

test("one listener catches a synchronous legacy hello and close retires both directions",()=>{
  const {bridge,emit,sent,states,listeners,errors}=fixture(reply());
  assert.equal(listeners.length,1);
  assert.deepEqual(states,[{version:hello.version}]);
  bridge.look(look); bridge.options(); bridge.check();
  bridge.close(); bridge.close();
  emit(reply(current));
  bridge.look(look); bridge.options(); bridge.check(); bridge.viewing("pilot-a");
  assert.equal(states.length,1);
  assert.deepEqual(sent,[{do:"hello"},{do:"look",...look},{do:"options"}]);
  assert.deepEqual(errors,[]);
});

test("check follows the shell's idle states and the latest valid reply",()=>{
  const {bridge,emit,sent,states}=fixture();
  for(const state of ["current","checking","available","downloading","ready","installing","failed","off"]) {
    const update={...current,state,version:state==="off" ? "" : "0.1.43"};
    emit(reply(update));
    emit("broken");
    assert.deepEqual(states.at(-1),{version:hello.version,update});
    const before=sent.length;
    bridge.check();
    assert.deepEqual(sent.slice(before),["current","available","ready","failed"].includes(state) ? [{do:"check"}] : []);
  }
  emit(reply(current)); emit(reply()); bridge.check();
  assert.equal(sent.length,5);
  assert.deepEqual(Object.keys(bridge).sort(),["check","close","look","options","viewing"]);
});

test("look sends only shell colours and a bounded integer height",()=>{
  const {bridge,sent}=fixture(reply(current));
  for(const change of [{high:NaN},{high:Infinity},{dark:1},{bar:"#123"},{ink:"red"},{bar:["#123456"]}])
    bridge.look({...look,...change});
  for(const high of [0,41.6,1000]) bridge.look({...look,high,do:"install",extra:"ignored"});
  assert.deepEqual(sent,[{do:"hello"},...[28,42,96].map(high=>({do:"look",...look,high}))]);
});

test("viewing names the feed link or clears it and pop-outs retain the pilot route",()=>{
  const {bridge,sent}=fixture(reply());
  for(const thread of chats) {
    bridge.viewing(thread);
    assert.deepEqual(sent.at(-1),{do:"viewing",link:"/chat?thread="+thread});
    for(const origin of ["http://localhost","http://[::1]:65535","http://127.0.0.1:8787"])
      assert.equal(pilotPopout(origin,thread),origin+"/pilot/?thread="+thread+"#chat/"+thread);
  }
  for(const thread of [undefined,"","other","pilot-archive","pilot-done","pilot-a&x","pilot-b#chat","/chat?thread=pilot-a",["pilot-a"]]) {
    bridge.viewing(thread);
    assert.deepEqual(sent.at(-1),{do:"viewing",link:""});
    assert.equal(pilotPopout("http://localhost",thread),undefined);
  }
});

test("pop-outs reject aliases, credentials, paths and non-loopback origins",()=>{
  for(const origin of [null,"","https://localhost","file:///tmp","http://127.1","http://127.0.0.2",
    "http://localhost.example","http://example@localhost","http://localhost@evil.example","http://[::]",
    "http://localhost/","http://localhost/path","http://localhost?x","http://localhost#x","http://localhost\n",
    "http://localhost:0","http://localhost:80","http://localhost:0001","http://localhost:65536","x".repeat(9000)])
    assert.equal(pilotPopout(origin,"pilot-a"),undefined);
});

test("port failures report no raw details and a failed hello cannot activate later",()=>{
  function fail(){ throw new Error("private diagnostic"); }
  for(const operation of ["addEventListener","postMessage"]) {
    let receive;
    const errors=[],states=[],sent=[];
    const port={addEventListener(type,fn){ receive=fn; },postMessage(text){ sent.push(text); },[operation]:fail};
    const bridge=connectWindows(port,state=>states.push(state),(...args)=>errors.push(args));
    receive?.({data:reply(current)});
    bridge.options();
    assert.deepEqual(errors,[[]]);
    assert.deepEqual(states,[]);
    assert.deepEqual(sent,[]);
  }
  const {bridge,port,errors}=fixture(reply());
  port.postMessage=fail;
  bridge.options();
  assert.deepEqual(errors,[[]]);
});
