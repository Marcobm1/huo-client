import test from "node:test";
import assert from "node:assert/strict";
import {connectAndroid,readAndroidState} from "../src/androidBridge.ts";

const hello={shell:"android",os:"android",version:"0.1.42"};
const current={state:"current",version:"",percent:0,error:""};
const reply=update=>JSON.stringify({...hello,update});
const look={dark:true,bar:"#1313Ab"};

function fixture(initial){
  const sent=[],states=[],errors=[],listeners=new Set();
  function emit(data){for(const listener of listeners)listener({data});}
  const port={
    addEventListener(type,listener){assert.equal(type,"message");listeners.add(listener);},
    removeEventListener(type,listener){assert.equal(type,"message");listeners.delete(listener);},
    postMessage(text){
      sent.push(JSON.parse(text));
      if(initial && sent.length===1)emit(initial);
    }
  };
  const bridge=connectAndroid(port,state=>states.push(state),(...args)=>errors.push(args));
  return {bridge,port,sent,states,errors,listeners,emit};
}

test("Kotlin replies expose safe release fields, including debug and disabled builds",()=>{
  const update={...current,state:"downloading",version:"0.1.43",percent:40};
  assert.deepEqual(readAndroidState(reply(update)),{version:hello.version,update});
  const off={...current,state:"off"};
  const version="0.1.0-debug";
  assert.deepEqual(readAndroidState(JSON.stringify({...hello,version,update:off})),{version,update:off});
  const failed={...current,state:"failed"};
  const raw=JSON.stringify({...hello,extra:"private",update:{...failed,error:"https://example.invalid/private"}});
  assert.deepEqual(readAndroidState(raw),{version:hello.version,update:failed});
});

test("only a valid Android JSON reply activates the channel",()=>{
  const {bridge,sent,emit,states}=fixture();
  for(const raw of [null,hello,"{","null","[]",reply(null),reply([]),reply({...current,error:"x".repeat(8192)}),
    ...[{shell:"desktop"},{os:"windows"},{os:undefined},{version:""},{version:1},{version:"https://example.invalid"},
      {version:"1".repeat(41)}].map(change=>JSON.stringify({...hello,...change})),
    ...[{state:"unknown"},{state:["current"]},{version:1},{version:"../file"},{error:null},
      ...[-1,101,0.5,"1"].map(percent=>({percent}))].map(change=>reply({...current,...change}))])emit(raw);
  bridge.look(look);bridge.viewing("pilot-a");bridge.options();bridge.check();
  assert.deepEqual(sent,[{do:"hello"}]);
  assert.deepEqual(states,[]);
});

test("synchronous hello enables only native colours, known classic chat links and options",()=>{
  const {bridge,sent,states}=fixture(reply());
  assert.deepEqual(states,[{version:hello.version}]);
  assert.deepEqual(Object.keys(bridge).sort(),["check","close","look","options","viewing"]);
  for(const change of [{dark:1},{bar:"red"},{bar:"#123"},{bar:["#123456"]}])bridge.look({...look,...change});
  bridge.look({...look,do:"install",extra:"ignored"});
  bridge.options();bridge.check();
  assert.deepEqual(sent,[{do:"hello"},{do:"look",...look},{do:"options"}]);
  for(const thread of ["pilot-a","pilot-b","pilot-empty"]){
    bridge.viewing(thread);
    assert.deepEqual(sent.at(-1),{do:"viewing",link:"/chat?thread="+thread});
  }
  for(const thread of [undefined,"pilot-archive","pilot-a&x","pilot-b#chat","//example.invalid",["pilot-a"]]){
    bridge.viewing(thread);
    assert.deepEqual(sent.at(-1),{do:"viewing",link:""});
  }
});

test("manual checks follow the latest idle state and stop for legacy replies",()=>{
  const {bridge,sent,emit}=fixture();
  for(const state of ["current","checking","available","downloading","ready","installing","failed","off"]){
    emit(reply({...current,state}));
    emit("broken");
    const before=sent.length;
    bridge.check();
    assert.deepEqual(sent.slice(before),["current","available","ready","failed"].includes(state)?[{do:"check"}]:[]);
  }
  emit(reply(current));emit(reply());bridge.check();
  assert.equal(sent.length,5);
});

test("closing removes the listener and also ignores queued events and later commands",()=>{
  const {bridge,sent,listeners,states}=fixture(reply(current));
  const [queued]=listeners;
  bridge.close();bridge.close();
  assert.equal(listeners.size,0);
  queued({data:reply(current)});
  bridge.options();bridge.check();bridge.look(look);bridge.viewing("pilot-b");
  assert.deepEqual(sent,[{do:"hello"}]);
  assert.equal(states.length,1);
});

test("a broken port retires without passing diagnostics to the page",()=>{
  function fail(){throw Error("private diagnostic");}
  let receive;
  const failures=[];
  connectAndroid({addEventListener(_,fn){receive=fn;},postMessage:fail},assert.fail,(...args)=>failures.push(args));
  receive({data:reply(current)});
  assert.deepEqual(failures,[[]]);
  const {bridge,port,errors,emit,states}=fixture(reply(current));
  port.postMessage=fail;
  port.removeEventListener=fail;
  bridge.check();bridge.options();
  emit(reply(current));
  assert.equal(states.length,1);
  assert.deepEqual(errors,[[]]);
});
