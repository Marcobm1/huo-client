import assert from "node:assert/strict";
import test from "node:test";
import {findRows, localVoice, messageRange, selectedText, speechChunks} from "../src/timelineSelection.ts";

const rows = Array.from({length:1200},(_,i)=>({
  id:9+i*3,role:i%2 ? "assistant" : "user",at:i,
  text:i%500 ? "Line "+i : "Café.\nCAFÉ "+i,
}));

test("find and copy use chronological messages, including unmounted rows with non-contiguous IDs",()=>{
  assert.deepEqual(findRows(rows,"  café  "),[0,500,1000]);
  assert.deepEqual(findRows(rows,"  "),[]);
  assert.deepEqual(findRows(rows,".*"),[]);
  assert.equal(selectedText(messageRange(rows,"501","502")),"Café.\nCAFÉ 500\n\nLine 501");
  assert.deepEqual(messageRange(rows,"1","1200"),rows);
  assert.deepEqual(messageRange(rows,"1200","1200"),[rows[1199]]);
});

test("incomplete or out-of-bounds intervals never silently copy a different range",()=>{
  for (const [from,to] of [["","1"],["-1","1"],["1","0"],["1","1201"],["2","1"],["1.2","3"],["1","1e3"]]) {
    assert.deepEqual(messageRange(rows,from,to),[]);
  }
});

test("read-aloud preserves word and Unicode boundaries and can visit an entire long selection",()=>{
  const text = "a".repeat(219)+"𐀀"+"b".repeat(500);
  const chunks = [...speechChunks([{text}])];
  assert.ok(chunks.every(part=>part.length<=220 && part.isWellFormed()));
  assert.equal(chunks.join(""),text);
  const phrase = "word ".repeat(120).trim();
  assert.equal([...speechChunks([{text:phrase}])].join(" "),phrase);
  assert.deepEqual([...speechChunks(rows)],rows.map(row=>row.text));
});

test("read-aloud never falls back to a remote voice even for a matching language",()=>{
  const remote = {localService:false,lang:"es-ES",default:true};
  const other = {localService:true,lang:"en-US",default:true};
  const regional = {localService:true,lang:"es-MX"};
  const exact = {localService:true,lang:"es-ES"};
  assert.equal(localVoice([remote],"es-ES"),undefined);
  assert.equal(localVoice([remote,other],"es-ES"),other);
  assert.equal(localVoice([remote,other,regional],"es-ES"),regional);
  assert.equal(localVoice([remote,regional,exact],"es-es"),exact);
});
