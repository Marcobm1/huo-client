// Extract the presentation and sizing logic from the verified web sources.
// Keep the original React stores, pointer capture and mobile lifecycle. The
// host-specific router, settings, translation and RPC imports stay outside.
import assert from "node:assert/strict";

function section(text, from, until) {
  const start = text.indexOf(from), end = text.indexOf(until,start+from.length);
  assert(start >= 0 && end > start, "Review the upstream frame near " + from);
  return text.slice(start,end);
}

export function prepareFrame(source, save) {
  const read = name => {
    const file = source.get(name);
    assert(file, "Missing frame input: " + name);
    return file;
  };
  for (const name of ["sidebarState.ts","workspaceTitlebar.ts","WorkspaceBreadcrumb.tsx",
    "pressPointer.ts","useResizeDrag.ts","ownerWindow.ts","useMediaQuery.ts"]) {
    save(name,read(name).replace('"../lib/utils"','"./cn"')
      .replace('"~/lib/pressPointer"','"./pressPointer"').replace('"../lib/ownerWindow"','"./ownerWindow"')
      .replaceAll("catch {}", "catch { /* The browser may already have released this pointer. */ }"));
  }
  // Use only the fallback monograms. Never request favicons or open an icon service.
  const letters = read("projectMonogram.ts");
  save("projectLetters.ts", section(letters, "const SINGLE_GLYPH_SCRIPT", "const CONJUNCT_CLUSTER")
    + letters.slice(letters.indexOf("function splitGlyphs")));
  const colors = read("projectIconColors.ts");
  save("projectIconColors.ts", [
    "export type ProjectIconColor = string;",
    "export const PROJECT_ICON_COLORS = " + section(colors, "> = [", "const PROJECT_ICON_TINT_CLASSES")
      .slice(4).replace(/^    (label|swatchClassName|tintClassName):.*\n/gm,""),
  ].join("\n"));
  save("projectIdentity.ts", read("projectIdentity.ts")
    .replace('"@t3tools/contracts/project"', '"./projectIconColors"')
    .replace('"@t3tools/shared/projectMonogram"', '"./projectLetters"'));
  save("ProjectMonogram.tsx", read("ProjectMonogram.tsx")
    .replace('"@t3tools/contracts/project"', '"./projectIconColors"')
    .replace('"../projectIconColors"', '"./projectIconColors"')
    .replace('"~/lib/utils"', '"./cn"'));

  const overlay = read("windowControlsOverlay.ts");
  save("windowControlsOverlay.ts", [
    'import { useSyncExternalStore } from "react";',
    section(overlay,"const WCO_CLASS_NAME","const ELECTRON_CLASS_NAME"),
    section(overlay,"interface WindowControlsOverlayLike","function getElectronPlatformClassNames")
      .replace("function getWindowControlsOverlay(", "export function getWindowControlsOverlay(")
      .replace(/  if \(isElectron .*?MACOS_TITLEBAR_HEIGHT;\n/, ""),
  ].join("\n"));

  const side = read("sidebar.tsx");
  const controls = section(side, "const SIDEBAR_WIDTH =", "function SidebarInput(")
    .replace("getLocalStorageItem(storageKey, Schema.Boolean)", "readOpen(storageKey)")
    .replace("writeLocalStorageValue(storageKey, open, defaultOpen, Schema.Boolean)", "writeLayout(storageKey, open === defaultOpen ? null : open)")
    .replace("setLocalStorageItem(options.storageKey, width, Schema.Finite)", "writeLayout(options.storageKey, width)")
    .replace(", m: M", "").replace(", storageKey, m)", ", storageKey)")
    .replace("const m = useStableCallback(useMessages());", "")
    .replace("if (!isMobileViewport()) announceSidebarVisibility(open, m);", "")
    .replaceAll("const gt = useGT();", "const labels = useLabels();")
    .replace(/const panelAnimationDurationMs = useClientSettings\([\s\S]*?\n  \);/, "const panelAnimationDurationMs = useMotionDuration();")
    .replace('gt`Sidebar`', "labels.conversations")
    .replace('<T>Displays the mobile sidebar.</T>', "{labels.sidebarDesc}")
    .replace('<T>Toggle Sidebar</T>', "{label}")
    .replace("const isOpen = useSidebarVisibility();", "const isOpen = useSidebarVisibility();\n  const label = useLabels().conversations;")
    .replace('gt`Show sidebar`', "labels.open")
    .replace('gt`Resize Sidebar`', "labels.resize")
    .replaceAll('gt`Toggle Sidebar`', "labels.conversations")
    .replace('gt`Drag to resize sidebar`', "labels.resizeHint")
    .replace('return <SharedTooltipTrigger render={rail} label={railTitle} side="right" />;', "return rail;");
  assert(!/gt`|<T>|Schema\.|useClientSettings/.test(controls));
  save("sidebar.tsx", [
    'import * as React from "react";',
    'import { PanelLeftCloseIcon, PanelLeftIcon } from "lucide-react";',
    'import { Button } from "./button";',
    'import { cn } from "./cn";',
    'import { useResizeDrag } from "./useResizeDrag";',
    'import { useMediaQuery } from "./useMediaQuery";',
    'import { closeOpenPopups } from "./open-popups";',
    'import { Sheet, SheetDescription, SheetHeader, SheetPopup, SheetTitle } from "./sheet";',
    'import { resolveSidebarState, type ResponsiveSidebarState } from "./sidebarState";',
    'import { useLabels } from "../controlsContext";',
    'import { readOpen, writeLayout, useMotionDuration } from "../frameSettings";',
    controls, section(side, "function SidebarInset(", "function SidebarHeader("),
    'export { Sidebar, SidebarInset, SidebarProvider, SidebarRail, SidebarTrigger, useSidebar, useSidebarMobile, useSidebarVisibility, useMobileSidebarSheetMounted };',
  ].join("\n"));

  const layout = read("AppSidebarLayout.tsx");
  // Include just the browser layout of the application shell. Its children
  // are the Huo history and page, provided by the read-only adapter.
  const sidebar = section(layout, "            <Sidebar\n", "          </>")
    .replace("{...sidebarArea}", "{...workspaceAreaProps('sidebar',0)}")
    .replace("{threadSidebar}", "{sidebar}")
    .replace("<SidebarRail onDoubleClick={resetSidebarWidth} />", "<ResizeRail value={clampThreadSidebarWidth(sidebarWidth, sidebarMinimumWidth, sidebarMaximumWidth)} min={sidebarMinimumWidth} max={sidebarMaximumWidth} onResize={setSidebarWidth} reset={resetSidebarWidth} />");
  save("AppSidebarLayout.tsx", [
    'import {useState, useSyncExternalStore, type CSSProperties, type ReactNode} from "react";',
    section(layout,"import {\n  clampThreadSidebarWidth,", "import {\n  Sidebar,"),
    'import {workspaceAreaProps} from "./workspaceFocus";',
    'import {SidebarProvider, Sidebar} from "./sidebar";',
    'import {useLabels} from "../controlsContext";',
    'import {ResizeRail, SidebarControl, useWindowGeometry} from "../Frame";',
    'import {readWidth, writeLayout, useMotionDuration, useInterfaceSize} from "../frameSettings";',
    section(layout, "function subscribeToViewportWidth", "// Cache the synchronous"),
    section(layout, "function readInitialThreadSidebarWidth", "function readUsagePageOpen")
      .replace("getLocalStorageItem(THREAD_SIDEBAR_WIDTH_STORAGE_KEY, Schema.Finite)", "readWidth(THREAD_SIDEBAR_WIDTH_STORAGE_KEY)"),
    'export function AppSidebarLayout({children,sidebar}:{children:ReactNode;sidebar:ReactNode}) {',
    '  const threadsLabel = useLabels().conversations;',
    '  const panelAnimationDurationMs = useMotionDuration();',
    '  const {style:windowControlsInsetStyle,left} = useWindowGeometry();',
    section(layout, "  const [sidebarWidth, setSidebarWidth]", "  const isWindowFullscreen")
      .replace("const [brandWidth, setBrandWidth] = useState(0);", "")
      .replace("resolveThreadSidebarMinimumWidth(brandWidth, interfaceFontSize)", "left + resolveThreadSidebarMinimumWidth(0, interfaceFontSize)")
      .replace("useClientSettings((settings) => settings.fontSizeInterface)", "useInterfaceSize()")
      .replace("removeLocalStorageItem(THREAD_SIDEBAR_WIDTH_STORAGE_KEY)", "writeLayout(THREAD_SIDEBAR_WIDTH_STORAGE_KEY, null)"),
    section(layout,"  const sidebarProviderStyle =", "  const threadsLabel ="),
    '  return (',
    section(layout,"      <SidebarProvider\n", "        {showSidebar ?")
      .replace("routePanelAnimationsActive", "panelAnimationDurationMs > 0")
      .replace('data-window-fullscreen={isWindowFullscreen ? "" : undefined}', '')
      .replace('storageKey="chat_thread_sidebar_open"', 'storageKey="huo-client:sidebar-open:v1"'),
    sidebar,
    '        {children}\n        <SidebarControl/>\n      </SidebarProvider>\n  );\n}',
  ].join("\n"));

  // Without a preview player the upstream function ends at the first chat
  // rectangle. Preserve the exact lane placement and details clearance.
  const canvas = read("chatCanvasLayout.ts");
  const chat = read("ChatView.tsx");
  const brand = read("SidebarChrome.tsx");
  save("chatCanvasLayout.ts", [
    section(canvas,"export const DETAILS_CARD_CLEARANCE", "export function resolveChatCanvasLayout("),
    "export function chatLane(container:{width:number}, padding:number, maxChatWidth:number, detailsCard: {left:number} | null) {",
    section(canvas,"  const centeredWidth =", "  let frame:").replace("let chat =", "return"),
    "}",
    'export const headerClass = ' + section(chat, '"relative bg-background [[data-panel-animations=true]', ",\n") + ';',
    'export const titlebarClass = ' + section(chat, '"drag-region flex h-[var(--workspace-topbar-height)]', ",\n") + ';',
    'export const brandClass = ' + section(brand, '"relative flex h-[var(--workspace-topbar-height)]', ",\n") + ';',
  ].join("\n"));
}
