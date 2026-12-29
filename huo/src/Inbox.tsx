import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from "react";
import {AlarmClock,ArrowLeft,ArrowUpRight,BellPlus,Bot,Check,CheckCheck,ChevronRight,CircleCheck,
  CircleHelp,Inbox,Mail,MailOpen,MessageSquare,RefreshCw,ShieldCheck,Undo2,Users,X} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {Input} from "./source/input";
import {Kbd} from "./source/kbd";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {inboxClasses as css,scrollReading,workflowInboxNext,workflowInboxStep} from "./source/inboxList";
import {Tool} from "./Controls";
import {ProjectMark} from "./Frame";
import type {InboxBook} from "./inboxBook";
import type {InboxId,InboxItem,InboxRequest,InboxSnapshot} from "./inboxWorkspace";
import type {Place} from "./routes";

type Props={book:InboxBook;go:(place:Place)=>void};
type Labels=ReturnType<typeof useLabels>;
type Action=Extract<InboxRequest,{id:InboxId}>["action"];
const pending=(row:InboxItem)=>!row.result && ["permission","proposal","question"].includes(row.id);
const fresh=(data:InboxSnapshot)=>data.items.filter(row=>!row.seen && row.until<=data.now).length;

export function InboxBadge({book,open,active}:{book:InboxBook;open:()=>void;active:boolean}) {
  const t=useLabels();
  const {data,error}=useSyncExternalStore(book.subscribe,book.get);
  const unread=data && fresh(data);
  return <div className="ib-badge" data-unread={unread}>
    <Tool active={active} label={unread?t.ibCount.replace("%s",String(unread)):t.inbox} onClick={open}>
      <Inbox/>{(!!unread || error) && <span aria-hidden="true">{error?"!":unread}</span>}
    </Tool>
  </div>;
}

export function InboxAlert({book,go}:Props) {
  const t=useLabels();
  const {alert,data,busy}=useSyncExternalStore(book.subscribe,book.get);
  const [visible,setVisible]=useState(!document.hidden);
  useEffect(()=>{
    const sync=()=>setVisible(!document.hidden);
    document.addEventListener("visibilitychange",sync);
    return ()=>document.removeEventListener("visibilitychange",sync);
  },[]);
  useEffect(()=>{
    if(!alert || !visible) return;
    const timeout=setTimeout(book.close,10000);
    return ()=>clearTimeout(timeout);
  },[book,alert,visible]);
  if(!alert || !visible || !data) return null;
  return <div className="ib-alert" role="status" data-inbox-alert="">
    <Button size="sm" variant="ghost" disabled={busy} aria-label={t.ibGo} onClick={()=>{
      book.close();
      go({view:"inbox",id:"arrival"});
      void book.send({action:"seen",id:"arrival",revision:data.revision});
    }}><MessageSquare/>{t.ibNotify}<ChevronRight/></Button>
    <Tool label={t.close} onClick={book.close}><X/></Tool>
  </div>;
}

// The snapshot supplies only fixed identifiers. A label, a query parameter or an
// incoming notification cannot supply an action, a command or a destination.
function describe(t:Labels,id:InboxId) {
  const chat=(id:string)=>({view:"chat",id} as const);
  switch(id) {
    case "permission":return {title:t.ibPermissionTitle,detail:t.ibPermissionDetail,kind:t.decisionPermission,
      icon:ShieldCheck,link:chat("pilot-a"),age:"1m"};
    case "question":return {title:t.ibQuestionTitle,detail:t.ibQuestionDetail,kind:t.decisionQuestion,
      icon:CircleHelp,link:chat("pilot-b"),age:"4m"};
    case "proposal":return {title:t.ibProposalTitle,detail:t.ibProposalDetail,kind:t.ibIdea,
      icon:Bot,link:{view:"projects",project:"Atlas"} as const,age:"12m"};
    case "task":return {title:t.ibTaskTitle,detail:t.ibTaskDetail,kind:t.diffTask,
      icon:CircleCheck,link:{view:"tasks",id:"pilot-review"} as const,age:"26m"};
    case "reply":return {title:t.ibReplyTitle,detail:t.ibReplyDetail,kind:t.ibAnswer,
      icon:MessageSquare,link:chat("pilot-b"),age:"1h"};
    case "debate":return {title:t.ibDebateTitle,detail:t.ibDebateDetail,kind:t.hallTitle,
      icon:Users,link:{view:"townhall",id:"navigation"} as const,age:"2h"};
    case "arrival":return {title:t.ibNotify,detail:t.ibArrivalDetail,kind:t.ibAnswer,
      icon:MessageSquare,link:chat("pilot-a"),age:t.now};
  }
}
function outcome(t:Labels,row:InboxItem) {
  return {"":"",allow:t.ibAllowed,deny:t.ibDenied,compact:t.ibCompact,wide:t.ibWide,
    accept:t.ibAccepted,dismiss:t.ibDismissed}[row.result];
}

