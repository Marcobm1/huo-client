import {memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode} from "react";
import {ArrowDown, Check, Copy, Globe, LockKeyhole, ArrowLeft, ArrowRight,
  PanelRight, PanelsTopLeft, PencilLine, Trash2} from "lucide-react";
import {CSPProvider} from "@base-ui/react/csp-provider";
import {ComposerSurface, composerMainSurfaceClassName} from "./source/ComposerSurface";
import {Button} from "./source/button";
import {AppSidebarLayout} from "./source/AppSidebarLayout";
import {SidebarInset, SidebarTrigger, useSidebarMobile} from "./source/sidebar";
import {brandClass, chatLane, headerClass, titlebarClass} from "./source/chatCanvasLayout";
import {COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS} from "./source/workspaceTitlebar";
import {Commands} from "./Commands";
import {useNavigation} from "./useNavigation";
import {WorkspacePage, useResources} from "./WorkspacePages";
import {WorkspaceFocus} from "./WorkspaceFocus";
import {requestWorkspaceFocus,workspaceAreaProps} from "./source/workspaceFocus";
import type {Destination, Place} from "./routes";
import type {Resources} from "./resources";
import {Crumbs, FrameKeys} from "./Frame";
import {Inspector} from "./Inspector";
import {useInspector} from "./useInspector";
import type {DetailsSource} from "./details";
import {Places, Projects} from "./Places";
import {Missing, type History, type Message, type Row} from "./adapter";
import {AppearancePanel} from "./AppearancePanel";
import {HistoryPane} from "./History";
import {useHistory} from "./historyState";
import {ModelDetails, Tool, type Filter} from "./Controls";
import {LabelsContext, useLabels} from "./controlsContext";
import {Spinner} from "./source/spinner";
import {TooltipProvider} from "./source/tooltip";
import catalogue from "./catalogue.json";

type Labels = typeof catalogue.en;
type Status = "loading" | "missing" | "unavailable" | "ready";
type Slot = {draft: string; top?: number; start?: number; end?: number};
type Slots = Map<string, Slot>;
const providers: Record<string,string> = {codex: "Codex", "claude-code": "Claude Code", claude: "Claude Code", gemini: "Gemini", opencode: "OpenCode"};

function Notice({label, retry, t, loading}: {loading?:boolean; label: string; retry?: () => void; t: Labels}) {
  return <div className="notice" role="status">
    {loading && <Spinner size="md" tone="muted" role="presentation" aria-hidden="true"/>}
    {label}
    {retry && <Button onClick={retry} variant="secondary">{t.retry}</Button>}
  </div>;
}

function CopyAction({text,t}: {text:string; t:Labels}) {
  const [status,setStatus] = useState<"copy" | "copied" | "copyError">("copy");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("copyError");
    }
  }
  return <div className="copy">
    {status !== "copy" && <span role="status">{t[status]}</span>}
    <Tool label={t.copy} onClick={copy}>{status === "copied" ? <Check/> : <Copy/>}</Tool>
  </div>;
}

// Typing in the draft must not re-render the transcript and every copy control.
const Reading = memo(function Reading({messages, t}: {messages:Message[]; t:Labels}) {
  return <div className="reading chat-content-lane">
    {!messages.length && <Notice label={t.empty} t={t}/>}
    {messages.map(m => <article key={m.id} data-role={m.role}
      aria-label={m.role === "user" ? t.you : t.agent}>
      <div className="body" dir="auto">{m.text}</div>
      <CopyAction text={m.text} t={t}/>
    </article>)}
  </div>;
});

