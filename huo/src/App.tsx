import {AccessBook} from "./SettingsAccess";
import {mobileChat,mobileEntry} from "./mobileSession";
import {MobileMenu,MobileEvents,MobileBack} from "./Mobile";
import {WindowsMenu,WindowsWarning} from "./Windows";
import {MachineBook,Machines} from "./Machines";
import type {MachineSource} from "./machineWorkspace";
import {UsageBook,UsagePage} from "./Usage";
import type {UsageSource} from "./usageWorkspace";
import type {AccessSource} from "./accessWorkspace";
import {LearningBook,Learn} from "./Learn";
import type {LearningSource} from "./learningWorkspace";
import {AutomationBook,Automations} from "./Automations";
import type {ScheduleSource as AutomationSource} from "./scheduleWorkspace";
import {HelperBook} from "./helperBook";
import {Helpers} from "./Helpers";
import type {HelperWorkspace} from "./helperWorkspace";
import {TaskBook} from "./taskBook";
import {Tasks} from "./Tasks";
import type {TaskWorkspace} from "./taskWorkspace";
import {InboxBook} from "./inboxBook";
import {InboxAlert,InboxBadge,InboxPage} from "./Inbox";
import type {InboxWorkspace} from "./inboxWorkspace";
import {memo,useCallback, useEffect, useLayoutEffect, useRef, useMemo, useState, type ReactNode} from "react";
import {RotateCcw,TextSearch, Globe, LockKeyhole, ArrowLeft, ArrowRight,
  FileDiff, FileText, PanelRight, PanelsTopLeft} from "lucide-react";
import {CSPProvider} from "@base-ui/react/csp-provider";
import {Composer as DraftComposer,openSlot,type Slot} from "./Composer";
import {Button} from "./source/button";
import {PullContext,PullPage} from "./Pulls";
import {BrowserPanel,BrowserToggle} from "./BrowserPanel";
import type {BrowserRequest,BrowserWorkspace} from "./browserWorkspace";
import {TerminalBook} from "./terminalBook";
import {TerminalDrawer,TerminalTrigger} from "./TerminalDrawer";
import type {TerminalWorkspace} from "./terminalWorkspace";
import {PullBook} from "./pullBook";
import type {PullWorkspace} from "./pullWorkspace";
import {GitContext,GitPage} from "./Git";
import {GitBook} from "./gitBook";
import type {GitWorkspace} from "./gitWorkspace";
import {Review,ReviewContext} from "./Review";
import {ReviewBook} from "./reviewBook";
import type {ReviewWorkspace} from "./reviewWorkspace";
import {Files} from "./Files";
import type {FileWorkspace} from "./fileWorkspace";
import {FileBook} from "./fileBook";
import {OpenProjectFile} from "./RichOutput";
import {pendingDraft,useClassicChat} from "./ClassicChat";
import {isStale} from "./pilotSession";
import {AppSidebarLayout} from "./source/AppSidebarLayout";
import {SidebarInset, SidebarTrigger, useSidebarMobile} from "./source/sidebar";
import {brandClass, headerClass, titlebarClass} from "./source/chatCanvasLayout";
import {COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS} from "./source/workspaceTitlebar";
import {Commands} from "./Commands";
import {useNavigation} from "./useNavigation";
import {AccountLink,AccountWorkspace} from "./AccountPanel";
import type {AccountSource} from "./accounts";
import {useModels} from "./ModelWorkspace";
import {WorkspacePage, useResources} from "./WorkspacePages";
import {WorkspaceFocus} from "./WorkspaceFocus";
import {requestWorkspaceFocus} from "./source/workspaceFocus";
import type {Destination, Place} from "./routes";
import type {Resources} from "./resources";
import {Crumbs, FrameKeys} from "./Frame";
import {DebateCards,useDebates} from "./DebatePanel";
import {DebateHall} from "./DebateHall";
import {ScheduleBook} from "./scheduleBook";
import type {ScheduleSource} from "./debateSchedules";
import type {DebateRoom,DebateSource} from "./debates";
import {Timeline} from "./Timeline";
import {OpenRelated,useTurns,type TurnControls} from "./TurnPanel";
import type {Transport} from "./turns";
import {useDecisions,DemoRequest,type Controls} from "./DecisionTray";
import type {DecisionSource} from "./decisions";
import {Inspector} from "./Inspector";
import {useInspector} from "./useInspector";
import type {DetailsSource} from "./details";
import {Places} from "./Places";
import {Projects,ProjectBook} from "./Projects";
import type {ProjectWorkspace} from "./projectWorkspace";
import type {History,Row} from "./adapter";
import type {Feed} from "./live";
import type {SampleReplay} from "./sampleLive";
import {useTranscript,useWorkspace} from "./useLive";
import {LiveDot,TurnFooter} from "./LiveStatus";
import {AppearancePanel} from "./AppearancePanel";
import {HistoryPane} from "./History";
import {useHistory} from "./historyState";
import {Tool, type Filter} from "./Controls";
import {LabelsContext, useLabels} from "./controlsContext";
import {Spinner} from "./source/spinner";
import {TooltipProvider} from "./source/tooltip";
import catalogue from "./catalogue.json";

