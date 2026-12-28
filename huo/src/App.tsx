import {useCallback, useEffect, useLayoutEffect, useRef, useMemo, useState, type ReactNode} from "react";
import {TextSearch, Globe, LockKeyhole, ArrowLeft, ArrowRight,
  PanelRight, PanelsTopLeft} from "lucide-react";
import {CSPProvider} from "@base-ui/react/csp-provider";
import {Composer,openSlot,type Slot} from "./Composer";
import {Button} from "./source/button";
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
import {Timeline} from "./Timeline";
import {Inspector} from "./Inspector";
import {useInspector} from "./useInspector";
import type {DetailsSource} from "./details";
import {Places, Projects} from "./Places";
import {Missing, type History, type Message, type Row} from "./adapter";
import {AppearancePanel} from "./AppearancePanel";
import {HistoryPane} from "./History";
import {useHistory} from "./historyState";
import {Tool, type Filter} from "./Controls";
import {LabelsContext, useLabels} from "./controlsContext";
import {Spinner} from "./source/spinner";
import {TooltipProvider} from "./source/tooltip";
import catalogue from "./catalogue.json";

type Labels = typeof catalogue.en;
type Status = "loading" | "missing" | "unavailable" | "ready";
type Slots = Map<string, Slot>;

function Notice({label, retry, t, loading}: {loading?:boolean; label: string; retry?: () => void; t: Labels}) {
  return <div className="notice" role="status">
    {loading && <Spinner size="md" tone="muted" role="presentation" aria-hidden="true"/>}
    {label}
    {retry && <Button onClick={retry} variant="secondary">{t.retry}</Button>}
  </div>;
}

function Transcript({sample,resources,committed,row, history, slots, t, inlineDetails, covered, tools, closeTools}: {sample:boolean; resources:Resources; committed:()=>void;tools:boolean; closeTools:()=>void; inlineDetails:boolean; covered:boolean; row: Row; history: Pick<History,"read"|"older">; slots: Slots; t: Labels}) {
  const [status,setStatus] = useState<Status>("loading");
  const [messages,setMessages] = useState<Message[]>([]);
  const [attempt,retry] = useState(0);
  const {defaults}=useModels();
  const [slot]=useState(()=>slots.get(row.id)??openSlot(row,sample,defaults.newChat));
  useLayoutEffect(()=>{slots.set(row.id,slot);},[row.id,slot,slots]);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    setStatus("loading");
    history.read(row.id, signal).then(data => {
      if (signal.aborted) return;
      setMessages(data);
      setStatus("ready");
    }, err => {
      if (!signal.aborted) setStatus(err instanceof Missing ? "missing" : "unavailable");
    });
    return () => controller.abort();
  }, [history, row.id, attempt]);

  if (status !== "ready") return <Notice loading={status === "loading"} label={t[status]} t={t}
    retry={status === "loading" ? undefined : () => retry(v => v + 1)} />;
  return <div className="thread" data-chat-canvas="" inert={covered}>
    <div className="lane-probe" aria-hidden="true"/>
    <Timeline row={row} initial={messages} local={slot.turns} history={history} slot={slot} inlineDetails={inlineDetails}
      tools={tools} closeTools={closeTools}/>
    <Composer row={row} slot={slot} resources={resources} last={slot.turns.at(-1)??messages.at(-1)}
      commit={sample ? turn=>{
        slot.savedId=row.id;
        slot.turns=[...slot.turns,turn];
        committed();
      } : undefined}/>
  </div>;
}

function SidebarTop({view,onNavigate,children}: {
  view:Place["view"];onNavigate:(view:Destination)=>void;children:ReactNode;
}) {
  const t = useLabels();
  const {isMobile,setOpenMobile} = useSidebarMobile();
  return <div className={brandClass+" brand drag-region"}>
    {isMobile && <SidebarTrigger aria-label={t.close}/>}
    <Places view={view} onNavigate={next=>{onNavigate(next);setOpenMobile(false);}}/>
    {children}
  </div>;
}

