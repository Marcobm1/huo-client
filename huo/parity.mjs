// The browser harness consumes the same probes. Check code retained after tree
// shaking, not just imports (which include unused and type-only references).
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

export const destinations = JSON.parse(readFileSync(new URL("./parity.json", import.meta.url), "utf8"));

export function auditClient(inputs, script, portable) {
  const has = file => (inputs[file]?.bytesInOutput ?? 0) > 0;
  for (const {view, modules} of destinations) {
    for (const name of modules) {
      assert(has("src/" + name + ".tsx"), view + ": missing " + name);
    }
  }
  for (const path of ["main.tsx","WindowsHost.tsx","androidBridge.ts","networkFeed.ts"]) {
    assert.equal(has("src/" + path), !portable, "Unexpected entry boundary: " + path);
  }
  assert.equal(has("src/sample.tsx"), portable, "Unexpected sample entry");
  // Attribution belongs in notices. Do not expose upstream product names,
  // identity providers or a second app bootstrap in either executable.
  assert(!/\bt3[ .-]?(?:code|codes|tools)\b/i.test(script), "Unexpected upstream branding");
  for (const [file, input] of Object.entries(inputs)) {
    if (input.bytesInOutput) {
      assert(!/(?:^|\/)(?:@clerk|@sentry|@t3tools|clerk|guest|telemetryFleet|appInit)(?:[./]|$)/i.test(file), file);
    }
  }
}