const Composer=memo(DraftComposer);

type Labels = typeof catalogue.en;
type Slots = Map<string, Slot>;

function Notice({label, retry, t, loading}: {loading?:boolean; label: string; retry?: () => void; t: Labels}) {
  return <div className="notice" role="status">
    {loading && <Spinner size="md" tone="muted" role="presentation" aria-hidden="true"/>}
    {label}
    {retry && <Button onClick={retry} variant="secondary">{t.retry}</Button>}
  </div>;
}

function Transcript({projects,recent,debateSource,turns,onReplayControl,controls,replay,refreshList,feed,revision,sample,resources,committed,row, history, slots, t, inlineDetails, covered, tools, closeTools}: {projects:ProjectBook;recent:Map<string,DebateRoom>;debateSource?:DebateSource;turns?:TurnControls;onReplayControl:(stop?:()=>void)=>void;controls?:Controls;replay?:SampleReplay;refreshList:()=>void;feed?:Feed; revision:number; sample:boolean; resources:Resources; committed:()=>void;tools:boolean; closeTools:()=>void; inlineDetails:boolean; covered:boolean; row: Row; history:ReturnType<typeof useHistory>["ahead"]; slots: Slots; t: Labels}) {
  const {defaults}=useModels();
  const branch=turns?.view.data?.branch;
  const slotId=branch && branch!=="main" ? row.id+":"+branch:row.id;
  const [slot]=useState(()=>slots.get(slotId)??openSlot({...row,id:slotId},sample,projects.initialChoice(row)??defaults.newChat));
  useLayoutEffect(()=>{slots.set(slotId,slot);},[slotId,slot,slots]);
  const debates=useDebates(debateSource,slot,row,branch??"main",revision);
  const room=debates?.room;
  useLayoutEffect(()=>{
    // Only the most recently viewed version of a chat can be reached from its route.
    recent.delete(row.id);
    if(room) recent.set(row.id,room);
  },[recent,row.id,room]);
  const {status,page,view,retry,stale,interrupted}=useTranscript(row.id,history,slot,replay?.feed??feed,revision+(turns?.view.changed??0),covered,branch);
  const hydrated=useMemo(()=>page?.messages.map(m=>m.attachmentId ?
    {...m,attachments:turns?.session.files(m.attachmentId)}:m),[page,turns?.session,turns?.view.changed]);
  const added=replay?.added;
  const liveDemo=!!(replay && page?.session);
  const stopDemo=useCallback(()=>{replay?.stop();retry();},[replay,retry]);
  useLayoutEffect(()=>{
    if (!liveDemo) return;
    onReplayControl(stopDemo);
    return ()=>onReplayControl();
  },[liveDemo,stopDemo,onReplayControl]);
  useEffect(()=>{if (added) refreshList();},[added,refreshList]);
  // A retired tab cannot refetch a background thread. Let the user recover
  // its local edits without exposing old history or a submission transport.
  if ((!page || status!=="ready") && isStale() && pendingDraft(slot)) {
    return <div className="thread" data-chat-canvas="" inert={covered}>
      <Notice label={t.unavailable} t={t}/>
      <Composer row={row} slot={slot} resources={resources}/>
    </div>;
  }
  if (!page || status!=="ready") return <Notice loading={status==="loading"} label={t[status==="ready" ? "loading":status]} t={t}
    retry={status==="loading" ? undefined : retry}/>;
  const messages=hydrated??page.messages;
  const live=(feed || replay) && (page.session || stale || interrupted) ?
    <TurnFooter view={view} stale={stale} retry={retry} interrupted={interrupted}/> :
    turns?.sample && turns.view.data===null && !slot.turns.length ? <Button className="live-replay" size="sm"
      variant="ghost" onClick={turns.session.start}>{t.turnDemo}</Button> :
    controls?.start && controls.view.review===null ? <DemoRequest start={controls.start}/> :
    replay?.available && !slot.turns.length ? <Button className="live-replay" size="sm" variant="ghost"
      onClick={()=>{replay.start(t.liveDemoText,t.liveDemoEnd);retry();}}><RotateCcw/>{t.liveSample}</Button> : undefined;
  return <div className="thread" data-chat-canvas="" inert={covered}>
    <div className="lane-probe" aria-hidden="true"/>
    <Timeline row={page.total===undefined ? row : {...row,count:page.total+slot.turns.length}}
      initial={messages} local={slot.turns} history={history} slot={slot} inlineDetails={inlineDetails}
      live={live} debates={debates?.state.board?.runs.length ? <DebateCards controls={debates}/> : undefined} tools={tools} closeTools={closeTools}/>
    <Composer debates={debates} turns={turns} controls={controls} stopDemo={liveDemo ? stopDemo:undefined}
      row={row} slot={slot} resources={resources} last={slot.turns.at(-1)??messages.at(-1)}
      commit={(sample || (mobileEntry && mobileChat(row.id))) && (!turns || turns.view.data===null) && !controls?.view.review?.busy && (!replay || replay.available || replay.added) ? turn=>{
        slot.savedId=row.id;
        slot.turns=[...slot.turns,turn];
        committed();
      } : undefined}/>
  </div>;
}

