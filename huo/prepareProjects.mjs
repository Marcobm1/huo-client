import assert from "node:assert/strict";

// The workspace uses normal buttons, so expose the toggle to Tab and assistive technology.
// The upstream shortcut resolver and host keybinding store stay outside the pilot.
export function prepareProjects(source, save) {
  const raw=source.get("ProjectPinButton.tsx");
  const start=raw.indexOf("export function ProjectPinButton");
  const body=raw.slice(start)
    .replace("  const gt = useGT();","  const t = useLabels();")
    .replace(/  const action = .*;/, '  const action = (props.pinned ? t.pjUnpin : t.pjPin).replace("{name}",()=>props.name);')
    .replace(/tabIndex=\{-1\}[\s\S]*?onPointerDown=/, 'aria-label={action} aria-pressed={props.pinned} title={action}\n        onPointerDown=');
  assert.ok(start>0 && body.includes("aria-pressed") && !body.includes("gt`"));
  save("ProjectPinButton.tsx",[
    'import {PinIcon, PinOffIcon} from "lucide-react";',
    'import {useLabels} from "../controlsContext";',
    'import {Button} from "./button";',
    'import {cn} from "./cn";',
    body,
  ].join("\n"));
}
