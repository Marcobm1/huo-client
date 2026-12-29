import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from "react";
import {ArrowLeft,ArrowUpRight,Bell,BellRing,BookOpen,Check,ChevronRight,ClipboardCheck,
  FileCheck2,Inbox,Lightbulb,MessageSquare,NotebookPen,PanelTop,Plus,RefreshCw,
  Search,ShieldCheck,Sparkles,Trash2,Undo2,X,Zap} from "lucide-react";
import type {Row} from "./adapter";
import {useLabels} from "./controlsContext";
import {ProjectMark} from "./Frame";
import {ProviderMark} from "./ProviderMark";
import type {HelperBook,Scope} from "./helperBook";
import {validNote,type HelperId,type HelperSnapshot} from "./helperWorkspace";
import type {InboxBook} from "./inboxBook";
import type {Place} from "./routes";
import {Button} from "./source/button";
import {HelperRow} from "./source/HelperRow";
import {HelperNotes} from "./source/HelperNotes";
import {Input} from "./source/input";
import {SettingsGroup} from "./source/SettingsGroup";
import {Switch} from "./source/switch";
import {ThreadDetailsSection} from "./source/ThreadDetailsSection";
import {workspaceAreaProps} from "./source/workspaceFocus";

type Labels=ReturnType<typeof useLabels>;
type Props={book:HelperBook;inbox?:InboxBook;id?:string;go:(place:Place)=>void;rows:Row[]};
type Section="home"|"memory"|"skills"|"shift";
const tabs=[
  ["home","hpHome",PanelTop],["memory","hpMemory",NotebookPen],
  ["skills","hpSkills",Zap],["shift","hpShift",ShieldCheck],
] as const;
const helpers=["reviewer","writer"] as const;
const fold=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").trim().toLowerCase();

function profile(t:Labels,id:HelperId){
  return id==="reviewer" ? {
    name:t.hpReviewer,project:"Atlas",icon:ClipboardCheck,model:"Astra",agent:"codex",
    job:t.hpReviewerJob,description:t.hpReviewerShort,chat:"pilot-a",conversation:t.hpLayoutChat,
    suggestion:t.hpReviewNote,shift:t.hpReviewRule,check:t.hpCheckUI,notice:t.hpReviewNotice,
    skills:[["focus",t.hpFocus,t.hpFocusInfo],["contrast",t.hpContrast,t.hpContrastInfo]],
  } : {
    name:t.hpWriter,project:"Beacon",icon:BookOpen,model:"Neon",agent:"gemini",
    job:t.hpWriterJob,description:t.hpWriterShort,chat:"guide",conversation:t.hpGuideChat,
    suggestion:t.hpWriteNote,shift:t.hpWriteRule,check:t.hpCheckDocs,notice:t.hpWriteNotice,
    skills:[["links",t.hpLinks,t.hpLinksInfo],["headings",t.hpHeadings,t.hpHeadingsInfo]],
  };
}
type Panel={scope:Scope;data:HelperSnapshot;info:ReturnType<typeof profile>;blocked:boolean};
type Kind="suggestion"|"shift";
function Decision({panel,kind}:{panel:Panel;kind:Kind}) {
  const {scope,data,info,blocked}=panel;
  const t=useLabels();
  const status=data[kind];
  const decide=(value:HelperSnapshot[Kind])=>scope.change(data,{action:"decide",kind,value});
  const Icon=kind==="shift"?ShieldCheck:NotebookPen;
  return <div className="hp-choice" data-helper-decision={kind}>
    <div className="hp-label"><Icon/>{kind==="shift"?t.hpShiftTitle:t.hpProposed}</div>
    {status!=="dismissed" && <p>{info[kind]}</p>}
    {status==="pending" ? <>
      <small>{kind==="shift"?t.hpShiftInfo:t.hpScope.replace("{name}",info.name)}</small>
      <div className="hp-actions">
        <Button size="compact" variant="outline" disabled={blocked} onClick={()=>decide("kept")}><Check/>{t.hpRemember}</Button>
        <Button size="compact" variant="ghost-muted" disabled={blocked} onClick={()=>decide("dismissed")}>{t.ibDismiss}</Button>
      </div>
    </> : <div className="hp-actions" role="status">
      <span>{status==="kept"?t.hpKept:t.ibDismissed}</span>
      <Button size="compact" variant="ghost" disabled={blocked} onClick={()=>decide("pending")}><Undo2/>{t.undo}</Button>
    </div>}
  </div>;
}