function Detail({row,sleeping,back,act,busy,open,helpers}:{
  helpers:boolean;
  row:InboxItem;sleeping:boolean;back:()=>void;act:(action:Action)=>void;busy:boolean;open:(place:Place)=>void;
}){
  const t=useLabels();
  const {title,detail,kind,link,age}=describe(t,row.id);
  const result=outcome(t,row);
  const mark=row.seen?t.ibMarkUnread:t.ibRead;
  const time=new Date(row.until).toLocaleTimeString(document.documentElement.lang,{hour:"2-digit",minute:"2-digit"});
  return <>
    <div className={css.heading+" ib-heading"}>
      <Button data-inbox-back="" size="icon-sm" variant="ghost" aria-label={t.ibBack} onClick={back}><ArrowLeft/></Button>
      <div className="min-w-0 flex-1">
        <h2 className="text-sm leading-5 font-semibold break-words">{title}</h2>
        <div className="ib-meta"><span>{kind}</span><ProjectMark name="Atlas" small/>Atlas<span>{age}</span></div>
      </div>
      <Button size="icon-sm" variant="ghost" disabled={busy} title={mark} aria-label={mark}
        onClick={()=>act(row.seen?"unread":"seen")}>{row.seen?<Mail/>:<MailOpen/>}</Button>
    </div>
    <div className="ib-reader" tabIndex={0} role="region" aria-label={t.ibPreview}>
      <div className={css.body}>
        <p>{detail}</p>
        {row.id==="permission" && <>
          <pre dir="ltr"><code>git status --short</code></pre>
          <p className="ib-note">{t.ibPermissionScope}</p>
        </>}
        {row.id==="proposal" && !result && <p className="ib-note">{t.ibProposalNote}</p>}
        <Button size="compact" variant="ghost-muted" disabled={busy} className="ib-link" onClick={()=>open(link)}>
          <ArrowUpRight/>{link.view==="tasks"?t.ibTaskLink:link.view==="projects"?t.projects:link.view==="townhall"?t.townhall:t.openChat}
        </Button>
        {row.id==="proposal" && helpers && <Button size="compact" variant="ghost-muted" disabled={busy}
          onClick={()=>open({view:"helpers",id:"reviewer"})}><Bot/>{t.hpReviewerLink}</Button>}
        {sleeping && <p className="ib-outcome"><AlarmClock size={15}/>{t.ibUntil.replace("{time}",time)}</p>}
        {result && <p className="ib-outcome" role="status"><Check size={15}/>{result}</p>}
        <div className="ib-actions">
          {row.result==="dismiss" && <Button size="sm" variant="outline" disabled={busy} onClick={()=>act("restore")}><Undo2/>{t.undo}</Button>}
          {sleeping ? <Button size="sm" variant="outline" disabled={busy} onClick={()=>act("wake")}><Inbox/>{t.ibWake}</Button> :
            !result && <>
              {row.id==="permission" && <>
                <Button size="sm" variant="outline" disabled={busy} onClick={()=>act("deny")}>{t.decisionDeny}</Button>
                <Button size="sm" disabled={busy} onClick={()=>act("allow")}><Check/>{t.decisionAllow}</Button>
              </>}
              {row.id==="question" && <>
                <Button size="sm" variant="outline" disabled={busy} onClick={()=>act("compact")}>{t.ibCompact}</Button>
                <Button size="sm" variant="outline" disabled={busy} onClick={()=>act("wide")}>{t.ibWide}</Button>
              </>}
              {row.id==="proposal" && <>
                <Button size="sm" variant="outline" disabled={busy} onClick={()=>act("dismiss")}>{t.ibDismiss}</Button>
                <Button size="sm" disabled={busy} onClick={()=>act("accept")}><Check/>{t.ibAccept}</Button>
              </>}
              {(row.id==="question" || row.id==="proposal") &&
                <Button size="sm" variant="ghost-muted" disabled={busy} onClick={()=>act("snooze")}><AlarmClock/>{t.ibSnooze}</Button>}
            </>}
        </div>
      </div>
    </div>
  </>;
}

