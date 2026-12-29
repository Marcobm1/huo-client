import {useEffect,useMemo,useRef,useState,useSyncExternalStore} from "react";
import {AlarmClock,ArrowUpRight,CalendarClock,Clock3,History,Play,Plus,RotateCcw,Webhook,Workflow,X} from "lucide-react";
import {useLabels} from "./controlsContext";
import {useModels} from "./ModelWorkspace";
import {ModelPicker} from "./ModelPicker";
import type {Place} from "./routes";
import {RevisionBook} from "./revisionBook";
import {firstSlot,validPlan,ScheduleFailure,type Data,type Plan,type Run,type Schedule,
  type ScheduleSource,type ScheduleRequest} from "./scheduleWorkspace";
import {Button} from "./source/button";
import {Input} from "./source/input";
import {ScheduleRow} from "./source/ScheduleRow";
import {StepMark} from "./source/StepMark";
import {FilterMenu,RunSteps,taskClasses} from "./source/TaskControls";
import {workspaceAreaProps} from "./source/workspaceFocus";

type Kind=Plan["kind"];
type Issue="scSynced"|"scFull"|"scError";
type Feedback="scCreated"|"scCancelled"|"scDone"|"scAdvanced"|"scRecovered";
type View="recurring"|"reminders"|"workflows";
type Props={book:AutomationBook;view:View;go:(place:Place)=>void;language:"es"|"en"};
type Change=Exclude<ScheduleRequest,{action:"read"}>;
type Save=(change:Change)=>Promise<Data|undefined>;
type Format=(stamp:string,zone?:Plan["zone"])=>string;

export class AutomationBook extends RevisionBook<ScheduleRequest,Data,Issue>{
  drafts=new Map<Kind,Plan>();
  constructor(source:ScheduleSource){
    super({source,channel:"automations",read:{action:"read"},reset:()=>this.drafts.clear(),
      failure:e=>e instanceof ScheduleFailure && e.status===409 ? "scSynced" :
        e instanceof ScheduleFailure && e.status===422 ? "scFull":"scError"});
  }
}

function blank(kind:Kind,now:string):Plan {
  return {kind,title:"",detail:"",target:kind==="task"?"Astra":kind==="workflow"?"review":"chat",
    cadence:kind==="reminder"?"once":"daily",zone:"Europe/Madrid",
    local:new Date(Date.parse(now)+86400000).toISOString().slice(0,10)+"T10:00"};
}

