import {useEffect, useState, type ReactNode} from "react";
import {AlarmClock, Bot, CircleCheck, CircleDashed, CircleHelp,
  CircleX, FileDiff, Folder, GitBranch, GitMerge, GitPullRequest, Server, X} from "lucide-react";
import {OpenPull,LinkedItems} from "./Pulls";
import {Review,useReview} from "./Review";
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
import {AgentIndex,LineageSection,WorkerBody,WorkerRows,status,workerKey} from "./Lineage";
import type {TurnControls} from "./TurnPanel";
import {SharedTooltipProvider} from "./source/shared-tooltip";
import {Spinner} from "./source/spinner";
import {Button} from "./source/button";
import type {Details, DetailsSource, Worker, Pull} from "./details";
import type {Row} from "./adapter";
import type {InspectorState} from "./useInspector";

type Open = (key:string)=>void;
const checks = {
  passed:[CircleCheck,"checksPassed"], pending:[CircleDashed,"checksPending"],
  failed:[CircleX,"checksFailed"], unknown:[CircleHelp,"checksUnknown"],
} as const;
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

function Metadata({icon,children}:{icon:ReactNode;children:ReactNode}) {
  return <div className={locked+" meta-row"}>{icon}<bdi className="truncate">{children}</bdi></div>;
}

function CardBody({row,data,panel,density,separate,reminders}:{reminders?:()=>void;separate:boolean;row:Row;data:Details;panel:InspectorState;
  density:"full"|"compact"|"essential"}) {
  const t = useLabels();
  const [more,setMore] = useState(false);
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
        {reminders && <Control variant="ghost" onClick={reminders}>
          <AlarmClock/><span className="flex-1 truncate">{t.reminders}</span>
        </Control>}
        {row.branch && <Metadata icon={<GitBranch/>}>{row.branch}</Metadata>}
        {first && <PullRow pull={first} open={panel.open}/>}
        {rest.length > 0 && <>
          <ThreadDetailsMoreButton expanded={more} remaining={rest.length} onToggle={()=>setMore(!more)}/>
          {more && <div data-thread-details-pr-list="">
            {rest.map(pull=><PullRow pull={pull} key={pull.number} open={panel.open}/>)}
          </div>}
        </>}
        {!separate && <LinkedItems thread={row.id} visible={more?data.pulls.map(p=>p.number):[]}/>}
        {data.added || data.removed ? <Control variant="ghost" data-view-changes="" onClick={()=>panel.open("changes")}>
          <FileDiff/><span className="flex-1 truncate">{t.changes}</span><Totals {...data}/>
        </Control> : <Metadata icon={<FileDiff/>}>{t.noChanges}</Metadata>}
      </div>
    </Section>
    <LineageSection workers={data.workers} open={panel.open} active={panel.child?panel.state.active:undefined}
      full={full} empty={<Metadata icon={<Bot/>}>{t.noWorkers}</Metadata>}/>
  </>;
}

