import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync,existsSync} from "node:fs";

// The companion repository already distributes these reviewed, licensed assets.
// The export step stages them outside version control to avoid a second copy.
function asset(name,digest) {
  const path="diagram.local/"+name;
  assert(existsSync(path),"Run tests/hf04_export.py from the paired Huo checkout first");
  const source=readFileSync(path,"utf8");
  assert.equal(createHash("sha256").update(source).digest("hex"),digest,"Review diagram asset "+name);
  return source;
}
const library=asset("mermaid-13.0.0.min.js","55437b173617f7de2f308edfb49d12a240d1dbf70af5e33e71a853d02bc7ba51");
const bridge=asset("diagram-frame.js","7ceec1249d04d50a7c117d734f67827264a524d3ef7f7bc4010ae1e197c9c330");
export const diagramNotice="Mermaid 13.0.0\n"+asset("mermaid-LICENSE.txt","1a4fc948a01bed1f494eeab2c8b1d6f317d40e4dc82655b5753c1a80ab0315cf");
const script=library+"\n"+bridge;
assert(!/<\/script/i.test(script));
export const diagramHash=createHash("sha256").update(script).digest("base64");
export function writeDiagram() {
  const policy="default-src 'none'; script-src 'sha256-"+diagramHash+"'; img-src data:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'";
  writeFileSync("dist/assets/diagram.html",'<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'"><div id="stage"></div><script>'+script+'</script>');
}
