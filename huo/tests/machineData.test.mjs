import test from "node:test";
import assert from "node:assert/strict";
import {history,processes,usage} from "../src/machineData.ts";
import {parsePlace,href} from "../src/routes.ts";

test("machine links have a closed set of destinations and cannot carry consent",()=>{
  const read=fragment=>parsePlace(new URL("file:///huo.html"+fragment));
  for(const id of ["processes","logs","tools","mcp","storage","updates"]){
    const place={view:"machines",id};
    assert.deepEqual(read(href(place)),place);
  }
  assert.deepEqual(read("#tools"),{view:"machines",id:"tools"});
  assert.deepEqual(read("#machines"),{view:"machines"});
  for(const suffix of ["/stop","/logs/","?ticket=0","/storage?","/storage?confirm=1","/%6dcp"]){
    assert.equal(read("#machines"+suffix).view,"missing");
  }
});

test("stopping removes the leaf and its reference, cleanup preserves other storage",()=>{
  assert.deepEqual(processes(false)[0].childPids,[512]);
  assert.deepEqual(processes(true)[0].childPids,[512,614]);
  assert.equal(usage(true).used-usage(false).used,128);
  assert.deepEqual(usage(false),{previews:0,projects:640,sessions:128,used:768,free:256});
});

test("resource windows share samples and the same end time",()=>{
  const hours=history(60),quarter=history(15);
  assert.equal(hours.length,12);
  assert.equal(quarter.length,15);
  for(const key of ["ioReadBytes","ioWriteBytes"]){
    const sum=rows=>rows.reduce((n,row)=>n+row[key],0);
    assert.equal(sum(hours.slice(-3)),sum(quarter));
  }
  assert.equal(Math.max(...hours.slice(-3).map(b=>b.maxCpuPercent)),Math.max(...quarter.map(b=>b.maxCpuPercent)));
});
