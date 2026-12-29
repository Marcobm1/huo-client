import {useState} from "react";
import {ArrowUpRight,Check,Play,Plus,RefreshCw,Trash2} from "lucide-react";
import {useLabels} from "./controlsContext";
import {questionIssue} from "./debates";
import {scheduleModels,validSchedule,type ScheduleData,type SchedulePlan} from "./debateSchedules";
import {provider} from "./hallHistory";
import {useModels} from "./ModelWorkspace";
import {ProviderMark} from "./ProviderMark";
import type {ScheduleBook} from "./scheduleBook";
import {Button} from "./source/button";
import {Input} from "./source/input";
import {ScheduleRow} from "./source/ScheduleRow";
import {Switch} from "./source/switch";
import {ThreadDetailsSection} from "./source/ThreadDetailsSection";

type FormProps={save:(plan:SchedulePlan)=>Promise<void>;blocked:boolean;book:ScheduleBook};
function ScheduleForm({save,blocked,book}:FormProps){
  const t=useLabels();
  const {defaults}=useModels();
  function set(next:SchedulePlan){
    book.draft=next;
    edit(next);
  }
  const [form,edit]=useState<SchedulePlan>(()=>{
    if(book.draft)return book.draft;
    const names=[defaults.first.id,defaults.second.id];
    const people=names.every(m=>scheduleModels.includes(m)) && names[0]!==names[1]?names:["Astra","Sonnet"];
    return {name:"",topic:"",people,moderator:Math.max(0,people.indexOf(defaults.moderator.id)),hours:168,window:""};
  });
  const plan={...form,name:form.name.trim(),topic:form.topic.trim(),window:form.window.trim()};
  const issue=questionIssue(form.name) || questionIssue(form.topic);
  const windowIssue=!validSchedule({...plan,name:"n",topic:"t",people:["Astra","Sonnet"],moderator:0,hours:1});
  const message=issue ? t[issue] : windowIssue ? t.dhWindowError :
    [...plan.name].length>60 || [...plan.topic].length>300 ? t.dhNameLimit :
    !Number.isInteger(plan.hours) || plan.hours<1 || plan.hours>8760 || plan.people.length<2 ? t.dhBounds : "";
  const disabled=blocked || !!message || !validSchedule(plan);
  function toggle(model:string){
    const people=form.people.includes(model)?form.people.filter(m=>m!==model):[...form.people,model];
    set({...form,people,moderator:Math.max(0,people.indexOf(form.people[form.moderator]))});
  }
  return <form className="dh-form" onSubmit={e=>{e.preventDefault();if(!disabled)void save(plan);}}>
    <fieldset disabled={blocked}>
      <legend>{t.dhSchedule}</legend>
      <label>{t.dhName}<Input required value={form.name} onChange={e=>set({...form,name:e.target.value})}/></label>
      <label>{t.hallTopic}<Input placeholder={t.hallHint} required value={form.topic} onChange={e=>set({...form,topic:e.target.value})}/></label>
      <div className="dh-field">{t.dhRoster}<div className="hp-actions" role="group" aria-label={t.dhRoster}>
        {scheduleModels.map(model=>{
          const chosen=form.people.includes(model);
          return <Button key={model} type="button" size="sm" variant={chosen?"secondary":"outline"}
            aria-pressed={chosen} disabled={!chosen && form.people.length>=4} onClick={()=>toggle(model)}>
            <ProviderMark agent={provider(model)}/>{model}{chosen && <Check/>}
          </Button>;
        })}
      </div></div>
      <div className="dh-fields">
        <label>{t.hallModerator}<select disabled={!form.people.length} value={form.moderator}
          onChange={e=>set({...form,moderator:Number(e.target.value)})}>
          {form.people.map((m,i)=><option key={m} value={i}>{m}</option>)}
        </select></label>
        <label>{t.dhFrequency}<Input type="number" min={1} max={8760} required value={form.hours || ""}
          onChange={e=>set({...form,hours:Number(e.target.value)})}/></label>
        <label>{t.dhWindow}<Input value={form.window} placeholder="09:00-17:00"
          onChange={e=>set({...form,window:e.target.value})}/></label>
      </div>
      {message && <small className="dh-error" role="alert">{message}</small>}
      <Button size="sm" type="submit" disabled={disabled}>{t.dhSave}</Button>
    </fieldset>
  </form>;
}

