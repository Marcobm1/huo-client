import {useCallback,useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore,type KeyboardEvent} from "react";
import {Globe,Maximize2,Minimize2,MonitorSmartphone,PanelBottom,Trash2,X} from "lucide-react";
import {useLabels} from "./controlsContext";
import {useMotionDuration} from "./frameSettings";
import type {InspectorState} from "./useInspector";
import {Button} from "./source/button";
import {tabStyles} from "./source/RightPanelTabs";
import {Sheet,SheetPopup,SheetTitle} from "./source/sheet";
import {SharedTooltipProvider} from "./source/shared-tooltip";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {PreviewChromeRow,returnFocus} from "./source/PreviewChromeRow";
import {BrowserDeviceToolbar} from "./source/BrowserDeviceToolbar";
import {resolveBrowserViewportLayout,type PreviewViewportSetting} from "./source/browserLayout";
import type {BrowserRequest,BrowserWorkspace} from "./browserWorkspace";
import {PreviewBook,overview,previewPoint,reports,viewportSize} from "./previewBook";

type Props={thread:BrowserRequest["thread"];source:BrowserWorkspace;panel:InspectorState;
  documents?:Record<BrowserRequest["url"],string>};

export function BrowserToggle({panel}:{panel:InspectorState}){
  const t=useLabels(),label=panel.browser?t.webClose:t.webOpen;
  return <Button data-browser-toggle="" variant="ghost" size="icon" title={label} aria-label={label}
    aria-pressed={panel.browser} onClick={panel.toggleBrowser}><Globe/></Button>;
}