type Common={data:Data;save:Save;blocked:boolean;format:Format};
function Editor({book,kind,data,blocked,save,format}:Common & {book:AutomationBook;kind:Kind}) {
  const t=useLabels();
  const {defaults,choose}=useModels();
  const [draft,setForm]=useState(()=>book.drafts.get(kind));
  const form=draft??blank(kind,data.now);
  const plan={...form,title:form.title.trim(),detail:form.detail.trim(),
    target:kind==="task"?defaults.recurring.id:form.target};
  const [date,time]=form.local.split("T");
  const probe={...plan,title:"x",detail:"x"};
  const instant=firstSlot(probe);
  const issue=!validPlan(probe,data.now) ? t.scInvalid :
    plan.title && plan.detail && !validPlan(plan,data.now) ? t.scText : "";
  const disabled=blocked || !plan.title || !plan.detail || !!issue;
  function edit(patch:Partial<Plan>){
    const value={...form,...patch};
    book.drafts.set(kind,value);
    setForm(value);
  }
  async function submit(){
    if(disabled)return;
    const saved=await save({action:"create",revision:data.revision,plan});
    if(saved){
      book.drafts.delete(kind);
      setForm(undefined);
    }
  }
  return <form className="sc-editor" {...workspaceAreaProps("schedule-editor",20)}
    aria-labelledby="sc-heading" onSubmit={event=>{event.preventDefault();void submit();}}>
    <fieldset disabled={blocked}>
      <legend id="sc-heading">{kind==="workflow"?t.scNewWorkflow:kind==="reminder"?t.scNewReminder:t.scNew}</legend>
      {kind==="task" && <div className="sc-model"><span>{t.scheduleModel}</span>
        <ModelPicker label={t.scheduleModel} value={defaults.recurring} onChange={choice=>choose("recurring",choice)}/></div>}
      {kind==="workflow" && <label>{t.scWorkflow}
        <select value={form.target} onChange={e=>edit({target:e.target.value})}>
          <option value="review">{t.scReview}</option><option value="checks">{t.scChecks}</option>
        </select>
        <span className="sc-plan">{form.target==="review"?t.scInspect:t.scCheckProject} · {t.scSummary}</span>
      </label>}
      <label>{t.scName}<Input id="sc-name" required value={form.title} onChange={e=>edit({title:e.target.value})}/></label>
      <label>{kind==="task"?t.scPrompt:kind==="reminder"?t.scMessage:t.scInput}
        <Input required value={form.detail} onChange={e=>edit({detail:e.target.value})}/></label>
      <div className="sc-fields">
        <label>{t.scRepeat}<select value={form.cadence} onChange={e=>edit({cadence:e.target.value as Plan["cadence"]})}>
          <option value="once">{t.scOnce}</option><option value="daily">{t.scDaily}</option>
          <option value="weekly">{t.scWeekly}</option>
        </select></label>
        <label>{t.scZone}<select value={form.zone} onChange={e=>edit({zone:e.target.value as Plan["zone"]})}>
          {(["Europe/Madrid","UTC","America/New_York"] as const).map(zone=>
            <option value={zone} key={zone}>{zone.replace("_"," ")}</option>)}
        </select></label>
      </div>
      <div className="sc-fields">
        <label>{t.scWhen}<input type="date" value={date} required
          onChange={e=>edit({local:e.target.value+"T"+time})} aria-invalid={issue===t.scInvalid} aria-describedby="sc-preview"/></label>
        <label>{t.scTime}<input type="time" value={time} required
          onChange={e=>edit({local:date+"T"+e.target.value})} aria-invalid={issue===t.scInvalid} aria-describedby="sc-preview"/></label>
      </div>
      <div id="sc-preview" data-error={!!issue} aria-live="polite">
        {issue || instant && <><Clock3 size={14}/>{format(instant)} UTC</>}
      </div>
      <Button type="submit" disabled={!!disabled} size="sm"><CalendarClock/>{t.scSchedule}</Button>
    </fieldset>
  </form>;
}

const cadence={daily:"scDaily",weekly:"scWeekly",once:"scOnce"} as const;
const source={timer:"scTimer",manual:"scManual",retry:"scRetry",webhook:"scWebhook"} as const;
const outcome={done:"scDone",failed:"scFailed",missed:"scMissed",cancelled:"scCancelled"} as const;
const tone={done:"done",failed:"failed",missed:"quiet",cancelled:"ended"} as const;

function Entry({item,format,blocked,data,save}:Common & {item:Schedule}){
  const t=useLabels();
  const [confirm,setConfirm]=useState<number>();
  const active=item.state==="active";
  const question=active && confirm===data.revision;
  const detail=item.id==="s1"?t.scDependencies:item.id==="s2"?t.scChanges:item.id==="s3"?t.scRelease:item.detail;
  const time=item.next ? t.scNext+" · "+format(item.next,item.zone)+" · "+item.zone :
    item.state==="done"?t.scDone:t.scCancelled;
  const title=item.title+" · "+t[cadence[item.cadence]];
  return <ScheduleRow task={{...item,title,enabled:active}} line={time}>
    <div className="sc-description">
      <bdi>{detail}</bdi>
      {item.kind==="task"?<span>{item.target}</span>:item.kind==="workflow"?
        <span><Workflow size={13}/>{item.target==="review"?t.scReview:t.scChecks}</span>:null}
    </div>
    {active && <div className="sc-controls" data-schedule={item.id}>
      {question ? <>
        <Button size="compact" variant="outline" disabled={blocked} onClick={()=>setConfirm(undefined)}>{t.scKeep}</Button>
        <Button size="compact" variant="destructive" disabled={blocked}
          onClick={()=>void save({action:"cancel",id:item.id,revision:data.revision})}>{t.scConfirm}</Button>
      </> : <>
        <Button size="compact" variant="outline" disabled={blocked}
          onClick={()=>void save({action:"run",id:item.id,revision:data.revision})}><Play/>{t.scRun}</Button>
        <Button size="compact" variant="ghost" disabled={blocked} aria-label={t.scCancel}
          title={t.scCancel} onClick={()=>setConfirm(data.revision)}><X/></Button>
      </>}
    </div>}
  </ScheduleRow>;
}

