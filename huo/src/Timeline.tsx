import {prefixBefore} from "./recovery";
import {type ReactNode,memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState} from "react";
import {LegendList, type LegendListRef} from "@legendapp/list/react";
import {Check, Copy, History as Earlier, Share2, Volume2, Square, Paperclip} from "lucide-react";
import type {History, Message, Row} from "./adapter";
import {Tool} from "./Controls";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {RichOutput} from "./RichOutput";
import {messageText} from "./intake";
import {AttachmentViewer} from "./AttachmentViewer";
import {TimelineTools,useReading} from "./TimelineTools";
import {ScrollToEndButton} from "./source/TimelineOverlays";
import {
  createTimelineKeyExtractor, getItemType, listDefaults, maintainVisibleContentPosition,
  TIMELINE_LIST_HEADER, TIMELINE_MAINTAIN_SCROLL_AT_END, timelineClasses as styles,
  timelineRowSpanIndices, useSelectedTimelineRowIds, type MessagesTimelineRow,
} from "./source/MessagesTimeline";
import {resolveTimelineIsAtEnd} from "./source/MessagesTimeline.logic";
import {readTimelinePosition, rememberTimelinePosition} from "./source/timelineScrollAnchoring";
import {resolveWorkGroupScrollAnchor} from "./source/scrollAnchor";
import {measuredEndOffset, rowTargetOffset, settleListScroll} from "./source/useTimelinePositionRestore";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {chatLane} from "./source/chatCanvasLayout";

type Props = {
  row:Row; initial:Message[]; local:Message[]; history:Pick<History,"older">; inlineDetails:boolean;
  debates?:ReactNode; live?:ReactNode; tools:boolean; closeTools:()=>void; slot:{older?:Message[]};
};

function usePages({row,initial,history,slot,tools}:Props) {
  // Retain already requested pages only in this tab, across a switch back to the same parent.
  const [pages,setPages]=useState(()=>({before:initial[0]?.id,items:slot.older}));
  const older=pages.before===initial[0]?.id ? pages.items : undefined;
  // A page finishing after a live commit may only prepend its older rows.
  const messages=useMemo(()=>{
    const prefix=prefixBefore(older,initial,row.count);
    return prefix.length ? [...prefix,...initial] : initial;
  },[older,initial,row.count]);
  const latest=useRef(initial);
  useLayoutEffect(()=>{latest.current=initial;},[initial]);
  const [state,setState] = useState<"ready"|"loading"|"error">("ready");
  const toolsOpen = useRef(tools);
  useLayoutEffect(()=>{toolsOpen.current=tools;},[tools]);
  const pending = useRef<{controller:AbortController; task:Promise<Message[]>; all:boolean}|null>(null);
  useLayoutEffect(()=>()=>pending.current?.controller.abort(),[]);
  useEffect(()=>{
    if (!tools && pending.current?.all) {
      pending.current.controller.abort();
      pending.current = null;
      setState("ready");
    }
  },[tools]);

  async function load(all:boolean):Promise<Message[]> {
    const current = pending.current;
    if (current) {
      const result = await current.task;
      if (!all || current.all || result.length >= row.count) return result;
      if (!toolsOpen.current) throw new DOMException("Search closed","AbortError");
      return pending.current?.task ?? start(result,true);
    }
    return start(messages,all);
  }
  function start(recent:Message[],all:boolean) {
    const controller = new AbortController();
    const {signal} = controller;
    setState("loading");
    // A whole-thread operation commits once. A failed or cancelled page must not
    // change the range the reader selected or attach a partial search result.
    const task = (async()=>{
      const pages:Message[][] = [];
      let before = recent[0]?.id;
      let count = recent.length;
      while (count < row.count) {
        const page = await history.older(row.id,before,signal);
        signal.throwIfAborted();
        if (!page.length || page.at(-1)!.id >= before || count+page.length > row.count) {
          throw new Error("Inconsistent history page");
        }
        pages.push(page);
        count += page.length;
        before = page[0].id;
        if (!all) break;
      }
      signal.throwIfAborted();
      const combined = pages.reverse().flat().concat(recent);
      if (initial[0]?.id!==latest.current[0]?.id) throw new Error("History boundary changed");
      const prefix=combined.slice(0,combined.length-initial.length);
      slot.older=prefix;
      setPages({before:initial[0]?.id,items:prefix});
      setState("ready");
      return [...prefix,...latest.current];
    })().catch(error=>{
      if (!signal.aborted && all) setState("error");
      throw error;
    }).finally(()=>{
      if (pending.current?.controller === controller) pending.current=null;
    });
    pending.current = {task,controller,all};
    return task;
  }
  function loadEarlier() {
    void load(false).catch(error=>{
      if (error?.name!=="AbortError") setState("error");
    });
  }
  return {messages,state,load,loadEarlier};
}

