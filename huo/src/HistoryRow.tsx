import {memo, useEffect, useRef, useState} from "react";
import {AlarmClock, Archive, Check, CheckCircle2, CircleAlert, CircleDashed, Clock3, Ellipsis,
  Eye, GitBranch, GitPullRequest, Pin, PinOff, RotateCcw, Server, Square, SquareCheck} from "lucide-react";
import {ProjectMark} from "./Frame";
import {ProviderMark} from "./ProviderMark";
import {useLabels} from "./controlsContext";
import type {Card, Row} from "./adapter";
import type {Change, HistoryModel, Section} from "./historyState";
import {ThreadHoverCard, ThreadHoverCardTrigger} from "./source/ThreadHoverCard";
import {useThreadIntentPrefetch} from "./source/useThreadIntentPrefetch";
import {styles,sidebarCardHeightRem,sidebarRowItemFlexClassName as flex} from "./source/historyRow";
import {Menu,MenuItem,MenuPopup,MenuTrigger} from "./source/menu";
import {cn} from "./source/cn";

type Ahead = HistoryModel["ahead"];
type Labels = ReturnType<typeof useLabels>;

export function age(timestamp:number,now:number,t:Labels) {
  if (!timestamp) return "";
  const minutes = Math.floor(Math.max(0,now-timestamp)/60);
  if (!minutes) return t.now;
  if (minutes < 60) return minutes+"m";
  if (minutes < 1440) return Math.floor(minutes/60)+"h";
  return Math.floor(minutes/1440)+"d";
}

function Status({row,now}: {row:Row;now:number}) {
  const t = useLabels();
  const running = row.state === "running";
  const time = age(((running || row.state === "waiting") && row.since) || row.updated,now,t);
  const label = (icon:typeof Check, text:string, tone:string)=>{
    const Icon = icon;
    return <span className={"row-state "+tone}><Icon size={13}/><span className="state-desc">{text}</span>{time}</span>;
  };
  if (running) return label(CircleDashed,t.working,"working");
  if (["approval","question","waiting","helpers"].includes(row.state)) return label(Clock3,t.waiting,"waiting");
  if (row.state === "failed" || row.state === "error") return label(CircleAlert,t.failed,"failed");
  if (row.state === "limit") return label(CircleAlert,t.limitReached,"waiting");
  if (row.snoozedUntil > now) return <span className="row-state"><AlarmClock size={13}/>{
    new Date(row.snoozedUntil*1000).toLocaleTimeString(document.documentElement.lang,{hour:"2-digit",minute:"2-digit"})}</span>;
  if (row.done || row.state === "done") return label(CheckCircle2,t.finished,"done");
  return <span className="row-state">{time}</span>;
}

export function Preview({row,ahead}: {row:Row;ahead:Ahead}) {
  const t = useLabels();
  const [detail,setDetail] = useState<Card | "error">();
  useEffect(()=>{
    let current = true;
    const request = ahead.card(row.id);
    request.data.then(value=>{if (current) setDetail(value);},()=>{if (current) setDetail("error");});
    return ()=>{current=false;request.stop();};
  },[row.id,ahead]);
  const data = detail === "error" ? undefined : detail;
  return <div data-preview={row.id}>
    <ThreadHoverCard title={row.title || t.empty} footer={
      detail === "error" ? <span className="preview-error">{t.previewError}</span> :
      !data ? <span className="preview-wait">{t.loading}</span> :
      data.pulls.length || data.said ? <div className="preview-foot">
        {data.pulls.map(pull=><div key={pull.number}>
          <GitPullRequest size={12}/><span>#{pull.number}</span><bdi>{pull.title}</bdi>
        </div>)}
        {data.said && <p dir="auto">{data.said.text}</p>}
      </div> : null}>
      <div><ProjectMark name={row.project} small/><bdi>{row.project || t.unknown}</bdi></div>
      <div><Server size={13}/><bdi>{row.machine || t.here}</bdi></div>
      {row.branch && <div><GitBranch size={13}/><bdi>{row.branch}</bdi></div>}
      <div><ProviderMark agent={row.agent} size={12}/><bdi>{row.model || row.agent} {row.effort}</bdi></div>
      {row.updated > 0 && <div><Clock3 size={12}/><bdi>{new Date(row.updated*1000).toLocaleString(document.documentElement.lang)}</bdi></div>}
    </ThreadHoverCard>
  </div>;
}

const symbols = {archive:Archive,restore:RotateCcw,pin:Pin,unpin:PinOff,snooze:AlarmClock,settle:Check};
export function Actions({section,run,pinned,preview}: {
  section:Section|"mixed";run:(change:Change)=>void;pinned?:boolean;preview?:()=>void;
}) {
  const t = useLabels();
  const item = (key:Change)=>{
    const Icon = symbols[key];
    return <MenuItem className="max-sm:min-h-11" onClick={()=>run(key)} key={key}><Icon/>{t[key]}</MenuItem>;
  };
  return <>
    {preview && <MenuItem className="max-sm:min-h-11" onClick={preview}><Eye/>{t.preview}</MenuItem>}
    <div className="local-hint">{t.localOnly}</div>
    {item(pinned ? "unpin" : "pin")}
    {section !== "active" && item("restore")}
    {section !== "settled" && item("settle")}
    {section !== "snoozed" && item("snooze")}
    {section !== "archived" && item("archive")}
  </>;
}

