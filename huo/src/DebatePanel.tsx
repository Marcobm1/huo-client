import {useEffect,useMemo,useState,useSyncExternalStore} from "react";
import {ArrowUpRight,CheckCircle2,ChevronDown,Landmark,Plus,RotateCcw,Square,X} from "lucide-react";
import {Button} from "./source/button";
import {Dialog,DialogPopup,DialogTitle} from "./source/dialog";
import {Spinner} from "./source/spinner";
import {useLabels} from "./controlsContext";
import {ChoiceLabel,ModelPicker} from "./ModelPicker";
import {useModels} from "./ModelWorkspace";
import {isProvider} from "./models";
import type {Choice} from "./modelSelection";
import type {Slot} from "./Composer";
import type {Row} from "./adapter";
import type {Participant,Proposal} from "./debateIntent";
import {DebateRoom,duplicate,lookup,metered,plan,questionIssue,running,total,valid,
  type Board,type DebateSource,type Plan,type Run} from "./debates";

const noop=()=>()=>{};
const empty=()=>undefined;
export function useDebates(source:DebateSource|undefined,slot:Slot,row:Row,branch:string,revision:number) {
  const t=useLabels();
  const lines=useMemo(()=>[t.hallDemo1,t.hallDemo2,t.hallDemo3,t.hallDemo4,t.hallDemoEnd],[t]);
  const room=useMemo(()=>{
    if(!source) return;
    if(slot.room?.source===source) return slot.room;
    return new DebateRoom(source,row.id,branch,row.agent);
  },[source,slot,row.id,branch,row.agent]);
  const state=useSyncExternalStore(room?.subscribe??noop,room?.get??empty);
  useEffect(()=>{
    if(room) {slot.room=room;void room.refresh();}
  },[room,slot,revision]);
  useEffect(()=>room?.simulate(lines),[room,state?.board,lines]);
  return room && state ? {room,state,lines}:undefined;
}
export type DebateControls=NonNullable<ReturnType<typeof useDebates>>;
export type Review={proposal:Proposal;board:Board;edit:number};

function choice(p:Participant,i:number):Choice {
  const provider=isProvider(p.provider)?p.provider:i===1?"claude-code":"codex";
  return {provider,id:p.model,label:lookup(p)?.label??"",effort:p.effort??"",fast:false};
}
export function DebateNotice({controls}:{controls:DebateControls}) {
  const t=useLabels(),{state,room}=controls;
  if(!state.error) return null;
  return <div role="alert" className="draft-note">{t[state.error]}
    {["hallUnavailable","turnStale","turnDenied"].includes(state.error) &&
      <button onClick={room.retry}>{t.retry}</button>}
    <button aria-label={t.close} onClick={room.dismiss}><X size={14}/></button>
  </div>;
}

