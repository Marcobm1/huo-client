import assert from "node:assert/strict";

// Adapt the original controls at the boundary, leaving workflow atoms and provider calls behind.
export function prepareTasks(source,save){
  const issues=source.get("IssuesPage.tsx"),details=source.get("ThreadDetailsTasks.tsx");
  const runtime=source.get("threadWorkflows.ts"),feed=source.get("WorkflowRunFeed.tsx");
  function take(text,from,to){
    const start=text.indexOf(from),end=text.indexOf(to,start);
    assert.ok(start>=0 && end>start,from);
    return text.slice(start,end);
  }
  save("taskMoves.ts",take(runtime,"export function queuedRunMoves","export function canForkFromRun")
    .replace('Pick<Run, "id">','{id:string}').replace("resolve: M = mSource","labels:{tkUp:string;tkDown:string}")
    .replace('resolve(msg("Move up"))',"labels.tkUp").replace('resolve(msg("Move down"))',"labels.tkDown"));
  const filter=issues.slice(issues.indexOf("function FilterMenu<Value"))
    .replace("function FilterMenu","export function FilterMenu")
    .replace("PullRequestFilterOption<Value>","{value:Value;label:string}")
    .replace('disabled={option.unavailable !== undefined}',"closeOnClick")
    .replace('<PullRequestFilterOptionIcon option={current} />','<ChevronDown/>')
    .replace('<PullRequestFilterOptionIcon option={option} />','<MenuRadioItemIndicator/>')
    .replace('variant="outline"','variant="outline" size="compact"');
  const steps=take(details,"<ul\n        data-thread-details-task-list","</ThreadDetailsSection>")
    .replace(/{!expanded[\s\S]*?\.map\(\(step\) =>/,"{steps.map((step) =>")
    .replace("{m(STATUS_LABEL[step.status])}: ","{step.label} · ")
    .replace("{formatDuration(step.durationMs, m)}","{step.durationMs/1000}s")
    .replace("text-3xs/4 text-muted-foreground/50","text-xs text-muted-foreground")
    .replace("text-muted-foreground/60","text-muted-foreground");
  assert.ok(filter.startsWith("export function") && steps.includes("steps.map") && !steps.includes("gt`"));
  const classes={
    article:take(feed,"flex w-full min-w-0 flex-col px-5 pt-5",'"'),
    title:take(feed,"min-w-0 flex-1 text-base font-semibold break-words",'"'),
    meta:take(feed,"flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground",'"'),
  };
  // Keep the run feed's original step geometry and state marks. The rehearsal
  // has no background work, so it only renders terminal steps.
  const mark=take(feed,"type StepTone =", "const VERB_TONE")+
    take(feed,"function StepMark(", "function TimelineRow(").split("/** One line")[0];
  save("StepMark.tsx",'import {cn} from "./cn";\n'+mark.replace("function StepMark", "export function StepMark"));
  save("TaskControls.tsx",[
    'import {ChevronDown,CheckIcon,CircleDotIcon,CircleIcon} from "lucide-react";',
    'import {Button} from "./button";',
    'import {cn} from "./cn";',
    'import {Menu,MenuTrigger,MenuPopup,MenuRadioGroup,MenuRadioItem,MenuRadioItemIndicator} from "./menu";',
    'export const taskClasses='+JSON.stringify(classes,null,2)+';',
    filter,
    'type Step={id:number;text:string;label:string;status:"running"|"completed"|"pending";durationMs?:number};',
    'export function RunSteps({steps}:{steps:Step[]}){return (',steps,');}',
  ].join("\n"));
}
