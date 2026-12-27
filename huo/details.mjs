import assert from "node:assert/strict";

// Retain the single-window card measurements and rendering. The pilot has no
// preview player, upstream router, desktop store or remote action handlers.
export function prepareDetails(source,save) {
  function section(text,start,end) {
    const from = text.indexOf(start), to = text.indexOf(end,from);
    assert(from >= 0 && to > from, "Review details boundary: "+start);
    return text.slice(from,to);
  }
  const sizing = source.get("usePreviewPanelInlineSize.ts");
  save("rightPanelLayout.ts",[
    source.get("rightPanelLayout.ts"),
    section(sizing,"const PREVIEW_PANEL_MIN_WIDTH","export function usePreviewPanelInlineSize"),
    sizing.slice(sizing.indexOf("function getPreviewPanelMaxWidth(")),
    'export function panelWidth(viewport:number, container:number) {',
    '  return Math.min(PREVIEW_PANEL_DEFAULT_WIDTH,getPreviewPanelMaxWidth(viewport,container));',
    '}',
  ].join("\n"));
  save("threadDetailsCardLayout.ts",source.get("threadDetailsCardLayout.ts")
    .replace('import type { PreviewMiniPlayerFrame } from "../preview/previewMiniPlayerLayout";',
      'type PreviewMiniPlayerFrame = {x:number; y:number; width:number};'));
  save("threadDetailsPanelStyles.ts",source.get("threadDetailsPanelStyles.ts"));
  save("ThreadDetailsSection.tsx",source.get("ThreadDetailsSection.tsx").replace('"../../lib/utils"','"./cn"'));
  save("ThreadDetailsControl.tsx",source.get("ThreadDetailsControl.tsx")
    .replace('"~/lib/utils"','"./cn"').replace('"../ui/button"','"./button"')
    .replace('import { T, Var } from "gt-react";','import { useLabels } from "../controlsContext";')
    .replace("  const Icon = expanded", "  const labels = useLabels();\n  const Icon = expanded")
    .replace(/\{expanded \? \(\s*<T>Show less<\/T>[\s\S]*?\)\}/,
      '{expanded ? labels.showLess : labels.showMore.replace("{n}",String(remaining))}'));

  const card = source.get("ThreadDetailsCard.tsx");
  save("ThreadDetailsCard.tsx",[
    'import { type ReactNode, useLayoutEffect, useState } from "react";',
    'import { ScrollArea } from "./scroll-area";',
    'import { observeResize } from "./observeResize";',
    'import { resolveThreadDetailsCardDensity } from "./threadDetailsCardLayout";',
    section(card,"// Environment and workspace","export function ThreadDetailsCard"),
    'export function ThreadDetailsCard({measurementKey, height, children}: {',
    '  measurementKey:string; height:number; children:(density:"full"|"compact"|"essential")=>ReactNode;',
    '}) {',
    section(card,"  const [measurements, setMeasurements]", "  const height = placement"),
    '  const density = resolveThreadDetailsCardDensity(height, contentHeights);',
    section(card,"  const [contentElement, setContentElement]", "  const { environmentId, threadId }"),
    section(card,"  // Re-measures when", "      // Only the laid-out DOM"),
    section(card,"    };\n    measure();", "    cardWidth,"),
    '  ]);',
    '  return <div data-thread-details-card="" data-density={density} style={{maxHeight:height}}',
    '    className='+section(card,'"dropdown-glass isolate',',\n        mode ===')+'>',
    section(card,"      <ScrollArea scrollFade", "    </div>\n  );"),
    '  </div>;',
    '}',
  ].join("\n"));
  save("RightPanelSheet.tsx",source.get("RightPanelSheet.tsx")
    .replace('import { T } from "gt-react";','import { useLabels } from "../controlsContext";')
    .replace('"./ui/sheet"','"./sheet"')
    .replace('  return (','  const labels = useLabels();\n  return (')
    .replace('<T>Workspace panel</T>', '{labels.workspacePanel}')
    .replace('        keepMounted','        data-inspector-sheet=""'));
  const header = section(source.get("SideThreadPane.tsx"),"export function SubagentPaneHeader","/**\n * Leaves focus")
    .replace('  const gt = useGT();','  const labels = useLabels();')
    .replaceAll('gt`Back to subagents`','labels.backAgents').replaceAll('gt`Close`','labels.close')
    .replace('dir={textDirection(props.title)}','dir="auto"')
    .replace('  readonly onOpenInMainView?: (() => void) | undefined;','')
    .replace(/      \{props\.onOpenInMainView \? \([\s\S]*?\) : null\}/,'');
  save("SideThreadPane.tsx",[
    'import { type ReactNode } from "react";',
    'import { ArrowLeftIcon, XIcon } from "lucide-react";',
    'import { SharedTooltipTrigger } from "./shared-tooltip";',
    'import { Button } from "./button";',
    'import { useLabels } from "../controlsContext";',
    header,
  ].join("\n"));
}
