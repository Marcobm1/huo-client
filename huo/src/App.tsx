import {memo, useEffect, useLayoutEffect, useRef, useState, useReducer, type ReactNode} from "react";
import {ArrowDown, Check, Copy, Globe, LockKeyhole, MessageSquare, ArrowLeft, ArrowRight,
  PanelRight, PencilLine, Trash2, X} from "lucide-react";
import {CSPProvider} from "@base-ui/react/csp-provider";
import {ComposerSurface, composerMainSurfaceClassName} from "./source/ComposerSurface";
import {Button} from "./source/button";
import {AppSidebarLayout} from "./source/AppSidebarLayout";
import {SidebarInset, SidebarTrigger, useSidebarMobile} from "./source/sidebar";
import {brandClass, chatLane, headerClass, titlebarClass} from "./source/chatCanvasLayout";
import {COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS} from "./source/workspaceTitlebar";
import {Crumbs, FrameKeys, ProjectMark, type Destination} from "./Frame";
import {useInterfaceSize} from "./frameSettings";
import {Places, Projects} from "./Places";
import {Missing, type History, type Message, type Row} from "./adapter";
import {AppearancePanel} from "./AppearancePanel";
import {ConversationSearch, QuickSwitch, ModelDetails, Tool, matches, type Filter} from "./Controls";
import {LabelsContext, useLabels} from "./controlsContext";
import {Sheet, SheetPopup} from "./source/sheet";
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

