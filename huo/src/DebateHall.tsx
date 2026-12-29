import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from "react";
import {ArrowLeft,ArrowUpRight,CalendarClock,CheckCircle2,ChevronRight,CircleAlert,CircleDashed,
  History,Landmark,ListFilter,MessageSquare,Plus,Search,Target,Users} from "lucide-react";
import {useLabels} from "./controlsContext";
import type {DebateRoom} from "./debates";
import {running,total} from "./debates";
import {DebateTurns} from "./DebatePanel";
import {DebatePlanner} from "./DebatePlanner";
import {initial,matches,models,provider,records,scheduled,status,topic,
  type Discussion,type Filters,type Goal,type RecordItem} from "./hallHistory";
import {ProjectMark} from "./Frame";
import {ModelFields} from "./ModelFields";
import {ProviderMark} from "./ProviderMark";
import type {Place} from "./routes";
import type {ScheduleBook} from "./scheduleBook";
import {scheduleModels} from "./debateSchedules";
import {Button} from "./source/button";
import {Input} from "./source/input";
import {timelineClasses} from "./source/MessagesTimeline";
import {ProposedPlanCard} from "./source/ProposedPlanCard";
import {FilterMenu,RunSteps,taskClasses} from "./source/TaskControls";
import {ThreadDetailsSection} from "./source/ThreadDetailsSection";
import {workspaceAreaProps} from "./source/workspaceFocus";

type Props={recent:Map<string,DebateRoom>;id?:string;go:(place:Place)=>void;
  schedules?:ScheduleBook;examples:boolean;stage?:()=>boolean};
type Select=(item:RecordItem)=>void;
const noSubscription=()=>()=>{};
const empty=()=>undefined;
const unique=(values:string[])=>[...new Set(values)].map(value=>({value,label:value}));

function Outcome({item}:{item:RecordItem}){
  const t=useLabels();
  const state=status(item);
  const Icon=state==="hallDone"?CheckCircle2:state==="hallFailed" || state==="hallStopped"?CircleAlert:CircleDashed;
  return <span className="dh-outcome" data-result={state}><Icon size={14}/>{t[state]}</span>;
}

function Participants({item}:{item:RecordItem}){
  const t=useLabels();
  const names=models(item);
  return <aside className="hp-aside" aria-label={t.dhRoster}>
    <ThreadDetailsSection headingId="dh-people" title={t.dhRoster}>
      {names.map((name,i)=>{
        const person=item.kind==="debate"?item.run.people[i]:undefined;
        const lead=item.kind==="goal"?i===0:item.run.moderator===i;
        return <div key={i} className="dh-person">
          <ProviderMark agent={person?.provider??provider(name)} size={16}/>
          <bdi>{name}</bdi>
          {lead && <small>{item.kind==="goal"?t.dhLead:t.hallModerator}</small>}
        </div>;
      })}
    </ThreadDetailsSection>
    {item.kind==="debate" && <ThreadDetailsSection headingId="dh-format" title={t.hallFormat}>
      <div className="dh-person"><Landmark size={15}/>{item.run.mode==="council"?t.hallCouncil:t.hallFloor}</div>
      <small className="dh-empty">{t.hallProgress.replace("{n}",String(item.run.entries.length)).replace("{total}",String(total(item.run)))}</small>
      {item.schedule && <div className="dh-person"><CalendarClock size={15}/><bdi>{item.schedule}</bdi></div>}
    </ThreadDetailsSection>}
  </aside>;
}

function DiscussionBody({item}:{item:Discussion}){
  const {run,dissent}=item;
  const t=useLabels();
  return <>
    {!!run.summary && <div className="dh-summary">
      <ProposedPlanCard badge={t.dhRecommendation} title={t.hallResult}>
        <p dir="auto">{run.summary}</p><small>{t.dhOnly}</small>
      </ProposedPlanCard>
    </div>}
    {!run.summary && !running(run) && <div className="dh-partial" role="status">
      <strong><CircleAlert size={15}/>{t.dhPartial}</strong><p>{t.dhNoResult}</p>
    </div>}
    <div className="dh-turns" aria-label={t.dhTranscript} role="region">
      <h3>{t.dhTranscript}<span>{run.entries.length}</span></h3>
      {!run.entries.length && <small>{t.dhNoTurns}</small>}
      <div className={timelineClasses.answer}><DebateTurns run={run} dissent={dissent}/></div>
    </div>
  </>;
}

