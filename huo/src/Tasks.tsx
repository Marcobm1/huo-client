import {useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from "react";
import {ArrowDown,ArrowLeft,ArrowUp,CalendarClock,CheckCircle2,ChevronLeft,ChevronRight,ChevronsLeft,
  ChevronsRight,CircleAlert,CircleSlash,Clock3,FileDiff,FileText,GripVertical,History,ListOrdered,
  MessageSquare,Pause,Play,Plus,RefreshCw,RotateCcw,Search,X} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {Input} from "./source/input";
import {Dialog,DialogDescription,DialogFooter,DialogHeader,DialogPanel,DialogPopup,DialogTitle} from "./source/dialog";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {FilterMenu,RunSteps,taskClasses as css} from "./source/TaskControls";
import {ModelPicker,ChoiceLabel} from "./ModelPicker";
import {useModels} from "./ModelWorkspace";
import {ProjectMark} from "./Frame";
import {useReview} from "./Review";
import type {Place} from "./routes";
import type {TaskBook} from "./taskBook";
import {capacity,validTaskText,type TaskDraft,type TaskSnapshot} from "./taskWorkspace";
import {historyRows,queueRows,matching,moves,taskChoice,type TaskRow} from "./taskRows";

type Labels=ReturnType<typeof useLabels>;
type Props={book:TaskBook;go:(place:Place)=>void;id?:string};
type Item={row:TaskRow;t:Labels};
const projects=["Atlas","Beacon"].map(value=>({value,label:value}));
const icons={finished:CheckCircle2,failed:CircleAlert,queued:Clock3,tkCancelled:CircleSlash};
const duration=(seconds:number)=>Math.floor(seconds/60)+":"+String(seconds%60).padStart(2,"0");
const count=(s:string,n:number,total:number)=>s.replace("{n}",String(n)).replace("{total}",String(total));
function outcome({row,t}:Item){
  return row.id==="pilot-review" ? t.tkAligned : row.status==="failed" ? t.tkFailReason :
    row.status==="finished" ? t.tkDoneReason : row.status==="queued" ? t.tkQueueReason : t.tkCancelledReason;
}
function Status({row,t}:Item){
  const Icon=icons[row.status];
  return <span className="tk-status" data-status={row.status}><Icon size={14}/>{t[row.status]}</span>;
}

function Recording({row,t}:Item){
  const [index,seek]=useState(0);
  const [playing,play]=useState(false);
  const steps=row.status==="tkCancelled" ? [t.tkRequest,t.tkCancelledReason] :
    [t.tkRequest,t.tkSetup,t.tkEdit,t.tkCheck,row.status==="failed" ? t.tkFailReason : t.tkReady];
  const last=steps.length-1;
  useEffect(()=>{
    if(!playing) return;
    if(index===last){play(false);return;}
    const timer=setTimeout(()=>seek(index+1),1400);
    return ()=>clearTimeout(timer);
  },[playing,index,last]);
  function jump(next:number){play(false);seek(next);}
  return <>
    <div className="tk-controls">
      <Button size="icon-sm" variant="outline" aria-label={playing?t.tkPause:t.tkPlay}
        onClick={()=>{if(index===last)seek(0);play(!playing);}}>{playing?<Pause/>:<Play/>}</Button>
      <input type="range" min={0} max={last} value={index} aria-label={t.tkIndex}
        onChange={event=>jump(Number(event.target.value))}/>
      <Button size="icon-sm" variant="ghost" aria-label={t.tkEarlier} disabled={!index} onClick={()=>jump(index-1)}><ChevronLeft/></Button>
      <Button size="icon-sm" variant="ghost" aria-label={t.tkLater} disabled={index===last} onClick={()=>jump(index+1)}><ChevronRight/></Button>
    </div>
    <p role="status">{count(t.tkStep,index+1,steps.length)}</p>
    <RunSteps steps={steps.map((text,i)=>({text,id:i,label:count(t.tkStep,i+1,steps.length),
      status:i>index ? "pending" : i===index ? "running" : "completed"}))}/>
    <pre>{steps[index]}</pre>
  </>;
}

function Inspector({row,t,back,go,data,retry,disabled,position}:Item & {
  go:Props["go"];back:()=>void;data:TaskSnapshot;retry:()=>void;disabled:boolean;position:number;
}){
  const review=useReview();
  const [tab,setTab]=useState("tkSummary");
  const [report,setReport]=useState(false);
  const close=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{close.current?.focus({preventScroll:true});},[]);
  const queued=row.status==="queued",cancelled=row.status==="tkCancelled";
  const summary=outcome({row,t});
  const diff=review && row.id==="pilot-review";
  const end=cancelled ? "" : duration(row.seconds??0);
  return <aside className="tk-detail" aria-label={t.tkDetail}>
    <header>
      <Button ref={close} variant="ghost" size="icon-sm" aria-label={t.tkBack} title={t.tkBack} onClick={back}><ArrowLeft/></Button>
      <span>#{row.number}</span><Status row={row} t={t}/>
      <span className="tk-time">{queued?count(t.tkPosition,position,data.order.length):row.ago}</span>
    </header>
    <article className={css.article}>
      <h2 className={css.title} dir="auto">{row.title}</h2>
      <div className={css.meta}><ProjectMark name={row.project} small/>{row.project}<span>·</span>
        <ChoiceLabel choice={taskChoice(row)}/>{row.seconds ? <><span>·</span>{end}</> : null}
      </div>
      {!queued && <div className="tk-tabs" role="group" aria-label={t.tkDetail}>
        {(["tkSummary","tkOutput","tkFiles","tkReplay"] as const).map(key=>
          <button key={key} aria-pressed={tab===key} onClick={()=>setTab(key)}>{t[key]}</button>)}
      </div>}
      {tab==="tkSummary" && <>
        {row.description && <p dir="auto">{row.description}</p>}
        <p>{summary}</p>
        <div className="tk-actions">
          {row.thread && <Button variant="outline" size="sm" onClick={()=>go({view:"chat",id:row.thread})}>
            <MessageSquare/>{t.openChat}</Button>}
          {diff && <Button variant="ghost" size="sm" onClick={()=>go({view:"changes",id:"task"})}><FileDiff/>{t.diffOpen}</Button>}
          {row.original && <Button variant="outline" size="sm" onClick={()=>go({view:"tasks",id:row.original})}>
            <History/>{t.tkSource}</Button>}
          {row.status==="failed" && (data.retries.includes(row.id) ?
            <Button size="sm" variant="outline" onClick={()=>go({view:"tasks",id:"retry-"+row.id.slice(2)})}>{t.tkRetried}</Button> :
            <Button size="sm" variant="outline" disabled={disabled} onClick={retry}><RotateCcw/>{t.tkRetry}</Button>)}
        </div>
      </>}
      {tab==="tkOutput" && <pre dir="auto">{["00:00  "+t.tkRequest,...(cancelled ? [] :
        ["00:01  "+t.tkSetup,"00:02  "+t.tkEdit,end+"  "+t.tkCheck]),(end||"00:00")+"  "+summary].join("\n")}</pre>}
      {tab==="tkFiles" && (cancelled ? <p>{t.tkNothing}</p> : <>
        <Button size="sm" variant="outline" aria-expanded={report} onClick={()=>setReport(!report)}>
          <FileText/>{t.tkReport}<ChevronRight/></Button>
        {report && <pre>{[row.project+" / #"+row.number,row.title,t.tkCheck+" · "+end,
          row.status==="failed"?t.tkFailReason:t.tkTests].join("\n")}</pre>}
        {diff && <Button size="sm" variant="outline" onClick={()=>go({view:"changes",id:"task"})}><FileDiff/>{t.tkPatch}</Button>}
      </>)}
      {tab==="tkReplay" && <Recording row={row} t={t}/>}
    </article>
  </aside>;
}

