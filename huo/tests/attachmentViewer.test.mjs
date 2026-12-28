import assert from "node:assert/strict";
import test from "node:test";
import {previewKind,previewText} from "../src/attachmentData.ts";
import {blobKey} from "../src/source/attachmentPreview.ts";

test("the viewer keys files by object identity, even with matching names and sizes",async()=>{
  const a=new File(["draft"],"file.txt");
  const b=new File(["other"],"file.txt");
  assert.equal(blobKey(a),blobKey(a));
  assert.notEqual(blobKey(a),blobKey(b));
  assert.equal((await previewText(a)).text,"draft");
  assert.equal((await previewText(b)).text,"other");
});

test("only small composer raster types qualify for the image viewer",()=>{
  for (const type of ["image/png","image/jpeg","image/webp","image/gif"]) {
    assert.equal(previewKind(new File([],"file",{type})),"image");
  }
  assert.equal(previewKind(new File([new Uint8Array(4*1024*1024+1)],"photo.png",{type:"image/png"})),"metadata");
  for (const type of ["image/svg+xml","image/bmp","application/pdf","application/octet-stream","video/mp4",""]) {
    assert.equal(previewKind(new File([],"image.png",{type})),"metadata");
  }
});

test("markup is returned as literal text without following references",async()=>{
  const text='<img src="https://invalid.example/track"><script>throw 1</script>';
  for (const file of [new File([text],"report.html",{type:"text/html;charset=utf-8"}),
    new File([text],"report.MD"),new File([text],"report",{type:"text/plain"})]) {
    assert.equal(previewKind(file),"text");
    assert.deepEqual(await previewText(file),{text,truncated:false});
  }
});

test("only the first 64 KiB are read, dropping the incomplete final character",async()=>{
  const limit=64*1024;
  const prefix="x".repeat(limit-1);
  const file=new File([prefix,"€"],"file.csv");
  const tracked={size:file.size,slice(start,end){
    assert.deepEqual([start,end],[0,limit]);
    return file.slice(start,end);
  }};
  assert.deepEqual(await previewText(tracked),{text:prefix,truncated:true});
  assert.equal((await previewText(new File([prefix,"z"],"exact.txt"))).truncated,false);
});

test("honor UTF-16 BOMs, reject invalid text and surface read failures",async()=>{
  const read=(...parts)=>previewText(new File(parts,"sample.txt"));
  assert.equal((await read(new Uint8Array([0xfe,0xff,0,65]))).text,"A");
  assert.equal((await read(new Uint8Array([0xff,0xfe,65,0]))).text,"A");
  assert.equal(await read(new Uint8Array([0xff,0x88])),null);
  assert.equal(await read("x".repeat(513),"\0rest"),null);
  assert.equal(await read(new Uint8Array([1,2,3])),null);
  await assert.rejects(previewText({size:2,slice(){throw new Error("unreadable");}}),/unreadable/);
});
