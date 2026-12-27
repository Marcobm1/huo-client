import {memo, useEffect, useLayoutEffect, useRef, useState} from "react";
import {ArrowDown, Check, Copy, Folder, Globe, LockKeyhole, MessageSquare, PanelLeft,
  PanelRight, PencilLine, Trash2, X} from "lucide-react";
import {CSPProvider} from "@base-ui/react/csp-provider";
import {ComposerSurface, composerMainSurfaceClassName} from "./source/ComposerSurface";
import {Button} from "./source/button";
import {resolveInitialThreadSidebarWidth} from "./source/threadSidebarWidth";
import {Missing, type History, type Message, type Row} from "./adapter";
import {AppearancePanel} from "./AppearancePanel";
import {ConversationSearch, QuickSwitch, ModelDetails, Tool, matches, type Filter} from "./Controls";
import {LabelsContext} from "./controlsContext";
import {Sheet, SheetPopup} from "./source/sheet";
import {Spinner} from "./source/spinner";
import {TooltipProvider} from "./source/tooltip";
import catalogue from "./catalogue.json";

type Labels = typeof catalogue.en;
type Status = "loading" | "missing" | "unavailable" | "ready";
type Slot = {draft: string; top?: number; start?: number; end?: number};
type Slots = Map<string, Slot>;
const mobile = "(max-width: 899px)";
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
  return <div className="reading">
    {!messages.length && <Notice label={t.empty} t={t}/>}
    {messages.map(m => <article key={m.id} data-role={m.role}
      aria-label={m.role === "user" ? t.you : t.agent}>
      <div className="body" dir="auto">{m.text}</div>
      <CopyAction text={m.text} t={t}/>
    </article>)}
  </div>;
});

function Transcript({row, history, slots, t}: {row: Row; history: History; slots: Slots; t: Labels}) {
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
    const measure = () => {
      // Overlay scrollbars take no space. Align the composer to the actual reading pane.
      area.parentElement?.style.setProperty("--chat-lane-inset-end",(area.offsetWidth-area.clientWidth)+"px");
      checkJump();
    };
    const checkJump = () => setJump(area.scrollHeight - area.clientHeight - area.scrollTop > 96);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    area.addEventListener("scroll", checkJump, {passive:true});
    return () => {
      area.removeEventListener("scroll", checkJump);
      observer.disconnect();
      slots.set(row.id, {draft:input.value, top:area.scrollTop,
        start:input.selectionStart, end:input.selectionEnd});
    };
  },[row.id,status,slot,slots]);

  if (status !== "ready") return <Notice loading={status === "loading"} label={t[status]} t={t}
    retry={status === "loading" ? undefined : () => retry(v => v + 1)} />;
  return <div className="thread">
    <div className="timeline" ref={timeline} role="region" tabIndex={0} aria-label={t.messages}>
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

