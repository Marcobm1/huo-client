import {useEffect, useState, type ReactNode} from "react";
import {ArrowUpRight, Bot, ChevronDown, ChevronRight, CircleCheck, CircleDashed, CircleHelp,
  CircleX, FileDiff, Folder, GitBranch, GitMerge, GitPullRequest, PanelRightOpen, Server, X} from "lucide-react";
import {useLabels} from "./controlsContext";
import {useMotionDuration} from "./frameSettings";
import {ProviderMark} from "./ProviderMark";
import {ParentReview,type Controls} from "./DecisionTray";
import {PanelTabs} from "./PanelTabs";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {ThreadDetailsCard} from "./source/ThreadDetailsCard";
import {ThreadDetailsControl as Control, ThreadDetailsMoreButton} from "./source/ThreadDetailsControl";
import {ThreadDetailsSection as Section} from "./source/ThreadDetailsSection";
import {THREAD_DETAILS_PANEL_LOCKED_ROW_CLASS as locked} from "./source/threadDetailsPanelStyles";
import {SubagentPaneHeader} from "./source/SideThreadPane";
import {RightPanelSheet} from "./source/RightPanelSheet";
import {ComposerSurface} from "./source/ComposerSurface";
import {SharedTooltipProvider} from "./source/shared-tooltip";
import {Spinner} from "./source/spinner";
import {Button} from "./source/button";
import type {Details, DetailsSource, Worker, Pull} from "./details";
import type {Row} from "./adapter";
import type {InspectorState} from "./useInspector";

type Labels = ReturnType<typeof useLabels>;
type Open = (key:string)=>void;
const checks = {
  passed:[CircleCheck,"checksPassed"], pending:[CircleDashed,"checksPending"],
  failed:[CircleX,"checksFailed"], unknown:[CircleHelp,"checksUnknown"],
} as const;
function status(worker:Worker,t:Labels) {
  return worker.status === "done" ? t.finished : t[worker.status];
}

function Totals({added,removed}:{added:number;removed:number}) {
  return <span className="diff-count"><span>+{added}</span><span>−{removed}</span></span>;
}

function CheckLine({pull}:{pull:Pull}) {
  const t = useLabels();
  const [Icon,key] = checks[pull.checks];
  return <span className="check-line" data-checks={pull.checks}><Icon aria-hidden/>{t[key]}</span>;
}

function PullRow({pull,open}:{pull:Pull;open:Open}) {
  const Icon = pull.merged ? GitMerge : GitPullRequest;
  return <Control data-pull={pull.number} className="pull-row" variant="ghost" part="title"
    onClick={()=>open("pr-"+pull.number)} title={pull.title}>
    <Icon className="pull-icon" aria-hidden/>
    <span className="min-w-0 flex-1">
      <bdi className="block truncate">#{pull.number} · {pull.title}</bdi>
      <CheckLine pull={pull}/>
    </span>
  </Control>;
}

function WorkerRows({workers,open}:{workers:Worker[];open:Open}) {
  const t = useLabels();
  return <div data-thread-relationships-panel="">
    {workers.map(worker=><Control key={worker.id} data-worker={worker.id} variant="ghost"
      title={worker.title} onClick={()=>open("worker-"+worker.id)}>
      <span className="worker-logo" data-status={worker.status}><ProviderMark size={16} agent={worker.agent}/></span>
      <bdi className="min-w-0 flex-1 truncate text-sm">{worker.title}</bdi>
      <span className="worker-status" data-status={worker.status}>{status(worker,t)}</span>
    </Control>)}
  </div>;
}

function Metadata({icon,children}:{icon:ReactNode;children:ReactNode}) {
  return <div className={locked+" meta-row"}>{icon}<bdi className="truncate">{children}</bdi></div>;
}

