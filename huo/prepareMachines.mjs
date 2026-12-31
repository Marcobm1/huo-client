// Keep the pinned presentation and tree logic. Leave host APIs and mutations out.
import assert from "node:assert/strict";

export function prepareMachines(source,save){
  function part(file,start,end){
    const text=source.get(file);
    const i=text.indexOf(start),j=text.indexOf(end,i+1);
    assert(i>=0 && j>i,file+" changed");
    return text.slice(i,j).trimEnd();
  }
  const diagnostics=(a,b)=>part("DiagnosticsSettings.tsx","function "+a,"function "+b);
  const telemetry=(a,b)=>part("ResourceTelemetryDiagnostics.tsx","function "+a,"function "+b);
  const imports=`import type {ReactNode} from "react";
import {useLabels} from "../controlsContext";
import {SharedTooltipTrigger} from "./shared-tooltip";`;
  const chart=telemetry("ResourceHistoryChart","ProcessTreeName")
    .replace("DateTime.formatIso(bucket.startedAt)","bucket.startedAt")
    .replace("<T>CPU average</T>","{t.mcAvg}")
    .replace("<T>I/O reads</T>","{t.mcReads}")
    .replace("<T>I/O writes</T>","{t.mcWrites}")
    .replaceAll("bg-info/70","bg-[var(--info-foreground)]/70")
    .replace(/<div>\{gt.*?<\/div>\s*<div>\{gt.*?<\/div>\s*<div>\{gt.*?<\/div>\s*<div>\{gt.*?<\/div>/,
      `<div>{bucket.startedAt}</div>
                    <div>{t.mcAvg} {bucket.avgCpuPercent}%</div>
                    <div>{t.mcPeak} {bucket.maxCpuPercent}%</div>
                    <div>{t.mcReads} {bucket.ioReadBytes / 1048576} MB</div>
                    <div>{t.mcWrites} {bucket.ioWriteBytes / 1048576} MB</div>`);
  const code=[
    `import {cn} from "./cn";
import {Button} from "./button";
import {ScrollArea} from "./scroll-area";
import {ChevronDownIcon,ChevronRightIcon} from "lucide-react";
import type {ProcessRow as ServerProcessDiagnosticsEntry, Bucket as ResourceTelemetryHistoryBucket} from "../machineData";`,
    diagnostics("StatsGrid","TraceIdCell").replaceAll("sm:", "@min-[38rem]/machine:"),
    diagnostics("ProcessNameCell","ProcessDiagnosticsTable")
      .replace("formatProcessName(process)","process.name")
      .replace(/aria-label=\{isExpanded.+/,'aria-expanded={isExpanded} aria-label={(isExpanded?t.mcCollapse:t.mcExpand)+" · "+name}'),
    telemetry("IconStat","AggregateCard"),
    telemetry("DetailRow","HistoryWindowSelector"),
    part("ResourceTelemetryDiagnostics.logic.ts","export function resourceHistoryBarHeight","export function formatCpuPercent"),
    chart
  ].join("\n").replaceAll("const gt = useGT();","const t = useLabels();");
  save("MachineDiagnostics.tsx",imports+"\n"+code.replace(/^function /gm,"export function ")
    .replaceAll("text-3xs","text-[0.6875rem]").replaceAll("text-2xs","text-xs")
    .replace(/text-muted-foreground\/\d+/g,"text-muted-foreground"));

  const grid=part("ToolsSettingsPanel.tsx","const TOOLS_GRID_ACTIONS =","/**");
  const controls=part("ToolsSettingsPanel.tsx","function ServerAddressText","const NO_AGENT_SERVER_SETTINGS")
    .replace("return <ManagedControl reason={lockedReason}>{children}</ManagedControl>;","disabledReason=lockedReason;");
  const detail=part("StorageSettings.tsx",'<span className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 border-l border-border/60 pl-3">',"{entry.threadTitle")
    .replace(/<T>(Machine|Project|Folder)<\/T>/g,"{t.mc$1}");
  save("MachineControls.tsx",[
    imports,grid.replace(/^const /gm,"export const "),controls.replace(/^function /gm,"export function "),
    `export function CleanupDetails({entry,environmentLabel}:{entry:{projectPath?:string;path?:string};environmentLabel:string}){
  const t=useLabels();
  return (${detail}</span>);
}`].join("\n"));
}