function MessageBody({text,query}:{text:string;query:string}) {
  if (!query) return text;
  const start = text.toLowerCase().indexOf(query.toLowerCase());
  if (start < 0) return text;
  return <>{text.slice(0,start)}<mark>{text.slice(start,start+query.length)}</mark>{text.slice(start+query.length)}</>;
}

function ReadAnswer({message}:{message:Message}) {
  const t=useLabels();
  const [notice,report]=useState<"readFailed"|"noLocalVoice">();
  const {reading,speak}=useReading([message],report);
  return <>
    <Tool label={reading?t.stopReading:t.readAnswer} onClick={speak}>{reading?<Square/>:<Volume2/>}</Tool>
    {notice && <span role="status">{t[notice]}</span>}
  </>;
}

const Turn = memo(function Turn({message,query,number,total,clock}:{
  message:Message; query:string; number:number; total:number; clock:Intl.DateTimeFormat;
}) {
  const t = useLabels();
  const user = message.role === "user";
  const [preview,view]=useState<number>();
  const [status,setStatus] = useState<"copy"|"copied"|"copyError"|"shareFailed">("copy");
  const shareable=message.attachmentId && !message.attachments ? "":messageText(message.text,message.attachments);
  async function share() {
    setStatus("copy");
    try {await navigator.share({text:shareable});}
    catch(error) {
      if(!(error instanceof Error && error.name==="AbortError")) setStatus("shareFailed");
    }
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(message.text);
      setStatus("copied");
    } catch {setStatus("copyError");}
  }
  const time = message.at ? new Date(message.at*1000) : null;
  const timestamp = time && <time dateTime={time.toISOString()} title={time.toLocaleString()}>{clock.format(time)}</time>;
  return <article className={"chat-content-lane pb-4 "+(user ? styles.user : "group/assistant")}
    data-role={message.role} data-message-id={message.id} data-timeline-row-id={message.id}
    data-timeline-row-kind="message" data-match={query ? "" : undefined}
    aria-label={user ? t.you : t.agent} aria-posinset={number} aria-setsize={total}>
    <div className={"body "+(user ? styles.bubble+" bg-message p-3" : styles.answer)}
      data-user-message-bubble={user ? "" : undefined} dir="auto">
      {user ? message.attachments?.length ? <>
        <MessageBody text={shareable} query={query}/>
        <span className="sent-files">
          {message.attachments.map((file,i)=><span key={i}>{shareable || i ? "\n":""}<button
            aria-label={t.openAttachment.replace("{name}",file.name)} onClick={()=>view(i)}>
            <Paperclip size={14}/><bdi>[<MessageBody text={file.name} query={query}/>]</bdi>
          </button></span>)}
        </span>
      </> : <MessageBody text={message.text} query={query}/> :
        <RichOutput message={message} match={query ? <MessageBody text={message.text} query={query}/> : undefined}/>}
    </div>
    {preview!==undefined && message.attachments &&
      <AttachmentViewer files={message.attachments} index={preview} onClose={()=>view(undefined)}/>}
    <div className={"copy "+(user ? "flex justify-end gap-2 pe-1 "+styles.userActions
      : "mt-0.5 px-1 "+styles.answerActions+" "+styles.reveal)}>
      {user && timestamp}
      <Tool label={t.copy} onClick={copy}>{status==="copied" ? <Check/> : <Copy/>}</Tool>
      {!user && <ReadAnswer message={message}/>}
      {shareable.trim() && typeof navigator.share==="function" && <Tool label={t.shareText} onClick={share}><Share2/></Tool>}
      {!user && timestamp}
      {status!=="copy" && <span role="status">{t[status]}</span>}
    </div>
  </article>;
});