function RunFeed({entries,runs,format,data,blocked,save}:Common & {entries:Schedule[];runs:Run[]}){
  const t=useLabels();
  const attempts=new Set(runs.map(run=>run.retryOf));
  return <section aria-labelledby="sc-runs" className="sc-feed" onKeyDown={event=>{
    if(event.altKey || event.metaKey || event.ctrlKey || event.shiftKey || !["j","k"].includes(event.key))return;
    const rows=[...event.currentTarget.querySelectorAll<HTMLElement>("[data-run]")];
    const index=rows.findIndex(row=>row.contains(event.target as Node));
    if(index>=0){
      event.preventDefault();
      rows[index+(event.key==="j"?1:-1)]?.focus();
    }
  }}>
    <h2 id="sc-runs"><History size={15}/>{t.scHistory}<span>{runs.length}</span></h2>
    {!runs.length && <p>{t.scEmpty}</p>}
    <ol>{runs.map((run,i)=>{
      const item=entries.find(entry=>entry.id===run.schedule)!;
      const retried=attempts.has(run.id);
      return <li key={run.id} tabIndex={i===0?0:-1} data-run={run.id} data-outcome={run.status}>
        <StepMark tone={tone[run.status]} pulse={false} draw={false}/>
        <div>
          <div className="sc-line"><bdi>{item.title}</bdi>
            <span>{t[source[run.source]]}</span><strong>{t[outcome[run.status]]}</strong>
            <time dateTime={run.at}>{format(run.at)} UTC</time></div>
          {run.status==="missed" && <p>{t.scMissedWhy}</p>}
          {retried && <p>{t.scRetried}</p>}
          {item.kind==="workflow" && run.status==="done" && <details>
            <summary>{item.target==="review"?t.scReview:t.scChecks}</summary>
            <RunSteps steps={[item.target==="review"?t.scInspect:t.scCheckProject,t.scSummary].map((text,id)=>
              ({id,status:"completed",text,label:t.scDone}))}/>
          </details>}
        </div>
        {item.state==="active" && run.status==="failed" && !retried &&
          <Button size="compact" variant="outline" disabled={blocked}
            onClick={()=>void save({action:"retry",revision:data.revision,id:run.id})}><RotateCcw/>{t.retry}</Button>}
      </li>;
    })}</ol>
  </section>;
}

