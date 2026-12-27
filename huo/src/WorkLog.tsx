import {memo, useEffect, useId, useMemo, useState} from "react";
import {LegendList} from "@legendapp/list/react";
import {BookOpen, ChevronDown, ChevronRight, FileText, Hammer, RotateCcw, Square, Terminal} from "lucide-react";
import {useLabels} from "./controlsContext";
import {WorkLogBlock, WorkLogButton, WorkLogDetails, WorkLogList} from "./source/WorkLog";
import {normalizeCompactToolLabel, useCommandFollow, workLayout} from "./source/workLogLayout";
import {visibleOutput, visibleReads, workPlan, type WorkEvent, type WorkGroup} from "./workEvents";

type OpenFile = (path:string)=>void;

function Reads({paths,count,onFile}:{paths:string[];count:number;onFile:OpenFile}) {
  const t=useLabels();
  const items=useMemo(()=>paths.slice(0,count).map((path,index)=>({path,id:String(index)})),[paths,count]);
  return <WorkLogList>
    <LegendList data={items} keyExtractor={item=>item.id} recycleItems
      estimatedItemSize={workLayout.rowHeight} drawDistance={workLayout.drawDistance}
      maintainVisibleContentPosition
      renderItem={({item})=><WorkLogButton data-work-file={item.path}
        aria-label={t.workRead+" "+item.path} title={item.path}
        icon={<FileText className={workLayout.icon}/>} label={<bdi>{item.path}</bdi>}
        onClick={()=>onFile(item.path)}/>}
      role="region" tabIndex={0} aria-label={t.workReads.replace("{n}",String(count))}
      className={workLayout.scroll} data-tool-group-scroll=""
      style={{height:"calc("+count+" * var(--work-row-height))",maxHeight:workLayout.maxHeight}}
      onKeyDown={e=>{
        if (e.key!=="Home" && e.key!=="End") return;
        e.preventDefault();
        e.currentTarget.focus({preventScroll:true});
        e.currentTarget.scrollTop=e.key==="Home" ? 0 : e.currentTarget.scrollHeight;
      }}/>
  </WorkLogList>;
}

function Output({output,step,steps,exitCode}:{output:string;step:number;steps:number;exitCode:number|null}) {
  const t=useLabels();
  const follow=useCommandFollow();
  const complete=step===steps;
  return <WorkLogDetails kind="panel">
    <pre {...follow} role="region" tabIndex={0} aria-label={t.workOutput} data-work-output=""
      data-complete={complete} className={workLayout.output}>
      {visibleOutput(output,step,steps) || (complete ? t.workEmpty : "")}
    </pre>
    {complete && exitCode!==null && <div data-work-exit={exitCode}>{t.workExit.replace("{n}",String(exitCode))}</div>}
  </WorkLogDetails>;
}

// Keep disclosure state across playback. A group's body only exists when open.
// Keys use event positions, since the same file may appear more than once.
const Entry=memo(function Entry({group,step,onFile}:{group:WorkGroup;step:number;onFile:OpenFile}) {
  const t=useLabels();
  const [expanded,toggle]=useState(false);
  const id=useId();
  if (step===0) return null;
  const {event,steps}=group;
  const count=event.kind==="read" ? visibleReads(event.paths.length,step) : 0;
  const label=event.kind==="read" ? count===1 ? event.paths[0] : t.workReads.replace("{n}",String(count))
    : event.kind==="tool" ? normalizeCompactToolLabel(event.label) || event.label
    : (step<steps ? t.workRunning : t.workRan).replace("{command}",()=>event.command);
  const failed=event.kind==="command" && step===steps && (event.failed===true || (event.exitCode!==null && event.exitCode!==0));
  const Icon=event.kind==="read" ? BookOpen : event.kind==="tool" ? Hammer : Terminal;
  const Arrow=expanded ? ChevronDown : ChevronRight;
  return <WorkLogBlock>
    <WorkLogButton data-work-toggle={event.kind} data-failed={failed} title={label}
      aria-expanded={expanded} aria-controls={expanded ? id : undefined}
      aria-label={failed ? t.failed+" · "+label : label} onClick={()=>toggle(!expanded)}
      icon={<Icon className={workLayout.icon}/>} label={<bdi>{label}</bdi>} trailing={<Arrow size={14}/>}/>
    {expanded && <div id={id}>
      {event.kind==="read" ? <Reads paths={event.paths} count={count} onFile={onFile}/> :
        event.kind==="command" ? <Output output={event.output} step={step} steps={steps} exitCode={event.exitCode}/> :
        <WorkLogDetails><pre data-work-detail="" tabIndex={0} className={workLayout.detail}>{event.detail}</pre></WorkLogDetails>}
    </div>}
  </WorkLogBlock>;
});

export function WorkLog({events,onFile}:{events:readonly WorkEvent[];onFile:OpenFile}) {
  const t=useLabels();
  const {groups,duration}=useMemo(()=>workPlan(events),[events]);
  const [frame,setFrame]=useState<number|null>(null);
  const playing=frame!==null;
  useEffect(()=>{
    if (!playing) return;
    let request:number, next=0;
    const advance=()=>{
      if (++next>=duration) setFrame(null);
      else {
        setFrame(next);
        request=requestAnimationFrame(advance);
      }
    };
    request=requestAnimationFrame(advance);
    return ()=>cancelAnimationFrame(request);
  },[playing,duration]);
  if (!groups.length) return null;
  const replay=playing ? t.workStop : t.workReplay;
  const progress=frame ?? duration;
  let reads=0;
  const entries=groups.map(group=>{
    const step=Math.max(0,Math.min(progress-group.start,group.steps));
    if (group.event.kind==="read") reads+=visibleReads(group.event.paths.length,step);
    return <Entry key={group.start} group={group} step={step} onFile={onFile}/>;
  });
  return <section data-work-log="" data-read-count={reads} data-playing={playing} aria-label={t.workActivity}>
    <button data-work-replay="" type="button" aria-label={replay} title={replay}
      onClick={()=>setFrame(playing ? null : 0)}>
      {playing ? <Square size={14}/> : <RotateCcw size={14}/>}
    </button>
    {entries}
  </section>;
}
