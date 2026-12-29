import {createContext,use,useEffect,useMemo,useState,useSyncExternalStore} from "react";
import {Bot,ChevronDown,GitBranch,GitFork,ListPlus,Play,RotateCcw,Send,Split,Square,X} from "lucide-react";
import {ComposerBanner} from "./source/ComposerBanner";
import {Popover,PopoverPopup,PopoverTitle,PopoverTrigger} from "./source/popover";
import {messageText} from "./intake";
import {ProviderMark} from "./ProviderMark";
import {Button} from "./source/button";
import {QueueRow,TurnButton} from "./source/TurnActions";
import {StopGenerationButton} from "./source/ComposerPrimaryActions";
import {useLabels} from "./controlsContext";
import {allowed,TurnSession,type BranchAction,type Transport,type TurnState} from "./turns";

export const OpenRelated=createContext<((tab:string)=>void)|undefined>(undefined);
const noop=()=>()=>{};
const empty=()=>undefined;
export function useTurns(source:Transport|undefined,thread:string|undefined,revision:number) {
  const [sessions]=useState(()=>new Map<string,TurnSession>());
  const session=useMemo(()=>{
    if(!source || !thread) return;
    if(!sessions.has(thread)) sessions.set(thread,new TurnSession(source,thread));
    return sessions.get(thread);
  },[source,thread,sessions]);
  const view=useSyncExternalStore(session?.subscribe??noop,session?.snapshot??empty);
  useEffect(()=>{void session?.refresh();},[session,revision]);
  if(!session || !view) return;
  const disabled=!view.data?.write || !!(view.pending || view.stale || view.uncertain);
  const stop=view.data?.busy && !disabled ? ()=>void session.submit(view.data!,"stop"):undefined;
  return {session,view,disabled,stop,sample:!!source?.start};
}
export type TurnControls=NonNullable<ReturnType<typeof useTurns>>;
export type Route="normal"|"local"|"steer"|"helper";
export function dispatch(data:TurnState,route:Route) {
  if(route==="helper") return "helper";
  if(route==="steer") return "steer";
  if(data.busy) return "queue";
  return "send";
}

type Props={turns:TurnControls;route:Route;choose:(route:Route)=>void};
export function TurnSubmit({turns,route,submit,ready}:Omit<Props,"choose">&{submit:()=>void;ready:boolean}) {
  const t=useLabels(),{data,pending}=turns.view;
  if (!data?.write) return null;
  const resume=data.canResume && (!ready || !!data.queue.length) && !data.busy && route==="normal";
  const action=resume ? "resume":dispatch(data,route);
  const label={queue:t.turnQueue,steer:t.turnSteer,send:t.turnSend,resume:t.turnResume,helper:t.turnHelper}[action];
  return <>
    {data.busy && <StopGenerationButton label={t.decisionStop} pending={!turns.stop}
      onStop={()=>turns.stop?.()}/>}
    <TurnButton label={label} mode={action==="helper"?"send":action} pending={!!pending}
      disabled={turns.disabled || (route==="local" && data.busy) || (!resume && !ready) || !allowed(data,action,route==="local"?"local":"")}
      onClick={resume ? ()=>void turns.session.submit(data,"resume"):submit}/>
  </>;
}

