import {useState,type ReactNode} from "react";
import {ArrowRight,ArrowUpRight,Bot,Check,ChevronDown,ChevronRight,CircleCheck,CircleHelp,
  Ellipsis,GitBranch,History,MessageSquareText,PanelRight,Search,Square,X} from "lucide-react";
import {useLabels} from "./controlsContext";
import {ProviderMark} from "./ProviderMark";
import {Button} from "./source/button";
import {Popover,PopoverPopup,PopoverTrigger} from "./source/popover";
import {ThreadDetailsSection as Section} from "./source/ThreadDetailsSection";
import {ThreadDetailsControl as Control} from "./source/ThreadDetailsControl";
import {ComposerSurface} from "./source/ComposerSurface";
import type {Worker} from "./details";
import {allowed} from "./turns";
import type {TurnControls} from "./TurnPanel";

type Labels=ReturnType<typeof useLabels>;
type Open=(id:string)=>void;

// A helper may have the same local ID as a linked task. Never fall through
// to the other source if a relation disappears in a later snapshot.
export function workerKey(w:Worker) {
  return (w.lineage && w.lineage.kind!=="worker"?"relation-":"worker-")+w.id;
}
export function status(worker:Worker,t:Labels) {
  switch(worker.status) {
    case "done":return t.finished;
    case "idle":return t.lineIdle;
    case "stopped":return t.lineStopped;
    case "working":return t.working;
    default:return t[worker.status];
  }
}
function provider(id:string,t:Labels) {
  return ({codex:"Codex","claude-code":"Claude Code",gemini:"Gemini",opencode:"OpenCode",local:t.turnLocal} as Record<string,string>)[id]??id;
}
function report(w:Worker,t:Labels) {
  if(!w.lineage || w.lineage.branch) return "";
  return {available:t.lineReported,pending:t.linePendingReport,none:t.lineNoReport}[w.lineage.report];
}
function mark(w:Worker) {
  if(w.agent) return <ProviderMark size={16} agent={w.agent}/>;
  return <Bot size={16} aria-hidden/>;
}
function info(w:Worker,t:Labels) {
  const who=w.agent?provider(w.agent,t):t.lineHelper;
  return [who,w.model && w.model!==who?w.model:"",report(w,t)].filter(Boolean).join(" · ");
}

export function WorkerRows({workers,open,expanded=false,active}:{
  workers:Worker[];open:Open;expanded?:boolean;active?:string;
}) {
  const t=useLabels();
  return <div data-thread-relationships-panel="" data-expanded={expanded}>
    {workers.map(w=>{
      const key=workerKey(w);
      return <Control key={key} data-worker={w.id} variant="ghost" aria-current={active===key?"true":undefined}
        title={w.title+" · "+info(w,t)} onClick={()=>open(key)}>
        <span className="worker-logo" data-status={w.status}>{mark(w)}</span>
        <span className="relation-name"><bdi>{w.title}</bdi>
          {expanded && <small>{w.pull ? [provider(w.agent,t),w.model,"#"+w.pull.number].filter(Boolean).join(" · "):info(w,t)}</small>}
        </span>
        <span className="worker-status" data-status={w.status}>{status(w,t)}</span>
      </Control>;
    })}
  </div>;
}

export function LineageSection({workers,open,active,full,empty}:{
  workers:Worker[];open:Open;active?:string;full:boolean;empty:ReactNode;
}) {
  const t=useLabels();
  const [unfold,setUnfold]=useState(true);
  const [waiting,onlyWaiting]=useState(false);
  const [sorted,sort]=useState(false);
  const [menu,toggle]=useState(false);
  const needs=workers.filter(w=>w.status==="waiting");
  const filtered=waiting && needs.length>0;
  const visible=filtered?needs:workers;
  const items=sorted ? visible.slice().sort((a,b)=>a.title.localeCompare(b.title)):visible;
  return <Section headingId="related-info" title={t.lineage} showHeading={full}
    actions={!!workers.length && <>
      <Control part="icon" size="icon-xs" variant="ghost" data-lineage-subagents=""
        title={t.openPanel} aria-label={t.openPanel} onClick={()=>open("agents")}><PanelRight/></Control>
      <Popover open={menu} onOpenChange={toggle}>
        <PopoverTrigger render={<Button size="icon-xs" variant="ghost"/>} aria-label={t.lineOptions}><Ellipsis/></PopoverTrigger>
        <PopoverPopup side="bottom" align="end" width="sm" padding="compact" aria-label={t.lineOptions}>
          <div className="lineage-options">
            <Button size="sm" variant="ghost" aria-pressed={filtered} disabled={!needs.length}
              onClick={()=>{onlyWaiting(!filtered);setUnfold(true);toggle(false);}}>
              <CircleHelp/>{t.lineOnly}{filtered && <Check/>}
            </Button>
            <Button size="sm" variant="ghost" aria-pressed={sorted} onClick={()=>{sort(!sorted);toggle(false);}}>
              <History/>{sorted?t.lineOrder:t.lineSort}
            </Button>
          </div>
        </PopoverPopup>
      </Popover>
    </>}>
    <div>
      {!workers.length ? empty : <>
        <Control variant="ghost" aria-expanded={full ? unfold : undefined}
          onClick={()=>full ? setUnfold(!unfold) : open("agents")}>
          <Bot/><span className="flex-1 truncate">{filtered && full?t.lineOnly:t.previousAgents}</span>
          {full ? unfold ? <ChevronDown/> : <ChevronRight/> : <ArrowUpRight/>}
        </Control>
        {full && unfold && <WorkerRows workers={items} open={open} active={active}/>}
      </>}
    </div>
  </Section>;
}