function Surface({data,panel,parent,turns}:{data:Details;panel:InspectorState;parent:ReactNode;turns?:TurnControls}) {
  const t = useLabels();
  const [query,search]=useState("");
  const book=useReview();
  const review=data.id==="pilot-a" ? book:undefined;
  const {tabs,active} = panel.state;
  const workerFor = (id:string)=>data.workers.find(worker=>workerKey(worker) === id);
  const pullFor = (id:string)=>data.pulls.find(pull=>"pr-"+pull.number === id);
  const titleOf = (id:string)=>{
    if (id === "agents") return t.lineage;
    if (id === "changes") return t.changes;
    if (id === "review") return t.diffTab;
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
      onAdd={data.workers.length>0 && active!=="agents" ? ()=>panel.open("agents"):undefined}
      onClose={panel.close} maximized={panel.maximized} onMaximize={panel.toggleMaximize}
      onCollapse={panel.collapse} sheet={panel.sheet}/>
    <div data-right-panel-surface-content="" role="tabpanel" tabIndex={0}
      id="huo-panel-content" aria-labelledby={"huo-tab-"+active} key={active}>
      {active==="review" && review ? <Review book={review} initial="turn"/> : <>
      <SubagentPaneHeader title={titleOf(active)} onBackToSubagents={panel.backToDetails}
        leading={worker && <ProviderMark agent={worker.agent}/>} onClose={()=>panel.close(active)}
        trailing={worker && <span className="worker-status" data-status={worker.status}>{status(worker,t)}</span>}/>
      {worker ? <WorkerBody worker={worker} turns={turns}
        pull={worker.pull && <PullRow pull={worker.pull} open={panel.open}/>}
        totals={!!(worker.added || worker.removed) && <Totals {...worker}/>}/> :
        <div className="panel-list">
          {active === "agents" ? <AgentIndex workers={data.workers} open={panel.open} query={query} search={search}/> :
            active === "changes" ? <>
              {review && <Control variant="ghost" onClick={()=>panel.open("review")}><FileDiff/>{t.diffOpen}</Control>}
              <div className="panel-heading">{t.changes}<Totals {...data}/></div>
              {data.workers.filter(w=>w.added || w.removed).map(w=>
                <Control key={w.id} variant="ghost" onClick={()=>panel.open(workerKey(w))}>
                  <FileDiff/><bdi className="flex-1 truncate">{w.title}</bdi><Totals {...w}/>
                </Control>)}
            </> : pull && owner ? <div data-pull-detail={pull.number}>
              <div className="panel-heading">{pull.merged ? t.merged : t.pullOpen}<Totals {...owner}/></div>
              <CheckLine pull={pull}/>
              <OpenPull number={pull.number}/>
              <WorkerRows workers={[owner]} open={panel.open}/>
            </div> : <p role="status">{t.notFound}</p>}
        </div>}
      </>}
    </div>
  </div>;
}

// Keyed by the parent. There is no shared, last-seen PR or decision to
// accidentally show while a different conversation's read is in flight.
export function Inspector({reminders,turns,controls,stopDemo,row,source,panel,revision}:{reminders?:()=>void;turns?:TurnControls;controls?:Controls;stopDemo?:()=>void;revision:number;row:Row; source:DetailsSource; panel:InspectorState}) {
  const t = useLabels();
  const duration = useMotionDuration();
  const [saved,setData] = useState<Details>();
  const current=turns?.view.data;
  const relations=current?.thread===row.id ? current.relations : undefined;
  const versions=current?.branches??[];
  const linked=relations?.map((worker):Worker=>{
    const ref=worker.lineage?.branch;
    if(!ref) return worker;
    const index=versions.findIndex(version=>version.id===ref);
    if(index<0) return worker;
    const names={fork:t.turnForkShort,rewind:t.turnRewindShort,handoff:t.turnHandoffShort};
    return {...worker,title:names[versions[index].action]+" "+(index+1)};
  })??[];
  // The details endpoint belongs to the original conversation. Its PRs,
  // reports and pending approvals must not follow a handoff or a fork.
  const separate=current?.thread===row.id && current.branch!=="main";
  const data=separate ? {id:row.id,workers:linked,pulls:[],added:0,removed:0} :
    saved && linked.length ? {...saved,workers:[...linked,...saved.workers]}:saved;
  const [attempt,setAttempt] = useState(0);
  const [failed,setFailed] = useState(false);
  useEffect(()=>{
    if(separate) return;
    const controller = new AbortController();
    const {signal} = controller;
    setFailed(false);
    source.read(row.id,signal).then(result=>{
      if (!signal.aborted) setData(result);
    },()=>{if (!signal.aborted) {setData(undefined);setFailed(true);}});
    return ()=>controller.abort();
  },[row.id,source,attempt,revision,separate]);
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
      measurementKey={[row.id,data?.id,data?.workers.length,box.card,t.details,inline].join(":")}>
      {density=>data ? <CardBody reminders={reminders} data={data} separate={!!separate} row={row} panel={panel} density={density}/> : loading}
    </ThreadDetailsCard>
  </aside>;
  const pane = child && (data ? <Surface data={data} turns={turns} panel={panel} parent={parent}/> :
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