type Prompt={row?:TaskRow;revision:number};
function TaskDialog({prompt,book,close,done,t}:{
  prompt:Prompt;book:TaskBook;close:()=>void;done:(id:string)=>void;t:Labels;
}){
  const {row}=prompt;
  const {defaults}=useModels();
  const [choice,select]=useState(defaults.tasks);
  const [title,name]=useState("");
  const [description,describe]=useState("");
  const [project,setProject]=useState<TaskDraft["project"]>("Atlas");
  const {data,busy,error}=useSyncExternalStore(book.subscribe,book.get);
  const [revision,accept]=useState(prompt.revision);
  const [saving,save]=useState(false);
  const [uncertain,setUncertain]=useState<{draft:TaskDraft;start:number}>();
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  const valid=validTaskText(title.trim(),120) && validTaskText(description,1200);
  const draft={project,title:title.trim(),description,model:choice.id,effort:choice.effort,fast:choice.fast};
  const full=(data?.order.length??0)>=capacity;
  const changed=revision!==data?.revision;
  const repeated=row && data?.retries.includes(row.id);
  // A dropped reply can hide a committed draft. Offer the matching row
  // after reconciliation instead of inviting a second submission.
  const possible=uncertain && data ? data.created.findIndex((entry,index)=>index>=uncertain.start &&
    JSON.stringify(entry)===JSON.stringify(uncertain.draft)) : -1;
  const blocked=busy || saving || full || !data || repeated || (!row && (!valid || !draft.title));
  async function submit(){
    if(blocked || !data) return;
    if(changed || error){
      accept(data.revision);
      book.refresh();
      return;
    }
    save(true);
    const result=await book.write(row ? {action:"retry",id:row.id,revision} : {action:"create",revision,draft});
    if(!mounted.current) return;
    save(false);
    if(result) done(result.order.at(-1)!);
    else if(!row) setUncertain({draft,start:data.created.length});
  }
  return <Dialog open onOpenChange={open=>{if(!open && !saving)close();}}>
    <DialogPopup className="tk-dialog">
      <DialogHeader><DialogTitle>{row?t.tkRetry:t.tkNew}</DialogTitle>
        <DialogDescription>{row?t.tkConfirm:t.tkDemo}</DialogDescription></DialogHeader>
      <DialogPanel>
        {row ? <><bdi>#{row.number} · {row.title}</bdi>
          <div className={css.meta}>{row.project}<ChoiceLabel choice={taskChoice(row)}/></div></> :
          <>
            <label>{t.tkTitle}<Input autoFocus value={title} onChange={event=>name(event.target.value)} disabled={saving}/></label>
            <label>{t.tkDescription}<textarea rows={4} value={description} placeholder={t.tkOptional}
              onChange={event=>describe(event.target.value)} disabled={saving}/></label>
            <div className="tk-actions">
              <FilterMenu label={t.project} options={projects} value={project} onChange={value=>setProject(value as TaskDraft["project"])}/>
              <ModelPicker label={t.model} value={choice} onChange={select} disabled={saving}/>
            </div>
            {!valid && <p role="alert">{t.tkLimit}</p>}
          </>}
        {full ? <p role="alert">{t.tkFull}</p> : (error || changed) && <p role="alert">{t[error??"tkConflict"]}</p>}
      </DialogPanel>
      <DialogFooter>
        <Button size="sm" variant="outline" disabled={saving} onClick={close}>{t.pjCancel}</Button>
        {possible>=0 ? <Button size="sm" onClick={()=>done("new-"+(possible+1))}>{t.tkOpen}</Button> :
          repeated ? <Button size="sm" onClick={()=>done("retry-"+row.id.slice(2))}>{t.tkRetried}</Button> :
          <Button size="sm" disabled={blocked} onClick={submit}>
            {changed || error ? t.tkRefresh : row ? t.tkRetry : t.tkAdd}</Button>}
      </DialogFooter>
    </DialogPopup>
  </Dialog>;
}

