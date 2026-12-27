import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {patchWebList} from "../webList.mjs";
import {resolveTimelineIsAtEnd} from "../src/source/MessagesTimeline.logic.ts";
import {resolveWorkGroupScrollAnchor} from "../src/source/scrollAnchor.ts";

test("the web build applies only the pinned LegendList patch, once",()=>{
  const input=readFileSync("node_modules/@legendapp/list/react.mjs","utf8");
  const patched=patchWebList(input);
  assert.notEqual(input,patched);
  assert.throws(()=>patchWebList(patched),/Unexpected LegendList web source/);
  assert.throws(()=>patchWebList(input+" "),/Unexpected LegendList web source/);
});

test("measured distance to the end overrides an outdated virtual range",()=>{
  const box={contentLength:4400,scrollLength:600};
  assert.equal(resolveTimelineIsAtEnd({...box,scroll:3760,isAtEnd:false}),true);
  assert.equal(resolveTimelineIsAtEnd({...box,scroll:3759,isAtEnd:true}),false);
});

test("anchors use stable sparse message IDs and measured positions",()=>{
  const data=[{id:"94"},{id:"139"},{id:"222"}];
  const positionAtIndex=i=>[0,85,214][i];
  const anchor=scroll=>resolveWorkGroupScrollAnchor({data,scroll,positionAtIndex});
  assert.deepEqual(anchor(213),{rowId:"139",offsetWithinRow:128,scrollOffset:213});
  assert.equal(anchor(214).rowId,"222");
  assert.equal(anchor(NaN),undefined);
});