// The index is a panel tab. Keep the query when inspecting a result and
// returning to the index. The parent owns a different conversation search.
export function AgentIndex({workers,open,query,search}:{
  workers:Worker[];open:Open;query:string;search:(value:string)=>void;
}) {
  const t=useLabels();
  const term=query.trim().toLowerCase();
  const matches=workers.filter(w=>(w.title+" "+info(w,t)).toLowerCase().includes(term));
  const groups=new Map<string,Worker[]>([[t.lineWaiting,[]],[t.lineInProgress,[]],[t.lineVersions,[]],[t.lineHistory,[]]]);
  for(const w of matches) {
    const group=w.status==="waiting"?t.lineWaiting:w.lineage?.branch?t.lineVersions:
      w.status==="working" || w.status==="queued"?t.lineInProgress:t.lineHistory;
    groups.get(group)!.push(w);
  }
  return <div className="agent-index">
    <div className="agent-search"><Search size={15}/>
      <input type="search" aria-label={t.lineFind} placeholder={t.lineFind} value={query} onChange={event=>search(event.target.value)}/>
      {query && <Button variant="ghost" size="icon-xs" aria-label={t.clear} onClick={()=>search("")}><X/></Button>}
    </div>
    {[...groups].map(([heading,items])=>items.length>0 && <section key={heading}>
      <h3>{heading}<span>{items.length}</span></h3>
      <WorkerRows workers={items} open={open} expanded/>
    </section>)}
    {!matches.length && <p role="status">{workers.length?t.lineEmpty:t.noWorkers}</p>}
  </div>;
}

function Exchange({worker}:{worker:Worker}) {
  const t=useLabels(),line=worker.lineage;
  if(!line) return <>
    {worker.request && <p className="worker-request" dir="auto">{worker.request}</p>}
    {worker.summary && <p dir="auto">{worker.summary}</p>}
  </>;
  return <div className="lineage-history" data-history={line.kind}>
    {line.branch && <div className="lineage-origin">
      {line.kind==="handoff" && line.from && line.to ?
        <><ProviderMark agent={line.from}/>{provider(line.from,t)}<ArrowRight size={14}/>
          <ProviderMark agent={line.to}/>{provider(line.to,t)}</> :
        <><GitBranch size={14}/>{worker.title}</>}
    </div>}
    {line.messages.map(({role,text},index)=><div key={index} data-speaker={role}>
      {role==="user" ? <p className="worker-request" dir="auto">{text}</p> :
        role==="system" ? <p className="lineage-note" dir="auto">{text}</p> :
        <>
          <div className="lineage-author">{mark(worker)}
            {line.report==="available" && index===line.messages.length-1 ? t.lineReport :
              worker.model || (worker.agent?provider(worker.agent,t):t.lineHelper)}
          </div>
          <p dir="auto">{text}</p>
        </>}
    </div>)}
  </div>;
}

export function WorkerBody({worker,turns,pull,totals}:{
  worker:Worker;turns?:TurnControls;pull?:ReactNode;totals?:ReactNode;
}) {
  const t=useLabels(),line=worker.lineage;
  const v=turns?.view.data;
  const branch=line?.branch;
  const other=branch && v?.branch!==branch;
  const stop=line?.kind==="helper" && v?.helpers.some(h=>h.id===worker.id);
  const label=worker.model || (worker.agent ? provider(worker.agent,t):t.lineHelper);
  const delivery=report(worker,t);
  const execution=status(worker,t);
  return <>
    <div className="worker-scroll" tabIndex={0} aria-label={t.lineHistory}>
      <div className="worker-reading">
        <Exchange worker={worker}/>
        {other && <p className="lineage-note">{t.lineVersionHint}</p>}
        {pull}
        {worker.decision && <div className="worker-decision" role="status">
          <strong><CircleHelp size={15}/>{t.approvalNeeded}</strong>
          <p dir="auto">{worker.decision}</p>
        </div>}
      </div>
    </div>
    <div className="worker-footer">
      {turns && line && line.kind!=="worker" && (turns.view.stale || turns.view.error) &&
        <div className="lineage-error" role="alert">
          {turns.view.stale?t.lineRefresh:turns.view.error && t[turns.view.error]}
          {turns.view.stale && <Button size="sm" variant="ghost" onClick={()=>void turns.session.refresh()}>{t.retry}</Button>}
        </div>}
      <ComposerSurface.Shell>
        <ComposerSurface.Host className="px-4 py-2">
          <div className="worker-model">{mark(worker)}<bdi>{label}</bdi>
            {delivery && <span className="lineage-report" data-report={line?.report}>
              {line?.report==="available"?<CircleCheck size={13}/>:<MessageSquareText size={13}/>}{delivery}
            </span>}
            {branch && !other && <span className="lineage-report">{t.lineCurrent}</span>}
          </div>
          <div className="worker-result">
            <span data-execution={line?.execution}><span className="sr-only">{t.lineExecution} · </span>{execution}</span>
            {totals}
            {turns && v?.write && stop &&
              <Button variant="ghost" size="sm" disabled={turns.disabled || !allowed(v,"stopHelper",worker.id)}
                onClick={()=>void turns.session.submit(v,"stopHelper","",worker.id)}><Square/>{t.turnStopHelper}</Button>}
            {turns && v?.write && branch && other &&
              <Button variant="ghost" size="sm" disabled={turns.disabled || !allowed(v,"switch",branch)}
                onClick={()=>void turns.session.submit(v,"switch","",branch)}><ArrowUpRight/>{t.lineVersion}</Button>}
          </div>
        </ComposerSurface.Host>
      </ComposerSurface.Shell>
    </div>
  </>;
}