export function DebatePlanner({book,data,blocked,open}:{book:ScheduleBook;data:ScheduleData;blocked:boolean;open:(id:string)=>void}){
  const t=useLabels();
  const [creating,create]=useState(!!book.draft || !data.schedules.length);
  const [confirm,ask]=useState("");
  const [saved,mark]=useState("");
  const full=data.schedules.length>=12;
  const limit=data.runs.length>=24;
  async function save(plan:SchedulePlan){
    const next=await book.write({action:"create",revision:data.revision,plan});
    if(next){
      book.draft=undefined;
      mark(next.schedules[0].id);
      create(false);
    }
  }
  return <div className="dh-scroll">
    <div className="dh-layout">
      <div className="dh-planner">
        <div className="dh-heading"><h2>{t.dhSchedules}</h2>
          <Button size="icon-sm" variant="ghost" aria-label={t.dhRefresh} disabled={blocked} onClick={book.refresh}><RefreshCw/></Button>
          {!creating && <Button size="sm" variant="outline" disabled={full} onClick={()=>create(true)}><Plus/>{t.dhSchedule}</Button>}
        </div>
        <p className="hp-dim">{t.dhSim}</p>
        {(full || limit) && <small role="status">{t.dhFull}</small>}
        {creating && <ScheduleForm book={book} save={save} blocked={blocked || full}/>}
        {!data.schedules.length && <p className="hp-dim">{t.dhEmpty}</p>}
        {data.schedules.map(sc=>{
          const action=(action:"toggle"|"run"|"delete")=>book.write({action,revision:data.revision,id:sc.id});
          const paused=!sc.enabled;
          const line=[paused?t.dhPaused:t.dhEnabled,t.dhEvery.replace("{n}",String(sc.hours)),sc.window].filter(Boolean).join(" · ");
          return <section className="dh-schedule" key={sc.id} data-schedule={sc.id}>
            <ul><ScheduleRow task={{...sc,title:sc.name}} line={line}>
              <Switch checked={sc.enabled} aria-label={(paused?t.dhResume:t.dhPause).replace("{name}",sc.name)}
                disabled={blocked} onCheckedChange={()=>void action("toggle")}/>
            </ScheduleRow></ul>
            <p dir="auto">{sc.topic}</p>
            <small>{sc.people.join(" · ")} · {t.hallModerator} {sc.people[sc.moderator]}</small>
            {confirm===sc.id ? <div className="hp-actions" role="group" aria-label={t.dhDelete}>
              <span>{t.dhConfirm}</span>
              <Button size="sm" variant="outline" disabled={blocked} onClick={()=>ask("")}>{t.cancelMedia}</Button>
              <Button size="sm" variant="secondary" disabled={blocked} onClick={()=>void action("delete")}>{t.dhDelete}</Button>
            </div> : <div className="hp-actions">
              <Button size="sm" variant="outline" disabled={blocked || paused || limit}
                onClick={async()=>{const next=await action("run");if(next)mark(next.runs[0].id);}}><Play/>{t.dhRun}</Button>
              {saved===sc.id && <small role="status">{t.dhSaved}</small>}
              {data.runs[0]?.schedule===sc.id && saved===data.runs[0].id &&
                <Button size="sm" variant="secondary" onClick={()=>open(saved)}>{t.dhOpen}<ArrowUpRight/></Button>}
              <Button variant="ghost-muted" size="icon-sm" aria-label={t.dhDeleteNamed.replace("{name}",sc.name)}
                disabled={blocked} onClick={()=>ask(sc.id)}><Trash2/></Button>
            </div>}
          </section>;
        })}
      </div>
      <aside className="hp-aside">
        <ThreadDetailsSection headingId="dh-runs" title={t.dhHistory}>
          {data.runs.length?data.runs.map(run=><button key={run.id} className="hp-link" onClick={()=>open(run.id)}>
            <Play/><span dir="auto">{run.name} · {run.topic}</span><ArrowUpRight/>
          </button>):<small className="dh-empty">{t.dhNoRuns}</small>}
        </ThreadDetailsSection>
      </aside>
    </div>
  </div>;
}
