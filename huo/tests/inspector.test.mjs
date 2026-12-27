import assert from "node:assert/strict";
import test from "node:test";
import {build} from "esbuild";

// Use the prepared upstream functions, including their shared clearance constant.
async function prepared(name) {
  const bundle = await build({entryPoints:["src/source/"+name+".ts"], bundle:true, format:"esm", write:false});
  return import("data:text/javascript;base64,"+Buffer.from(bundle.outputFiles[0].contents).toString("base64"));
}
const {resolveThreadDetailsCardLayout:place, resolveThreadDetailsCardDensity:density} =
  await prepared("threadDetailsCardLayout");
const {panelWidth,RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY} = await prepared("rightPanelLayout");
const box = {container:{width:1012,height:184},width:280,lane:{padding:48,minChatWidth:640},frame:null};

test("card respects both animation endpoints, the reading lane and the minimum height",()=>{
  assert.deepEqual(place(box),{x:720,right:12,width:280,y:12,height:160});
  assert.equal(place({...box,narrowestWidth:1011}),null);
  assert.equal(place({...box,container:{width:1011,height:184},narrowestWidth:1200}),null);
  assert.equal(place({...box,topInset:1}),null);
  assert.equal(place({...box,width:300}),null);
});

test("unknown measurements render first and each density fits at its exact threshold",()=>{
  assert.equal(density(160,{full:0,compact:0}),"full");
  assert.equal(density(160,{full:300,compact:0}),"compact");
  const content = {full:300,compact:200};
  assert.deepEqual([300,299,200,199].map(h=>density(h,content)),["full","compact","compact","essential"]);
});

test("child panel uses the upstream sheet threshold, width and sibling allowance",()=>{
  assert.equal(RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY,"(max-width: 980px)");
  assert.equal(panelWidth(1920,1664),540);
  assert.equal(panelWidth(1100,820),460);
  assert.equal(panelWidth(700,690),360);
});