function Transcript({row, history, slots, t, inlineDetails}: {inlineDetails:boolean; row: Row; history: History; slots: Slots; t: Labels}) {
  const [status,setStatus] = useState<Status>("loading");
  const [messages,setMessages] = useState<Message[]>([]);
  const [attempt,retry] = useState(0);
  const timeline = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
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
    let atEnd = area.scrollHeight - area.clientHeight - area.scrollTop <= 2;
    const moved = () => { atEnd = area.scrollHeight - area.clientHeight - area.scrollTop <= 2; };
    const measure = () => {
      const gutter = area.offsetWidth - area.clientWidth;
      const lane = chatLane({width:area.clientWidth},parseFloat(getComputedStyle(probe).paddingLeft),
        probe.offsetWidth - parseFloat(getComputedStyle(probe).paddingLeft),
        card ? {left:card.getBoundingClientRect().left - canvas.getBoundingClientRect().left} : null);
      canvas.style.setProperty("--chat-timeline-gutter",gutter+"px");
      canvas.style.setProperty("--chat-lane-inset-end",(lane.insetEnd + gutter)+"px");
      if (atEnd) area.scrollTop = area.scrollHeight;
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
  return <div className="thread" data-chat-canvas="">
    <div className="lane-probe" aria-hidden="true"/>
    <div className="timeline messages-timeline-scroll" ref={timeline} role="region" tabIndex={0} aria-label={t.messages}>
      <Reading messages={messages} t={t}/>
    </div>
    <div className="dock chat-composer-lane">
      {jump && <div className="jump"><Tool label={t.latest}
        onClick={() => timeline.current?.scrollTo(0,timeline.current.scrollHeight)}><ArrowDown/></Tool></div>}
      <ComposerSurface.Shell>
        <ComposerSurface.Host>
          <div className={composerMainSurfaceClassName()}>
            <textarea dir="auto" ref={field} rows={2} placeholder={t.draft} aria-label={t.draft}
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

type Place = {view:Destination; id?:string; project?:string};
type Trail = {items:Place[]; index:number};
function move(trail:Trail, next:Place | number):Trail {
  const {items,index} = trail;
  if (typeof next === "number") {
    return items[index+next] ? {items,index:index+next} : trail;
  }
  const current = items[index];
  if (next.view === current.view && next.id === current.id && next.project === current.project) return trail;
  // This pilot's back and forward buttons only visit places opened in this tab.
  const path = [...items.slice(0,index+1),next].slice(-100);
  return {items:path,index:path.length-1};
}

function SidebarTop({view,onNavigate,children}: {
  view:Destination;onNavigate:(view:Destination)=>void;children:ReactNode;
}) {
  const t = useLabels();
  const {isMobile,setOpenMobile} = useSidebarMobile();
  return <div className={brandClass+" brand drag-region"}>
    {isMobile && <SidebarTrigger aria-label={t.close}/>}
    <Places view={view} onNavigate={next=>{onNavigate(next);setOpenMobile(false);}}/>
    {children}
  </div>;
}

function ThreadList({rows,selected,onSelect}: {rows:Row[];selected?:string;onSelect:(id:string)=>void}) {
  const t = useLabels();
  const {setOpenMobile} = useSidebarMobile();
  return <div className="rows">
    {rows.map(row => <button key={row.id} type="button" data-sidebar-row={row.id}
      aria-current={row.id === selected ? "page" : undefined} onClick={() => {onSelect(row.id);setOpenMobile(false);}}>
      <span><ProjectMark name={row.project} small/><span dir="auto">{row.project || t.unknown}</span>
        <MessageSquare size={13}/>{row.count}</span>
      <strong dir="auto">{row.title || t.empty}</strong>
      <span>{providers[row.agent] ?? row.agent}<span dir="auto">{row.model}</span></span>
    </button>)}
    {!rows.length && <p role="status">{t.none}</p>}
  </div>;
}

export function App({history, sample = false}: {history:History;sample?:boolean}) {
  const [language,setLanguage] = useState<"es"|"en">(() => navigator.language.startsWith("es") ? "es" : "en");
  const t = catalogue[language];
  const [trail,go] = useReducer(move,{items:[{view: location.hash === "#chat" ? "chat" : "projects"}], index:0});
  const {view,project,id} = trail.items[trail.index];
  const main = useRef<HTMLElement>(null);
  const interfaceSize = useInterfaceSize();
  const [inline,setInline] = useState(false);
  const [details,setDetails] = useState(false);
  const [rows,setRows] = useState<Row[]>([]);
  const [query,setQuery] = useState("");
  const [attempt,retry] = useState(0);
  const [state,setState] = useState<"loading"|"error"|"ready">("loading");
  const [slots] = useState<Slots>(() => new Map());
  const [filter,setFilter] = useState<Filter>("allThreads");
  const selected = view === "chat" ? rows.find(row=>row.id === id) ?? rows[0] : undefined;
  const visible = rows.filter(row => matches(row,query,filter));
  const select = (next:string) => go({view:"chat", id:next});
  const navigate = (next:Destination) => go({view:next,id});
  const showProject = (name?:string) => go({view:"projects",project:name,id});

  useLayoutEffect(() => {document.documentElement.lang = language;}, [language]);
  useLayoutEffect(() => {
    const pane = main.current!;
    const observer = new ResizeObserver(() => {
      // A wide history can leave the chat narrower than the window.
      setInline(pane.clientWidth >= 60 * interfaceSize);
    });
    observer.observe(pane);
    return () => observer.disconnect();
  },[interfaceSize]);
  useLayoutEffect(()=>{setDetails(false);},[inline,view]);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    setState("loading");
    history.list(signal).then(data => {
      if (signal.aborted) return;
      setRows(data);
      setState("ready");
    },() => {if (!signal.aborted) setState("error");});
    return () => controller.abort();
  }, [history,attempt]);

  const sidebar = <>
    <SidebarTop view={view} onNavigate={navigate}>
      <div className="steps">
        <Tool label={t.back} disabled={!trail.index} onClick={()=>go(-1)}><ArrowLeft/></Tool>
        <Tool label={t.forward} disabled={trail.index === trail.items.length-1} onClick={()=>go(1)}><ArrowRight/></Tool>
      </div>
    </SidebarTop>
    <ConversationSearch query={query} setQuery={setQuery} filter={filter} setFilter={setFilter}/>
    {state === "ready" ? <ThreadList rows={visible} selected={selected?.id} onSelect={select}/> : <div className="rows"/>}
    <footer><span><LockKeyhole size={13}/>{sample ? t.offline : t.readOnly}</span>
      <Tool label={t.language} onClick={() => setLanguage(language === "es" ? "en" : "es")}><Globe/></Tool>
      <AppearancePanel t={t}/>
    </footer>
  </>;
  const panel = selected && <aside aria-label={t.details}>
    <h2>{t.details}<Tool label={t.close} onClick={() => setDetails(false)}><X/></Tool></h2>
    <dl>{[[t.project,selected.project],[t.provider,providers[selected.agent] ?? selected.agent],
      [t.model,selected.model],[t.messages,String(selected.count)]].map(([key,val]) =>
        <div key={key}><dt>{key}</dt><dd dir="auto">{val || t.unknown}</dd></div>)}</dl>
  </aside>;
  return <CSPProvider disableStyleElements><LabelsContext value={t}><TooltipProvider>
    <AppSidebarLayout sidebar={sidebar}>
      <FrameKeys onNavigate={navigate}/>
      <SidebarInset ref={main}>
        <header className={[headerClass,titlebarClass,COLLAPSED_SIDEBAR_TITLEBAR_INSET_CLASS].join(" ")}>
          <Crumbs chat={view === "chat"} title={view === "projects" ? (project === undefined ? t.projects : project || t.unknown) :
              selected?.title || t.conversations}
            parent={view === "chat" ? selected?.project : project !== undefined ? t.projects : undefined}
            onParent={()=>showProject(selected?.project)}/>
          <span className="lock"><LockKeyhole size={13}/><span>{t.readOnly}</span></span>
          <QuickSwitch rows={rows} selected={selected?.id} onSelect={next => {
            select(next);
            setQuery("");
            setFilter("allThreads");
          }}/>
          {view === "chat" && <Tool label={t.details} disabled={!selected} active={details}
            onClick={() => setDetails(!details)}><PanelRight/></Tool>}
        </header>
        {state !== "ready" ? <Notice loading={state === "loading"} t={t} label={t[state]}
            retry={state === "error" ? () => retry(v => v+1) : undefined}/> :
          view === "projects" ? <Projects rows={rows} project={project} onProject={showProject} onSelect={select}/> :
          selected ? <Transcript key={selected.id} row={selected} history={history} slots={slots} t={t} inlineDetails={inline && details}/> :
          <Notice t={t} label={t.noThreads}/>}
        {inline && details && panel}
      </SidebarInset>
      {!inline && <Sheet open={details} onOpenChange={setDetails}>
        <SheetPopup className="drawer" side="right" showCloseButton={false} aria-label={t.details}>
          {panel}
        </SheetPopup>
      </Sheet>}
    </AppSidebarLayout>
  </TooltipProvider></LabelsContext></CSPProvider>;
}
