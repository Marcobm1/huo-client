import assert from "node:assert/strict";

// Keep the original row primitives intact. Only the data source, event grouping
// and playback are local. Never load the provider store or an orchestration API.
export function prepareWorkLog(source,save) {
  function extract(file,pattern) {
    const match=source.get(file)?.match(pattern);
    assert(match,"Review work log boundary in "+file+": "+pattern);
    return match[1];
  }
  save("WorkLog.tsx",source.get("WorkLog.tsx").replace('"../../lib/utils"','"./cn"'));
  const groups="TimelineWorkGroupRows.tsx";
  const output="CommandOutputPanel.tsx";
  const layout={
    rowHeight:Number(extract(groups,/const groupedWorkEntryHeight = (\d+);/)),
    drawDistance:Number(extract(groups,/drawDistance=\{(\d+)\}/)),
    maxHeight:extract(groups,/maxHeight: .calc\((min\([^)]+\)) \+/),
    scroll:extract(groups,/"(scrollbar-gutter-stable scroll-py-6 [^"]+)"/),
    icon:extract(groups,/className="(size-4 shrink-0 stroke-2 text-icon-muted)"/),
    detail:extract("TimelineWorkEntryRow.tsx",/const toolCallExpandedBodyClassName =\s+"([^"]+)";/),
    output:extract(output,/"(overflow-auto text-muted-foreground)"/)+" "+extract(output,/: "(max-h-80)"/),
  };
  save("workLogLayout.ts",[
    'import {useLayoutEffect,useRef,type UIEventHandler} from "react";',
    "export const workLayout="+JSON.stringify(layout,null,2)+" as const;",
    extract("presentation.ts",/(export function normalizeCompactToolLabel\([^]*?\n\})/),
    extract(output,/(const FOLLOW_SLACK_PX = \d+;)/),
    "export function useCommandFollow() {",
    "  const scrollRef=useRef<HTMLPreElement>(null);",
    "  const followRef=useRef(true);",
    extract(output,/(  useLayoutEffect\(\(\) => \{\n    const element = scrollRef\.current;[^]*?\n  \}\);)/),
    "  const onScroll:UIEventHandler<HTMLPreElement>="+extract(output,/onScroll=\{(\(event\) => \{[^]*?\n        \})\}/)+";",
    "  return {ref:scrollRef,onScroll};",
    "}",
  ].join("\n"));
}