export function App({history, sample = false}: {history:History;sample?:boolean}) {
  const [language,setLanguage] = useState<"es"|"en">(() => navigator.language.startsWith("es") ? "es" : "en");
  const t = catalogue[language];
  const [narrow,setNarrow] = useState(() => matchMedia(mobile).matches);
  const [drawer,setDrawer] = useState(false);
  const [collapsed,setCollapsed] = useState(false);
  const [details,setDetails] = useState(false);
  const [rows,setRows] = useState<Row[]>([]);
  const [query,setQuery] = useState("");
  const [id,select] = useState<string>();
  const [attempt,retry] = useState(0);
  const [state,setState] = useState<"loading"|"error"|"ready">("loading");
  const [slots] = useState<Slots>(() => new Map());
  const [filter,setFilter] = useState<Filter>("allThreads");
  const selected = rows.find(row => row.id === id);
  const visible = rows.filter(row => matches(row,query,filter));
  useLayoutEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.style.setProperty("--sidebar-width", resolveInitialThreadSidebarWidth(null)+"px");
  }, [language]);
  useEffect(() => {
    const media = matchMedia(mobile);
    const resize = () => {setNarrow(media.matches); setDrawer(false); setDetails(false);};
    media.addEventListener("change",resize);
    return () => media.removeEventListener("change",resize);
  },[]);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    setState("loading");
    history.list(signal).then(data => {
      if (signal.aborted) return;
      setRows(data);
      select(data[0]?.id);
      setState("ready");
    },() => {if (!signal.aborted) setState("error");});
    return () => controller.abort();
  }, [history,attempt]);
  const toggleSidebar = () => narrow ? setDrawer(!drawer) : setCollapsed(!collapsed);
  const sidebar = <nav data-app-sidebar="" aria-label={t.conversations}>
    <div className="brand"><img alt="" src="./assets/huo.svg" width="21" height="21"/>Huo
      <Tool label={t.close} onClick={toggleSidebar}>{narrow ? <X/> : <PanelLeft/>}</Tool>
    </div>
    <ConversationSearch query={query} setQuery={setQuery} filter={filter} setFilter={setFilter}/>
    <div className="rows">
      {visible.map(row => <button key={row.id} type="button" data-sidebar-row={row.id}
        aria-current={row.id === id ? "page" : undefined} onClick={() => {select(row.id);setDrawer(false);}}>
        <span><Folder size={13}/><span dir="auto">{row.project || t.unknown}</span>
          <MessageSquare size={13}/>{row.count}</span>
        <strong dir="auto">{row.title || t.empty}</strong>
        <span>{providers[row.agent] ?? row.agent}<span dir="auto">{row.model}</span></span>
      </button>)}
      {(query || filter !== "allThreads") && !visible.length && <p role="status">{t.none}</p>}
    </div>
    <footer><span><LockKeyhole size={13}/>{sample ? t.offline : t.readOnly}</span>
      <Tool label={t.language} onClick={() => setLanguage(language === "es" ? "en" : "es")}><Globe/></Tool>
      <AppearancePanel t={t}/>
    </footer>
  </nav>;
  const panel = selected && <aside aria-label={t.details}>
    <h2>{t.details}<Tool label={t.close} onClick={() => setDetails(false)}><X/></Tool></h2>
    <dl>{[[t.project,selected.project],[t.provider,providers[selected.agent] ?? selected.agent],
      [t.model,selected.model],[t.messages,String(selected.count)]].map(([key,val]) =>
        <div key={key}><dt>{key}</dt><dd dir="auto">{val || t.unknown}</dd></div>)}</dl>
  </aside>;
  return <CSPProvider disableStyleElements><LabelsContext value={t}><TooltipProvider><div className="workspace">
    {!narrow && !collapsed && sidebar}
    <main>
      <header>
        {(narrow || collapsed) && <Tool label={t.open} onClick={toggleSidebar}><PanelLeft/></Tool>}
        {selected?.project && <span className="crumb"><Folder size={14}/><bdi>{selected.project}</bdi><b>/</b></span>}
        <h1 dir="auto">{selected?.title || t.conversations}</h1>
        <span className="lock"><LockKeyhole size={13}/><span>{t.readOnly}</span></span>
        <QuickSwitch rows={rows} selected={id} onSelect={next => {
          select(next);
          setQuery("");
          setFilter("allThreads");
          setDrawer(false);
        }}/>
        <Tool label={t.details} disabled={!selected} active={details} onClick={() => setDetails(!details)}><PanelRight/></Tool>
      </header>
      {selected ? <Transcript key={selected.id} row={selected} history={history} slots={slots} t={t}/> :
        <Notice loading={state === "loading"} t={t} label={state === "ready" ? t.noThreads : t[state]}
          retry={state === "error" ? () => retry(v => v+1) : undefined} />}
    </main>
    {!narrow && details && panel}
    {narrow && <>
      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetPopup className="drawer" side="left" showCloseButton={false} aria-label={t.conversations}>
          {sidebar}
        </SheetPopup>
      </Sheet>
      <Sheet open={details} onOpenChange={setDetails}>
        <SheetPopup className="drawer" side="right" showCloseButton={false} aria-label={t.details}>
          {panel}
        </SheetPopup>
      </Sheet>
    </>}
  </div></TooltipProvider></LabelsContext></CSPProvider>;
}
