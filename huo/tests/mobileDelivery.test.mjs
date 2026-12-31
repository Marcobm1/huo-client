import assert from "node:assert/strict";
import {after,test} from "node:test";

const scope="b".repeat(32), digest="a".repeat(64), server="dev-previous";
const markers={"huo-pilot":"huo-pilot-v1:"+digest,"huo-build":server,
  "huo-mobile":"sample-csrf","huo-receipt-scope":scope};
globalThis.location=new URL("http://127.0.0.1:8080/pilot/");
globalThis.window=new EventTarget();
window.top=window;
globalThis.document={querySelector(selector){
  const name=/^meta\[name="(.+)"\]$/.exec(selector)?.[1];
  return Object.hasOwn(markers,name)?{content:markers[name]}:null;
}};
const store=new Map();
globalThis.sessionStorage={setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k),removeItem:k=>store.delete(k)};
after(()=>{
  delete globalThis.location;
  delete globalThis.window;
  delete globalThis.document;
  delete globalThis.sessionStorage;
});

const {deliver,prepareDelivery,restoreDelivery}=await import("../src/mobileDelivery.ts");
const {acknowledge}=await import("../src/mobileSession.ts");
const id="pilot-a",key="huo-client:mobile-receipt:v1:"+id;
const draft=()=>({files:[],value:"only here",draft:{enabled:true,text:"only here",savedAt:()=>42,check:()=>true}});

test("only the same receipt ledger may resume an opted-in draft",async t=>{
  t.mock.method(Date,"now",()=>1000);
  const slot=draft(), pending=prepareDelivery(slot);
  assert.equal(await deliver(async()=>"waiting",slot,id,pending,new AbortController().signal),false);
  const envelope={once:pending.once,at:1000,revision:42,scope};
  assert.deepEqual(JSON.parse(store.get(key)),envelope);
  const current=draft();
  restoreDelivery(current,id);
  assert.equal(current.delivery.once,pending.once);
  for(const previous of [undefined,"c".repeat(32)]){
    store.set(key,JSON.stringify({...envelope,scope:previous}));
    const next=draft();
    restoreDelivery(next,id);
    assert.equal(next.delivery,undefined);
    assert.equal(next.value,"only here");
    assert.equal(store.has(key),false);
  }
});

test("a receipt carries the ledger marker without sending the draft",async t=>{
  Object.defineProperty(navigator,"onLine",{value:true,configurable:true});
  t.after(()=>delete navigator.onLine);
  const once="d".repeat(32);
  t.mock.method(globalThis,"fetch",async(path,options)=>{
    assert.equal(path,"/pilot/api/mobile-receipt");
    assert.equal(options.body,id+":"+once);
    assert.equal(options.headers["X-Huo-Receipt-Scope"],scope);
    return Response.json({once,first:true},{headers:{"X-Huo-Pilot":digest,"X-Huo-Build":server}});
  });
  assert.equal(await acknowledge(id,once,new AbortController().signal),"sent");
});