// The same inbox decision must never be copied into a second queue.
function Proposal({book,go}:{book:InboxBook;go:Props["go"]}){
  const t=useLabels();
  const {data,busy,error}=useSyncExternalStore(book.subscribe,book.get);
  const item=data?.items.find(i=>i.id==="proposal");
  if(error) return <div role="alert" className="hp-actions">{error==="conflict"?t.ibConflict:t.ibFailed}
    <Button size="compact" variant="outline" onClick={book.retry}>{t.retry}</Button></div>;
  if(!data || !item) return <p role="status">{t.loading}</p>;
  const send=(action:"dismiss"|"restore"|"accept")=>book.send({action,id:"proposal",revision:data.revision});
  const later=item.until>data.now;
  return <div className="hp-choice" data-helper-proposal="">
    <div className="hp-label"><Lightbulb/>{t.ibProposalTitle}</div>
    {!item.result && !later && <><p>{t.ibProposalDetail}</p><small>{t.ibProposalNote}</small></>}
    <div className="hp-actions">
      {item.result || later ? <>
        <span role="status">{later?t.ibLater:item.result==="accept"?t.ibAccepted:t.ibDismissed}</span>
        {item.result==="dismiss" && <Button size="compact" disabled={busy} variant="ghost" onClick={()=>send("restore")}><Undo2/>{t.undo}</Button>}
      </> : <>
        <Button size="compact" disabled={busy} variant="outline" onClick={()=>send("accept")}><Check/>{t.ibAccept}</Button>
        <Button size="compact" disabled={busy} variant="ghost-muted" onClick={()=>send("dismiss")}>{t.ibDismiss}</Button>
      </>}
      <Button size="compact" variant="ghost-muted" onClick={()=>go({view:"inbox",id:"proposal"})}><Inbox/>{t.inbox}<ArrowUpRight/></Button>
    </div>
  </div>;
}

function Notes({panel}:{panel:Panel}){
  const {info,data,scope,blocked}=panel;
  const t=useLabels();
  const [text,setText]=useState(scope.draft.text);
  const [recent,setRecent]=useState("");
  const input=useRef<HTMLInputElement>(null);
  const trimmed=text.trim();
  const error=data.notes.length>=20 ? t.hpFull : text && !validNote(trimmed) ? t.hpInvalid :
    data.notes.some(note=>note.text===trimmed) ? t.hpDuplicate : "";
  async function submit(){
    if(blocked || !trimmed || error) return;
    if(await scope.change(data,{action:"note",text:trimmed})){
      setText(scope.draft.text);
      input.current?.focus();
    }
  }
  const manual=(removed:boolean)=>data.notes.filter(n=>n.removed===removed).map(n=>({
    key:n.id,body:n.text,source:t.hpManual,removed,manual:true,
    act:async()=>{
      if(await scope.change(data,{action:removed?"restore":"remove",id:n.id})) setRecent(removed?"":n.id);
    },
  }));
  const saved=(["suggestion","shift"] as const).filter(k=>data[k]==="kept").map(k=>({
    key:k,body:info[k],source:k==="shift"?t.hpShift:t.hpProposed,removed:false,manual:false,
    act:()=>scope.change(data,{action:"decide",kind:k,value:"pending"}),
  }));
  const active=[...saved,...manual(false)],removed=manual(true);
  function list(items:typeof active){
    return <HelperNotes notes={items.map((entry,i)=>({marker:String(i+1),note:
      <div className="hp-note" data-helper-note={entry.key}>
        <div><p dir="auto">{entry.body}</p><small>{entry.source}</small></div>
        <Button size="icon-sm" variant="ghost-muted" disabled={blocked} onClick={entry.act}
          aria-label={entry.removed?t.hpRestore:entry.manual?t.hpRemove:t.undo}
          title={entry.removed?t.hpRestore:entry.manual?t.hpRemove:t.undo}>
          {entry.removed || !entry.manual?<Undo2/>:<Trash2/>}
        </Button>
      </div>}))}/>;
  }
  return <div className="hp-body">
    <form className="hp-compose" onSubmit={event=>{event.preventDefault();void submit();}}>
      <label htmlFor="hp-new">{t.hpNewNote}</label>
      <Input id="hp-new" ref={input} placeholder={t.hpNoteHint} value={text}
        aria-invalid={!!error} aria-describedby="hp-help"
        onChange={event=>{scope.draft.text=event.target.value;setText(scope.draft.text);}}/>
      <div className="hp-actions">
        <small id="hp-help">{error || t.hpOnly.replace("{name}",info.name)}</small>
        <Button size="sm" type="submit" disabled={blocked || !!error || !trimmed}><Plus/>{t.hpSave}</Button>
      </div>
    </form>
    <h3>{t.pjNotes}<span>{active.length}</span></h3>
    {active.length?list(active):<p className="hp-dim">{t.hpNoNotes}</p>}
    {removed.some(n=>n.key===recent) && <div role="status" className="hp-actions">
      <span>{t.hpRemoved} · {removed.length}</span>
      <Button size="compact" variant="outline" disabled={blocked} onClick={removed.find(n=>n.key===recent)?.act}><Undo2/>{t.undo}</Button>
    </div>}
    {!!removed.length && <details><summary>{t.hpRemoved} · {removed.length}</summary>{list(removed)}</details>}
  </div>;
}

