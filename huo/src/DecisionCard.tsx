import {useState} from "react";
import {ChevronDown,PencilLine} from "lucide-react";
import {ComposerPendingApprovalActions} from "./source/ComposerPendingApprovalActions";
import {ComposerPendingUserInputPanel} from "./source/ComposerPendingUserInputPanel";
import {ProposedPlanCard} from "./source/ProposedPlanCard";
import {Button} from "./source/button";
import {useLabels} from "./controlsContext";
import type {Card,Decision,Reply,Review,Mode,Level} from "./decisions";

type Actions={disabled:boolean;send:(decision:Decision)=>void};
type WithReview=Actions & {review:Review};

function Questions({card,send,disabled}:Actions & {card:Extract<Card,{kind:"question"}>}) {
  const t=useLabels();
  const [replies,set]=useState<Reply[]>(()=>card.questions.map(()=>({choices:[],other:""})));
  const update=(index:number,reply:Reply)=>set(old=>old.map((r,i)=>i===index ? reply:r));
  const complete=replies.every(reply=>!!(reply.choices.length || reply.other.trim()));
  const answers=replies.map(r=>({...r,other:r.other.trim()}));
  return <>
    {card.questions.map(({question,options,multi},i)=>{
      const {choices,other}=replies[i];
      return <div key={i} className="review-question">
        {multi && <div className="review-hint">{t.decisionMulti}</div>}
        <ComposerPendingUserInputPanel question={question} options={options} multiSelect={multi}
          disabled={disabled} selected={choices} onSelect={value=>{
            const selected=choices.includes(value) ? choices.filter(c=>c!==value) : multi ? [...choices,value] : [value];
            update(i,{choices:selected,other:multi?other:""});
          }}/>
        <input aria-label={t.decisionOther+" · "+question} className="review-input" placeholder={t.decisionOther}
          maxLength={1000} disabled={disabled} dir="auto" value={other} onChange={event=>{
            const value=event.currentTarget.value;
            update(i,{choices:!multi && value.trim() ? []:choices,other:value});
          }}/>
      </div>;
    })}
    <div className="review-actions">
      <Button variant="ghost" size="sm-multiline" disabled={disabled}
        onClick={()=>send({kind:"question",id:card.id,payload:{skip:true}})}>{t.decisionSkip}</Button>
      <Button size="sm-multiline" disabled={disabled || !complete}
        onClick={()=>send({kind:"question",id:card.id,payload:{answers}})}>{t.decisionAnswer}</Button>
    </div>
  </>;
}