export function TurnPanel({turns,route,choose,insert,files}:Props & {insert:(text:string,files:readonly File[])=>boolean;files:boolean}) {
  const t=useLabels(),{session,view,disabled,sample}=turns;
  const open=use(OpenRelated);
  const {data:v,pending,error,stale,uncertain}=view;
  const [details,expand]=useState(false);
  const [confirm,review]=useState<BranchAction>();
  const [note,setNote]=useState("");
  const [removed,restore]=useState<{text:string;attachmentId?:string}[]>([]);
  if(!v && !stale) return null;
  const target=v?.owner==="codex"?"claude-code":"codex";
  const agents={codex:"Codex","claude-code":"Claude Code",local:t.turnLocal};
  const names={fork:t.turnForkShort,rewind:t.turnRewindShort,handoff:t.turnHandoffShort};
  const title={fork:t.turnFork,rewind:t.turnRewind,handoff:t.turnHandoff};
  const notice=pending ? t.turnPending:stale ? t.turnRead:error ? t[error]:files ? (route==="helper" || route==="steer" ? t.turnFiles:t.mediaSend):null;
  const idle=v && !v.busy && !v.queue.length;
  const toggle=(r:Route)=>choose(r===route?"normal":r);
  const branch=v?.branches.find(b=>b.id===v.branch);
  return <ComposerBanner.Attachment className="decision-tray turn-tray">
    <ComposerBanner.Root>
      <div data-review="" data-turn={v?.branch} aria-busy={!!pending}>
        {v && <div className="turn-bar">
          <Button size="sm" variant="ghost" aria-label={t.turnOptions} aria-expanded={details}
            onClick={()=>{expand(!details);review(undefined);}}>
            <GitBranch/><span>{branch?names[branch.action]:t.turnMain}</span><ChevronDown/>
          </Button>
          <span className="turn-state" role="status">{!v.write?t.readOnly:v.busy?t.turnActive:t.decisionSample}</span>
          {sample && v.busy && <Button variant="outline" size="sm" aria-label={t.turnFinish}
            disabled={disabled} onClick={()=>void session.submit(v,"finish",t.turnAnswer)}><Play/>{t.turnFinishShort}</Button>}

          {v.canSteer && <Button size="icon-sm" variant="ghost" disabled={disabled} aria-pressed={route==="steer"}
            aria-label={t.turnSteer} title={t.turnSteer} onClick={()=>toggle("steer")}><Send/></Button>}
          <Button size="icon-sm" variant="ghost" disabled={disabled} aria-pressed={route==="helper"}
            aria-label={t.turnHelpers} title={t.turnHelpers} onClick={()=>toggle("helper")}><Bot/></Button>
        </div>}
        {notice && <div className="review-notice" role="status">
          <span>{notice}</span>
          {!pending && (stale ? <Button key="read" variant="outline" size="sm" onClick={session.refresh}>{t.retry}</Button> :
            uncertain ? <Button key="receipt" variant="outline" size="sm-multiline" disabled={!v?.write} onClick={session.retry}>{t.turnRetry}</Button> :
              error && <Button size="icon-sm" variant="ghost" aria-label={t.close} onClick={session.dismiss}><X/></Button>)}
        </div>}
        {v && <div className="review-scroll">
          {details && <div className="turn-options">
            {v.branches.length>0 && <label>{t.turnBranch}
              <select className="review-input" disabled={disabled || !idle} value={v.branch}
                onChange={event=>void session.submit(v,"switch","",event.currentTarget.value)}>
                <option value="main">{t.turnMain}</option>
                {v.branches.map((b,i)=><option key={b.id} value={b.id}>{names[b.action]} {i+1} · {agents[b.agent]}</option>)}
              </select>
            </label>}
            {!confirm && <div className="turn-actions">{(["fork","rewind","handoff"] as const).map(action=>
              <Button key={action} size="sm-multiline" variant="ghost" disabled={disabled || !allowed(v,action,target)}
                onClick={()=>review(action)}>
                {action==="fork"?<GitFork/>:action==="rewind"?<RotateCcw/>:<Split/>}{title[action]}
              </Button>)}</div>}
            {confirm && <>
              <strong>{title[confirm]}</strong>
              <p>{confirm==="handoff"?t.turnPreview:t.turnHistory}</p>
              {confirm==="handoff" && <label>{t.turnTo} · {agents[target]}
                <textarea className="review-input" aria-label={t.turnNote} placeholder={t.turnNote} value={note}
                  maxLength={2000} onChange={event=>setNote(event.currentTarget.value)}/>
              </label>}
              <div className="turn-actions">
                <Button variant="ghost" size="sm" onClick={()=>review(undefined)}>{t.back}</Button>
                <Button size="sm" disabled={disabled || !allowed(v,confirm,target) || (confirm==="handoff" && !note.trim())}
                  onClick={()=>void session.submit(v,confirm,confirm==="handoff"?note.trim():"",confirm==="handoff"?target:"")}>
                  {t.turnConfirm}
                </Button>
              </div>
            </>}
          </div>}
          {route!=="normal" && <div className="turn-line">
            {route==="helper"?<Bot/>:route==="local"?<GitBranch/>:<Send/>}
            <span>{route==="helper"?t.turnHelperHint:route==="local"?t.turnLocal:t.turnSteer}</span>
            <Button size="icon-sm" variant="ghost" aria-label={t.back} onClick={()=>choose("normal")}><X/></Button>
          </div>}
          {!!v.queue.length && <ol className="turn-queue" aria-label={t.turnQueued}>
            {v.queue.map(item=><QueueRow key={item.id} text={item.text} disabled={disabled} sendLabel={t.turnNow}
              removeLabel={t.turnRemove} onSend={()=>void session.submit(v,"now","",item.id)}
              onRemove={()=>void session.submit(v,"remove","",item.id,()=>restore(prev=>[...prev,item]))}/>)}
          </ol>}
          {removed.map(({text,attachmentId},i)=><div className="turn-line" key={i}>
            <ListPlus/><span title={text}>{t.turnRecovered} · {text}</span>
            <Button size="sm" variant="outline" onClick={()=>{
              const files=session.files(attachmentId);
              if(insert(messageText(text,files),files??[])) restore(prev=>prev.filter((_,index)=>index!==i));
            }}>{t.turnInsert}</Button>
            <Button size="icon-sm" variant="ghost" aria-label={t.close} onClick={()=>restore(prev=>prev.filter((_,index)=>index!==i))}><X/></Button>
          </div>)}
          {v.helpers.map(item=><div className="turn-line" key={item.id}>
            {open && v.relations?.some(r=>r.id===item.id && r.lineage?.kind==="helper") ?
              <Button variant="ghost" size="sm" className="lineage-link" onClick={()=>open("relation-"+item.id)}
                aria-label={t.lineOpenHelper+" · "+item.text} title={t.lineOpenHelper}>
                <Bot/><span>{item.text}</span>
              </Button> : <><Bot/><span title={item.text}>{item.text}</span></>}
            <Button size="icon-sm" variant="ghost" disabled={disabled} aria-label={t.turnStopHelper}
              onClick={()=>void session.submit(v,"stopHelper","",item.id)}><Square/></Button>
          </div>)}
        </div>}
      </div>
    </ComposerBanner.Root>
  </ComposerBanner.Attachment>;
}

