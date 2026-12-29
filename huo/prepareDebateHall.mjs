import assert from "node:assert/strict";

// Keep the upstream automation row geometry, status dot and text hierarchy.
// The pilot owns the controls and never imports the automation RPC client.
export function prepareDebateHall(source,save){
  const panel=source.get("ThreadAutomationsPanel.tsx");
  function take(from,to){
    const a=panel.indexOf(from),b=panel.indexOf(to,a);
    assert.ok(a>=0 && b>a,from);
    return panel.slice(a,b);
  }
  save("ScheduleRow.tsx",[
    'import type {ReactNode} from "react";',
    'import {CalendarClockIcon} from "lucide-react";',
    'import {cn} from "./cn";',
    'import {THREAD_DETAILS_PANEL_ROW_CONTENT_CLASS,THREAD_DETAILS_PANEL_ICON_CLASS} from "./threadDetailsPanelStyles";',
    'export function ScheduleRow({task,line,children}:{task:{id:string;title:string;enabled:boolean};line:string;children:ReactNode}){return (',
    take('<li\n            key={task.id}', '<SharedTooltipTrigger')
      .replace('STATUS_DOT_CLASS[reportedScheduledRunStatus(task)]','task.enabled ? "bg-success" : "bg-muted-foreground"'),
    '<div className="min-w-0 flex-1">',
    take('<span\n                className="block truncate text-sm font-medium text-foreground/80"', '</SharedTooltipTrigger>')
      .replace('dir={textDirection(task.title)}','dir="auto"')
      .replace('taskScheduleLine(task, timestampFormat, tasksQuery.data?.timeZone, m)','line'),
    '</div>{children}</li>);}',
  ].join("\n"));
}