function PageTools({page,size,total,t,move,resize}:{
  page:number;size:number;total:number;t:Labels;move:(page:number)=>void;resize:(size:number)=>void;
}){
  const last=Math.ceil(total/size);
  const bounds=t.tkRange.replace("{first}",String(1+page*size)).replace("{last}",String(Math.min((page+1)*size,total)))
    .replace("{count}",String(total));
  const label=t.tkPage.replace("{page}",String(page+1)).replace("{total}",String(last));
  return <footer className="tk-pages">
    <FilterMenu label={t.tkSize} options={["10","20","50"].map(value=>({value,label:value}))}
      value={String(size)} onChange={value=>resize(Number(value))}/>
    <span className="tk-bounds">{bounds}</span>
    <div>
      {([[ChevronsLeft,t.tkFirst,0],[ChevronLeft,t.tkPrev,page-1],
        [ChevronRight,t.tkNext,page+1],[ChevronsRight,t.tkLast,last-1]] as const).map(([Icon,name,target],i)=>
        <span key={name}>{i===2 && <span role="status">{label}</span>}
          <Button aria-label={name} title={name} variant="ghost" size="icon-sm"
            disabled={page===target || target<0 || target>=last} onClick={()=>move(target)}><Icon/></Button>
        </span>)}
    </div>
  </footer>;
}