type Props = {
  row:Row; selected:boolean; compact:boolean; checked?:boolean; section:Section; found?:string;
  enabled:boolean; now:number; ahead:Ahead; onSelect:(row:Row)=>void; onPreview:(row:Row)=>void;
  act:HistoryModel["act"];
};
export const HistoryRow = memo(function HistoryRow({row,selected,compact,checked,section,enabled,now,
  ahead,onSelect,onPreview,act,found}:Props) {
  const t = useLabels();
  const [menu,setMenu] = useState(false);
  const multi = checked !== undefined;
  const muted = multi || menu || !enabled;
  // A scroll can move a row under a stationary mouse. Arm on entry but only
  // start intent alongside the shared tooltip on the first actual move.
  const entering = useRef(false);
  const started = useRef(0);
  const intent = useThreadIntentPrefetch(()=>started.current === ahead.generation ?
    ahead.card(row.id).stop : ()=>{});
  const label = row.title || t.empty;
  const height = sidebarCardHeightRem({middleFolds:compact,bottomFolds:compact,titleLine:"middle",reservesWrappedTitle:false});
  const project = multi ? (checked ? <SquareCheck size={14}/> : <Square size={14}/>) :
    <ProjectMark name={row.project} small/>;
  const mark = <ProviderMark agent={row.agent} className="row-provider"/>;
  const status = <Status row={row} now={now}/>;
  const title = <bdi className={cn("row-title truncate",flex({id:"title"},true))}>{label}</bdi>;
  const restore = section !== "active";
  return <div className="history-item" data-area={section} data-slim={compact || undefined} data-menu={menu || undefined}>
    <ThreadHoverCardTrigger disabled={muted} card={<Preview key={row.id} row={row} ahead={ahead}/>}
      render={<button data-sidebar-row={row.id} type="button" className={cn(styles.button,"block",selected ? styles.current : styles.idle)}
        style={{height:height+"rem"}} aria-label={label} aria-description={[row.project,row.agent,row.model,
          row.branch && t.branch+" "+row.branch,row.updated && t.updatedAt+" "+age(row.updated,now,t)].filter(Boolean).join(" · ")}
        aria-current={selected ? "page" : undefined}
        aria-pressed={checked} onPointerEnter={()=>{entering.current = true;}}
        onPointerMoveCapture={event=>{
          if (!entering.current || muted || event.buttons) return;
          entering.current = false;
          started.current = ahead.generation;
          intent.onPointerEnter(event);
        }}
        onPointerLeave={intent.onPointerLeave} onBlur={intent.stop} onPointerCancel={ahead.stop}
        onPointerDown={event=>{
          intent.onPointerDown();
          if (!multi && !selected && event.button === 0 && event.pointerType === "mouse") ahead.press(row.id);
        }}
        onKeyDown={e=>{if (e.key === "Escape") intent.stop();}}
        onClick={()=>{intent.stop();onSelect(row);}}/>}>
      {compact ? <span className={cn(styles.compact,"row-slim")}>{project}{title}{status}{mark}</span> :
        <span className={cn(styles.body,"block")}>
          <span className="row-top">
            {project}{row.pinned && <Pin size={11}/>}
            <bdi className={cn("truncate",flex({id:"projectName"},false))}>{row.project || t.unknown}</bdi>
            <span className="grow"/>{status}
          </span>
          <span className={styles.title}>{title}</span>
          <span className={styles.foot}>
            {found ? <bdi className="truncate">{found}</bdi> : <>
              <Server size={14}/><bdi className={cn("truncate",flex({id:"environment"},false))}>{row.machine || t.here}</bdi>
              <span className="grow"/>
              {(row.branch || row.pull) && <span className={cn("row-branch",flex({id:"branch"},false))}>
                <GitBranch size={13}/><bdi className="truncate">{row.pull ? "#"+row.pull.number : row.branch}</bdi>
              </span>}
            </>}
            {mark}
          </span>
        </span>}
    </ThreadHoverCardTrigger>
    {!multi && <div className="row-tools">
      {!compact && <>
        <button aria-label={t.snooze} data-action="snooze" onClick={()=>act("snooze",[row])}><AlarmClock size={13}/></button>
        <button aria-label={restore ? t.restore : t.settle} data-action="settle" onClick={()=>act(restore ? "restore" : "settle",[row])}>
          {restore ? <RotateCcw size={13}/> : <Check size={13}/>}<span>{restore ? t.restore : t.settle}</span>
        </button>
      </>}
      <Menu open={menu} onOpenChange={setMenu}>
        <MenuTrigger aria-label={t.rowOptions+" · "+label}><Ellipsis size={15}/></MenuTrigger>
        <MenuPopup align="end" aria-label={t.rowOptions}>
          <Actions pinned={row.pinned} section={section} run={change=>act(change,[row])} preview={()=>onPreview(row)}/>
        </MenuPopup>
      </Menu>
    </div>}
  </div>;
});