function GoalBody({item}:{item:Goal}){
  const t=useLabels();
  return <>
    <div className="dh-plan">
      <ProposedPlanCard badge={t.dhGoal} title={t.dhSteps}>
        <RunSteps steps={item.steps.map((text,id)=>({id,text,
          label:id<item.done?t.finished:id===item.done?t.dhWaiting:t.dhPending,
          status:id<item.done?"completed":id===item.done?"running":"pending"}))}/>
      </ProposedPlanCard>
    </div>
    <div className="dh-turns">
      <h3>{t.dhActivity}</h3>
      <section><h4><ProviderMark agent={provider(item.lead)}/>{item.lead}</h4>
        <p>{item.report}</p></section>
      <small>{t.dhPlanInfo}</small>
    </div>
  </>;
}

function Details({item,go}:{item:RecordItem;go:Props["go"]}){
  const t=useLabels();
  const Icon=item.kind==="goal"?Target:Landmark;
  return <div className="dh-layout">
    <article data-hall-detail={item.kind} className={taskClasses.article}>
      <div className={taskClasses.meta}><Icon size={15}/>
        {item.kind==="goal"?t.dhGoal:item.thread?t.dhFromChat:item.schedule?t.dhFromSchedule:t.hallTitle}
        {item.project && <><span>·</span><ProjectMark name={item.project} small/>{item.project}</>}
        <Outcome item={item}/>
      </div>
      <h2 className={taskClasses.title} dir="auto">{topic(item)}</h2>
      {item.kind==="debate" && item.thread &&
        <Button size="sm" variant="outline" onClick={()=>go({view:"chat",id:item.thread})}>
          <MessageSquare/>{t.openChat}<ArrowUpRight/>
        </Button>}
      {item.kind==="goal"?<GoalBody item={item}/>:<DiscussionBody item={item}/>}
    </article>
    <Participants item={item}/>
  </div>;
}

function Team({items,select}:{items:RecordItem[];select:Select}){
  const t=useLabels();
  const latest=items.find(i=>i.kind==="debate");
  return <div className="dh-scroll">
    <div className="dh-layout">
      <div className="dh-team">
        <h2>{t.dhTeam}</h2><p className="hp-dim">{t.dhTeamInfo}</p>
        <div className="hp-aside">
          {latest && <ThreadDetailsSection headingId="dh-debates" title={t.dhRecent}>
            <button className="hp-link" onClick={()=>select(latest)}><Landmark/><span>{topic(latest)}</span><ChevronRight/></button>
          </ThreadDetailsSection>}
          <ThreadDetailsSection headingId="dh-goals" title={t.dhGoals}>
            {items.filter(item=>item.kind==="goal").map(item=><button key={item.id} className="hp-link" onClick={()=>select(item)}>
              <Target/><span>{item.title}</span><Outcome item={item}/><ChevronRight/>
            </button>)}
          </ThreadDetailsSection>
        </div>
        <ModelFields view="townhall"/>
      </div>
      <aside className="hp-aside">
        <ThreadDetailsSection headingId="dh-catalogue" title={t.dhAvailability}>
          {scheduleModels.map(name=><div className="dh-person" key={name}>
            <ProviderMark agent={provider(name)}/><bdi>{name}</bdi><CheckCircle2 size={13}/>
          </div>)}
          <small className="dh-empty">{t.dhReady}</small>
        </ThreadDetailsSection>
      </aside>
    </div>
  </div>;
}