export function BrowserPanel({thread,source,panel,documents}:Props){
  const [book]=useState(()=>new PreviewBook(thread,source));
  const {snapshot,busy,error,history,index}=useSyncExternalStore(book.subscribe,book.get);
  const t=useLabels(),duration=useMotionDuration();
  const {dark}=useSyncExternalStore(window.huoAppearance.subscribe,window.huoAppearance.value);
  const host=useRef<HTMLDivElement>(null),address=useRef<HTMLInputElement>(null);
  const target=useRef<HTMLButtonElement>(null);
  const [size,measure]=useState({width:0,height:0,fullHeight:0});
  const [setting,setViewport]=useState<PreviewViewportSetting>({_tag:"fill"});
  const [ratio,lock]=useState<number|null>(null);
  const [logs,showLogs]=useState(false);
  const [cursor,point]=useState<BrowserRequest["point"]>(null);
  const [broken,setBroken]=useState(false);
  const device=setting._tag!=="fill";
  const width=viewportSize(device?setting.width:size.width);
  const height=viewportSize(device?setting.height:size.fullHeight);
  const ready=size.width>0 && size.height>0;
  const {sheet,maximized}=panel;
  const observe=useCallback((node:HTMLDivElement|null)=>{
    if(!node) return;
    // Opening the console or the selection card scales the same capture. It
    // must not request a fresh document and discard the element just picked.
    const group=node.parentElement!;
    const observer=new ResizeObserver(()=>{
      const {clientWidth:width,clientHeight:height}=node,fullHeight=group.clientHeight;
      if(width && height) measure(old=>old.width===width && old.height===height && old.fullHeight===fullHeight?
        old:{width,height,fullHeight});
    });
    observer.observe(group);
    observer.observe(node);
    return ()=>observer.disconnect();
  },[]);
  useLayoutEffect(()=>{
    const node=host.current;
    if(!node || sheet) return;
    const origin=document.activeElement instanceof HTMLElement?document.activeElement:null;
    node.focus({preventScroll:true});
    return ()=>{
      if(node.contains(document.activeElement)) queueMicrotask(()=>{
        if(document.activeElement===document.body) returnFocus(node,origin);
      });
    };
  },[sheet]);
  useLayoutEffect(()=>book.detach,[book]);
  useEffect(()=>{
    if(!ready) return;
    book.stop();
    point(null);
    // Coalesce intermediate sizes while dragging the surrounding split.
    const timer=setTimeout(()=>void book.resize({width,height,dark}),80);
    return ()=>clearTimeout(timer);
  },[book,ready,width,height,dark]);
  useEffect(()=>setBroken(false),[snapshot?.frame]);
  const fit=resolveBrowserViewportLayout(size,{_tag:"freeform",width:snapshot?.width??width,height:snapshot?.height??height});
  const selected=snapshot?.selection;
  const problem=error??(broken?"webError":undefined);
  const boxes=selected?.box;
  function togglePick(){
    if(!snapshot || busy || broken) return;
    if(cursor){point(null);return;}
    book.clear();
    point({x:40,y:90});
    requestAnimationFrame(()=>target.current?.focus({preventScroll:true}));
  }
  function select(at:NonNullable<BrowserRequest["point"]>){
    host.current?.focus({preventScroll:true});
    point(null);
    void book.pick(at);
  }
  function move(e:KeyboardEvent){
    if(!cursor || !snapshot) return;
    const step=e.shiftKey?1:10;
    const vectors:Record<string,number[]>={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowDown:[0,step],ArrowUp:[0,-step]};
    const delta=vectors[e.key];
    if(!delta) return;
    e.preventDefault();
    point({x:Math.min(snapshot.width-1,Math.max(0,cursor.x+delta[0])),
           y:Math.min(snapshot.height-1,Math.max(0,cursor.y+delta[1]))});
  }
  function close(){
    book.stop();
    panel.toggleBrowser();
  }
  const body=<div {...workspaceAreaProps("panel",40,t.webBrowser)} ref={host} data-browser-panel=""
    className="child-panel web-panel" data-maximized={maximized}
    style={sheet || maximized ? undefined : {width:panel.inset}}
    onKeyDown={e=>{
      if(e.defaultPrevented || e.nativeEvent.isComposing || e.repeat) return;
      if((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==="l"){
        e.preventDefault();address.current?.focus();address.current?.select();return;
      }
      if(e.key!=="Escape") return;
      e.stopPropagation();
      if(cursor){point(null);host.current?.focus({preventScroll:true});}
      else if(selected || problem) book.clear();
      else if(maximized) panel.toggleMaximize();
      else close();
      e.preventDefault();
    }}>
    <div className={tabStyles.bar+" web-tabs"}>
      <span className={tabStyles.tab+" "+tabStyles.selected}><Globe size={13}/>{t.webBrowser}</span>
      <span className="web-demo">{t.webDemo}</span>
      <Button variant="ghost" size="icon-xs" aria-label={t.webConsole} title={t.webConsole} aria-pressed={logs}
        onClick={()=>showLogs(!logs)}><PanelBottom/></Button>
      {!sheet && <Button variant="ghost" size="icon-xs" aria-label={maximized?t.webShrink:t.webExpand}
        onClick={panel.toggleMaximize}>{maximized?<Minimize2/>:<Maximize2/>}</Button>}
      <Button variant="ghost" size="icon-xs" aria-label={t.webClose} title={t.webClose} onClick={close}><X/></Button>
    </div>
    <SharedTooltipProvider>
      <PreviewChromeRow url={history[index]} loading={busy} urlInputRef={address} refreshDisabled={!ready}
        canGoBack={index>0} canGoForward={index+1<history.length}
        onSubmit={value=>{point(null);void book.go(value);}}
        onBack={()=>{point(null);void book.move(-1);}} onForward={()=>{point(null);void book.move(1);}}
        onRefresh={()=>{point(null);setBroken(false);void book.refresh();}} onStopLoading={book.stop}
        pickActive={!!cursor} pickDisabled={busy || !snapshot || broken}
        onPickElement={togglePick}
        trailingActions={<Button variant="ghost" size="icon-xs" aria-pressed={device}
          title={device?t.webFit:t.webDevices} aria-label={t.webDevices} onClick={()=>{
            lock(null);
            setViewport(device?{_tag:"fill"}:{_tag:"preset",presetId:"webPhone",width:390,height:844});
          }}><MonitorSmartphone/></Button>}/>
      {device && <BrowserDeviceToolbar setting={setting} width={size.width} aspectRatio={ratio}
        onAspectRatioChange={lock} onChange={async next=>{setViewport(next);}}/>}
    </SharedTooltipProvider>
    <div className="web-viewport">
    <div ref={observe} className="web-stage" aria-busy={busy} data-fixed={device}>
      {snapshot && !broken && <div className="web-frame" data-width={snapshot.width} data-height={snapshot.height}
        style={{left:fit.viewportX,top:fit.viewportY,width:snapshot.width,height:snapshot.height,transform:"scale("+fit.viewportScale+")"}}>
        {snapshot.frame ? <img alt={t.webPage} draggable={false} src={"data:image/jpeg;base64,"+snapshot.frame} onError={()=>setBroken(true)}/> :
          documents && <iframe title={t.webPage} tabIndex={-1} sandbox="" referrerPolicy="no-referrer"
            style={{colorScheme:snapshot.dark?"dark":"light"}} srcDoc={documents[snapshot.url]}/>}
        {boxes && <span className="web-box" style={{left:boxes[0],top:boxes[1],width:boxes[2],height:boxes[3]}}/>}
        {cursor?<button ref={target} type="button" className="web-target" aria-label={t.webPickHint}
          onKeyDown={move} onClick={event=>select(event.detail===0?cursor:
            previewPoint(event.currentTarget.getBoundingClientRect(),snapshot,event.clientX,event.clientY))}>
          <span style={{left:cursor.x,top:cursor.y}}/>
        </button>:<button className="web-link" type="button" aria-label={snapshot.url===overview?t.webReports:t.webHome}
          onClick={()=>void book.go(snapshot.url===overview?reports:overview)}/>}
      </div>}
      {busy && !snapshot && <div role="status" className="web-wait">{t.loading}</div>}
      {cursor && <div className="web-hint" role="status">{t.webPickHint}</div>}
      {problem && <div className="web-problem" role="alert">{t[problem]}
        <Button size="icon-xs" variant="ghost" aria-label={t.close} onClick={()=>{book.clear();host.current?.focus({preventScroll:true});}}><X/></Button></div>}
    </div>
    {selected && <div className="web-inspect" role="group" aria-label={t.webSelection}>
      <div><code dir="ltr">{selected.selector}</code><bdi>{selected.text}</bdi></div>
      <Button variant="ghost" size="icon-xs" aria-label={t.webDismiss} onClick={()=>{book.clear();host.current?.focus({preventScroll:true});}}><X/></Button>
    </div>}
    {logs && <section className="web-console" aria-label={t.webConsole}>
      <div><strong>{t.webConsole}</strong>
        <Button variant="ghost" size="icon-xs" aria-label={t.webClear} disabled={!snapshot?.lines.length} onClick={book.clearConsole}><Trash2/></Button>
        <Button variant="ghost" size="icon-xs" aria-label={t.close} onClick={()=>{showLogs(false);host.current?.focus({preventScroll:true});}}><X/></Button>
      </div>
      <div role="log">{snapshot?.lines.length?snapshot.lines.map((line,i)=>
        <p data-level={line.level} key={i}><span>{line.level==="warn"?t.webWarning:line.level==="error"?t.webLogError:t.webInfo}</span>
          <bdi>{line.text}</bdi></p>):<p>{t.webEmpty}</p>}</div>
    </section>}
    </div>
  </div>;
  if(!sheet) return body;
  return <Sheet open onOpenChange={open=>{if(!open) close();}}>
    <SheetPopup className="web-sheet" transitionDurationMs={duration} side="right" showCloseButton={false}
      initialFocus={host} finalFocus={()=>document.querySelector<HTMLElement>("[data-browser-toggle]")}>
      <SheetTitle className="sr-only">{t.webBrowser}</SheetTitle>
      {body}
    </SheetPopup>
  </Sheet>;
}