function Transcript({row, history, slots, t, inlineDetails, covered}: {inlineDetails:boolean; covered:boolean; row: Row; history: Pick<History,"read">; slots: Slots; t: Labels}) {
  const [status,setStatus] = useState<Status>("loading");
  const [messages,setMessages] = useState<Message[]>([]);
  const [attempt,retry] = useState(0);
  const timeline = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const anchor = useRef<{item:Element;offset:number}|null>(null);
  const [jump,setJump] = useState(false);
  const [slot] = useState<Slot>(() => slots.get(row.id) ?? {draft:""});
  const [draft,setDraft] = useState(slot.draft);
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

  useLayoutEffect(() => {
    const area = timeline.current, input = field.current;
    if (status !== "ready" || !area || !input) return;
    area.scrollTop = slot.top ?? area.scrollHeight;
    if (slot.start !== undefined) input.setSelectionRange(slot.start, slot.end ?? slot.start);
    const checkJump = () => setJump(area.scrollHeight - area.clientHeight - area.scrollTop > 96);
    checkJump();
    area.addEventListener("scroll", checkJump, {passive:true});
    return () => {
      area.removeEventListener("scroll", checkJump);
      slots.set(row.id, {draft:input.value, top:area.scrollTop,
        start:input.selectionStart, end:input.selectionEnd});
    };
  },[row.id,status,slot,slots]);

  useLayoutEffect(() => {
    const area = timeline.current, canvas = area?.parentElement;
    if (!area || !canvas) return;
    const card = inlineDetails ? canvas.closest("main")?.querySelector("aside") : null;
    const probe = canvas.querySelector<HTMLElement>(".lane-probe")!;
    // Keep the first visible message in place as a sibling opens or folds.
    // Use a binary search so scrolling never walks the entire conversation.
    const messages = area.getElementsByTagName("article");
    function moved() {
      if (!area) return;
      const top = area.getBoundingClientRect().top;
      let first = 0, end = messages.length;
      while (first < end) {
        const mid = (first+end) >>> 1;
        if (messages[mid].getBoundingClientRect().bottom <= top) first = mid+1;
        else end = mid;
      }
      const item = messages[first];
      anchor.current = item && area.scrollHeight-area.clientHeight-area.scrollTop > 2
        ? {item,offset:item.getBoundingClientRect().top-top} : null;
    }
    if (!anchor.current) moved();
    const measure = () => {
      const gutter = area.offsetWidth - area.clientWidth;
      const lane = chatLane({width:area.clientWidth},parseFloat(getComputedStyle(probe).paddingLeft),
        probe.offsetWidth - parseFloat(getComputedStyle(probe).paddingLeft),
        card ? {left:card.getBoundingClientRect().left - canvas.getBoundingClientRect().left} : null);
      canvas.style.setProperty("--chat-timeline-gutter",gutter+"px");
      canvas.style.setProperty("--chat-lane-inset-end",(lane.insetEnd + gutter)+"px");
      const saved = anchor.current;
      if (saved && area.contains(saved.item)) {
        area.scrollTop += saved.item.getBoundingClientRect().top-area.getBoundingClientRect().top-saved.offset;
      } else area.scrollTop = area.scrollHeight;
      setJump(area.scrollHeight - area.clientHeight - area.scrollTop > 96);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(canvas);
    observer.observe(probe,{box:"border-box"});
    if (card) observer.observe(card);
    area.addEventListener("scroll",moved,{passive:true});
    return () => {
      observer.disconnect();
      area.removeEventListener("scroll",moved);
    };
  },[inlineDetails,status]);

  if (status !== "ready") return <Notice loading={status === "loading"} label={t[status]} t={t}
    retry={status === "loading" ? undefined : () => retry(v => v + 1)} />;
  return <div className="thread" data-chat-canvas="" inert={covered}>
    <div className="lane-probe" aria-hidden="true"/>
    <div {...workspaceAreaProps("conversation",10)} className="timeline messages-timeline-scroll" ref={timeline} role="region" tabIndex={0} aria-label={t.messages}>
      <Reading messages={messages} t={t}/>
    </div>
    <div {...workspaceAreaProps("composer",20)} className="dock chat-composer-lane">
      {jump && <div className="jump"><Tool label={t.latest}
        onClick={() => timeline.current?.scrollTo(0,timeline.current.scrollHeight)}><ArrowDown/></Tool></div>}
      <ComposerSurface.Shell>
        <ComposerSurface.Host>
          <div className={composerMainSurfaceClassName()}>
            <textarea data-workspace-focus-default="" dir="auto" ref={field} rows={2} placeholder={t.draft} aria-label={t.draft}
              value={draft} onChange={event => setDraft(event.currentTarget.value)}
              spellCheck={false} autoComplete="off" />
            <div className="tools">
              <PencilLine size={15}/><span className="hint">{t.memory}</span>
              <ModelDetails model={row.model} provider={providers[row.agent] ?? row.agent}/>
              <Tool label={t.clear} disabled={!draft} onClick={() => {setDraft("");field.current?.focus();}}><Trash2/></Tool>
            </div>
          </div>
        </ComposerSurface.Host>
      </ComposerSurface.Shell>
    </div>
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

export function App({history, resources, details, sample = false}: {history:History;resources:Resources;details:DetailsSource;sample?:boolean}) {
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
  const {rows,state,retry} = model;
  const [slots] = useState<Slots>(() => new Map());
  const [filter,setFilter] = useState<Filter>("allThreads");
  const selected = view === "chat" ? (id ? rows.find(row=>row.id === id) : rows[0]) : undefined;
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
    view === "settings" ? (id === "shortcuts" ? t.shortcuts : t.appearance) : t.notFound;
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
      model={model} selected={selected?.id} onSelect={select}/>
    <footer><span><LockKeyhole size={13}/>{sample ? t.offline : t.readOnly}</span>
      <Tool label={t.language} onClick={() => setLanguage(language === "es" ? "en" : "es")}><Globe/></Tool>
      <AppearancePanel t={t}/>
    </footer>
  </>;
  return <CSPProvider disableStyleElements><LabelsContext value={t}><TooltipProvider>
    <AppSidebarLayout sidebar={sidebar}>
      <WorkspaceFocus/>
      <FrameKeys onNavigate={navigate}/>
      <SidebarInset ref={main} style={{paddingRight:panel.inset}} onKeyDown={event=>{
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
          <span className="lock"><LockKeyhole size={13}/><span>{t.readOnly}</span></span>
          <Commands rows={model.stored} selected={selected?.id} open={commands} setOpen={setCommands}
            resources={items} onSearch={includeInactive} go={next=>{
              go(next);
              setQuery("");
              setFilter("allThreads");
            }}/>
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
          selected ? <Transcript key={selected.id} row={selected} history={model.ahead} slots={slots} t={t} inlineDetails={panel.inline} covered={panel.maximized}/> :
          id ? <Notice t={t} loading={missing === "loading"} label={t[missing]}
            retry={missing === "unavailable" ? ()=>tryAgain(n=>n+1) : undefined}/> :
          <Notice t={t} label={t.noThreads}/>}
        {selected && (panel.card || panel.child) &&
          <Inspector key={selected.id} row={selected} panel={panel} source={details}/>}
      </SidebarInset>
    </AppSidebarLayout>
  </TooltipProvider></LabelsContext></CSPProvider>;
}
