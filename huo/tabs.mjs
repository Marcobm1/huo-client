import assert from "node:assert/strict";

// Keep the original overflow calculations, wheel handling and tab chrome.
// The pilot has no sortable selection, desktop surfaces or launcher.
export function prepareTabs(source, save) {
  const tabs = source.get("RightPanelTabs.tsx");
  function section(start,end) {
    const from = tabs.indexOf(start), until = tabs.indexOf(end,from);
    assert(from >= 0 && until > from,"Review panel tab source near " + start);
    return tabs.slice(from,until);
  }
  function style(prefix) {
    const matches = tabs.split('"').filter(token=>token.startsWith(prefix));
    assert.equal(matches.length,1,"Review panel tab style " + prefix);
    return matches[0];
  }
  save("observeResize.ts",source.get("observeResize.ts"));
  // The tab itself handles Delete. Keep one keyboard stop and expose the
  // close affordance without requiring hover on touch displays.
  const close = source.get("panel-tab-close-button.tsx")
    .replace('"~/components/ui/shared-tooltip"', '"./shared-tooltip"')
    .replace('type="button"', 'type="button" tabIndex={-1}')
    .replace("group/close relative", "group/close pointer-coarse:size-11 max-sm:size-11 relative")
    .replace("group-hover/tab:hidden","pointer-coarse:hidden max-sm:hidden group-hover/tab:hidden")
    .replace("group-hover/tab:block","pointer-coarse:block max-sm:block group-hover/tab:block");
  assert(close.includes("pointer-coarse:block") && close.includes("tabIndex={-1}"));
  save("panel-tab-close-button.tsx",close);

  const attach = section("  const attachTabStrip =", "  return (\n    <PreviewPanelShell")
    .trimEnd()
    .replace("= (strip:", "= useCallback((strip:")
    .replace(/\n  };$/, "\n  }, []);");
  assert(attach.endsWith("}, []);") && attach.includes("useCallback((strip:"));
  save("RightPanelTabs.tsx",[
    'import {useCallback, useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent} from "react";',
    'import {observeResize} from "./observeResize";',
    section("const TAB_SCROLL_EDGE_TOLERANCE", "const TAB_DRAG_MODIFIERS"),
    section("function tabScrollViewport(", "function previewTabIdOf("),
    "export " + section("function preventTabMiddleButtonDefault(", "// Stable handlers"),
    "export const tabStyles = " + JSON.stringify({
      bar:style("flex h-[var(--workspace-topbar-height)] min-h-[var(--workspace-topbar-height)]"),
      strip:style("flex h-full min-w-0 flex-1 items-center gap-1"),
      list:style("flex h-full w-max min-w-full items-center gap-1").split(" in-data-")[0],
      tab:style("cursor-pointer group/tab relative isolate"),
      selected:style("bg-accent text-foreground"),
      contrast:style("forced-colors:outline-2 forced-colors:outline-solid"),
      idle:style("text-muted-foreground hover:bg-accent/60"),
      trigger:style("cursor-pointer flex min-w-0 items-center before:absolute"),
      arrows:style("flex shrink-0 items-center gap-0.5 [-webkit-app-region"),
    },null,2)+";",
    "export function usePanelTabStrip(activeSurfaceId:string) {",
    section("  const tabListRef = useRef<HTMLDivElement>(null);","  const addSurfaceTriggerRef"),
    section("  const [tabScrollState,", "  const anchorIndex ="),
    section("  const updateTabScrollState =", "  const addSurfaceActions ="),
    section("  // A newly active tab,", "  const attachTabStrip =")
      .replaceAll("props.activeSurfaceId","activeSurfaceId")
      .replace("useEffect(", "useLayoutEffect("),
    attach,
    "  return {attachTabStrip,tabScrollState,scrollTabs};",
    "}",
  ].join("\n"));
}
