import assert from "node:assert/strict";
import test from "node:test";
import {messages, projectTools} from "../src/adapter.ts";
import {codeLines, excerpt, parseAnswer, previewDocument} from "../src/richContent.ts";
import {extractFenceTitle} from "../src/source/MarkdownCodeBlock.logic.ts";
import {keyedLines} from "../src/source/syntaxTokens.ts";

test("saved tool snapshots keep the last output in the first occurrence's position",()=>{
  const read={id:"read",kind:"read",name:"Read",title:"docs/guide.md"};
  const command={id:"run",kind:"execute",title:"npm test"};
  assert.deepEqual(projectTools([command,read,{...command,exitCode:1,output:"failed"}]),[
    {kind:"command",command:"npm test",output:"failed",exitCode:1},{kind:"read",path:read.title},
  ]);
  assert.equal(projectTools([{...command,status:"in_progress"}])[0].kind,"tool");
  const [saved]=projectTools([{...command,status:"failed",output:"No maps"}]);
  assert.equal(saved.kind,"command");
  assert.equal(saved.failed,true);
  assert.equal(saved.exitCode,null);
  assert.throws(()=>projectTools([{...read,title:"../notes"}]));
  assert.throws(()=>projectTools(Array(513).fill(read)));
  const user={role:"user",id:2,content:"Ask",tools:[read]};
  assert.equal(messages("t",{id:"t",messages:[user]})[0].work,undefined);
});

test("paths are resolved only against the fixed Atlas catalogue",()=>{
  assert.equal(excerpt("docs/guide.md#L2").line,2);
  assert.equal(excerpt("src/atlas.ts:1").line,1);
  assert.equal(JSON.parse(excerpt("maps/160.json").text).map,160);
  for(const path of ["https://example.invalid","data:text/html,test","//docs/guide.md","maps/161.json",
      "file:///C:/test","__proto__","docs/%2e%2e/guide.md","docs/guide.md#L2?test","C:\\src\\atlas.ts"]) {
    assert.equal(excerpt(path),undefined);
  }
});

test("only bare formatting tags survive inside a static preview",()=>{
  const html=previewDocument('<p>ok</p><img src="https://example.invalid"><svg><script>1</script></svg>'+
    '<meta http-equiv="refresh"><b style="color:red">text</b><a href="/go">go</a><form></form>',true);
  assert.match(html,/default-src 'none'/);
  assert.ok(html.includes("<p>ok</p>"));
  assert.deepEqual([...html.split("<body>")[1].matchAll(/<[^>]+>/g)].map(m=>m[0]),["<p>","</p>","</b>"]);
});

test("code tokens keep CRLF, titles, diff signs and literal source",()=>{
  assert.equal(extractFenceTitle('file="src/atlas.ts"'),"src/atlas.ts");
  const source='@@ -1 +1 @@\r\n-<b>1</b>\r\n+<b>2</b>\r\n';
  const lines=keyedLines(source,codeLines(source,"diff"));
  assert.deepEqual(lines.slice(0,3).map(row=>row.tokens[0].kind),["hunk","delete","add"]);
  assert.equal(lines.map(row=>row.tokens.map(t=>t.content).join("")+row.ending).join(""),source);
});

test("Markdown, maths and literal escapes stay distinct",()=>{
  const tokens=parseAnswer("Check **both** $\\frac{3}{2}$ and \\$5.");
  assert.equal(tokens[0].tokens.filter(t=>t.type==="formula").length,1);
  assert.equal(tokens[0].tokens.find(t=>t.type==="formula").text,"\\frac{3}{2}");
  assert.equal(parseAnswer("x".repeat(128001)),null);
});