function Skills({panel}:{panel:Panel}){
  const t=useLabels();
  const {info,data,blocked,scope}=panel;
  return <div className="hp-body">
    <h3>{t.hpSkills}<span>{data.skills.length} / {info.skills.length}</span></h3>
    <p className="hp-dim">{t.hpSkillHint}</p>
    <SettingsGroup>{info.skills.map(([id,title,body])=>
      <div key={id} className="hp-skill" data-slot="settings-row">
        <div><label htmlFor={"hp-"+id}>{title}</label><p id={"hp-desc-"+id}>{body}</p></div>
        <Switch id={"hp-"+id} aria-label={title} aria-describedby={"hp-desc-"+id}
          disabled={blocked} checked={data.skills.includes(id)}
          onCheckedChange={enabled=>scope.change(data,{action:"skill",id,enabled})}/>
      </div>)}
    </SettingsGroup>
  </div>;
}

function Summary({panel,go,section,select,thread}:{panel:Panel;go:Props["go"];section:Section;
  select:(key:Section)=>void;thread?:Row}){
  const t=useLabels();
  const {info,data,blocked,scope}=panel;
  const [notice,show]=useState(false);
  useEffect(()=>{if(!data.alerts)show(false);},[data.alerts]);
  const count=data.notes.filter(n=>!n.removed).length+Number(data.suggestion==="kept")+Number(data.shift==="kept");
  return <aside className="hp-aside" aria-label={t.hpContext}>
    <ThreadDetailsSection headingId="hp-context" title={t.hpContext}>
      <button className="hp-link" onClick={()=>go({view:"projects",project:info.project})}>
        <ProjectMark small name={info.project}/><span>{info.project}</span><ArrowUpRight/>
      </button>
      {thread && <button className="hp-link" title={t.hpRecent} onClick={()=>go({view:"chat",id:thread.id})}>
        <MessageSquare/><span>{info.conversation}</span><ArrowUpRight/>
      </button>}
      <button className="hp-link" aria-current={section==="memory"?"page":undefined} onClick={()=>select("memory")}>
        <NotebookPen/><span>{t.pjNotes}</span>{count}<ChevronRight/>
      </button>
      <button className="hp-link" aria-current={section==="skills"?"page":undefined} onClick={()=>select("skills")}>
        <Zap/><span>{t.hpSkills}</span>{data.skills.length}<ChevronRight/>
      </button>
      {info.skills.filter(([id])=>data.skills.includes(id)).map(([id,title])=>
        <div className="hp-enabled" key={id}><Check/>{title}</div>)}
    </ThreadDetailsSection>
    <ThreadDetailsSection headingId="hp-alerts" title={t.ibList}>
      <div className="hp-toggle">
        <label htmlFor="hp-alert"><Bell/>{t.hpAlert}</label>
        <Switch id="hp-alert" checked={data.alerts} disabled={blocked} aria-label={t.hpAlert}
          aria-describedby="hp-alert-help" onCheckedChange={enabled=>scope.change(data,{action:"alerts",enabled})}/>
      </div>
      <small id="hp-alert-help">{t.hpAlertHelp}</small>
      {data.alerts && <Button variant="ghost-muted" size="compact" disabled={blocked || notice}
        onClick={()=>show(true)}><BellRing/>{t.hpReminder}</Button>}
      {data.alerts && notice && <div className="hp-notice" role="status">
        <BellRing/><span>{info.notice}</span>
        <Button size="icon-sm" variant="ghost" aria-label={t.close} onClick={()=>show(false)}><X/></Button>
      </div>}
    </ThreadDetailsSection>
  </aside>;
}

