import assert from "node:assert/strict";
import test from "node:test";
import {
  parseWorkEvents, sampleWorkEvents, visibleOutput, visibleReads, workPlan,
} from "../src/workEvents.ts";

test("the read-only example has a progressive log with a final command",()=>{
  const events=sampleWorkEvents();
  const {groups,duration}=workPlan(events);
  assert.deepEqual(groups.map(group=>group.event.kind),["read","tool","command"]);
  const [reads,tool,command]=groups;
  assert.equal(visibleReads(reads.event.paths.length,1),8);
  assert.equal(visibleReads(reads.event.paths.length,reads.steps),160);
  assert.equal(reads.event.paths[0],"docs/guide.md");
  assert.equal(reads.event.paths[1],"src/atlas.ts");
  assert.equal(reads.event.paths.at(-1),"maps/160.json");
  assert.equal(reads.start+reads.steps,tool.start);
  assert.equal(tool.start+tool.steps,command.start);
  assert.equal(command.start+command.steps,duration);
  const output=command.event.output;
  assert.equal(output.split("\n").length,162);
  assert.equal(command.event.exitCode,0);
  assert.equal(visibleOutput(output,0,command.steps),"");
  let previous="";
  for (let step=1;step<=command.steps;step++) {
    const current=visibleOutput(output,step,command.steps);
    assert.ok(current.startsWith(previous));
    assert.ok(current.length>previous.length);
    previous=current;
  }
  assert.equal(previous,output);
});

test("repeated reads stay ordered on either side of tools and failed commands",()=>{
  const read={kind:"read",path:"src/atlas.ts"};
  const tool={kind:"tool",label:"Count",detail:"<script>fake</script>"};
  const command={kind:"command",command:"git status",output:"",exitCode:1};
  const events=[read,read,tool,read,command,read];
  const result=parseWorkEvents(events);
  const {groups}=workPlan(result);
  assert.deepEqual(groups.map(g=>g.event.kind),["read","tool","read","command","read"]);
  assert.deepEqual(groups[0].event.paths,[read.path,read.path]);
  assert.equal(groups[1].event.detail,tool.detail);
  assert.equal(groups[3].event.exitCode,1);
  assert.deepEqual(workPlan([]),{groups:[],duration:0});
  assert.deepEqual(result,events);
  assert.equal(visibleReads(3,1),3);
  assert.equal(visibleOutput("x\u{1d11e}y",1,2),"x");
});

test("only bounded, project-relative paths can reach the file action",()=>{
  for (const path of ["https://example.test/guide","//example.test/guide","~/notes",".git/config",
    "/etc/passwd","%2e%2e/notes","src/%2fnotes","src/../file","src//file","src/./file",
    "C:\\data","src\\file","src/file:stream","CON.txt","nul","src/LPT1","a.","../x",
    "guide.md\n","a".repeat(257)]) {
    assert.throws(()=>parseWorkEvents([{kind:"read",path}]),/Invalid/);
  }
  assert.deepEqual(parseWorkEvents([{kind:"read",path:"docs/guide.md",url:"https://example.test/"}]),
    [{kind:"read",path:"docs/guide.md"}]);
});

test("malformed, incomplete and oversized logs fail before rendering",()=>{
  const command={kind:"command",command:"atlas",output:"text",exitCode:0};
  const tool={kind:"tool",label:"About",detail:"text"};
  for (const raw of [null,{},new Array(2),[null],["command"],[{kind:"unknown"}],
    [{...tool,label:""}],[{...tool,detail:4}],[{...tool,detail:"x".repeat(16385)}],
    [{...command,exitCode:1.5}],[{...command,exitCode:"0"}],[{...command,output:null}],
    [{...command,command:"run\ntwo"}],[{...command,output:"x".repeat(262145)}],
    Array(513).fill(tool),Array(5).fill({...command,output:"x".repeat(262144)})]) {
    assert.throws(()=>parseWorkEvents(raw),/Invalid|Unknown/);
  }
});