export function Tasks({book,id,go}:Props){
  const t=useLabels();
  const {choose,defaults}=useModels();
  const {data,busy,error}=useSyncExternalStore(book.subscribe,book.get);
  useEffect(book.refresh,[book]);
  const history=useMemo(()=>historyRows(t),[t]);
  const queue=useMemo(()=>data ? queueRows(t,data,history) : [],[t,data,history]);
  const queued=id==="queue" || !!queue.find(row=>row.id===id);
  const rows=queued ? queue : history;
  const detail=id && id!=="queue";
  const selected=detail ? rows.find(r=>r.id===id) : undefined;
  const [query,search]=useState("");
  const [project,setProject]=useState("");
  const [status,setStatus]=useState("");
  const filtered=!!(query.trim() || project || !queued && status);
  const hits=useMemo(()=>matching(rows,t,query,project,queued ? "" : status),[rows,t,query,project,queued,status]);
  const [page,setPage]=useState(()=>Math.max(0,Math.floor(history.findIndex(r=>r.id===id)/20)));
  const [size,setSize]=useState(20);
  const current=Math.min(page,Math.max(0,Math.ceil(hits.length/size)-1));
  const visible=queued ? hits : hits.slice(current*size,(current+1)*size);
  const [prompt,ask]=useState<Prompt>();
  const [notice,announce]=useState("");
  const drag=useRef<{id:string;revision:number}|undefined>(undefined);
  const [target,drop]=useState("");
  const list=useRef<HTMLDivElement>(null);
  const root=useRef<HTMLDivElement>(null);
  const mounted=useRef(true);
  useEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  const last=useRef<string|undefined>(undefined);
  const full=!!data && data.order.length>=capacity;
  const disabled=!data || busy || error==="tkError";
  const reset=()=>{search("");setProject("");setStatus("");setPage(0);};
  const open=(next?:string)=>go({view:"tasks",id:next});
  const back=()=>open(queued?"queue":undefined);
  useLayoutEffect(()=>{list.current?.scrollTo(0,0);},[current,queued,size,project,status,query]);
  useLayoutEffect(()=>{
    if(!data) return;
    if(selected){
      const index=hits.indexOf(selected);
      if(index<0) reset();
      else if(!queued && current!==Math.floor(index/size)) setPage(Math.floor(index/size));
      last.current=selected.id;
    }else if(!detail && last.current){
      const button=list.current?.querySelector<HTMLButtonElement>('[data-task-row="'+last.current+'"] .tk-open');
      (button??root.current)?.focus();
      last.current=undefined;
    }
  },[selected,detail,queued,data]);
  async function move(key:string,index:number,revision:number){
    if(!data || filtered || disabled || index<0 || index>=queue.length || data.order[index]===key) return;
    announce("");
    const updated=await book.write({action:"move",id:key,index,revision});
    if(!updated || !mounted.current) return;
    announce(t.tkMoved.replace("{n}",String(index+1)));
    list.current?.querySelector<HTMLButtonElement>('[data-task-row="'+key+'"] .tk-open')?.focus();
  }
  return <div ref={root} className="tk-root" {...workspaceAreaProps("tasks",10,t.tasks)}
    onKeyDown={e=>{if(e.key==="Escape" && detail && !prompt && !e.defaultPrevented){e.preventDefault();back();}}}>
    {error && !prompt && <div role="alert" className="tk-alert">{t[error]}
      <Button variant="outline" size="compact" disabled={busy} onClick={book.refresh}>{t.tkRefresh}</Button></div>}
    {!data ? !error && <p role="status" className="notice">{t.loading}</p> :
    <div className="tk-split" data-detail={!!detail}>
      <section className="tk-pane" aria-label={t.tasks}>
        <div className="tk-top">
          <div className="tk-tabs" role="group" aria-label={t.tasks}>
            <button aria-pressed={!queued} onClick={()=>{if(queued)reset();open();}}>
              <History/>{t.lineHistory}<span>{history.length}</span></button>
            <button aria-pressed={queued} onClick={()=>{if(!queued)reset();open("queue");}}>
              <ListOrdered/>{t.tkQueue}<span>{queue.length}</span></button>
          </div>
          <div className="tk-actions">
            <Button size="icon-sm" variant="ghost" title={t.tkRefresh} aria-label={t.tkRefresh} disabled={busy} onClick={book.refresh}><RefreshCw/></Button>
            <Button size="compact" variant="ghost" aria-label={t.recurring} title={t.recurring} onClick={()=>go({view:"recurring"})}>
              <CalendarClock/><span>{t.recurring}</span></Button>
            <ModelPicker label={t.taskModel} value={defaults.tasks} onChange={choice=>choose("tasks",choice)}/>
            <Button size="sm" disabled={disabled || full} onClick={()=>ask({revision:data.revision})}><Plus/>{t.tkNew}</Button>
          </div>
        </div>
        <div className="tk-filter">
          <div className="tk-find"><Search size={14}/><Input size="sm" type="search" aria-label={t.tkFind}
            value={query} placeholder={t.tkFind} onChange={event=>{search(event.target.value);setPage(0);}}/></div>
          <FilterMenu label={t.project} options={[{value:"",label:t.tkProjects},...projects]} value={project}
            onChange={value=>{setProject(value);setPage(0);}}/>
          {!queued && <FilterMenu label={t.tkStatus} value={status} onChange={value=>{setStatus(value);setPage(0);}}
            options={[{value:"",label:t.tkStates},...(["finished","failed","tkCancelled"] as const).map(value=>({value,label:t[value]}))]}/>}
          {filtered && <Button size="icon-sm" variant="ghost" aria-label={t.tkReset} title={t.tkReset} onClick={reset}><X/></Button>}
        </div>
        {full && <p role="status" className="tk-alert">{t.tkFull}</p>}
        {queued && filtered && <p className="tk-alert">{t.tkUnfilter}</p>}
        <div className="tk-list" ref={list} data-queue={queued}>
          <div className="tk-grid tk-columns" aria-hidden="true">
            <span>#</span><span>{t.tasks}</span><span>{t.project}</span><span>{t.model}</span>
            <span>{t.tkStatus}</span>{!queued && <span>{t.tkDuration}</span>}<span>{queued?"":t.tkWhen}</span>
          </div>
          {!visible.length && <div className="tk-empty" role="status">{t.tkNoRows}
            <Button size="sm" variant="outline" onClick={reset}>{t.tkReset}</Button></div>}
          {visible.map(row=>{
            const index=data.order.indexOf(row.id);
            const movable=queued && !filtered && !disabled;
            return <div className="tk-grid tk-row" key={row.id} data-task-row={row.id}
              data-current={row.id===id} data-drop={target===row.id}
              onDragOver={event=>{if(movable && drag.current){event.preventDefault();drop(row.id);}}}
              onDrop={event=>{
                const start=drag.current;
                if(!movable || !start) return;
                event.preventDefault();
                drag.current=undefined;drop("");
                void move(start.id,index,start.revision);
              }}>
              <span className="tk-number">{queued && <span className="tk-grip" title={t.tkDrag} aria-label={t.tkDrag}
                draggable={movable} onDragStart={event=>{
                  if(!movable){event.preventDefault();return;}
                  event.dataTransfer.effectAllowed="move";
                  drag.current={id:row.id,revision:data.revision};
                }} onDragEnd={()=>{drag.current=undefined;drop("");}}><GripVertical size={14}/></span>}{queued?index+1:row.number}</span>
              <button className="tk-open" aria-current={row.id===id?"true":undefined}
                aria-keyshortcuts={movable?"Alt+ArrowUp Alt+ArrowDown":undefined}
                aria-label={t.tkOpen+" #"+row.number+" · "+row.title+" · "+t[row.status]}
                onClick={()=>open(row.id)} onKeyDown={event=>{
                  if(!movable || !event.altKey || !["ArrowUp","ArrowDown"].includes(event.key)) return;
                  event.preventDefault();
                  void move(row.id,index+(event.key==="ArrowUp"?-1:1),data.revision);
                }}>
                <bdi title={row.title}>{row.title}</bdi>
              </button>
              <span className="tk-project"><ProjectMark name={row.project} small/>{row.project}</span>
              <span className="tk-model"><ChoiceLabel choice={taskChoice(row)}/></span>
              <Status row={row} t={t}/>
              {!queued && <span className="tk-duration">{row.seconds ? duration(row.seconds) : "—"}</span>}
              {queued ? <div className="tk-moves">
                {moves(data.order,index,t).map(action=>
                  <Button key={action.id} variant="ghost" size="icon-sm" disabled={!movable || action.target<0}
                    title={action.title} aria-label={action.title} onClick={()=>move(row.id,action.target,data.revision)}>
                    {action.id==="moveUp" ? <ArrowUp/> : <ArrowDown/>}
                  </Button>)}
              </div> : <span className="tk-time">{row.ago}</span>}
            </div>;
          })}
        </div>
        {!queued && hits.length>0 && <PageTools t={t} page={current} total={hits.length} size={size}
          move={setPage} resize={next=>{setSize(next);setPage(0);}}/>}
        <span className="sr-only" role="status">{notice}</span>
      </section>
      {selected ? <Inspector key={selected.id} row={selected} t={t} back={back} go={go} data={data}
        position={data.order.indexOf(selected.id)+1} disabled={!!disabled || full}
        retry={()=>ask({row:selected,revision:data.revision})}/> :
        detail && <aside className="tk-detail tk-empty">{t.notFound}<Button variant="outline" onClick={back}>{t.tkBack}</Button></aside>}
    </div>}
    {prompt && data && <TaskDialog prompt={prompt} book={book} t={t} close={()=>ask(undefined)}
      done={key=>{ask(undefined);reset();open(key);}}/>}
  </div>;
}