function Workspace({book,kind,go,data,save,format,blocked}:Common & Pick<Props,"book"|"go"> & {kind:Kind}) {
  const t=useLabels();
  const [filter,setFilter]=useState<"all"|"active"|"ended">("all");
  const list=useRef<HTMLDivElement>(null);
  const items=data.schedules.filter(item=>item.kind===kind).reverse();
  const entries=items.filter(item=>filter==="all" || (item.state==="active")===(filter==="active"));
  const runs=data.runs.filter(run=>items.some(item=>item.id===run.schedule)).reverse();
  const hook=runs.find(run=>run.source==="webhook");
  const recovered=hook && runs.some(run=>run.retryOf===hook.id);
  const title=kind==="task"?t.scTasks:kind==="reminder"?t.reminders:t.workflows;
  const Icon=kind==="task"?CalendarClock:kind==="reminder"?AlarmClock:Workflow;
  const common={data,format,blocked,save};
  async function create(change:Change){
    const result=await save(change);
    if(result){
      setFilter("all");
      list.current?.focus();
    }
    return result;
  }
  return <div className="sc-layout">
    <article {...workspaceAreaProps("schedules",10,title)} className={taskClasses.article}>
      <div className="sc-top">
        <h2 className={taskClasses.title}><Icon size={17}/>{title}</h2>
        <Button className="sc-add" size="compact" variant="outline"
          onClick={()=>document.getElementById("sc-name")?.focus()}><Plus/>{t.scNew}</Button>
      </div>
      {kind==="reminder" && <Button variant="link" size="compact" className="sc-chat"
        onClick={()=>go({view:"chat",id:"pilot-a"})}><ArrowUpRight/>{t.scThread}</Button>}
      <div className="sc-clock">
        <div className="sc-line"><Clock3 size={15}/><span>{t.scClock}</span>
          <time dateTime={data.now}>{format(data.now)} UTC</time>
          <div className="sc-controls">
            {([1,24] as const).map(hours=><Button key={hours} variant="outline" size="compact" disabled={blocked}
              title={hours===1?t.scHour:t.scDay} aria-label={hours===1?t.scHour:t.scDay}
              onClick={()=>void save({action:"advance",revision:data.revision,hours})}>+{hours} h</Button>)}
          </div>
        </div>
        <p className={taskClasses.meta}>{t.scHint}</p>
      </div>
      {hook && <div className="sc-hook sc-line" data-outcome={recovered?"done":hook.status}>
        <Webhook size={15}/>{t.scLatest}<strong>{recovered?t.scRecovered:t[outcome[hook.status]]}</strong>
        <time dateTime={hook.at}>{format(hook.at)} UTC</time>
      </div>}
      <div ref={list} id="sc-list" className="sc-top" tabIndex={-1}>
        <h2>{t.dhSchedules}<span>{entries.length}</span></h2>
        <FilterMenu label={t.dhSchedules} value={filter}
          options={[{value:"all",label:t.scAll},{value:"active",label:t.scActive},{value:"ended",label:t.scEnded}]}
          onChange={value=>setFilter(value as typeof filter)}/>
      </div>
      <ul className="sc-entries">{entries.map(item=><Entry key={item.id} item={item} {...common}/>)}</ul>
      <RunFeed {...common} entries={items} runs={runs}/>
    </article>
    <Editor book={book} kind={kind} {...common} save={create}/>
  </div>;
}

export function Automations({book,view,go,language}:Props){
  const t=useLabels();
  const state=useSyncExternalStore(book.subscribe,book.get);
  const [notice,announce]=useState<Feedback>();
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>book.refresh(),[book]);
  const kind=view==="recurring"?"task":view==="reminders"?"reminder":"workflow";
  const format=useMemo<Format>(()=>{
    const formats=new Map<string,Intl.DateTimeFormat>();
    return (stamp,zone="UTC")=>{
      if(!formats.has(zone))formats.set(zone,new Intl.DateTimeFormat(language==="es"?"es-ES":"en-GB",
        {timeZone:zone,day:"numeric",month:"short",year:"numeric",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}));
      return formats.get(zone)!.format(new Date(stamp));
    };
  },[language]);
  useEffect(()=>{
    if(state.error && !state.busy)root.current?.querySelector<HTMLButtonElement>("[role=alert] button")?.focus();
  },[state.error,state.busy]);
  async function save(change:Change){
    announce(undefined);
    const result=await book.write(change);
    if(result){
      announce(({create:"scCreated",cancel:"scCancelled",run:"scDone",advance:"scAdvanced",retry:"scRecovered"} as const)[change.action]);
    }
    return result;
  }
  return <div className="sc-root" ref={root} data-automation={kind}>
    {state.error && <div className="sc-alert" role="alert">
      {t[state.error]}<Button variant="outline" size="compact" disabled={state.busy} onClick={book.refresh}>{t.retry}</Button>
    </div>}
    <div role="status" className={state.data?"sr-only":"notice"}>
      {state.error?"":!state.data?t.loading:notice?t[notice]:""}
    </div>
    {state.data && <Workspace data={state.data} blocked={!!state.busy || !!state.error} book={book}
      format={format} save={save} kind={kind} go={go}/>}
  </div>;
}