export function TurnTarget({turns,route,choose}:Props) {
  const t=useLabels(),v=turns.view.data;
  const [open,setOpen]=useState(false);
  if (!v) return null;
  const local=route==="local" || ((v.busy || v.queue.length>0) && v.agent==="local");
  const owner=v.owner==="claude-code"?"Claude Code":"Codex";
  const locked=turns.disabled || v.busy || !!v.queue.length || route==="helper";
  return <Popover open={open && !locked} onOpenChange={setOpen}>
    <PopoverTrigger render={<Button className="model" variant="ghost" size="sm"/>}
      aria-label={t.turnModel} title={t.turnModel} disabled={locked}>
      <ProviderMark agent={local?"local":v.owner}/>
      <bdi>{local?t.turnLocal:owner}</bdi><ChevronDown/>
    </PopoverTrigger>
    <PopoverPopup side="top" align="end" width="sm" padding="compact" aria-label={t.turnModel}>
      <div className="turn-target">
        <PopoverTitle>{t.turnModel}</PopoverTitle>
        {(["normal","local"] as const).map(item=>
          <Button key={item} variant="ghost" aria-pressed={(item==="local")===local}
            onClick={()=>{choose(item);setOpen(false);}}>
            <ProviderMark agent={item==="local"?"local":v.owner}/>{item==="local"?t.turnLocal:owner}
          </Button>)}
      </div>
    </PopoverPopup>
  </Popover>;
}
