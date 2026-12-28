import assert from "node:assert/strict";

// Keep the fork's status capsule without importing its audio meter or recording stack.
export function prepareVoice(source,save) {
  const file="VoiceInputPill.tsx";
  const input=source.get(file);
  const pill=input.indexOf("export function VoiceInputPill(");
  assert(pill>=0, file);
  save(file,'import type {ReactNode} from "react";\nimport {cn} from "./cn";\n'+input.slice(pill));
}
