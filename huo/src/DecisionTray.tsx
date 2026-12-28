import {useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore} from "react";
import {ChevronDown,ChevronLeft,ChevronRight,ChevronUp,ClipboardCheck,ListChecks,MessageCircleQuestion,
  ShieldCheck,SlidersHorizontal,Target,Users,X} from "lucide-react";
import {ComposerBanner} from "./source/ComposerBanner";
import {Button} from "./source/button";
import {StopGenerationButton} from "./source/ComposerPrimaryActions";
import {useLabels} from "./controlsContext";
import type {Decision,DecisionSource,Review} from "./decisions";
import {ReviewSession} from "./reviewSession";
import {DecisionCard,Goal,Permissions} from "./DecisionCard";

const inactive=()=>()=>{};
const empty=()=>undefined;
export function useDecisions(source:DecisionSource|undefined,thread:string|undefined,revision:number) {
  const session=useMemo(()=>source && thread ? new ReviewSession(source,thread):undefined,[source,thread]);
  const view=useSyncExternalStore(session?.subscribe??inactive,session?.snapshot??empty);
  useEffect(()=>{void session?.refresh();},[session,revision]);
  if (!session || !view) return;
  const demo=source?.start;
  return {session,view,start:demo ? (t:ReturnType<typeof useLabels>)=>{demo(t);void session.refresh();} : undefined};
}
export type Controls=NonNullable<ReturnType<typeof useDecisions>>;

export function StopReply({controls,parent=false}:{controls:Controls;parent?:boolean}) {
  const t=useLabels(),{review,stopping}=controls.view;
  if (!review?.busy || !review.write) return null;
  return <StopGenerationButton label={stopping?t.decisionStopping:parent?t.decisionStopParent:t.decisionStop}
    pending={stopping} onStop={()=>void controls.session.submit(review,{kind:"cancel",id:review.chat,payload:{}})}/>;
}

export function ParentReview({controls,title,back,stopDemo}:{
  controls?:Controls;title:string;back:()=>void;stopDemo?:()=>void;
}) {
  const t=useLabels(),{review,stale,status}=controls?.view??{};
  if (!stopDemo && (!review || (!review.busy && !review.cards.length && !stale && !status))) return null;
  return <div className="parent-review">
    <Button size="sm" variant="ghost" onClick={back} title={title}>
      <ChevronLeft/><span>{t.decisionParent} · {title}</span>
    </Button>
    <span role="status">{stale ? t.decisionFailed : status ? t[status] :
      review?.cards.length ? t.decisionPending+" · "+review.cards.length : t.liveReceiving}</span>
    {controls && <StopReply controls={controls} parent/>}
    {stopDemo && <StopGenerationButton label={t.decisionStopParent} onStop={stopDemo}/>}
  </div>;
}

type Pane="requests"|"settings"|"goal"|"closed";
export function DecisionTray({controls}:{controls:Controls}) {
  const {review,stale}=controls.view,t=useLabels();
  if (!review && !stale) return null;
  return <ComposerBanner.Attachment className="decision-tray">
    <ComposerBanner.Root>
      {review ? <Tray key={review.chat} controls={controls} review={review}/> :
        <div className="review-actions" role="alert">{t.decisionFailed}
          <Button size="sm" variant="outline" onClick={controls.session.refresh}>{t.retry}</Button>
        </div>}
    </ComposerBanner.Root>
  </ComposerBanner.Attachment>;
}

function Tray({controls,review}:{controls:Controls;review:Review}) {
  const t=useLabels(),{cards,goal,write}=review;
  const {pending,stopping,stale,status}=controls.view;
  const [picked,pick]=useState<string>();
  const [pane,show]=useState<Pane>("requests");
  const index=Math.max(0,cards.findIndex(c=>c.id===picked)), card=cards[index];
  const open=(dest:Pane)=>show(pane===dest ? "closed":dest);
  const pagination=cards.length>1;
  const scroll=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{if (scroll.current) scroll.current.scrollTop=0;},[pane,card?.id]);
  const title={permission:t.decisionPermission,question:t.decisionQuestion,plan:t.decisionPlan,worker:t.decisionWorker};
  const Icon=card ? {permission:ShieldCheck,question:MessageCircleQuestion,plan:ListChecks,worker:Users}[card.kind] : ShieldCheck;
  const disabled=!write || !!(pending || stopping || stale);
  const send=(action:Decision)=>void controls.session.submit(review,action);
  const props={send,disabled};
  const notice=stale ? t.decisionFailed : stopping ? t.decisionStopping : pending ? t.decisionSaving :
    status ? t[status]:undefined;
  const active=pane==="requests" && !!card;
  const move=(n:number)=>{pick(cards[(index+n+cards.length)%cards.length].id);show("requests");};
  return <div data-review={review.chat} data-readonly={!write}
    onClickCapture={e=>{if(e.detail>1 && (e.target as Element).closest(".review-actions")) {
      e.preventDefault();e.stopPropagation();
    }}}>
    <div className="review-bar">
      {card ? <Button className="review-main" variant="ghost" size="sm" aria-expanded={active}
        aria-label={t.decisionPending} title={title[card.kind]} onClick={()=>open("requests")}>
        <Icon/><span>{title[card.kind]}</span>{active?<ChevronDown/>:<ChevronUp/>}
      </Button> : <span className="review-main"><Icon/><span>{write ? t.decisionSample:t.readOnly}</span></span>}
      {pagination && <>
        <Button size="icon-sm" variant="ghost" aria-label={t.decisionPrevious} onClick={()=>move(-1)}><ChevronLeft/></Button>
        <span className="review-count" aria-live="polite">{index+1}/{cards.length}</span>
        <Button size="icon-sm" variant="ghost" aria-label={t.decisionNext} onClick={()=>move(1)}><ChevronRight/></Button>
      </>}
      {goal && <Button variant="ghost" size="icon-sm" aria-label={t.decisionGoal}
        title={goal.paused ? t.decisionPaused:goal.text} aria-expanded={pane==="goal"}
        onClick={()=>open("goal")}><Target/></Button>}
      <Button variant="ghost" size="icon-sm" aria-label={t.decisionSettings} title={t.decisionSettings}
        aria-expanded={pane==="settings"} onClick={()=>open("settings")}><SlidersHorizontal/></Button>
    </div>
    {!!card && !write && <div className="review-hint review-readonly">{t.readOnly}</div>}
    {notice && <div className="review-notice" role="status">
      <span>{notice}</span>
      {stale ? <Button key="retry" size="sm" variant="outline" onClick={controls.session.refresh}>{t.decisionRefresh}</Button> :
        !pending && !stopping && <Button key="close" size="icon-sm" variant="ghost" aria-label={t.close} onClick={controls.session.clear}><X/></Button>}
    </div>}
    <div ref={scroll} className="review-scroll">
      {cards.map(c=><div hidden={!active || c!==card} key={c.id} data-request={c.kind}>
        <DecisionCard card={c} {...props}/>
      </div>)}
      {pane==="goal" && goal && <Goal review={review} {...props}/>}
      {pane==="settings" && <Permissions key={[review.mode,review.level,review.busy].join(":")} review={review} {...props}/>}
    </div>
  </div>;
}

export function DemoRequest({start}:{start:NonNullable<DecisionSource["start"]>}) {
  const t=useLabels();
  return <Button className="live-replay" size="sm" variant="ghost" onClick={()=>start(t)}><ClipboardCheck/>{t.decisionDemo}</Button>;
}