type Filter="ibFocus"|"ibAll"|"ibLater";
export function InboxPage({book,go,id,helpers}:Props & {id?:string;helpers:boolean}) {
  const t=useLabels();
  const {data,error,busy}=useSyncExternalStore(book.subscribe,book.get);
  const [filter,setFilter]=useState<Filter>("ibFocus");
  const [query,setQuery]=useState("");
  const [cursor,setCursor]=useState<string>();
  const root=useRef<HTMLDivElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const search=useRef<HTMLInputElement>(null);
  const entry=useRef<string>(undefined);
  const [narrow,setNarrow]=useState(true);
  useLayoutEffect(()=>{
    const el=root.current!;
    const size=new ResizeObserver(()=>setNarrow(el.clientWidth<760));
    size.observe(el);
    setNarrow(el.clientWidth<760);
    return ()=>size.disconnect();
  },[]);
  const rows=data?.items??[];
  const now=data?.now??0;
  const matching=rows.filter(row=>{
    const {title,kind}=describe(t,row.id);
    return (kind+" "+title).toLowerCase().includes(query.trim().toLowerCase());
  });
  const visible=matching.filter(row=>filter==="ibAll" || (filter==="ibLater"?row.until>now:
    row.until<=now && (!row.seen || pending(row) || row.id===id)));
  const selected=rows.find(row=>row.id===id) ?? visible.find(row=>row.id===cursor) ?? visible[0];
  const queue=visible.map(row=>({key:row.id}));
  const detail=narrow && !!id;
  useLayoutEffect(()=>{
    if(!data) return;
    if(id && entry.current!==id) {setQuery("");setFilter("ibAll");}
    entry.current=id;
    if(detail) root.current?.querySelector<HTMLButtonElement>("[data-inbox-back]")?.focus();
    else if(document.activeElement!==search.current) list.current?.focus();
  },[id,detail,!!data]);
  useLayoutEffect(()=>{
    if(!detail) list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({block:"nearest"});
  },[selected?.id,detail,filter]);
  function back(){
    go({view:"inbox"});
    list.current?.focus();
  }
  function choose(row:InboxItem){
    if(!data || busy) return;
    setCursor(row.id);
    entry.current=row.id;
    go({view:"inbox",id:row.id});
    if(!row.seen) void book.send({action:"seen",id:row.id,revision:data.revision});
  }
  function move(key:string|undefined){
    setCursor(key);
    if(id) go({view:"inbox"});
  }
  function selectFilter(value:Filter){
    setFilter(value);
    setQuery("");
    move(undefined);
  }
  async function act(action:Action){
    if(!data || !selected || busy) return;
    const ok=await book.send({action,id:selected.id,revision:data.revision});
    if(!ok || !root.current || entry.current!==id) return;
    if(action==="snooze" || action==="wake"){
      move(workflowInboxNext(queue,selected.id,()=>true)??undefined);
      list.current?.focus();
    } else if(action!=="unread" && (action!=="seen" || !pending(selected))){
      setFilter("ibAll");
      setCursor(selected.id);
    }
  }
  const problem=error && <div role="alert" className="ib-problem">
    {error==="conflict"?t.ibConflict:t.ibFailed}
    <Button variant="outline" size="compact" onClick={book.retry}><RefreshCw/>{t.retry}</Button>
  </div>;
  return <div ref={root} className="ib-root" data-narrow={narrow} {...workspaceAreaProps("inbox",10,t.inbox)}
    onKeyDown={e=>{
      if(e.defaultPrevented || e.nativeEvent.isComposing || e.ctrlKey || e.metaKey || e.altKey || !(e.target instanceof HTMLElement)) return;
      if(e.key==="Escape") {
        if(query) setQuery("");
        else {back();list.current?.focus();}
        e.preventDefault();
      } else if(e.target!==search.current && e.key==="/" && !detail) {
        e.preventDefault();search.current?.focus();
      } else if(e.target.matches(".ib-reader") && scrollReading(e.target,e.nativeEvent)) e.preventDefault();
    }}>
    {problem}
    {!data ? !error && <p role="status" className="notice">{t.loading}</p> :
    <div className="ib-split" aria-busy={!!busy}>
      <section hidden={detail} className={css.pane+" ib-pane"} aria-label={t.ibList}>
        <div className={css.tools+" ib-tools"}>
          <div className="min-w-0 flex-1">
            <Input ref={search} type="search" size="sm" value={query} aria-label={t.ibFilter}
              placeholder={t.ibFilter} onChange={event=>{setQuery(event.target.value);move(undefined);}}
              onKeyDown={e=>{if(e.key==="ArrowDown" || e.key==="Enter") {e.preventDefault();list.current?.focus();}}}/>
          </div>
          <Button size="icon-sm" variant="ghost" title={t.ibRefresh} aria-label={t.ibRefresh} disabled={busy}
            onClick={book.retry}><RefreshCw/></Button>
          <Button size="icon-sm" variant="ghost" title={t.ibMarkAll} aria-label={t.ibMarkAll} disabled={busy || !rows.some(row=>!row.seen)}
            onClick={()=>void book.send({action:"markAll",revision:data.revision})}><CheckCheck/></Button>
          {!rows.some(row=>row.id==="arrival") && <Button size="icon-sm" variant="ghost" title={t.ibTest} aria-label={t.ibTest}
            disabled={busy} onClick={()=>void book.send({action:"notify",revision:data.revision})}><BellPlus/></Button>}
        </div>
        <div className="ib-filters" role="group" aria-label={t.ibList}>
          {(["ibFocus","ibAll","ibLater"] as const).map(name=>
            <Button key={name} size="compact" variant="ghost-muted" aria-pressed={filter===name}
              onClick={()=>selectFilter(name)}>{t[name]}</Button>)}
        </div>
        <div className="ib-queue group/list" ref={list} tabIndex={0} role="listbox" aria-label={t.ibList}
          aria-activedescendant={selected && visible.includes(selected)?"ib-"+selected.id:undefined}
          onKeyDown={e=>{
            if(e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent.isComposing) return;
            const key=e.key;
            if(key==="Enter" || key===" ") {if(selected && !e.repeat) choose(selected);}
            else if(key==="ArrowDown" || key==="j" || key==="ArrowUp" || key==="k")
              move(workflowInboxStep(queue,selected?.id??null,key==="ArrowDown" || key==="j"?1:-1,()=>true)??undefined);
            else if(key==="Home" || key==="End") move((key==="Home"?visible[0]:visible.at(-1))?.id);
            else return;
            e.preventDefault();
          }}>
          {visible.map(row=>{
            const {title,kind,icon:Icon,age}=describe(t,row.id);
            const current=row===selected;
            return <div key={row.id} id={"ib-"+row.id} data-inbox-row={row.id} role="option"
              aria-selected={current} data-seen={row.seen} data-pending={pending(row)}
              className={css.row+" ib-row "+(current?css.active:css.inactive)} onClick={()=>choose(row)}>
              <span className="ib-glyph">{row.result?<Check/>:row.until>now?<AlarmClock/>:<Icon/>}
                {!row.seen && <span aria-label={t.ibUnread}/>}</span>
              <span dir="auto" className="min-w-0 flex-1 truncate" title={title}>{title}</span>
              <span className="ib-kind" title={outcome(t,row)||kind}>{outcome(t,row)||kind}</span>
              <span className="ib-age">{age}</span>
            </div>;
          })}
        </div>
        {!visible.length && <div role="status" className="ib-empty"><Inbox/>
          {query?t.ibNoMatch:filter==="ibLater"?t.ibNoLater:t.ibNone}
          <span>{filter==="ibLater"?t.ibLaterHint:t.ibNoneBody}</span>
          <Button variant="outline" size="compact" onClick={()=>selectFilter("ibAll")}>{t.allResults}</Button>
        </div>}
        <div className={css.summary+" ib-summary"}>
          <span>{t.ibWaits} · {rows.filter(row=>pending(row) && row.until<=now).length}</span>
          <span>{t.ibUnread} · {fresh(data)}</span>
          {!narrow && <span aria-hidden="true"><Kbd>↑</Kbd> <Kbd>↓</Kbd> <Kbd>↵</Kbd></span>}
        </div>
      </section>
      <section className="ib-detail" hidden={narrow && !detail}>
        {id && !rows.some(row=>row.id===id)? <Button variant="ghost" onClick={back}>{t.notFound} · {t.ibBack}</Button> :
          selected ? <Detail helpers={helpers} key={selected.id} row={selected} sleeping={selected.until>now} busy={!!busy}
            back={back} act={act} open={place=>{
              if(!selected.seen) void book.send({id:selected.id,action:"seen",revision:data.revision});
              go(place);
            }}/> : <div className="ib-empty"><CheckCheck/>{t.ibNone}</div>}
      </section>
    </div>}
  </div>;
}