function Home({scope,inbox,section,go,rows,select,back}:{scope:Scope;section:Section;select:(key:Section)=>void;
  back:()=>void} & Pick<Props,"go"|"inbox"|"rows">){
  const t=useLabels();
  const {data,busy,error}=useSyncExternalStore(scope.subscribe,scope.get);
  const info=profile(t,scope.helper);
  const pane=useRef<HTMLDivElement>(null);
  const toolbar=useRef<HTMLDivElement>(null);
  useEffect(scope.refresh,[scope]);
  useLayoutEffect(()=>{pane.current?.scrollTo(0,0);},[section]);
  const panel=data && {info,scope,data,blocked:!!busy || error==="hpFailed"};
  const thread=rows.find(row=>row.id===info.chat && row.project===info.project);
  return <section className="hp-page" aria-label={info.name} data-helper={scope.helper}>
    <header className="hp-heading">
      <Button data-helper-back="" size="icon-sm" variant="ghost" aria-label={t.hpBack} onClick={back}><ArrowLeft/></Button>
      <span className="hp-icon"><info.icon/></span>
      <div><h2>{info.name}</h2><div className="hp-meta"><ProjectMark name={info.project} small/>{info.project}
        <span>·</span><ProviderMark agent={info.agent}/>{info.model}</div></div>
      <Button size="icon-sm" disabled={busy} variant="ghost-muted" title={t.prRefresh} aria-label={t.prRefresh}
        onClick={scope.refresh}><RefreshCw/></Button>
    </header>
    <div className="tk-tabs hp-tabs" role="group" aria-label={t.hpTabs} ref={toolbar}
      onKeyDown={event=>{
        if(!["ArrowLeft","ArrowRight","Home","End"].includes(event.key)) return;
        event.preventDefault();
        const index=tabs.findIndex(([key])=>key===section);
        const next=event.key==="Home"?0:event.key==="End"?tabs.length-1:
          (index+(event.key==="ArrowLeft"?-1:1)+tabs.length)%tabs.length;
        toolbar.current?.querySelectorAll("button")[next].focus();
        select(tabs[next][0]);
      }}>
      {tabs.map(([key,label,Icon])=>
        <button key={key} aria-pressed={section===key} data-helper-tab={key} onClick={()=>select(key)}>
          <Icon/>{t[label]}</button>)}
    </div>
    <div className="hp-scroll" ref={pane}>
      {error && <div className="hp-error hp-actions" role="alert">{t[error]}
        <Button size="compact" variant="outline" disabled={busy} onClick={scope.refresh}>{t.retry}</Button></div>}
      {!panel ? !error && <p className="notice" role="status">{t.loading}</p> :
        <div className="hp-split">
          {section==="memory" ? <Notes panel={panel}/> : section==="skills" ? <Skills panel={panel}/> :
            section==="shift" ? <div className="hp-body">
              <h3>{t.hpShift}</h3>
              <SettingsGroup><Decision panel={panel} kind="shift"/></SettingsGroup>
              <h3>{t.hpRecorded}</h3>
              <HelperNotes notes={[{marker:"1",note:<div className="hp-log">
                <div className="hp-label"><FileCheck2/>{t.hpCheck}</div>
                <p>{info.check}</p>
                <code>{scope.helper==="reviewer"?"tests/task-layout.spec.ts":"tests/guide-links.spec.ts"}</code>
              </div>}]}/>
            </div> :
            <div className="hp-body">
              <h3>{t.hpJob}</h3><p>{info.job}</p>
              <h3>{t.hpSuggestions}</h3>
              <SettingsGroup>
                {scope.helper==="reviewer" && inbox && <Proposal book={inbox} go={go}/>}
                <Decision panel={panel} kind="suggestion"/>
              </SettingsGroup>
              <button className="hp-link hp-shift" onClick={()=>select("shift")}>
                <ShieldCheck/><span>{t.hpShift}</span>
                {panel.data.shift==="pending"?<Sparkles/>:panel.data.shift==="kept"?t.hpKept:t.ibDismissed}<ChevronRight/>
              </button>
            </div>}
          <Summary panel={panel} section={section} select={select} go={go} thread={thread}/>
        </div>}
    </div>
  </section>;
}