function HistoryList({items,visible,active,select,go,filters,update,field}:{items:RecordItem[];visible:RecordItem[];
  active?:string;select:Select;go:Props["go"];filters:Filters;update:(next:Filters)=>void;field:React.RefObject<HTMLInputElement|null>}){
  const t=useLabels();
  const [expanded,expand]=useState(false);
  const [size,more]=useState(12);
  const current=visible.findIndex(item=>item.id===active);
  const shown=visible.slice(0,Math.max(size,current+1));
  const options=Array.from(new Set(items.map(status))).map(value=>({value,label:t[value]}));
  const changed=!!(filters.kind || filters.project || filters.model || filters.state);
  return <>
    <div className="dh-search">
      <div className="hp-find"><Search/><Input size="sm" type="search" ref={field}
        aria-label={t.dhFind} placeholder={t.dhFind} value={filters.query} onChange={e=>update({...filters,query:e.target.value})}
        onKeyDown={e=>{
          if(e.key==="Escape")update(initial);
          // Do not forward Enter to the back button focused by the narrow reader.
          if(e.key==="Enter" && !e.nativeEvent.isComposing && visible.length){
            e.preventDefault();
            select(visible[0]);
          }
        }}/></div>
      <Button size="icon-sm" variant={changed?"secondary":"ghost-muted"} aria-label={t.dhFilter}
        aria-expanded={expanded} onClick={()=>expand(!expanded)}><ListFilter/></Button>
    </div>
    {expanded && <div className="hp-actions dh-filters">
      <FilterMenu label={t.dhKind} value={filters.kind} onChange={kind=>update({...filters,kind})}
        options={[{value:"",label:t.dhAll},{value:"debate",label:t.dhDebates},{value:"goal",label:t.dhGoals}]}/>
      <FilterMenu label={t.tkStatus} value={filters.state} onChange={state=>update({...filters,state})}
        options={[{value:"",label:t.tkStates},...options]}/>
      <FilterMenu label={t.project} value={filters.project} onChange={project=>update({...filters,project})}
        options={[{value:"",label:t.tkProjects},...unique(items.flatMap(i=>i.project?[i.project]:[]))]}/>
      <FilterMenu label={t.model} value={filters.model} onChange={model=>update({...filters,model})}
        options={[{value:"",label:t.dhModels},...unique(items.flatMap(models))]}/>
    </div>}
    <div className="hp-group"><span>{t.dhHistory} · {visible.length}</span>
      {(changed || filters.query) && <Button size="compact" variant="ghost" onClick={()=>update(initial)}>{t.tkReset}</Button>}
    </div>
    {!visible.length && <div className="hp-none" role="status">{t.dhNoMatch}</div>}
    {shown.map(item=>{
      const Icon=item.kind==="goal"?Target:item.thread?MessageSquare:item.schedule?CalendarClock:Landmark;
      return <div key={item.id} className="dh-row" data-current={item.id===active}>
        <button className="dh-open" data-record={item.id} aria-current={item.id===active?"page":undefined} onClick={()=>select(item)}>
          <bdi>{topic(item)}</bdi>
          <span className="dh-meta"><Icon size={13}/>{item.kind==="goal"?t.dhGoal:item.thread?t.dhFromChat:item.schedule?t.dhFromSchedule:item.project}
            <Outcome item={item}/></span>
          <span className="dh-models">{models(item).map((name,i)=>
            <span key={i}><ProviderMark agent={item.kind==="goal"?provider(name):item.run.people[i].provider} size={13}/>{name}</span>)}</span>
        </button>
        {item.kind==="debate" && item.thread && <button className="resource-row"
          onClick={()=>go({view:"chat",id:item.thread})}>
          <MessageSquare size={13}/>{t.openChat}<bdi className="sr-only">{topic(item)}</bdi><ArrowUpRight size={13}/>
        </button>}
      </div>;
    })}
    {visible.length>shown.length && <Button variant="ghost" size="sm" onClick={()=>more(shown.length+12)}>{t.dhMore}</Button>}
    <ModelFields view="townhall"/>
  </>;
}

// The last visited branch is the one the chat link can reopen. Keys stay
// local to this mounted view. No draft or thread identifier enters the URL.
function useChatHistory(recent:Props["recent"]){
  const [,notify]=useState(0);
  const [rooms]=useState(()=>[...recent.values()].reverse());
  const [keys]=useState(()=>new Map<string,string>());
  useEffect(()=>{
    const off=rooms.map(room=>room.subscribe(()=>notify(n=>n+1)));
    for(const room of rooms) if(room.get().board?.runs.some(running))void room.refresh();
    notify(n=>n+1);
    return ()=>off.forEach(stop=>stop());
  },[rooms]);
  return rooms.flatMap((room,i)=>(room.get().board?.runs??[]).map((run):Discussion=>{
    const ref=i+"/"+run.id;
    if(!keys.has(ref))keys.set(ref,"chat-"+keys.size);
    return {id:keys.get(ref)!,thread:room.thread,kind:"debate",run,dissent:[]};
  }));
}

