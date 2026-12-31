// Produce a single offline file with a restrictive CSP and the complete dependency notices.
import {auditClient} from "./parity.mjs";
import {gzipSync} from "node:zlib";
import {diagramHash} from "./diagram.mjs";
import {webListPlugin} from "./webList.mjs";
import {build} from "esbuild";
import {readFileSync,writeFileSync} from "node:fs";
import {createHash} from "node:crypto";
import assert from "node:assert/strict";
const drawing=gzipSync(readFileSync("dist/assets/diagram.html"),{level:9}).toString("base64");
const {outputFiles,metafile} = await build({metafile:true,plugins:[webListPlugin],entryPoints:["src/sample.tsx"],bundle:true,jsx:"automatic",
  write:false,define:{__DIAGRAM_HTML__:JSON.stringify(drawing),"process.env.NODE_ENV":'"production"'},minify:true,target:"es2022",tsconfig:"tsconfig.json"});
const image = "data:image/svg+xml;base64,"+readFileSync("src/huo.svg").toString("base64");
const js = outputFiles[0].text.replaceAll("./assets/huo.svg",image);
auditClient(Object.values(metafile.outputs)[0].inputs, js, true);
assert(!js.includes("/api/") && !/<\/script/i.test(js), "Untrusted sample content");
const boot = readFileSync("dist/assets/appearance.js","utf8").replaceAll("\r\n","\n");
assert(!/<\/script/i.test(boot));
const hash = code => createHash("sha256").update(code).digest("base64");
const css = readFileSync("dist/assets/client.css","utf8");
const policy = "default-src 'none'; script-src 'sha256-"+hash(js)+"' 'sha256-"+hash(boot)+"' 'sha256-"+diagramHash+"'; font-src data:; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'";
const notices = readFileSync("dist/NOTICES.txt","utf8").replaceAll("&","&amp;").replaceAll("<","&lt;");
const html = readFileSync("index.html","utf8").replace('<meta charset="utf-8">','<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="'+policy+'">')
  .replace('<script src="./assets/appearance.js"></script>',()=>'<script>'+boot+'</script>')
  .replace("./assets/huo.svg",image)
  .replace('<link rel="stylesheet" href="./assets/client.css">',()=>"<style>"+css+"</style>")
  .replace('<script defer src="./assets/client.js"></script>',"")
  .replace("</body>",()=>'<pre hidden>'+notices+'</pre><script>'+js+'</script></body>');
writeFileSync("dist/Huo.html",html);