export function Helpers({book,inbox,rows,id,go}:Props){
  const t=useLabels();
  const root=useRef<HTMLDivElement>(null);
  const field=useRef<HTMLInputElement>(null);
  const last=useRef<HelperId|undefined>(undefined);
  const [query,search]=useState("");
  const [narrow,setNarrow]=useState(true);
  const [scope="reviewer",tab]=id?.split("-")??[];
  const active=scope==="writer"?"writer":"reviewer";
  const section=tabs.find(([key])=>tab===key)?.[0]??"home";
  const visible=helpers.filter(key=>{
    const p=profile(t,key);
    return fold([p.name,p.project,p.description,p.model].join(" ")).includes(fold(query));
  });
  const detail=!!id || !narrow;
  const select=(key:HelperId,part:Section="home")=>go({view:"helpers",id:key+(part==="home"?"":"-"+part)});
  function back(){go({view:"helpers"});}
  useLayoutEffect(()=>{
    const el=root.current!;
    const size=new ResizeObserver(()=>setNarrow(el.clientWidth<760));
    size.observe(el);
    setNarrow(el.clientWidth<760);
    return ()=>size.disconnect();
  },[]);
  useLayoutEffect(()=>{
    if(narrow && id) root.current?.querySelector<HTMLButtonElement>("[data-helper-back]")?.focus();
    if(!id && last.current && narrow){
      const target=root.current?.querySelector<HTMLButtonElement>('[data-subagent-panel-row="'+last.current+'"] button');
      (target??field.current)?.focus();
    }
    last.current=id ? active : undefined;
  },[active,narrow,!!id]);
  return <div className="hp-root" ref={root} data-narrow={narrow} {...workspaceAreaProps("helpers",10,t.helpers)}
    onKeyDown={event=>{
      if(event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if(event.key==="Escape" && event.target===field.current){search("");return;}
      if(event.target instanceof HTMLInputElement) return;
      if(event.key==="Escape" && narrow && id){event.preventDefault();back();}
      if(event.key==="/" && !(narrow && id)){event.preventDefault();field.current?.focus();}
    }}>
    <section className="hp-list" aria-label={t.helpers} hidden={narrow && !!id}>
      <div className="hp-find"><Search/><Input size="sm" type="search" aria-label={t.hpFind}
        ref={field} placeholder={t.hpFind} value={query} onChange={event=>search(event.target.value)}
        onKeyDown={event=>{if(event.key==="Enter" && visible.length)select(visible[0]);}}/></div>
      <div className="hp-group">{t.helpers}<span>{visible.length}</span></div>
      {!visible.length && <div className="hp-none" role="status">{t.hpNone}
        <Button size="compact" variant="ghost" onClick={()=>search("")}>{t.hpReset}</Button></div>}
      {visible.map(key=>{
        const info=profile(t,key);
        return <HelperRow key={key} rowId={key} avatar={<span className="hp-icon"><info.icon/></span>}
          title={info.name} meta={<><ProjectMark name={info.project} small/>{info.project}<span>·</span>
            <ProviderMark agent={info.agent}/>{info.model}</>}
          triggerProps={{"aria-current":detail && active===key?"page":undefined,onClick:()=>select(key)}}
          endAccessory={narrow?<ChevronRight size={15}/>:undefined}/>;
      })}
    </section>
    {detail && <Home key={active} scope={book[active]} go={go} rows={rows} section={section}
      inbox={inbox} select={part=>select(active,part)} back={back}/>}
  </div>;
}