export function DebateEditor({review,controls,close,start,message,files,changed}:{
  review:Review;controls:DebateControls;close:()=>void;start:(p:Plan)=>void;message?:()=>void;
  files:boolean;changed:boolean;
}) {
  const {proposal,board}=review;
  const t=useLabels(),{state}=controls;
  const {defaults}=useModels();
  const [p,set]=useState(()=>plan(proposal));
  const patch=(change:Partial<Plan>)=>set({...p,...change});
  const speaker=(i:number)=>t.hallPerson.replace("{n}",String(i+1));
  const stale=changed || board.revision!==state.board?.revision || board.agent!==state.board?.agent;
  const issue=questionIssue(p.topic);
  const council=p.mode==="council";
  const length=council?p.rounds:p.turns;
  function fillDefaults() {
    const people=p.people.map((person,i)=>{
      if(person.model || i>1) return person;
      const model=i===0 ? defaults.first:defaults.second;
      if(person.provider && person.provider!==model.provider) return person;
      return {provider:model.provider,model:model.id,effort:model.effort};
    });
    const index=people.findIndex(person=>person.provider===defaults.moderator.provider && person.model===defaults.moderator.id);
    patch({people,moderator:proposal.settings.moderator??Math.max(0,index),confirm_cost:false});
  }
  function changePerson(i:number,c?:Choice) {
    const people=p.people.slice();
    if(c) people[i]={provider:c.provider,model:c.id,effort:c.effort};
    else people.splice(i,1);
    const moderator=c || i>p.moderator ? p.moderator : i===p.moderator ? 0 : p.moderator-1;
    patch({people,moderator,confirm_cost:false});
  }
  return <Dialog open onOpenChange={open=>{if(!open && !state.busy)close();}}>
    <DialogPopup className="debate-popup" bottomStickOnMobile={false}>
      <DialogTitle><Landmark size={17}/>{t.hallTitle}</DialogTitle>
      <div className="debate-body">
        <label className="debate-field">{t.hallTopic}
          <textarea rows={3} value={p.topic} placeholder={t.hallHint} dir="auto"
            onChange={event=>patch({topic:event.currentTarget.value})}/>
        </label>
        {proposal.unmatched && <p>{t.hallCheck}</p>}
        {proposal.context_needed && <p>{t.hallContext}</p>}
        {proposal.timing && <p>{t.hallTiming}</p>}
        {files && <p>{t.hallFiles}</p>}
        {issue && <p role="alert">{t[issue]}</p>}
        <div className="debate-people">
          {p.people.map((person,i)=><div key={i}>
            <span>{speaker(i)}{person.provider && !person.model && <small>{t.hallPick}</small>}</span>
            <ModelPicker debate value={choice(person,i)} label={speaker(i)}
              placeholder={person.provider?undefined:t.hallPick}
              onChange={c=>changePerson(i,c)}/>
            {p.people.length>2 && <Button size="icon" variant="ghost" onClick={()=>changePerson(i)}
              aria-label={t.hallRemove.replace("{n}",String(i+1))}><X/></Button>}
          </div>)}
        </div>
        {duplicate(p) && <p role="alert">{t.hallDuplicates}</p>}
        <div className="debate-extras">
          {p.people.length<4 && <Button variant="ghost" size="sm" className="debate-add"
            onClick={()=>patch({people:[...p.people,{provider:"",model:""}]})}><Plus/>{t.hallAdd}</Button>}
          {p.people.slice(0,2).some((person,i)=>!person.model && (!person.provider ||
            person.provider===(i===0?defaults.first:defaults.second).provider)) &&
            <Button size="sm" variant="ghost" onClick={fillDefaults}>{t.hallDefaults}</Button>}
        </div>
        <details className="debate-settings">
          <summary><ChevronDown size={14}/>{t.hallDetails}
            <span>{council?t.hallRounds:t.hallTurns} · {length}</span>
          </summary>
          <div>
            <label>{t.hallFormat}<select value={p.mode} onChange={event=>patch({mode:event.target.value==="council"?"council":"open_floor"})}>
              <option value="council">{t.hallCouncil}</option><option value="open_floor">{t.hallFloor}</option>
            </select></label>
            <label>{council?t.hallRounds:t.hallTurns}
              <select value={length} onChange={event=>patch(council ? {rounds:+event.target.value}:{turns:+event.target.value})}>
                {Array.from({length:council?4:29},(_,i)=><option key={i}>{council?i:i+2}</option>)}
              </select>
            </label>
            <label>{t.hallModerator}<select value={p.moderator} onChange={event=>patch({moderator:+event.target.value})}>
              {p.people.map((person,i)=><option key={i} value={i}>{lookup(person)?.label??speaker(i)}</option>)}
            </select></label>
          </div>
        </details>
        {metered(p) && <label className="debate-cost"><input type="checkbox" checked={p.confirm_cost}
          onChange={event=>patch({confirm_cost:event.target.checked})}/>{t.hallCost}</label>}
        <p>{t.hallSample}</p>
        {stale && <p role="alert">{t.turnStale}</p>}
        <DebateNotice controls={controls}/>
      </div>
      <div className="debate-actions">
        {message && <Button variant="ghost" size="sm" disabled={changed || state.busy} onClick={message}>{t.hallMessage}</Button>}
        <Button size="sm" disabled={!valid(p) || stale || !state.board?.write || state.busy}
          onClick={()=>start(p)}>{proposal.timing?t.hallNow:t.hallStart}</Button>
      </div>
    </DialogPopup>
  </Dialog>;
}