function CardBody({row,data,panel,density}:{row:Row;data:Details;panel:InspectorState;
  density:"full"|"compact"|"essential"}) {
  const t = useLabels();
  const [more,setMore] = useState(false);
  const [unfold,setUnfold] = useState(true);
  const [first,...rest] = data.pulls;
  const full = density === "full";
  const minimal = density === "essential";
  return <>
    {!minimal && <Section headingId="workspace-info" title={t.project} showHeading={false}>
      <div data-thread-details-unit="">
        <div data-thread-details-block-id="environment"><Metadata icon={<Server/>}>{row.machine || t.here}</Metadata></div>
        <div data-thread-details-block-id="workspace"><Metadata icon={<Folder/>}>{row.project || t.unknown}</Metadata></div>
        {full && <Metadata icon={<ProviderMark agent={row.agent} size={16}/>}>{row.model || row.agent}</Metadata>}
      </div>
    </Section>}
    <Section headingId="version-info" title={t.changes} showHeading={false}>
      <div>
        {row.branch && <Metadata icon={<GitBranch/>}>{row.branch}</Metadata>}
        {first && <PullRow pull={first} open={panel.open}/>}
        {rest.length > 0 && <>
          <ThreadDetailsMoreButton expanded={more} remaining={rest.length} onToggle={()=>setMore(!more)}/>
          {more && <div data-thread-details-pr-list="">
            {rest.map(pull=><PullRow pull={pull} key={pull.number} open={panel.open}/>)}
          </div>}
        </>}
        {data.added || data.removed ? <Control variant="ghost" data-view-changes="" onClick={()=>panel.open("changes")}>
          <FileDiff/><span className="flex-1 truncate">{t.changes}</span><Totals {...data}/>
        </Control> : <Metadata icon={<FileDiff/>}>{t.noChanges}</Metadata>}
      </div>
    </Section>
    <Section headingId="related-info" title={t.lineage} showHeading={full}
      actions={data.workers.length > 0 && <Control variant="ghost" part="icon" aria-label={t.openPanel}
        title={t.openPanel} onClick={()=>panel.open("agents")}><PanelRightOpen/></Control>}>
      <div>
        {!data.workers.length ? <Metadata icon={<Bot/>}>{t.noWorkers}</Metadata> : <>
          <Control variant="ghost" aria-expanded={full ? unfold : undefined}
            onClick={()=>full ? setUnfold(!unfold) : panel.open("agents")}>
            <Bot/><span className="flex-1 truncate">{t.previousAgents}</span>
            {full ? unfold ? <ChevronDown/> : <ChevronRight/> : <ArrowUpRight/>}
          </Control>
          {full && unfold && <WorkerRows workers={data.workers} open={panel.open}/>}
        </>}
      </div>
    </Section>
  </>;
}

function WorkerBody({worker,open}:{worker:Worker;open:Open}) {
  const t = useLabels();
  return <>
    <div className="worker-scroll" tabIndex={0}>
      <div className="worker-reading">
        {worker.request && <p className="worker-request" dir="auto">{worker.request}</p>}
        {worker.summary && <p dir="auto">{worker.summary}</p>}
        {worker.pull && <PullRow pull={worker.pull} open={open}/>}
        {worker.decision && <div className="worker-decision" role="status">
          <strong>{t.approvalNeeded}</strong><p dir="auto">{worker.decision}</p>
        </div>}
      </div>
    </div>
    <div className="worker-footer">
      <ComposerSurface.Shell>
        <ComposerSurface.Host className="px-4 py-2">
          <div className="worker-model"><ProviderMark agent={worker.agent}/>{worker.model || worker.agent}</div>
          <div className="worker-result"><span>{status(worker,t)}</span>
            {!!(worker.added || worker.removed) && <Totals {...worker}/>}
          </div>
        </ComposerSurface.Host>
      </ComposerSurface.Shell>
    </div>
  </>;
}