export function App({accounts,history, resources, details, sample = false}: {accounts:AccountSource;history:History;resources:Resources;details:DetailsSource;sample?:boolean}) {
  const [language,setLanguage] = useState<"es"|"en">(() => navigator.language.startsWith("es") ? "es" : "en");
  const t = catalogue[language];
  const {place,go,back,forward} = useNavigation();
  const {view,project,id} = place;
  const [commands,setCommands] = useState(false);
  const items = useResources(resources,commands || view === "tasks" || view === "files");
  const lastChat = useRef<string|undefined>(undefined);
  const main = useRef<HTMLElement>(null);
  const [query,setQuery] = useState("");
  const model = useHistory(history,query);
  const [revision,setRevision]=useState(0);
  const {rows,state,retry} = model;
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
  const [finding,setFinding]=useState(false);
  useEffect(()=>setFinding(false),[selected?.id]);
  const closeTools=useCallback(()=>{
    setFinding(false);
    requestWorkspaceFocus({area:"conversation",restore:false});
  },[]);
  const panel = useInspector(main,selected?.id);
  const select = useCallback((next:string) => go({view:"chat", id:next}),[go]);
  const navigate = (next:Destination) => go({view:next,id:next === "chat" ? lastChat.current : undefined});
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
    view === "tasks" ? items.data?.tasks.find(task=>task.id===id)?.title ?? t.tasks :
    view === "files" ? items.data?.files.find(file=>file.id===id)?.path ?? t.files :
    view === "townhall" || view === "recurring" ? t[view] :
    view === "settings" ? (id === "accounts" ? t.accounts : id === "models" ? t.modelDefaults : id === "shortcuts" ? t.shortcuts : t.appearance) : t.notFound;
  const parent = view === "chat" ? selected?.project : view === "settings" ? t.settings :
    view === "projects" && project !== undefined ? t.projects :
    id && (view === "tasks" || view === "files") ? t[view] : undefined;
  const onParent = () => {
    if (view === "chat") showProject(selected?.project);
    else go({view});
  };

  useLayoutEffect(() => {document.documentElement.lang = language;}, [language]);
  const sidebar = <>
    <SidebarTop view={view} onNavigate={navigate}>
      <div className="steps">
        <Tool label={t.back} disabled={!back} onClick={()=>back?.()}><ArrowLeft/></Tool>
        <Tool label={t.forward} disabled={!forward} onClick={()=>forward?.()}><ArrowRight/></Tool>
      </div>
    </SidebarTop>
    <HistoryPane query={query} setQuery={setQuery} filter={filter} setFilter={setFilter}
      model={{...model,rows:projected}} selected={selected?.id} onSelect={select}/>
    <footer><span><LockKeyhole size={13}/>{sample ? t.offline : t.readOnly}</span>
      <Tool label={t.language} onClick={() => setLanguage(language === "es" ? "en" : "es")}><Globe/></Tool>
      <AppearancePanel t={t}/>
    </footer>
  </>;
  return <CSPProvider disableStyleElements><LabelsContext value={t}><TooltipProvider>
    <AccountWorkspace source={accounts} place={place} go={go} back={back}>
    <AppSidebarLayout sidebar={sidebar}>
      <WorkspaceFocus/>
      <FrameKeys onNavigate={navigate}/>
      <SidebarInset ref={main} style={{paddingRight:panel.inset}} onKeyDown={event=>{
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
        <header inert={panel.maximized} className={[headerClass,titlebarClass,COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS].join(" ")}>
          <Crumbs chat={view === "chat"} title={title} parent={parent} onParent={onParent}/>
          {view==="projects" && <AccountLink/>}
          <span className="lock"><LockKeyhole size={13}/><span>{t.readOnly}</span></span>
          <Commands rows={model.stored} selected={selected?.id} open={commands} setOpen={setCommands}
            resources={items} onSearch={includeInactive} go={next=>{
              go(next);
              setQuery("");
              setFilter("allThreads");
            }}/>
          {selected && <Tool label={t.findMessage} active={finding} onClick={()=>setFinding(!finding)}>
            <TextSearch/>
          </Tool>}
          {!!panel.state.tabs.length && <Tool label={panel.child ? t.collapsePanel : t.showPanel}
            onClick={panel.togglePanel} active={panel.child}><PanelsTopLeft/></Tool>}
          {view === "chat" && <Tool label={t.details} disabled={!selected} active={panel.card}
            onClick={panel.toggleDetails}><PanelRight/></Tool>}
        </header>
        {view !== "chat" && view !== "projects" ? <WorkspacePage place={place} go={go} resources={items}/> :
          state !== "ready" ? <Notice loading={state === "loading"} t={t} label={t[state]}
            retry={state === "error" ? retry : undefined}/> :
          view === "projects" ? <Projects rows={model.stored} project={project} onProject={showProject}
            onSelect={next=>{
              // Suppress focus recovery to a similarly named sidebar preview during the read.
              requestWorkspaceFocus({area:"composer",restore:false});
              select(next);
            }}/> :
          selected ? <Transcript key={selected.id} resources={resources} sample={sample} committed={()=>setRevision(n=>n+1)} row={selected} history={model.ahead} slots={slots} t={t} inlineDetails={panel.inline} covered={panel.maximized}
            tools={finding} closeTools={closeTools}/> :
          id ? <Notice t={t} loading={missing === "loading"} label={t[missing]}
            retry={missing === "unavailable" ? ()=>tryAgain(n=>n+1) : undefined}/> :
          <Notice t={t} label={t.noThreads}/>}
        {selected && (panel.card || panel.child) &&
          <Inspector key={selected.id} row={selected} panel={panel} source={details}/>}
      </SidebarInset>
    </AppSidebarLayout>
    </AccountWorkspace>
  </TooltipProvider></LabelsContext></CSPProvider>;
}