function Status({run}:{run:Run}) {
  const t=useLabels();
  const label={running:t.hallBusy,synthesizing:t.hallWriting,done:t.hallDone,stopped:t.hallStopped,failed:t.hallFailed};
  return <div className="debate-status" role="status">
    {running(run)?<Spinner size="sm" tone="muted" aria-hidden="true"/>:run.state==="done"?<CheckCircle2 size={14}/>:<Landmark size={14}/>}
    {label[run.state]}<span>·</span>{t.hallProgress.replace("{n}",String(run.entries.length)).replace("{total}",String(total(run)))}
  </div>;
}

function Actions({controls,run}:{controls:DebateControls;run:Run}) {
  const t=useLabels(),{room,lines,state:{busy,board}}=controls;
  if(!board?.write) return null;
  if(run.state==="failed") return <Button size="sm" variant="secondary" disabled={busy || board.runs.some(running)}
    onClick={()=>void room.apply(board,{action:"retry",id:run.id})}><RotateCcw/>{t.hallRetry}</Button>;
  if(!running(run)) return null;
  return <>
    {room.source.step && <Button size="sm" variant="ghost" disabled={busy} onClick={()=>room.step(lines,true)}>{t.hallFinish}</Button>}
    <Button size="sm" variant="ghost" disabled={busy}
      onClick={()=>void room.apply(board,{action:"stop",id:run.id})}><Square/>{t.hallStop}</Button>
  </>;
}

function Roster({run}:{run:Run}) {
  const t=useLabels();
  return <div className="debate-roster">
    {run.people.map((p,i)=><span key={i} title={run.moderator===i?t.hallModerator:undefined}>
      <ChoiceLabel choice={choice(p,i)}/>
    </span>)}
  </div>;
}

export function DebateTurns({run,dissent=[]}:{run:Run;dissent?:number[]}) {
  const t=useLabels();
  return <>{run.entries.map(({speaker,text},i)=><section key={i} data-hall-turn={i}>
    <h4><ChoiceLabel choice={choice(run.people[speaker],speaker)}/>
      {dissent.includes(i) && <span className="dh-dissent">{t.dhDissent}</span>}
    </h4>
    <div dir="auto">{text}</div>
  </section>)}</>;
}

export function DebateCards({controls}:{controls:DebateControls}) {
  const t=useLabels();
  const [open,view]=useState<string>();
  const runs=controls.state.board!.runs;
  const current=runs.find(running)??runs[0];
  const selected=runs.find(run=>run.id===open);
  return <div className="debate-stack">
    <section className="debate-card" aria-label={t.hallTitle}>
      <div className="debate-heading"><Landmark size={15}/>{t.hallTitle}<span>{t.decisionSample}</span></div>
      <h3 dir="auto">{current.topic}</h3>
      <Roster run={current}/>
      <Status run={current}/>
      {current.summary && <p dir="auto">{current.summary}</p>}
      <div className="debate-actions">
        <Actions controls={controls} run={current}/>
        <Button size="sm" variant="secondary" onClick={()=>view(current.id)}>{t.hallView}<ArrowUpRight/></Button>
      </div>
    </section>
    {runs.length>1 && <details className="debate-history">
      <summary>{t.hallPrevious.replace("{n}",String(runs.length-1))}</summary>
      {runs.filter(run=>run!==current).map(run=><button key={run.id} onClick={()=>view(run.id)}>
        <bdi>{run.topic}</bdi><ArrowUpRight size={14}/>
      </button>)}
    </details>}
    {selected && <Dialog open onOpenChange={next=>{if(!next)view(undefined);}}>
      <DialogPopup className="debate-popup debate-transcript" bottomStickOnMobile={false}>
        <DialogTitle><Landmark size={17}/>{t.hallTitle}</DialogTitle>
        <div className="debate-body">
          <h3 dir="auto">{selected.topic}</h3>
          <Roster run={selected}/>
          <Status run={selected}/>
          <p>{t.hallModerator} · {lookup(selected.people[selected.moderator])?.label}</p>
          <DebateTurns run={selected}/>
          {selected.summary && <section><h4>{t.hallResult}</h4><div dir="auto">{selected.summary}</div></section>}
          <p>{t.hallSample}</p>
          <DebateNotice controls={controls}/>
        </div>
        <div className="debate-actions">
          <Actions controls={controls} run={selected}/>
          <Button size="sm" variant="secondary" onClick={()=>view(undefined)}>{t.hallBack}</Button>
        </div>
      </DialogPopup>
    </Dialog>}
  </div>;
}