function useLane(area:HTMLElement|null,inlineDetails:boolean) {
  const [dock,setDock] = useState(132);
  useLayoutEffect(()=>{
    if (!area) return;
    const canvas=area.closest<HTMLElement>(".thread")!;
    const probe=canvas.querySelector<HTMLElement>(".lane-probe")!;
    const composer=canvas.querySelector<HTMLElement>(".dock")!;
    const card=inlineDetails ? canvas.closest("main")?.querySelector("aside") : null;
    const measure=()=>{
      const gutter=area.offsetWidth-area.clientWidth;
      const padding=parseFloat(getComputedStyle(probe).paddingLeft);
      const lane=chatLane({width:area.clientWidth},padding,probe.offsetWidth-padding,
        card ? {left:card.getBoundingClientRect().left-canvas.getBoundingClientRect().left} : null);
      canvas.style.setProperty("--chat-timeline-gutter",gutter+"px");
      canvas.style.setProperty("--chat-lane-inset-end",(lane.insetEnd+gutter)+"px");
      setDock(composer.offsetHeight);
    };
    measure();
    const observer=new ResizeObserver(measure);
    for (const element of [canvas,probe,composer,area,card]) if (element) observer.observe(element);
    return ()=>observer.disconnect();
  },[area,inlineDetails]);
  return dock;
}