export function DebateHall({id,recent,go,schedules,examples,stage}:Props){
  const t=useLabels();
  const chat=useChatHistory(recent);
  const state=useSyncExternalStore(schedules?.subscribe??noSubscription,schedules?.get??empty);
  useEffect(()=>schedules?.refresh(),[schedules]);
  const [filters,update]=useState(initial);
  const [local,pick]=useState<string>();
  const [warn,showWarning]=useState(false);
  const [narrow,resize]=useState(true);
  const root=useRef<HTMLDivElement>(null);
  const field=useRef<HTMLInputElement>(null);
  const last=useRef<string>(undefined);
  const tab=id==="team" || id==="schedules" ? id:"history";
  const items:RecordItem[]=[...chat,...(state?.data?.runs??[]).map(run=>scheduled(t,run)),...(examples?records(t):[])];
  const visible=items.filter(item=>matches(item,filters));
  const selected=tab==="history" ? id??local : undefined;
  const item=selected ? items.find(entry=>entry.id===selected) : narrow?undefined:visible[0];
  const detail=!!selected || !narrow;
  const blocked=!!state?.busy || state?.error==="dhError";
  const open=(dest?:string)=>{
    pick(undefined);
    go({view:"townhall",id:dest});
  };
  function select(entry:RecordItem){
    if(!matches(entry,filters))update(initial);
    if(entry.kind==="debate" && entry.thread){
      if(id)open();
      pick(entry.id);
    }else open(entry.id);
  }
  function change(next:Filters){
    update(next);
    if(selected && (!item || !matches(item,next)))open();
  }
  useLayoutEffect(()=>{
    const el=root.current!;
    const size=new ResizeObserver(()=>resize(el.clientWidth<800));
    size.observe(el);
    resize(el.clientWidth<800);
    return ()=>size.disconnect();
  },[]);
  useLayoutEffect(()=>{
    if(narrow && selected)root.current?.querySelector<HTMLButtonElement>("[data-hall-back]")?.focus();
    if(narrow && !selected && last.current && tab==="history"){
      const button=root.current?.querySelector<HTMLButtonElement>('[data-record="'+last.current+'"]');
      (button??field.current)?.focus();
    }
    last.current=selected;
  },[tab,selected,narrow]);
  const tabs=[["history",History,t.dhHistory],["schedules",CalendarClock,t.dhSchedules],["team",Users,t.dhTeam]] as const;
  return <div ref={root} className="hp-root dh-root" data-narrow={narrow} {...workspaceAreaProps("townhall",10,t.townhall)}
    onKeyDown={e=>{
      if(e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey ||
        (e.target as HTMLElement).closest("input,select,textarea,[role=dialog],[role=menu]"))return;
      if(e.key==="Escape" && selected){e.preventDefault();open();}
      if(e.key==="/" && tab==="history" && !(narrow && selected)){e.preventDefault();field.current?.focus();}
    }}>
    <div className="dh-top">
      <div className="tk-tabs" role="group" aria-label={t.dhSections}
        onKeyDown={e=>{
          if(!["ArrowLeft","ArrowRight","Home","End"].includes(e.key))return;
          e.preventDefault();
          const i=tabs.findIndex(([key])=>key===tab);
          const next=e.key==="Home"?0:e.key==="End"?2:(i+(e.key==="ArrowLeft"?2:1))%3;
          e.currentTarget.querySelectorAll("button")[next].focus();
          open(next?tabs[next][0]:undefined);
        }}>
        {tabs.map(([key,Icon,label])=><button key={key} data-hall-tab={key} aria-pressed={tab===key}
          onClick={()=>open(key==="history"?undefined:key)}><Icon/>{label}</button>)}
      </div>
      {stage && <Button size="sm" variant="outline" aria-label={t.dhNew} title={t.dhNew}
        onClick={()=>showWarning(!stage())}><Plus/><span>{t.dhNew}</span></Button>}
    </div>
    {warn && <div className="hp-actions dh-alert" role="alert">{t.dhDraft}
      <Button size="compact" variant="outline" onClick={()=>go({view:"chat",id:"pilot-empty"})}>{t.openChat}</Button>
      <Button size="compact" variant="ghost" onClick={()=>showWarning(false)}>{t.close}</Button>
    </div>}
    {state?.error && <div className="hp-actions dh-alert" role="alert">{t[state.error]}
      <Button size="compact" variant="outline" disabled={state.busy} onClick={schedules?.refresh}>{t.retry}</Button></div>}
    {tab==="team" ? <Team select={select} items={items}/> :
      tab==="schedules" ? !schedules?<div className="notice" role="status">{t.dhUnavailable}</div> :
        state?.data ? <DebatePlanner book={schedules} data={state.data} blocked={blocked} open={open}/> :
        !state?.error && <div className="notice" role="status">{t.loading}</div> :
      <div className="dh-history">
        <section className="hp-list" hidden={narrow && detail} aria-label={t.dhHistory}>
          <HistoryList {...{items,visible,select,filters,field,go}} active={item?.id} update={change}/>
        </section>
        {detail && <div className="dh-scroll" key={item?.id??"empty"}>
          {narrow && <Button data-hall-back="" size="sm" variant="ghost-muted" onClick={()=>open()}><ArrowLeft/>{t.dhBack}</Button>}
          {item ? <Details item={item} go={go}/> :
            <div className="hp-none" role="status">{selected?.startsWith("run-") && schedules && !state?.data && !state?.error
              ?t.loading:selected?t.dhMissing:t.dhNoMatch}
              {selected && !narrow && <Button size="sm" variant="outline" onClick={()=>open()}>{t.dhBack}</Button>}</div>}
        </div>}
      </div>}
  </div>;
}