export function DecisionCard({card,send,disabled}:Actions & {card:Card}) {
  const t=useLabels();
  const [editing,edit]=useState(false);
  const [note,write]=useState("");
  const [index,select]=useState(0);
  const [share,setShare]=useState(false);
  const {kind,id,title,detail}=card;
  if (kind==="question") return <Questions card={card} send={send} disabled={disabled}/>;
  const message=note.trim();
  const worker=card.kind==="worker" ? card.choices[index]:undefined;
  const noteLabel=kind==="permission" ? t.decisionNote:t.decisionChange;
  return <div className="review-request">
    {kind==="plan" ?
      <ProposedPlanCard title={title} badge={t.decisionRound.replace("{n}",String(card.round))}>
        <p dir="auto">{detail}</p>
      </ProposedPlanCard> :
      <><h3 dir="auto">{title}</h3>
        {kind==="permission" ? <pre dir="auto">{detail}</pre> : <p dir="auto">{detail}</p>}</>}
    {kind==="worker" && !editing && !!card.choices.length && <>
      <div className="review-worker">
        <span className="review-input" aria-hidden="true">
          {worker && [worker.agent,worker.model,worker.effort].filter(Boolean).join(" · ")}<ChevronDown size={16}/>
        </span>
        <select disabled={disabled} aria-label={t.decisionWorkerModel} value={index}
          onChange={e=>select(Number(e.currentTarget.value))}>
          {card.choices.map(({agent,model,effort},i)=><option value={i} key={i}>
            {[agent,model,effort].filter(Boolean).join(" · ")}
          </option>)}
        </select>
      </div>
      <label className="review-share"><input type="checkbox" checked={share} disabled={disabled}
        onChange={e=>setShare(e.currentTarget.checked)}/>{t.decisionReturn}</label>
    </>}
    {editing && <input className="review-input" aria-label={noteLabel} placeholder={noteLabel} value={note}
      disabled={disabled} dir="auto" maxLength={500} onChange={e=>write(e.currentTarget.value)}/>}
    <div className="review-actions">
      <Button size="sm-multiline" variant="ghost" disabled={disabled} aria-expanded={editing}
        onClick={()=>edit(!editing)}><PencilLine/>{editing ? t.back:noteLabel}</Button>
      {kind==="permission" ? <>
        {!editing && card.offer && <Button size="sm-multiline" disabled={disabled} variant="outline"
          title={t.decisionAlways} onClick={()=>send({kind,id,payload:{allow:true,always:card.offer!.id}})}>
          {card.offer.label}
        </Button>}
        <ComposerPendingApprovalActions disabled={disabled} onRespond={choice=>send({kind,id,
          payload:choice==="accept" ? {allow:true}:{allow:false,...(message && editing ? {note:message}:{})}})}
          options={editing ? [{decision:"decline",label:t.decisionDeny}] :
            [{decision:"decline",label:t.decisionDeny},{decision:"accept",label:t.decisionAllow}]}/>
      </> : editing ?
        <Button size="sm-multiline" disabled={disabled || !message} onClick={()=>send(kind==="plan" ?
          {kind,id,payload:{round:card.round,action:"change",note:message}} :
          {kind,id,payload:{action:"change",note:message}})}>{t.decisionChange}</Button> :
        <>
          <Button size="sm-multiline" variant="outline" disabled={disabled} onClick={()=>send(kind==="plan" ?
            {kind,id,payload:{round:card.round,action:"cancel"}}:{kind,id,payload:{action:"deny"}})}>
            {kind==="plan" ? t.decisionCancelPlan:t.decisionDeny}
          </Button>
          <Button size="sm-multiline" disabled={disabled || (kind==="worker" && !worker)} onClick={()=>send(kind==="plan" ?
            {kind,id,payload:{round:card.round,action:"approve"}} :
            {kind,id,payload:{action:"approve",...worker!,give_result:share}})}>
            {kind==="plan" ? t.decisionApprove:t.decisionAssign}
          </Button>
        </>}
    </div>
  </div>;
}

export function Goal({review,disabled,send}:WithReview) {
  const t=useLabels(), goal=review.goal;
  if (!goal) return null;
  const act=(action:"pause"|"resume"|"stop")=>send({kind:"goal",id:review.chat,payload:{action}});
  return <div className="review-request">
    <h3 dir="auto">{goal.text}</h3>
    <p className="review-hint">{t.decisionGoalHint}</p>
    <div className="review-actions">
      <Button variant="outline" size="sm-multiline" disabled={disabled}
        onClick={()=>act("stop")}>{t.decisionEnd}</Button>
      <Button size="sm-multiline" disabled={disabled} onClick={()=>act(goal.paused?"resume":"pause")}>
        {goal.paused ? t.decisionResume:t.decisionPause}
      </Button>
    </div>
  </div>;
}

export function Permissions({review,disabled,send}:WithReview) {
  const t=useLabels();
  const [mode,pick]=useState(review.mode),[level,ask]=useState(review.level);
  const names={confirm:t.decisionConfirm,host:t.decisionHost,full:t.decisionFull};
  const policy={each:t.decisionEach,edits:t.decisionEdits,auto:t.decisionAuto};
  const changing=mode!==review.mode;
  return <div className="review-request">
    <div className="review-modes">
      <label>{t.decisionMode}
        <select className="review-input" disabled={disabled || review.busy} value={mode}
          onChange={e=>pick(e.currentTarget.value as Mode)}>
          {review.modes.map(m=><option key={m} value={m}>{names[m]}</option>)}
        </select>
      </label>
      {!!review.levels.length && !changing && <label>{t.decisionAsk}
        <select className="review-input" disabled={disabled} value={level}
          onChange={e=>ask(e.currentTarget.value as Level)}>
          {review.levels.map(l=><option key={l} value={l}>{policy[l]}</option>)}
        </select>
      </label>}
    </div>
    {mode!=="confirm" && <p className="review-risk">{mode==="full" ? t.decisionFullRisk:t.decisionHostRisk}</p>}
    <div className="review-actions">
      {review.busy && <span className="review-hint">{t.decisionLocked}</span>}
      <Button disabled={disabled || (changing ? review.busy:level===review.level)} size="sm-multiline"
        onClick={()=>send(changing ? {kind:"mode",id:review.chat,payload:{mode}} :
          {kind:"asks",id:review.chat,payload:{level}})}>{t.decisionApply}</Button>
    </div>
  </div>;
}