export const Timeline = memo(function Timeline(props:Props) {
  const {row,tools,closeTools,inlineDetails}=props;
  const t=useLabels();
  const {local}=props;
  const {messages:stored,load,loadEarlier,state}=usePages({...props,row:{...row,count:row.count-local.length}});
  const messages=useMemo(()=>local.length ? [...stored,...local] : stored,[stored,local]);
  const rows=useMemo<MessagesTimelineRow[]>(()=>messages.map(message=>({
    id:String(message.id),kind:"message",message,
  })),[messages]);
  const [keyExtractor]=useState(createTimelineKeyExtractor);
  const [start]=useState(()=>readTimelinePosition(row.id));
  const [opening]=useState(()=>start && !start.atEnd ? rows.findIndex(r=>r.id===start.rowId) : -1);
  const [area,setArea]=useState<HTMLElement|null>(null);
  const list=useRef<LegendListRef>(null);
  const attach=useCallback((api:LegendListRef|null)=>{
    list.current=api;
    setArea(api?.getScrollableNode() ?? null);
  },[]);
  const dock=useLane(area,inlineDetails);
  const selection=useSelectedTimelineRowIds(area);
  const pins=useMemo(()=>timelineRowSpanIndices(rows,selection),[rows,selection]);
  // A full viewport of end tolerance can recapture a short transcript on the
  // first upward wheel. Give Legend only the exact bottom and use the original
  // 40 px measurement for the jump button and position memory.
  const [jump,setJump]=useState(opening>=0);
  const [match,highlight]=useState<{id:number|null;query:string}>({id:null,query:""});
  const [target,reveal]=useState<{id:number}>();
  const navigation=useRef(0);
  const clock=useMemo(()=>new Intl.DateTimeFormat(undefined,{hour:"2-digit",minute:"2-digit"}),[]);
  // Leave the first search result readable under the floating controls, even
  // when the range expands or a larger interface font wraps the buttons.
  useLayoutEffect(()=>{
    const bar=tools && area?.closest(".thread")?.querySelector<HTMLElement>("[data-timeline-tools]");
    if (!area || !bar) return;
    const measure=()=>area.style.setProperty("--find-space",bar.offsetHeight+bar.offsetTop+"px");
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(bar);
    return ()=>{observer.disconnect();area.style.removeProperty("--find-space");};
  },[tools,area]);
  const remember=useCallback(()=>{
    const api=list.current;
    const element=api?.getScrollableNode();
    if (!api || !element) return;
    const scroll=element.scrollTop;
    const atEnd=!!resolveTimelineIsAtEnd({scroll,contentLength:element.scrollHeight,scrollLength:element.clientHeight});
    setJump(!atEnd);
    // Resolve against mounted rows after layout. Immediately after a fling the
    // list's estimates can still describe the previous set of containers.
    const mounted=Array.from(element.querySelectorAll<HTMLElement>("[data-timeline-row-id]"),
      node=>({node,id:node.dataset.timelineRowId!})).sort((a,b)=>Number(a.id)-Number(b.id));
    const top=element.getBoundingClientRect().top;
    const positionAtIndex=(i:number)=>mounted[i].node.getBoundingClientRect().top-top+scroll;
    const anchor=resolveWorkGroupScrollAnchor({data:mounted,scroll,positionAtIndex});
    if (!anchor) return;
    const item=mounted.find(item=>item.id===anchor.rowId)!.node;
    rememberTimelinePosition(row.id,{...anchor,atEnd,offsetWithinRow:top-item.getBoundingClientRect().top},atEnd);
  },[row.id]);

  useLayoutEffect(()=>{
    if (!area) return;
    const stop=()=>{navigation.current++;};
    const inputs=["pointerdown","wheel","touchstart","keydown"];
    for (const event of inputs) area.addEventListener(event,stop,{passive:true});
    let frame=0;
    const moved=()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(remember);
    };
    area.addEventListener("scroll",moved,{passive:true});
    return ()=>{
      if (frame) {cancelAnimationFrame(frame); remember();}
      stop();
      for (const event of inputs) area.removeEventListener(event,stop);
      area.removeEventListener("scroll",moved);
    };
  },[area,remember]);

  function align(id?:string,offset=0) {
    const api=list.current;
    if (!api) return;
    const version=++navigation.current;
    const cancelled=()=>version!==navigation.current || api!==list.current;
    const index=id ? api.getState().indexByKey(id) : undefined;
    if (id && index===undefined) return;
    const move=index===undefined ? api.scrollToEnd({animated:false}) :
      api.scrollToIndex({index,animated:false,viewPosition:0,viewOffset:-offset});
    void move.then(()=>{
      if (cancelled()) return;
      return settleListScroll(api,element=>{
        const end=measuredEndOffset(element);
        if (!id) return end;
        const top=rowTargetOffset(api,element,{rowId:id,offsetWithinRow:offset});
        return top===undefined ? undefined : Math.min(end,top);
      },cancelled,remember);
    });
  }
  useLayoutEffect(()=>{
    if (!target || !tools || !area) return;
    align(String(target.id),-Math.round(area.clientHeight*.35));
  },[target,area,tools]);
  useEffect(()=>{
    if (!tools) {highlight({id:null,query:""});reveal(undefined);}
  },[tools]);
  // A taller draft must keep the last answer visible without moving a reader
  // who deliberately scrolled up to an earlier turn.
  // LegendList anchors its rows, but a streamed reply grows inside the footer.
  // Follow exactly that growth only when the previous end was still visible.
  useLayoutEffect(()=>{
    const footer=area?.querySelector<HTMLElement>(".timeline-footer");
    if (!area || !footer || jump || tools) return;
    let height=footer.offsetHeight;
    const observer=new ResizeObserver(()=>{
      const delta=footer.offsetHeight-height;
      height=footer.offsetHeight;
      // Initial dock sizing and ordinary row measurement belong to the list.
      if (delta>0 && footer.querySelector("[data-live-turn],.debate-stack") &&
          Math.abs(area.scrollHeight-area.clientHeight-area.scrollTop-delta)<=2) {
        area.scrollTop=area.scrollHeight;
      }
    });
    observer.observe(footer);
    return ()=>observer.disconnect();
  },[area,jump,tools]);
  const lastDock=useRef(dock);
  useLayoutEffect(()=>{
    const delta=dock-lastDock.current;
    lastDock.current=dock;
    if (!area || !delta || jump || tools) return;
    if (Math.abs(area.scrollHeight-area.clientHeight-area.scrollTop-delta)<=1) {
      area.scrollTop=area.scrollHeight;
    }
  },[dock,area,jump,tools,opening]);
  const previous=useRef(local.length);
  useLayoutEffect(()=>{
    if (local.length>previous.current) align();
    previous.current=local.length;
  },[local]);
  const count=t.timelineCount.replace("{n}",String(messages.length)).replace("{total}",String(row.count));
  const status=row.state==="waiting" || row.state==="approval" || row.state==="question" ? t.waiting :
    row.state==="running" ? t.working : row.state==="failed" ? t.failed : row.done ? t.finished : "";
  return <>
    <div {...workspaceAreaProps("conversation",10,t.messages)} className="conversation"
      data-loaded-count={messages.length} data-message-count={row.count}>
      <LegendList<MessagesTimelineRow> {...listDefaults} ref={attach} keyExtractor={keyExtractor} data={rows}
        getItemType={getItemType} extraData={match} dataVersion={row.id+":"+pins.join(",")}
        alwaysRender={pins.length ? {indices:pins} : undefined}
        renderItem={({item,index})=><Turn key={item.id} message={item.message} clock={clock}
          number={row.count-rows.length+index+1} total={row.count}
          query={tools && match.id===item.message.id ? match.query : ""}/>}
        initialScrollAtEnd={opening<0}
        initialScrollIndex={opening<0 ? undefined : {index:opening,viewOffset:-start!.offsetWithinRow}}
        onLoad={()=>{if (opening>=0) align(start!.rowId,start!.offsetWithinRow); else remember();}}
        maintainVisibleContentPosition={maintainVisibleContentPosition}
        maintainScrollAtEnd={jump || tools ? false : TIMELINE_MAINTAIN_SCROLL_AT_END}
        maintainScrollAtEndThreshold={0}
        showsHorizontalScrollIndicator={false} tabIndex={0} role="region" aria-label={t.messages}
        data-workspace-focus-default="" className={"timeline "+styles.list}
        ListHeaderComponent={<div className="chat-content-lane earlier">
          {TIMELINE_LIST_HEADER}
          {row.count>messages.length && <div>
            <Button variant="ghost" size="sm" disabled={state==="loading"} title={count} data-load-older=""
              onClick={loadEarlier}>
              <Earlier/>{state==="loading" ? t.loading : state==="error" ? t.retry : t.loadEarlier}
            </Button>
            {state==="error" && <span role="alert">{t.olderError}</span>}
          </div>}
        </div>}
        ListFooterComponent={<div className="chat-content-lane timeline-footer">
          {props.live ?? (status && <div className="turn-status" data-status={row.state}>{status}</div>)}
          {props.debates}
          <div aria-hidden style={{height:dock}}/>{TIMELINE_LIST_HEADER}
        </div>}/>
      {!messages.length && !props.live && !props.debates && <div className="notice" role="status">{t.empty}</div>}
    </div>
    {jump && <ScrollToEndButton bottom={dock} summary={status || null} onScrollToEnd={()=>align()}/>}
    {tools && <TimelineTools messages={messages} total={row.count} loadAll={async()=>[...await load(true),...local]}
      onMatch={(id,query)=>highlight({id,query})} reveal={id=>reveal({id})} close={closeTools}/>}
  </>;
});
