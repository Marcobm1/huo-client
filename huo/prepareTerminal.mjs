import assert from "node:assert/strict";

// Extract pure layout, group and focus behavior. Huo owns authentication,
// lifecycle and text. Never include a shell, PTY bridge or persisted store.
export function prepareTerminal(source,save){
  const from=file=>(first,last)=>{
    const text=source.get(file),start=text.indexOf(first),end=text.indexOf(last,start+first.length);
    assert.ok(start>=0 && end>start,file+" "+first);
    return text.slice(start,end).trimEnd();
  };
  const drawer=from("ThreadTerminalDrawer.tsx"),state=from("terminalUiStateStore.ts");
  const cycle=from("cycleThreadTerminal.ts");
  save("terminalLayout.ts",[
    `export type ThreadTerminalGroup={id:string;terminalIds:string[];splitDirection?:"vertical"|"horizontal"};
export type ThreadTerminalUiState={
  terminalOpen:boolean;terminalHeight:number;terminalIds:string[];activeTerminalId:string;
  terminalGroups:ThreadTerminalGroup[];activeTerminalGroupId:string;
};
export const DEFAULT_THREAD_TERMINAL_HEIGHT=280, MAX_TERMINALS_PER_GROUP=4;`,
    drawer("const MIN_DRAWER_HEIGHT","function writeSystemMessage"),
    state("function normalizeTerminalIds","function isDefaultThreadTerminalUiState"),
    state("function isValidTerminalId","function terminalThreadKey"),
    state("function copyTerminalGroups","function setThreadTerminalOpen"),
    state("function setThreadTerminalHeight","export function selectThreadTerminalUiState"),
    from("terminalFocus.ts")("export type TerminalFocusOwner","export function subscribeToTerminalFocusChanges"),
    'export function cycleTerminal(drawerState:ThreadTerminalUiState,direction:"previous"|"next"){',
    cycle("const terminalOrder","const terminalIds ="),
    "const terminalIds="+cycle("drawerState.terminalGroups\n"," : panelState.surfaces").trim()+";",
    "const activeTerminalId=drawerState.activeTerminalId;",
    cycle("const index = activeTerminalId","if (terminalId === undefined")
      .replace('(owner === "drawer" ? !drawerState.terminalOpen : !panelState.isOpen)','!drawerState.terminalOpen')
      .replace('return false;','return undefined;'),
    "return terminalId;}",
    `export {createDefaultThreadTerminalUiState,reconcileThreadTerminalSessionIds,setThreadTerminalHeight,
  setThreadActiveTerminal,splitThreadTerminal,newThreadTerminal,closeThreadTerminal,clampDrawerHeight,
  readDrawerLayout,resolveTerminalDrawerMaxHeight,chatColumnOf,DRAG_HEIGHT_PROPERTY};`
  ].join("\n"));
  const sidebar=drawer("function TerminalSidebarGroup","export default function ThreadTerminalDrawer")
    .replace("const gt = useGT();","const t=useLabels();")
    .replace(/const groupLabel =[\s\S]*?const GroupIcon/, 'const groupLabel=!isSplitGroup?t.termSingle:terminalGroup.splitDirection==="vertical"?t.termStack:t.termSide;\n  const GroupIcon')
    .replace(/const terminalLabel = terminalLabelById[\s\S]*?return \(/,
      'const terminalLabel = terminalLabelById.get(terminalId) ?? t.termTitle;\n          const closeTerminalLabel=t.termClose+" · "+terminalLabel;\n          return (');
  const grid=drawer("function TerminalSplitPanes","function TerminalSidebarGroup")
    .replace(/  terminalLabelById,[\s\S]*?const gt = useGT\(\);/,`  onActiveTerminalChange,render
}: {terminalIds:readonly string[]; splitDirection:"horizontal"|"vertical";activeTerminalId:string;
    onActiveTerminalChange:(id:string)=>void;render:(id:string)=>ReactNode}) {`)
    .replace("const terminalLaunchLocation = resolveLaunchLocation(terminalId);","")
    .replace(/<TerminalViewport[\s\S]*?\/>/,"{render(terminalId)}");
  save("TerminalControls.tsx",[
    'import type {ReactNode} from "react";',
    'import {Square,SquareSplitHorizontal,SquareSplitVertical,SquareTerminal as TerminalSquare} from "lucide-react";',
    'import type {ThreadTerminalGroup} from "./terminalLayout";',
    'import {PanelTabCloseButton} from "./panel-tab-close-button";',
    'import {cn} from "./cn";',
    'import {useLabels} from "../controlsContext";',
    // A hover popover would consume Escape ahead of the confirmation sheet.
    drawer("function FloatingTerminalToolbar","    <Popover>"),
    drawer("          <button\n            type=", "          />\n        }\n      >").trimStart(),
    'title={label} disabled={disabled}>{children}</button>);}',
    grid,sidebar,
    'const isPanel=false;',
    drawer("const drawerClassName = cn(","if (normalizedTerminalIds.length === 0)"),
    'export {drawerClassName,FloatingTerminalToolbar,TerminalActionButton,TerminalSplitPanes,TerminalSidebarGroup};'
  ].join("\n"));
}
