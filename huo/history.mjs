// Keep layout and input behaviour from the verified web sources, without RPC or routing.
import assert from "node:assert/strict";

export function prepareHistory(source,save) {
  save("safePolygon.ts",source.get("safePolygon.ts"));
  save("ThreadHoverCard.tsx",source.get("ThreadHoverCard.tsx")
    .replaceAll('"./ui/','"./')
    .replace('"~/lib/utils"','"./cn"')
    .replace('import { textDirection } from "~/textDirection";','')
    .replace("textDirection(title)",'"auto"'));

  const row = source.get("SidebarThreadRow.tsx");
  const height = row.match(/export function sidebarCardHeightRem\([\s\S]*?\n\}\): number \{[\s\S]*?\n\}/);
  assert(height);
  const layout = source.get("sidebarRowLayout.ts");
  function classes(prefix,file="SidebarThreadRow.tsx") {
    const value = source.get(file).split('"').find(token => token.startsWith(prefix));
    assert(value, prefix);
    return value;
  }
  save("historyRow.ts",[
    'type SidebarRowToken = {id:string; form?:string};',
    layout.slice(layout.indexOf("const SHARED_TEXT_CLASS_NAME")),
    height[0].replace('Exclude<SidebarRowLine, "hidden">','"top"|"middle"|"bottom"'),
    "export const styles = "+JSON.stringify({
      button:classes("group/sidebar-row relative w-full"),
      current:classes("bg-sidebar-row-active text-sidebar-foreground light:ring-1"),
      idle:classes("bg-transparent text-sidebar-foreground hover:bg-sidebar-row-hover"),
      body:classes("relative z-10 px-(--sidebar-row-content-inset)"),
      title:classes("mt-1 flex min-w-0 gap-1.5 overflow-x-clip"),
      foot:classes("mt-0.5 flex min-h-4 min-w-0 items-center"),
      compact:classes("flex h-9 items-center gap-2.5 px-2.5"),
      section:classes("flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md px-2","SidebarThreadHeader.tsx"),
      group:classes("flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-md","SidebarThreadGroup.tsx"),
    },null,2)+";",
  ].join("\n"));

  // No subscription to hold after exit. Cancel an obsolete HTTP read immediately.
  const hook = source.get("useThreadIntentPrefetch.ts");
  const delay = hook.match(/const INTENT_DELAY_MS = \d+;/);
  assert(delay);
  const intent = hook.slice(hook.indexOf("export function useThreadIntentPrefetch"))
    .replace("threadRef: ScopedThreadRef", "mount: () => () => void")
    .replace(/release.current = appAtomRegistry.mount\([\s\S]*?\n    \);/,"release.current = mount();")
    .replace(/    onPointerLeave: [\s\S]*?    onPointerDown: start,/,
      "    onPointerLeave: stop,\n    onPointerDown: stop,\n    stop,")
    .replace(/  \/\/ oxlint-[^\n]+\n/,"");
  assert(!/Registry|RELEASE_DELAY|ScopedThread/.test(intent));
  save("useThreadIntentPrefetch.ts",['import { useEffect, useRef } from "react";',delay[0],intent].join("\n"));
}
