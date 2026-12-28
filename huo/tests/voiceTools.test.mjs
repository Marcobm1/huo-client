import test from "node:test";
import assert from "node:assert/strict";
import {capture,denied,dictate} from "../src/voiceDevice.ts";

test("no dictation without an installed language AND enforceable local processing",async()=>{
  let started=false,installed=false;
  class SpeechRecognition {
    static async available(){return "downloadable";}
    static install(){installed=true;}
    start(){started=true;}
  }
  const attempt=()=>dictate(new AbortController().signal,"es-ES",{SpeechRecognition});
  await assert.rejects(attempt(),/unavailable/);
  SpeechRecognition.available=async()=>"available";
  await assert.rejects(attempt(),/No local mode/);
  Object.defineProperty(SpeechRecognition.prototype,"processLocally",{get:()=>false,set:()=>{}});
  await assert.rejects(attempt(),/Local mode refused/);
  assert.equal(installed,false);
  assert.equal(started,false);
});

test("dictate only final words in the selected language and release the microphone",async()=>{
  let released=false;
  class SpeechRecognition {
    processLocally=false;
    static async available(options){
      assert.deepEqual(options,{langs:["es-ES"],processLocally:true});
      return "available";
    }
    start(){
      assert.equal(this.processLocally,true);
      assert.equal(this.lang,"es-ES");
      this.onresult({results:[{isFinal:false,0:{transcript:"ignore"}}]});
      this.onresult({results:[{isFinal:true,0:{transcript:" hola "}}]});
    }
    abort(){released=true;}
  }
  assert.equal(await dictate(new AbortController().signal,"es-ES",{SpeechRecognition}),"hola");
  assert.equal(released,true);
});

test("a thread switch during availability or recording cancels the request",async()=>{
  let started=false,mic;
  class SpeechRecognition {
    processLocally=false;
    static async available(){return "available";}
    start(){started=true;mic=this;}
    abort(){started=false;}
  }
  const old=new AbortController();
  const waiting=dictate(old.signal,"en-US",{SpeechRecognition});
  old.abort();
  await assert.rejects(waiting,{name:"AbortError"});
  assert.equal(mic,undefined);

  const current=new AbortController();
  const speaking=dictate(current.signal,"en-US",{SpeechRecognition});
  await Promise.resolve();
  assert.equal(started,true);
  current.abort();
  await assert.rejects(speaking,{name:"AbortError"});
  assert.equal(started,false);
  assert.equal(mic.onresult,null);
});

test("microphone and screen denials are recoverable",async()=>{
  class SpeechRecognition {
    processLocally=false;
    static async available(){return "available";}
    start(){this.onerror({error:"not-allowed"});}
    abort(){}
  }
  const {signal}=new AbortController();
  await assert.rejects(dictate(signal,"en-US",{SpeechRecognition}),denied);
  await assert.rejects(capture(signal,{async getDisplayMedia(){throw new DOMException("","NotAllowedError");}}),denied);
});

test("release late screen grants without even creating a video",async()=>{
  const controller=new AbortController();
  let stopped=0;
  const file=capture(controller.signal,{async getDisplayMedia(options){
    assert.equal(options.audio,false);
    return {getTracks:()=>[{stop(){stopped++;}},{stop(){stopped++;}}]};
  }});
  controller.abort();
  await assert.rejects(file,{name:"AbortError"});
  assert.equal(stopped,2);
});

function mockVideo(t,video,canvas) {
  globalThis.window=globalThis;
  globalThis.document={createElement:tag=>({video,canvas})[tag]};
  t.after(()=>{delete globalThis.window;delete globalThis.document;});
}

test("cancel a stalled frame immediately on navigation",async t=>{
  const controller=new AbortController();
  const video=Object.assign(new EventTarget(),{play:()=>new Promise(()=>{})});
  mockVideo(t,video);
  let stopped=false;
  const file=capture(controller.signal,{async getDisplayMedia(){
    return {getTracks:()=>[{stop(){stopped=true;}}]};
  }});
  await Promise.resolve();
  assert.ok(video.srcObject);
  controller.abort();
  await assert.rejects(file,{name:"AbortError"});
  assert.equal(stopped,true);
  assert.equal(video.srcObject,null);
});

test("capture one local PNG and release tracks before encoding",async t=>{
  let released=false,drawn=0;
  const video=Object.assign(new EventTarget(),{videoWidth:100,videoHeight:50,
    async play(){this.dispatchEvent(new Event("timeupdate"));}
  });
  const canvas={
    getContext:()=>({drawImage(frame){assert.equal(frame,video);drawn++;}}),
    toBlob(done){assert.equal(released,true);done(new Blob(["sample"]));}
  };
  mockVideo(t,video,canvas);
  const file=await capture(new AbortController().signal,{async getDisplayMedia(){
    return {getTracks:()=>[{stop(){released=true;}}]};
  }});
  assert.equal(file.name,"capture.png");
  assert.equal(file.type,"image/png");
  assert.equal(drawn,1);
  assert.equal(video.srcObject,null);
});