function Surface({data,panel,parent}:{data:Details;panel:InspectorState;parent:ReactNode}) {
  const t = useLabels();
  const {tabs,active} = panel.state;
  const workerFor = (id:string)=>data.workers.find(worker=>"worker-"+worker.id === id);
  const pullFor = (id:string)=>data.pulls.find(pull=>"pr-"+pull.number === id);
  const titleOf = (id:string)=>{
    if (id === "agents") return t.lineage;
    if (id === "changes") return t.changes;
    const pull = pullFor(id);
    return pull ? "#"+pull.number+" · "+pull.title : workerFor(id)?.title ?? t.notFound;
  };
  if (!active) return null;
  const worker = workerFor(active), pull = pullFor(active);
  const owner = pull && data.workers.find(item=>item.pull?.number === pull.number);
  return <div {...workspaceAreaProps("panel",40,t.workspacePanel)} className="child-panel"
    data-maximized={panel.maximized} data-side-chat-pane={worker?.id}
    style={panel.sheet || panel.maximized ? undefined : {width:panel.inset}}>
    {panel.maximized && parent}
    <PanelTabs tabs={tabs.map(id=>({id,title:titleOf(id)}))} active={active} onSelect={panel.open}
      onClose={panel.close} maximized={panel.maximized} onMaximize={panel.toggleMaximize}
      onCollapse={panel.collapse} sheet={panel.sheet}/>
    <div data-right-panel-surface-content="" role="tabpanel" tabIndex={0}
      id="huo-panel-content" aria-labelledby={"huo-tab-"+active} key={active}>
      <SubagentPaneHeader title={titleOf(active)} onBackToSubagents={panel.backToDetails}
        leading={worker && <ProviderMark agent={worker.agent}/>} onClose={()=>panel.close(active)}
        trailing={worker && <span className="worker-status" data-status={worker.status}>{status(worker,t)}</span>}/>
      {worker ? <WorkerBody worker={worker} open={panel.open}/> :
        <div className="panel-list">
          {active === "agents" ? <WorkerRows workers={data.workers} open={panel.open}/> :
            active === "changes" ? <>
              <div className="panel-heading">{t.changes}<Totals {...data}/></div>
              {data.workers.filter(w=>w.added || w.removed).map(w=>
                <Control key={w.id} variant="ghost" onClick={()=>panel.open("worker-"+w.id)}>
                  <FileDiff/><bdi className="flex-1 truncate">{w.title}</bdi><Totals {...w}/>
                </Control>)}
            </> : pull && owner ? <div data-pull-detail={pull.number}>
              <div className="panel-heading">{pull.merged ? t.merged : t.pullOpen}<Totals {...owner}/></div>
              <CheckLine pull={pull}/>
              <WorkerRows workers={[owner]} open={panel.open}/>
            </div> : <p role="status">{t.notFound}</p>}
        </div>}
    </div>
  </div>;
}

// Keyed by the parent. There is no shared, last-seen PR or decision to
// accidentally show while a different conversation's read is in flight.
export function Inspector({controls,stopDemo,row,source,panel,revision}:{controls?:Controls;stopDemo?:()=>void;revision:number;row:Row; source:DetailsSource; panel:InspectorState}) {
  const t = useLabels();
  const duration = useMotionDuration();
  const [data,setData] = useState<Details>();
  const [attempt,setAttempt] = useState(0);
  const [failed,setFailed] = useState(false);
  useEffect(()=>{
    const controller = new AbortController();
    const {signal} = controller;
    setFailed(false);
    source.read(row.id,signal).then(result=>{
      if (!signal.aborted) setData(result);
    },()=>{if (!signal.aborted) setFailed(true);});
    return ()=>controller.abort();
  },[row.id,source,attempt,revision]);
  const {placement,box,inline,child,sheet} = panel;
  const cardSheet = panel.card && !inline;
  const loading = <div role="status" className="inspector-notice">
    {failed ? <>{t.detailsError}<Button variant="secondary" onClick={()=>setAttempt(n=>n+1)}>{t.retry}</Button></> :
      <><Spinner size="md" tone="muted" aria-hidden="true"/>{t.loading}</>}
  </div>;
  const parent=(controls || stopDemo) && <ParentReview controls={controls} stopDemo={stopDemo} title={row.title} back={panel.dismiss}/>;
  const card = panel.card && <aside {...workspaceAreaProps("details",30,t.details)}
    data-thread-details-panel={inline ? "inline" : "sheet"}
    style={inline && placement ? {right:placement.right+panel.inset,top:placement.y+box.top,width:placement.width} : undefined}>
    {cardSheet && <h2>{t.details}<Button size="icon" variant="ghost" aria-label={t.closeDetails}
      onClick={panel.dismiss}><X/></Button></h2>}
    <ThreadDetailsCard height={inline && placement ? placement.height : Math.max(100,box.height-12)}
      measurementKey={[row.id,data?.id,box.card,t.details,inline].join(":")}>
      {density=>data ? <CardBody data={data} row={row} panel={panel} density={density}/> : loading}
    </ThreadDetailsCard>
  </aside>;
  const pane = child && (data ? <Surface data={data} panel={panel} parent={parent}/> :
    <div className="child-panel" style={sheet || panel.maximized ? undefined : {width:panel.inset}}>
      <Button size="icon" variant="ghost" aria-label={t.collapsePanel} onClick={panel.collapse}><X/></Button>
      {loading}
    </div>);
  return <SharedTooltipProvider>
    {inline && card}
    {!sheet && pane}
    <RightPanelSheet animationDurationMs={duration} open={cardSheet || (sheet && child)} onClose={panel.dismiss}>
      {(cardSheet || (sheet && child)) && parent}
      {cardSheet ? card : sheet && pane}
    </RightPanelSheet>
  </SharedTooltipProvider>;
}