function SidebarTop({view,onNavigate,children,inbox,helpers,automations,learning,machines,usage}: {
  machines:boolean;usage:boolean;learning:boolean;
  automations:boolean;
  helpers:boolean;
  inbox?:InboxBook;
  view:Place["view"];onNavigate:(view:Destination)=>void;children:ReactNode;
}) {
  const t = useLabels();
  const {isMobile,setOpenMobile} = useSidebarMobile();
  return <div className={brandClass+" brand drag-region"}>
    {isMobile && <SidebarTrigger aria-label={t.close}/>}
    <Places machines={machines} usage={usage} learning={learning} automations={automations} helpers={helpers} inbox={!!inbox} view={view} onNavigate={next=>{onNavigate(next);setOpenMobile(false);}}/>
    {children}
    {inbox && <InboxBadge book={inbox} active={view==="inbox"} open={()=>{onNavigate("inbox");setOpenMobile(false);}}/>}
  </div>;
}

export function App({machineSource,usageSource,accessSource,learningSource,automationSource,scheduleSource,helperSource,taskSource,inboxSource,projectSource,browserSource,browserDocs,terminalSource,pullSource,gitSource,reviewSource,fileSource,debateSource,turnSource,decisions,replay,feed:source,accounts,history, resources, details, sample = false}: {machineSource?:MachineSource;usageSource?:UsageSource;accessSource?:AccessSource;learningSource?:LearningSource;automationSource?:AutomationSource;scheduleSource?:ScheduleSource;helperSource?:HelperWorkspace;taskSource?:TaskWorkspace;inboxSource?:InboxWorkspace;projectSource?:ProjectWorkspace;browserSource?:BrowserWorkspace;browserDocs?:Record<BrowserRequest["url"],string>;terminalSource?:TerminalWorkspace;pullSource?:PullWorkspace;gitSource?:GitWorkspace;reviewSource?:ReviewWorkspace;fileSource?:FileWorkspace;debateSource?:DebateSource;turnSource?:Transport;decisions?:DecisionSource;replay?:SampleReplay;feed?:Feed;accounts:AccountSource;history:History;resources:Resources;details:DetailsSource;sample?:boolean}) {
  const [language,setLanguage] = useState<"es"|"en">(() => navigator.language.startsWith("es") ? "es" : "en");
  const t = catalogue[language];
  const {place,go,back,forward} = useNavigation();
  const {view,project,id} = place;
  const [commands,setCommands] = useState(false);
  const lastChat = useRef<string|undefined>(undefined);
  const main = useRef<HTMLElement>(null);
  const [query,setQuery] = useState("");
  const model = useHistory(history,query);
  const feed=model.live ? source : undefined;
  const live=useWorkspace(feed,model.retry);
  const {defaults}=useModels();
  const [machines]=useState(()=>machineSource && new MachineBook(machineSource));
  useEffect(()=>machines?.start(),[machines]);
  const [usage]=useState(()=>usageSource && new UsageBook(usageSource));
  useEffect(()=>usage?.start(),[usage]);
  const report=view==="quotas" || view==="ranking" || view==="models";
  const [access]=useState(()=>accessSource && new AccessBook(accessSource));
  useEffect(()=>access?.start(),[access]);
  const [learning]=useState(()=>learningSource && new LearningBook(learningSource));
  useEffect(()=>learning?.start(),[learning]);
  const [automations]=useState(()=>automationSource && new AutomationBook(automationSource));
  useEffect(()=>automations?.start(),[automations]);
  const automated=view==="recurring" || view==="workflows" || view==="reminders";
  const [schedules]=useState(()=>scheduleSource && new ScheduleBook(scheduleSource));
  useEffect(()=>schedules?.start(),[schedules]);
  const [helpers]=useState(()=>helperSource && new HelperBook(helperSource));
  useEffect(()=>helpers?.start(),[helpers]);
  const [tasks]=useState(()=>taskSource && new TaskBook(taskSource));
  useEffect(()=>tasks?.start(),[tasks]);
  const [inbox]=useState(()=>inboxSource && new InboxBook(inboxSource));
  useEffect(()=>inbox?.start(),[inbox]);
  const [projects]=useState(()=>new ProjectBook(projectSource));
  const [book]=useState(()=>fileSource?new FileBook(fileSource):undefined);
  const items = useResources(resources,commands || (!tasks && view === "tasks") || (!book && view === "files"),live.tasks);
  const [revision,setRevision]=useState(0);
  const {rows,state,retry} = model;
  const [recent]=useState(()=>new Map<string,DebateRoom>());
  const [slots] = useState<Slots>(() => new Map());
  // A new sample thread has a reserved route. Promote it in place, keeping
  // both the editor key and the read-only source's paging cursor stable.
  const projected=useMemo(()=>!revision ? rows : rows.map(row=>{
    const turns=slots.get(row.id)?.turns;
    if (!turns?.length) return row;
    const choice=turns.at(-1)?.choice;
    return {...row,...(choice && {agent:choice.provider,model:choice.label,effort:choice.effort}),count:row.count+turns.length,updated:turns.at(-1)!.at,
      title:row.count ? row.title : turns[0].text.trim().slice(0,80)};
  }),[rows,revision,slots]);
  const [filter,setFilter] = useState<Filter>("allThreads");
  const selected = view === "chat" ? (id ? projected.find(row=>row.id===id) : projected[0]) : undefined;
  const [review]=useState(()=>reviewSource?new ReviewBook(reviewSource):undefined);
  const [git]=useState(()=>gitSource?new GitBook(gitSource):undefined);
  const [pulls]=useState(()=>pullSource?new PullBook(pullSource):undefined);
  const [rooms]=useState(()=>terminalSource?{
    "pilot-a":new TerminalBook("pilot-a",terminalSource),
    "pilot-b":new TerminalBook("pilot-b",terminalSource),
  }:undefined);
  const localWork=useMemo(()=>!machines && !usage && !access && !learning && !automations && !schedules && !helpers && !tasks && !review && !git && !pulls && !rooms ? book?.pending :
    ()=>!!machines?.pending() || !!usage?.pending() || !!access?.pending() || !!learning?.pending() || !!automations?.pending() || !!schedules?.pending() || !!helpers?.pending() || !!tasks?.pending() || !!rooms?.["pilot-a"].pending() || !!rooms?.["pilot-b"].pending() || !!pulls?.pending() || !!git?.pending() || !!review?.pending() || !!book?.pending(),[machines,usage,access,learning,automations,schedules,helpers,tasks,rooms,pulls,git,review,book]);
  const classic=useClassicChat(selected?.id,slots,t,localWork);
  const openFile=useCallback((path:string,line:number)=>{
    if(!book) return;
    const id=book.handle(path);
    book.open(id,line);
    go({view:"files",id});
  },[book,go]);
  const turns=useTurns((sample ? selected?.id==="beacon":model.turns) ? turnSource:undefined,selected?.id,live.threads);
  const sampleRevision=turns?.sample ? turns.view.changed:0;
  useEffect(()=>{if(sampleRevision) model.retry();},[sampleRevision,model.retry]);
  const actions=sample ? selected?.id==="pilot-b" : model.decisions;
  const controls=useDecisions(actions?decisions:undefined,selected?.id,live.threads);
  const [stopReplay,setStopReplay]=useState<()=>void>();
  const onReplayControl=useCallback((stop?:()=>void)=>setStopReplay(()=>stop),[]);
  const [finding,setFinding]=useState(false);
  useEffect(()=>setFinding(false),[selected?.id]);
  const closeTools=useCallback(()=>{
    setFinding(false);
    requestWorkspaceFocus({area:"conversation",restore:false});
  },[]);
  const inspectorKey=selected && selected.id+":"+(turns?.view.data?.branch??"main");
  const panel = useInspector(main,inspectorKey);
  const atlas=(selected?.id==="pilot-a" || selected?.id==="pilot-b") &&
    (!turns?.view.data || (turns.view.data.thread===selected.id && turns.view.data.branch==="main"))
    ? selected.id:undefined;
  const terminal=atlas && !panel.maximized ? rooms?.[atlas]:undefined;
  const browser=atlas && browserSource;
  const select = useCallback((next:string) => go({view:"chat", id:next}),[go]);
  function importProjectTask(text:string) {
    const row=stored.find(item=>item.id==="pilot-empty" && item.project==="Atlas" && item.count===0);
    if(!row || !text.trim()) return false;
    const slot=slots.get(row.id)??openSlot(row,sample,projects.initialChoice(row)??defaults.newChat);
    if(pendingDraft(slot) || slot.turns.length ||
      slot.draft.text || (slot.draft.enabled && !slot.draft.check())) return false;
    slot.value=text;
    slot.start=slot.end=text.length;
    slot.imported=true;
    slot.edit=(slot.edit??0)+1;
    slots.set(row.id,slot);
    requestWorkspaceFocus({area:"composer",restore:false});
    select(row.id);
    return true;
  }
  const navigate = (next:Destination) => go({view:next,id:next === "chat" ? lastChat.current : next==="files" ? book?.active : undefined});
  const showProject = (name?:string) => go({view:"projects",project:name});
  const [lookup,setLookup] = useState<{id:string;status:"loading"|"missing"|"unavailable"}>();
  const [resolution,tryAgain] = useState(0);
  const {remember,includeInactive,stored} = model;
  useEffect(()=>{
    // A project reached by deep link may only have archived or settled threads.
    if (state === "ready" && project !== undefined && !stored.some(row=>row.project === project)) {
      includeInactive();
    }
  },[state,project,stored,includeInactive]);
  const target = view === "chat" && state === "ready" && !selected ? id : undefined;
  useEffect(()=>{
    if (selected) lastChat.current = selected.id;
    if (!target) return;
    // Explicit links can point outside the active list. Never substitute row 0.
    const controller = new AbortController();
    const {signal} = controller;
    setLookup({id:target,status:"loading"});
    async function resolve(target:string) {
      try {
        for (const archived of [false,true]) {
          const list = await history.list(signal,archived,!archived);
          if (signal.aborted) return;
          const row = list.find(r=>r.id === target);
          if (row) {remember(row);return;}
        }
        setLookup({id:target,status:"missing"});
      } catch {
        if (!signal.aborted) setLookup({id:target,status:"unavailable"});
      }
    }
    void resolve(target);
    return ()=>controller.abort();
  },[selected,target,history,remember,resolution]);
  const missing = lookup && lookup.id === target ? lookup.status : "loading";
  const title = view === "projects" ? (project === undefined ? t.projects : project || t.unknown) :
    view === "chat" ? selected?.title || t.conversations :
    (view==="pulls" || view==="issues") && pulls ? t[view] :
    view==="machines" && machines ? t.machines :
    report && usage ? (view==="quotas"?t.usUsage:t[view]) :
    view === "learn" && learning ? t.learn :
    view === "helpers" && helpers ? t.helpers :
    view === "inbox" && inbox ? t.inbox :
    view === "git" && git ? t.git :
    view === "changes" && review ? t.changes :
    view === "tasks" && tasks ? (id==="pilot-review" ? t.tkLayout : id==="pilot-notes" ? t.tkNotes : t.tasks) :
    view === "tasks" ? items.data?.tasks.find(task=>task.id===id)?.title ?? t.tasks :
    view === "files" ? (id && book?.handles.get(id)) || items.data?.files.find(file=>file.id===id)?.path || t.files :
    view === "townhall" || view === "recurring" || automated && automations ? t[view] :
    view === "settings" ? (id === "access" ? (access?t.stAccess:t.notFound) : id==="window" ? t.stWindow : id === "accounts" ? t.accounts : id === "models" ? t.modelDefaults : id === "shortcuts" ? t.shortcuts : t.appearance) : t.notFound;
  const parent = view === "changes" && review ? "Atlas" : view === "chat" ? selected?.project : view === "settings" ? t.settings :
    view === "projects" && project !== undefined ? t.projects :
    id && (view === "tasks" && (!tasks || id.startsWith("pilot-")) || view === "files") ? t[view] : undefined;
  const onParent = () => {
    if (view === "changes") showProject("Atlas");
    else if (view === "chat") showProject(selected?.project);
    else go({view});
  };

  useLayoutEffect(() => {document.documentElement.lang = language;}, [language]);
  const sidebar = <>
    <SidebarTop machines={!!machines} usage={!!usage} learning={!!learning} automations={!!automations} helpers={!!helpers} inbox={inbox} view={view} onNavigate={navigate}>
      <div className="steps">
        <Tool label={t.back} disabled={!back} onClick={()=>back?.()}><ArrowLeft/></Tool>
        <Tool label={t.forward} disabled={!forward} onClick={()=>forward?.()}><ArrowRight/></Tool>
      </div>
    </SidebarTop>
    <HistoryPane query={query} setQuery={setQuery} filter={filter} setFilter={setFilter}
      model={{...model,rows:projected}} selected={selected?.id} onSelect={select}/>
    <footer><span><LockKeyhole size={13}/>{sample ? t.offline : mobileEntry ? t.decisionSample : view==="files" && book ? t.fileSample : t.readOnly}</span>
      <Tool label={t.language} onClick={() => setLanguage(language === "es" ? "en" : "es")}><Globe/></Tool>
      <AppearancePanel t={t}/>
    </footer>
  </>;
  return <CSPProvider disableStyleElements><LabelsContext value={t}><TooltipProvider>
    <AccountWorkspace source={accounts} place={place} go={go} back={back}>
    <OpenProjectFile value={book && selected?.project==="Atlas" ? openFile:undefined}>
    <PullContext value={pulls?{book:pulls,go,threads:model.stored}:undefined}>
    <GitContext value={git ? {book:git,go:project=>go({view:"git",id:project})}:undefined}>
    <ReviewContext value={review}>
    <AppSidebarLayout sidebar={sidebar}>
      <WorkspaceFocus/>
      <MobileBack close={commands?()=>setCommands(false):panel.child && panel.sheet || panel.card && !panel.inline ? panel.dismiss:finding?closeTools:undefined}/>
      <FrameKeys helpers={!!helpers} inbox={!!inbox} onNavigate={navigate}/>
      <SidebarInset data-chat-column="" ref={main} style={{paddingRight:panel.inset}} onKeyDown={event=>{
        if (selected && (event.ctrlKey || event.metaKey) && event.key.toLowerCase()==="f" &&
            !event.defaultPrevented && !event.nativeEvent.isComposing && !event.altKey && !event.shiftKey &&
            event.target instanceof HTMLElement && !event.target.closest('input,textarea,[contenteditable=true],[role=dialog],.child-panel')) {
          event.preventDefault();
          setFinding(true);
          main.current?.querySelector<HTMLInputElement>("[data-timeline-tools] input")?.select();
          return;
        }
        if (event.key !== "Escape" || event.defaultPrevented || event.repeat || event.nativeEvent.isComposing ||
          !(event.target instanceof HTMLElement) || !event.target.closest("[data-thread-details-panel],.child-panel") ||
          event.target.closest("[role=dialog]")) return;
        event.preventDefault();
        if (panel.maximized) panel.toggleMaximize();
        else panel.dismiss();
      }}>
        <div ref={panel.probe} className="card-measure" aria-hidden="true"/>
        <header data-chat-header="" inert={panel.maximized} className={[headerClass,titlebarClass,COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS].join(" ")}>
          <Crumbs chat={view === "chat"} title={title} parent={parent} onParent={onParent}/>
          {view==="projects" && <AccountLink/>}
          {view==="settings" && (id==="window" || id==="shortcuts" || !id) && !classic?.button ? <span className="lock">{t.stCurrent}</span> :
          view==="machines" && machines || report && usage || view==="settings" && access && id==="access" || view==="learn" && learning || automated && automations || view==="townhall" && (sample || schedules || inbox || model.debates) || view==="helpers" && helpers || view==="inbox" && inbox || view==="tasks" && tasks ? <span className="lock">{t.decisionSample}</span> : (view==="pulls" || view==="issues") && pulls ? <span className="lock pr-sample" title={t.prSample}>
            <bdi>{t.prSample}</bdi><bdi>{t.decisionSample}</bdi>
          </span> : view==="git" && git ? <span className="lock">{t.gitPilot}</span> : view==="files" && book ? <span className="lock"><FileText size={13}/><span>Atlas</span></span> : classic?.button ?? <span className="lock">{feed ? <LiveDot phase={live.phase}/> : <LockKeyhole size={13}/>}<span>{controls?.view.review?.write || turns?.view.data?.write ? t.decisionSample:t.readOnly}</span></span>}
          <Commands machines={!!machines} usage={!!usage} access={!!access} learning={!!learning} automations={!!automations} helpers={!!helpers} inbox={!!inbox} browser={browser?panel.toggleBrowser:undefined} terminal={terminal} rows={model.stored} selected={selected?.id} open={commands} setOpen={setCommands}
            resources={items} onSearch={includeInactive} go={next=>{
              go(next);
              setQuery("");
              setFilter("allThreads");
            }}/>
          {review && selected?.id==="pilot-a" && <Tool label={t.diffOpen} active={panel.child && panel.state.active==="review"}
            onClick={()=>panel.child && panel.state.active==="review" ? panel.collapse() : panel.open("review")}><FileDiff/></Tool>}
          {browser && <BrowserToggle panel={panel}/>}
          {terminal && <TerminalTrigger book={terminal}/>}
          {selected && <Tool label={t.findMessage} active={finding} onClick={()=>setFinding(!finding)}>
            <TextSearch/>
          </Tool>}
          {!!panel.state.tabs.length && <Tool label={panel.child ? t.collapsePanel : t.showPanel}
            onClick={panel.togglePanel} active={panel.child}><PanelsTopLeft/></Tool>}
          {view === "chat" && <Tool label={t.details} disabled={!selected} active={panel.card}
            onClick={panel.toggleDetails}><PanelRight/></Tool>}
          <MobileMenu go={go} classic={classic?.open} access={!!access}/>
          <WindowsMenu thread={selected?.id} go={go} classic={classic?.open}/>
        </header>
        <WindowsWarning/>
        <MobileEvents thread={selected?.id} go={go} reload={model.retry}/>
        {classic?.notice}
        {inbox && <InboxAlert book={inbox} go={go}/>}
        {view==="machines" && machines ? <Machines book={machines} id={id} go={go}/> :
          report && usage ? <UsagePage book={usage} view={view} go={go}/> :
          view==="learn" && learning ? <Learn book={learning} id={id} go={go}/> :
          automated && automations ? <Automations key={view} book={automations} view={view} go={go} language={language}/> :
          view==="helpers" && helpers ? <Helpers book={helpers} inbox={inbox} id={id} go={go} rows={model.stored}/> :
          view==="tasks" && tasks ? <Tasks book={tasks} go={go} id={id}/> :
          view==="inbox" && inbox ? <InboxPage helpers={!!helpers} book={inbox} go={go} id={id}/> :
          view==="pulls" || view==="issues" ? (pulls ? <PullPage key={view} kind={view==="pulls"?"pr":"issue"} id={id}/> : <p role="status">{t.notFound}</p>) :
          view==="git" ? (git ? <GitPage project={id==="folder" || id==="beacon"?id:"atlas"}/> : <p role="status">{t.notFound}</p>) :
          view==="changes" && review ? <Review book={review} initial={id==="turn"?"turn":"task"} navigate={scope=>go({view:"changes",id:scope})}/> :
          view==="files" && book ? <Files book={book} id={id} go={go}/> :
          view==="townhall" ? <DebateHall id={id} recent={recent} schedules={schedules} go={go}
            examples={sample || !!schedules || !!inbox} stage={sample || model.debates ? ()=>importProjectTask("/debate "):undefined}/> :
          view !== "chat" && view !== "projects" ? <WorkspacePage access={access} helpers={!!helpers} inbox={!!inbox} place={place} go={go} resources={items}/> :
          state !== "ready" ? <Notice loading={state === "loading"} t={t} label={t[state]}
            retry={state === "error" ? retry : undefined}/> :
          view === "projects" ? <Projects rows={model.stored} openDraft={importProjectTask} book={projects} project={project} tab={id} go={go} onProject={showProject}
            onSelect={next=>{
              // Suppress focus recovery to a similarly named sidebar preview during the read.
              requestWorkspaceFocus({area:"composer",restore:false});
              select(next);
            }}/> :
          selected ? <OpenRelated value={panel.open}><Transcript projects={projects} recent={recent} debateSource={sample || model.debates && /^pilot-(a|b|empty)$/.test(selected.id) ? debateSource:undefined} key={selected.id+":"+(turns?.view.data?.branch??"main")} turns={turns} onReplayControl={onReplayControl} controls={controls} replay={selected.id==="pilot-a" ? replay:undefined} refreshList={model.retry} feed={feed} revision={live.threads} resources={resources} sample={sample} committed={()=>setRevision(n=>n+1)} row={selected} history={model.ahead} slots={slots} t={t} inlineDetails={panel.inline} covered={panel.maximized}
            tools={finding} closeTools={closeTools}/></OpenRelated> :
          id ? <Notice t={t} loading={missing === "loading"} label={t[missing]}
            retry={missing === "unavailable" ? ()=>tryAgain(n=>n+1) : undefined}/> :
          <Notice t={t} label={t.noThreads}/>}
        {terminal && <TerminalDrawer key={inspectorKey} book={terminal}/>}
        {browser && atlas && panel.browser && <BrowserPanel key={inspectorKey} panel={panel} thread={atlas}
          source={browser} documents={browserDocs}/>}
        {selected && (panel.card || panel.child) &&
          <Inspector reminders={automations && selected.id==="pilot-a" ? ()=>go({view:"reminders"}):undefined} turns={turns} controls={controls} stopDemo={turns?.stop ?? (selected.id==="pilot-a"?stopReplay:undefined)} key={inspectorKey} revision={live.tasks} row={selected} panel={panel} source={details}/>}
      </SidebarInset>
    </AppSidebarLayout>
    </ReviewContext>
    </GitContext>
    </PullContext>
    </OpenProjectFile>
    </AccountWorkspace>
  </TooltipProvider></LabelsContext></CSPProvider>;
}
