import test from "node:test";
import assert from "node:assert/strict";
import {installMobileViewport} from "../src/mobileViewport.ts";

function fixture(view) {
  const values=new Map();
  const root={
    style:{setProperty:(name,value)=>values.set(name,value),removeProperty:name=>values.delete(name)},
    setAttribute:name=>values.set(name,true),removeAttribute:name=>values.delete(name)
  };
  const frames=new Map();
  const win=Object.assign(new EventTarget(),{
    innerHeight:800,document:{documentElement:root},
    visualViewport:view && Object.assign(new EventTarget(),{scale:1,offsetTop:0},view),
    requestAnimationFrame(callback) {
      const id=frames.size;
      frames.set(id,callback);
      return id;
    },
    cancelAnimationFrame:id=>frames.delete(id)
  });
  const cleanup=installMobileViewport(win);
  function check(top,height) {
    for (const callback of frames.values()) callback();
    frames.clear();
    assert.equal(values.get("--huo-viewport-top"),top+"px");
    assert.equal(values.get("--huo-viewport-height"),height+"px");
  }
  return {win,view:win.visualViewport,values,frames,check,cleanup};
}

test("a panned PWA follows the visual viewport and coalesces keyboard events",()=>{
  const {view,check,frames,cleanup}=fixture({height:800});
  check(0,800);
  view.height=410;
  view.dispatchEvent(new Event("resize"));
  view.offsetTop=60;
  view.dispatchEvent(new Event("scroll"));
  assert.equal(frames.size,1);
  check(60,410);
  view.height=800;
  view.dispatchEvent(new Event("resize"));
  check(0,800);
  cleanup();
});

test("Android resize is counted once, including a stale viewport during rotation",()=>{
  const {win,view,check,cleanup}=fixture({height:800});
  win.innerHeight=440;
  win.dispatchEvent(new Event("resize"));
  check(0,440);
  view.height=440;
  view.dispatchEvent(new Event("resize"));
  check(0,440);
  cleanup();
});

test("pinch zoom, empty frames and older WebViews retain layout height",()=>{
  for (const view of [{height:300,scale:2,offsetTop:50},{height:0},null]) {
    const {win,check,cleanup}=fixture(view);
    check(0,800);
    win.innerHeight=600;
    win.dispatchEvent(new Event("pageshow"));
    check(0,600);
    cleanup();
  }
});

test("a long draft reveals the caret above sticky tools and leaves a selection alone",()=>{
  const {win,view,check,cleanup}=fixture({height:800});
  const host={scrollTop:0,scrollHeight:170,clientHeight:100,
    getBoundingClientRect:()=>({top:100,bottom:200}),querySelector:()=>({offsetHeight:40})};
  const editor={scrollTop:0,matches:()=>true,contains:()=>true,closest:()=>host,
    getBoundingClientRect:()=>({top:120,bottom:180})};
  const range={getBoundingClientRect:()=>({top:190-editor.scrollTop,bottom:210-editor.scrollTop,height:20})};
  const selection={rangeCount:1,isCollapsed:true,getRangeAt:()=>range};
  win.document.activeElement=editor;
  win.document.getSelection=()=>selection;
  view.height=300;
  view.dispatchEvent(new Event("resize"));
  check(0,300);
  assert.equal(editor.scrollTop,30);
  assert.equal(host.scrollTop,20);
  selection.isCollapsed=false;
  editor.scrollTop=0;
  view.height=400;
  view.dispatchEvent(new Event("resize"));
  check(0,400);
  assert.equal(editor.scrollTop,0);
  assert.equal(host.scrollTop,20);
  cleanup();
});

test("unmount cancels pending writes and detaches both event sources",()=>{
  const {win,view,frames,values,cleanup}=fixture({height:600});
  assert.equal(values.get("data-huo-mobile"),true);
  view.dispatchEvent(new Event("resize"));
  cleanup();
  win.dispatchEvent(new Event("resize"));
  win.dispatchEvent(new Event("pageshow"));
  view.dispatchEvent(new Event("resize"));
  view.dispatchEvent(new Event("scroll"));
  assert.equal(frames.size,0);
  assert.equal(values.size,0);
});
