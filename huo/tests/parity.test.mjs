import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import ts from "typescript";
import {auditClient, destinations} from "../parity.mjs";
import {href, parsePlace} from "../src/routes.ts";

test("each declared workspace destination has one canonical probe in both entries", () => {
  const script = readFileSync(new URL("../src/routes.ts", import.meta.url), "utf8");
  const source = ts.createSourceFile("routes.ts", script, ts.ScriptTarget.Latest);
  const declaration = source.statements.find(s => ts.isTypeAliasDeclaration(s) && s.name.text === "Destination");
  assert(ts.isUnionTypeNode(declaration.type));
  const names = declaration.type.types.map(node => node.literal.text);
  assert.deepEqual(destinations.map(d => d.view).sort(), names.sort());
  for (const {view, owner, path, selector, modules} of destinations) {
    assert.match(owner, /^HF-\d+$/);
    assert(selector && modules.length);
    for (const base of ["file:///Huo.html", "http://127.0.0.1/pilot/"]) {
      const place = parsePlace(new URL(base + "#" + path));
      assert.equal(place.view, view, path);
      assert.equal(parsePlace(new URL(base + href(place))).view, view, path);
    }
  }
});

test("reject removed views, cross-entry imports, privileged packages and branding", () => {
  const paths = destinations.flatMap(d => d.modules.map(m => "src/" + m + ".tsx"));
  const retained = Object.fromEntries([...paths,"src/sample.tsx"].map(path => [path, {bytesInOutput:1}]));
  auditClient(retained, "", true);
  const add = name => ({...retained,[name]:{bytesInOutput:1}});
  assert.throws(() => auditClient({...retained,"src/Composer.tsx":{bytesInOutput:0}}, "", true), /missing Composer/);
  assert.throws(() => auditClient(add("src/WindowsHost.tsx"), "", true), /entry boundary/);
  assert.throws(() => auditClient(add("node_modules/@clerk/react/index.js"), "", true), /clerk/);
  assert.throws(() => auditClient(retained, "T3 Code", true), /branding/);
});
