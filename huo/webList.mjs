import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";

// Apply just the reviewed ESM web hunks in memory. Never run upstream
// scripts or apply arbitrary file paths from a patch to the checkout.
export function patchWebList(input) {
  const name="patches/@legendapp__list@3.9.0.patch";
  const patch=readFileSync("../"+name,"utf8").replaceAll("\r\n","\n").trimEnd();
  assert.equal(createHash("sha256").update(patch).digest("hex"),
    JSON.parse(readFileSync("upstream.json","utf8")).sha256[name]);
  const web=patch.split("diff --git a/react.mjs b/react.mjs\n")[1];
  const [,before,after]=web.match(/^index ([\da-f]+)\.\.([\da-f]+) /);
  const blob=text=>createHash("sha1").update("blob "+Buffer.byteLength(text)+"\0"+text).digest("hex");
  assert.equal(blob(input),before,"Unexpected LegendList web source");
  const lines=input.split("\n");
  const out=[];
  let cursor=0;
  for (const hunk of web.split("\n@@ -").slice(1)) {
    const [range,...body]=hunk.split("\n");
    const start=Number(range.split(",")[0])-1;
    out.push(...lines.slice(cursor,start));
    cursor=start;
    for (const line of body) {
      assert(/^[ +\-]/.test(line));
      if (line[0]!=="+") assert.equal(lines[cursor++],line.slice(1));
      if (line[0]!=="-") out.push(line.slice(1));
    }
  }
  const result=out.concat(lines.slice(cursor)).join("\n");
  assert.equal(blob(result),after,"Incomplete LegendList web patch");
  return result;
}

export const webListPlugin={
  name:"legend-list-web",
  setup(build) {
    build.onLoad({filter:/[\\/]@legendapp[\\/]list[\\/]react\.mjs$/},args=>({
      contents:patchWebList(readFileSync(args.path,"utf8")), loader:"js",
    }));
  },
};
