import assert from "node:assert/strict";

// Keep the fork's pane, resize behaviour, search field and breadcrumb logic.
// Only project-relative entries cross the adapter. Host folders, Pierre's
// filesystem model, environment queries and global preferences stay outside.
export function prepareFiles(source,save) {
  function section(file,start,end) {
    const input=source.get(file), from=input.indexOf(start), to=input.indexOf(end,from+start.length);
    assert(from!==-1 && to>from,"Review the file browser boundary in "+file);
    return input.slice(from,to);
  }
  save("useStableCallback.ts",source.get("useStableCallback.ts"));
  save("RightPanelResizeHandle.tsx",source.get("RightPanelResizeHandle.tsx")
    .replace("~/hooks/useResizableWidth","./useResizableWidth").replace("~/lib/utils","./cn"));
  save("useResizableWidth.ts",[
    'import {type PointerEvent as ReactPointerEvent, useLayoutEffect, useState} from "react";',
    'import {readWidth,writeLayout} from "../frameSettings";',
    'import {useResizeDrag} from "./useResizeDrag";',
    'import {useStableCallback} from "./useStableCallback";',
    source.get("useResizableWidth.ts").split("/** The host")[1].replace(/^/,"/** The host")
      .replace(/  \/\/ Panels that share[^]*?const clampedWidth =/,
        "  const [storedWidth, remember] = useState(()=>readWidth(storageKey));\n  const clampedWidth =")
      .replace(/  const commitWidth =[^]*?  const drag =/,
        "  const commitWidth = (key:string,value:number) => {remember(value);writeLayout(key,value);};\n  const drag =")
  ].join("\n"));
  save("FileExplorerPane.tsx",source.get("FileExplorerPane.tsx")
    .replace('import { useGT } from "gt-react";','import {useLabels} from "../controlsContext";')
    .replace("const gt = useGT();","const t = useLabels();")
    .replace("gt`File explorer`","t.fileExplorer").replace("gt`Resize file explorer`","t.fileResize")
    .replace("t3code.fileExplorerWidth","huo-client:files-width:v1")
    .replace("~/components/preview/","./").replace("~/hooks/","./").replaceAll("~/lib/","./")
    .replace('"./utils"','"./cn"'));
  const browser="FileBrowserPanel.tsx";
  const bar=source.get(browser).match(/className="(flex h-10 min-h-10 shrink-0 items-center [^"]+)"\s+data-surface-subheader/);
  assert(bar);
  save("FileBrowserPanel.tsx",[
    'import type {Ref} from "react";',
    'import {Input} from "./input";',
    'import {useLabels} from "../controlsContext";',
    'export type ProjectEntry={path:string;kind:"directory"|"file";ignored?:boolean};',
    'export const fileHeader='+JSON.stringify(bar[1])+';',
    section(browser,"function treePath(","function RefreshFilesButton"),
    "export "+section(browser,"function FileSearchField(","function buildTreeEntries(")
      .replace("const gt = useGT();","const t = useLabels();")
      .replace('InputGroup variant="ghost"','div').replace("</InputGroup>","</div>")
      .replace("<InputGroupInput",'<Input unstyled className="w-full h-full text-sm outline-none"')
      .replace('gt`Search files`',"t.fileSearch"),
    "export "+section(browser,"function buildTreeEntries(","// A symlink"),
  ].join("\n"));
  save("filePath.ts",[
    section("filePath.ts","export interface FileBreadcrumb {","export interface FileBreadcrumbChild"),
    section("filePath.ts","export function fileBreadcrumbs(","/** Use the crumb")
      .replace(/  const hostPath[^]*?  return \[/,'  const parts=relativePath.split("/").filter(Boolean);\n  return [')
      .replace('...(hostPath ? [] : [','').replace(' }]),',' },')
      .replace(/      const entryPath[^]*?      return \{/,'      const path=parts.slice(0,index+1).join("/");\n      return {')
      .replace(/        \/\/ A bare drive[^]*?        kind:/,'        path,\n        kind:')
  ].join("\n"));
  save("FileBreadcrumbs.tsx",[
    'import {cn} from "./cn";',
    'import {SharedTooltipTrigger} from "./shared-tooltip";',
    'import {TooltipPath} from "./tooltip";',
    "export "+section("FileBreadcrumbs.tsx","function BreadcrumbLabel(","function BreadcrumbMenuContent"),
  ].join("\n"));
}
