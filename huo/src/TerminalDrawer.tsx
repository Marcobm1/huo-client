import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore,type KeyboardEvent,
  type PointerEvent,type ReactNode} from "react";
import {ArrowUp,Copy,History,Plus,RotateCw,SquareSplitHorizontal,
  SquareSplitVertical,SquareTerminal,Trash2,X} from "lucide-react";
import {Hint} from "./Controls";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {Dialog,DialogDescription,DialogFooter,DialogHeader,DialogPopup,DialogTitle} from "./source/dialog";
import {Popover,PopoverTrigger,PopoverPopup} from "./source/popover";
import {observeResize} from "./source/observeResize";
import {workspaceAreaProps,requestWorkspaceFocus} from "./source/workspaceFocus";
import {drawerClassName,FloatingTerminalToolbar,TerminalActionButton,TerminalSidebarGroup,
  TerminalSplitPanes} from "./source/TerminalControls";
import {chatColumnOf,clampDrawerHeight,DEFAULT_THREAD_TERMINAL_HEIGHT,isTerminalFocused,
  readDrawerLayout,resolveTerminalDrawerMaxHeight} from "./source/terminalLayout";
import type {TerminalEntry} from "./terminalWorkspace";
import {TerminalBook,dimensions,recall,type Direction} from "./terminalBook";

function focusPane(){
  const target=document.querySelector<HTMLElement>('[data-thread-terminal-drawer] [data-current=true] [data-command],'+
    '[data-thread-terminal-drawer] [data-current=true][data-ended=true] pre,'+
    '[data-thread-terminal-drawer] [data-term-start]');
  target?.focus({preventScroll:true});
  target?.closest(".term-pane")?.scrollIntoView({block:"nearest",inline:"nearest"});
}
export function TerminalTrigger({book}:{book:TerminalBook}){
  const t=useLabels(),open=useSyncExternalStore(book.subscribe,()=>book.get().layout.terminalOpen);
  const label=open?t.termHide:t.termShow;
  function toggle(){
    if(open){
      book.hide();
      requestWorkspaceFocus({area:"composer",restore:false});
    } else book.show();
  }
  useEffect(()=>{
    function key(e:globalThis.KeyboardEvent){
      if(!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.repeat || e.isComposing || e.defaultPrevented ||
        !(e.code==="Backquote" || e.key==="\x60") || document.querySelector('[role=dialog],[role=menu],[data-slot=popover-popup]')) return;
      e.preventDefault();
      toggle();
    }
    window.addEventListener("keydown",key);
    return ()=>window.removeEventListener("keydown",key);
  },[book,open]);
  return <Hint label={label+" (Ctrl+\x60)"}>
    <Button size="icon" variant="ghost" aria-pressed={open} aria-label={label} data-term-trigger=""
      aria-keyshortcuts="Control+` Meta+`" onClick={toggle}><SquareTerminal/></Button>
  </Hint>;
}

function Action({name,icon,click,disabled}:{name:string;icon:ReactNode;click:()=>void;disabled?:boolean}){
  return <TerminalActionButton label={name} onClick={click} disabled={disabled}
    className="term-action p-1 text-foreground/90 transition-colors hover:bg-accent">{icon}</TerminalActionButton>;
}

function selectedText(root:HTMLElement){
  const selection=root.ownerDocument.getSelection();
  if(selection && !selection.isCollapsed && root.contains(selection.anchorNode) && root.contains(selection.focusNode))
    return selection.toString();
  const field=root.querySelector("input");
  if(field && field===document.activeElement)
    return field.value.slice(field.selectionStart??0,field.selectionEnd??0);
  return "";
}

function Viewport({one,book,current,busy}:{one:TerminalEntry;book:TerminalBook;current:boolean;busy:boolean}){
  const t=useLabels(),pane=useRef<HTMLDivElement>(null),screen=useRef<HTMLPreElement>(null);
  const input=useRef<HTMLInputElement>(null),probe=useRef<HTMLSpanElement>(null);
  const [recalling,seek]=useState<{draft:string;position:number}>();
  const [historyOpen,history]=useState(false);
  const [note,notify]=useState("");
  const [,draw]=useState(0);
  const text=book.drafts.get(one.id)??"";
  const label=t.termTitle+" "+one.number;
  const follow=useRef(true);
  function edit(value:string){
    book.drafts.set(one.id,value);
    notify("");
    draw(n=>n+1);
  }
  useLayoutEffect(()=>{
    const node=screen.current!;
    if(follow.current) node.scrollTop=node.scrollHeight;
  },[one.text]);
  useLayoutEffect(()=>{
    if(one.ended) return;
    const node=screen.current!,cell=probe.current!;
    let frame=0;
    const measure=()=>{
      cancelAnimationFrame(frame);
      frame=requestAnimationFrame(()=>{
        // Splitting a pane can hide the last lines even if the transcript did not change.
        if(follow.current) node.scrollTop=node.scrollHeight;
        const rect=cell.getBoundingClientRect();
        if(rect.width && rect.height && node.clientWidth && node.clientHeight)
          book.measure(one,dimensions(node.clientWidth,node.clientHeight,rect.width/10,rect.height));
      });
    };
    const stop=observeResize([node,cell],measure);
    measure();
    return ()=>{stop();cancelAnimationFrame(frame);};
  },[book,one.id,one.ended]);
  async function copy(){
    const value=selectedText(pane.current!) || one.text;
    if(!value) return;
    try{
      await navigator.clipboard.writeText(value);
      notify(t.copied);
    }catch{notify(t.termCopyFailed);}
  }
  function send(){
    if(!text.trim() || one.ended) return;
    if(busy){notify(t.termWait);return;}
    follow.current=true;
    seek(undefined);
    notify("");
    void book.act({action:"input",id:one.id,text}).then(ok=>{
      if(ok && book.get().data?.terminals.find(item=>item.id===one.id)?.ended) screen.current?.focus();
    });
  }
  function key(e:KeyboardEvent<HTMLInputElement>){
    if(e.nativeEvent.isComposing || e.keyCode===229 || e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if(e.key==="Enter"){
      e.preventDefault();
      if(!e.repeat) send();
    }else if(e.key==="ArrowUp" || e.key==="ArrowDown"){
      e.preventDefault();
      const last=recalling??{draft:text,position:one.history.length};
      const next=recall(one.history,last.draft,last.position,e.key==="ArrowUp"?-1:1);
      seek({...last,position:next.position});
      edit(next.text);
    }
  }
  return <div ref={pane} className="term-pane" role="group" aria-label={label}
    data-current={current} data-ended={one.ended} data-terminal-id={one.id}
    onFocusCapture={()=>book.activate(one.id)}
    onKeyDown={e=>{
      if(e.nativeEvent.isComposing || e.altKey || !(e.ctrlKey || e.metaKey)) return;
      const key=e.key.toLowerCase();
      if(key==="c" && e.shiftKey){
        e.preventDefault(); void copy();
      }else if(key==="l"){
        e.preventDefault();
        if(!busy && !e.repeat) void book.act({action:"clear",id:one.id});
      }
    }}>
    <div className="term-caption">
      <span>{label}</span>
      <span className="term-dimensions">{one.cols} × {one.rows}</span>
      {one.ended && <span>{t.termEnded} ({one.code})</span>}
      <span className="term-note" role="status">{note}</span>
      <Action name={t.termCopy} icon={<Copy/>} disabled={!one.text} click={()=>void copy()}/>
      <Action name={t.termClear} icon={<Trash2/>} disabled={busy || !one.text}
        click={()=>void book.act({action:"clear",id:one.id})}/>
    </div>
    <pre ref={screen} tabIndex={0} aria-label={t.termOutput+" · "+label} onScroll={e=>{
      const el=e.currentTarget;
      follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<8;
    }}>{one.text}</pre>
    <span ref={probe} aria-hidden="true" className="term-cell">0000000000</span>
    {!one.ended && <div className="term-line">
      <span aria-hidden="true">$</span>
      <input data-command="" ref={input} aria-label={t.termInput+" · "+label} value={text}
        dir="ltr" spellCheck={false} autoCorrect="off" autoCapitalize="off" autoComplete="off"
        maxLength={512} onKeyDown={key} enterKeyHint="go"
        onPaste={e=>{
          const pasted=e.clipboardData.getData("text");
          const field=e.currentTarget;
          const replaced=(field.selectionEnd??0)-(field.selectionStart??0);
          if(/[\x00-\x1f\x7f]/.test(pasted) || text.length-replaced+pasted.length>field.maxLength){
            e.preventDefault();
            notify(t.termPaste);
          }
        }}
        onChange={e=>{
          seek(undefined);
          const value=e.target.value;
          if(/[\x00-\x1f\x7f]/.test(value)) notify(t.termPaste);
          else edit(value);
        }}/>
      <Popover open={historyOpen} onOpenChange={history}>
        <PopoverTrigger aria-label={t.termHistory} disabled={!one.history.length}
          render={<button type="button" className="term-action"/>}><History/></PopoverTrigger>
        <PopoverPopup side="top" align="end" className="term-history" aria-label={t.termHistory}>
          {one.history.toReversed().map((command,i)=><button type="button" key={i} onClick={()=>{
            edit(command);seek(undefined);history(false);requestAnimationFrame(()=>input.current?.focus());
          }}>{command}</button>)}
        </PopoverPopup>
      </Popover>
      <Action name={t.termRun} icon={<ArrowUp/>} disabled={busy || !text.trim()} click={()=>{input.current?.focus();send();}}/>
    </div>}
  </div>;
}
function Drawer({book}:{book:TerminalBook}){
  const t=useLabels(),state=useSyncExternalStore(book.subscribe,book.get);
  const {layout,data,error,busy}=state;
  const root=useRef<HTMLElement>(null);
  const drag=useRef<{y:number;height:number;pointer:number}|undefined>(undefined);
  const [cap,setCap]=useState(DEFAULT_THREAD_TERMINAL_HEIGHT);
  const [small,narrow]=useState(false);
  const [closing,confirm]=useState<TerminalEntry>();
  const [focus,requestFocus]=useState(true);
  const items=data?.terminals??[],active=items.find(item=>item.id===layout.activeTerminalId);
  const group=layout.terminalGroups.find(g=>g.id===layout.activeTerminalGroupId);
  const height=clampDrawerHeight(layout.terminalHeight,cap);
  const many=items.length>1,full=items.length>=4;
  const title=(one:TerminalEntry)=>t.termTitle+" "+one.number;
  const names=new Map(items.map(item=>[item.id,title(item)]));
  const split=!!group && group.terminalIds.length>1;
  const direction=small?"vertical":group?.splitDirection??"horizontal";
  const hide=()=>{
    book.hide();
    requestWorkspaceFocus({area:"composer",restore:false});
  };
  function activate(id:string){
    book.activate(id);
    requestFocus(true);
  }
  useLayoutEffect(()=>{
    root.current?.querySelector(".term-tabs [aria-pressed=true]")?.scrollIntoView({block:"nearest",inline:"nearest"});
  },[active?.id,small,many]);
  useLayoutEffect(()=>{
    const node=root.current!,column=chatColumnOf(node);
    const dock=column?.querySelector<HTMLElement>(".dock");
    const adjust=()=>{
      const measure=readDrawerLayout(column);
      setCap(resolveTerminalDrawerMaxHeight({...measure,composerHeight:(dock?.offsetHeight??0)+28}));
      narrow(node.clientWidth<630);
    };
    adjust();
    const stop=observeResize([node,...(column?[column]:[]),...(dock?[dock]:[])],adjust);
    window.addEventListener("resize",adjust);
    return ()=>{stop();window.removeEventListener("resize",adjust);};
  },[]);
  useLayoutEffect(()=>{
    void book.refresh();
    const restore=()=>{
      if(!document.hidden && !book.get().error) void book.refresh();
    };
    document.addEventListener("visibilitychange",restore);
    window.addEventListener("online",restore);
    return ()=>{
      book.detach();
      document.removeEventListener("visibilitychange",restore);
      window.removeEventListener("online",restore);
    };
  },[book]);
  useLayoutEffect(()=>{
    if(!focus || busy || (!data && !error) || closing) return;
    if(error) root.current?.querySelector<HTMLButtonElement>("[data-retry]")?.focus();
    else focusPane();
    requestFocus(false);
  },[focus,busy,data,error,closing]);
  function create(split?:Direction){
    if(full || busy) return;
    void book.act({action:"open",cols:80,rows:12},split).then(ok=>{
      if(!ok) return;
      if(small && split) book.height(Math.max(442,height));
      else if(split==="vertical") book.height(Math.max(360,height));
      requestFocus(true);
    });
  }
  function resize(e:PointerEvent<HTMLDivElement>){
    const from=drag.current;
    if(!from || from.pointer!==e.pointerId) return;
    book.height(clampDrawerHeight(from.height+from.y-e.clientY,cap));
  }
  function key(e:KeyboardEvent<HTMLElement>){
    if(e.nativeEvent.isComposing || e.defaultPrevented || closing || !isTerminalFocused()) return;
    if(e.key==="Escape" && !e.altKey && !e.metaKey && !e.ctrlKey){
      e.preventDefault();hide();
    }else if(e.altKey && (e.key==="PageUp" || e.key==="PageDown")){
      e.preventDefault();book.cycle(e.key==="PageDown");requestFocus(true);
    }else if((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code==="Backquote"){
      e.preventDefault();if(!e.repeat) create();
    }
  }
  const actions=<>
    {active && <>
      {!small && <Action name={t.termAcross} icon={<SquareSplitHorizontal/>} click={()=>create("horizontal")} disabled={full||!!busy}/>}
      <Action name={t.termDown} icon={<SquareSplitVertical/>} click={()=>create("vertical")} disabled={full||!!busy}/>
      <Action name={full?t.termLimit:t.termNew} icon={<Plus/>} click={()=>create()} disabled={full||!!busy}/>
      <Action name={t.termClose} icon={<Trash2/>} click={()=>confirm(active)} disabled={!!busy}/>
    </>}
    <Action name={t.termHide} icon={<X/>} click={hide}/>
  </>;
  const sessions=layout.terminalGroups.map(tab=><TerminalSidebarGroup key={tab.id} terminalGroup={tab}
    activeTerminalId={layout.activeTerminalId} showHeader terminalLabelById={names}
    closeShortcutLabel={undefined} canOperateTerminal={!busy} onActiveTerminalChange={activate}
    onCloseTerminal={id=>confirm(items.find(e=>e.id===id))}/>);
  const sidebar=many && !small && !error;
  return <aside ref={root} {...workspaceAreaProps("terminal",5,t.termTitle)}
    data-thread-terminal-drawer="" data-terminal-owner="drawer" aria-busy={!!busy} data-small={small}
    className={drawerClassName+" term-drawer"} style={{height}} onKeyDown={key}>
    <div role="separator" aria-label={t.termResize} aria-orientation="horizontal"
      aria-valuenow={height} aria-valuemax={cap} aria-valuemin={Math.min(cap,180)} tabIndex={0}
      className="term-grip absolute inset-x-0 top-0 z-20 h-1.5 cursor-row-resize touch-none"
      onDoubleClick={()=>book.height(DEFAULT_THREAD_TERMINAL_HEIGHT)}
      onPointerDown={event=>{
        if(!event.isPrimary || event.button!==0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current={y:event.clientY,height,pointer:event.pointerId};
      }} onPointerMove={resize} onLostPointerCapture={()=>drag.current=undefined}
      onKeyDown={event=>{
        const values:Record<string,number>={ArrowUp:height+24,ArrowDown:height-24,Home:180,End:cap,Enter:DEFAULT_THREAD_TERMINAL_HEIGHT};
        if(!Object.hasOwn(values,event.key)) return;
        event.preventDefault();
        book.height(clampDrawerHeight(values[event.key],cap));
      }}/>
    <div className="term-container">
      <div className="term-main">
        <div className="term-heading">
          <span title={t.termDemo}><SquareTerminal/>{t.decisionSample}</span>
          {active && !error && <Action name={t.termReconnect} icon={<RotateCw/>} disabled={!!busy} click={()=>void book.refresh()}/>}
          {!sidebar && <FloatingTerminalToolbar>{error?<Action name={t.termHide} icon={<X/>} click={hide}/>:actions}</FloatingTerminalToolbar>}
        </div>
        {error?<div className="term-empty" role="alert">
          <p>{t[error]}</p><Button size="sm" data-retry="" disabled={!!busy} variant="outline"
            onClick={()=>{requestFocus(true);void book.refresh();}}>{t.termReconnect}</Button>
        </div>:!active || !group?<div className="term-empty">
          <p role="status">{!data?t.loading:t.termEmpty}</p>
          {data && <Button data-term-start="" size="sm" variant="outline" disabled={!!busy}
            onClick={()=>create()}><Plus/>{t.termNew}</Button>}
        </div>:<>
          {small && many && <div className="term-tabs">
            {items.map(item=><button type="button" key={item.id} aria-pressed={item===active}
              onClick={()=>activate(item.id)}>{title(item)}</button>)}
          </div>}
          <div className="term-scroll">
            <div className="term-grid" data-split={split?direction:"single"}
              style={{minHeight:direction==="vertical"?group.terminalIds.length*(small?136:114):114}}>
              <TerminalSplitPanes terminalIds={group.terminalIds} splitDirection={direction}
                activeTerminalId={active.id} onActiveTerminalChange={id=>book.activate(id)}
                render={id=><Viewport key={id} book={book} busy={!!busy} current={id===active.id}
                  one={items.find(item=>item.id===id)!}/>}/>
            </div>
          </div>
        </>}
      </div>
      {sidebar && <aside className="term-sidebar flex w-36 min-w-36 flex-col border border-border/70 bg-muted/10">
        <div className="term-actions flex h-[22px] items-stretch justify-end border-b border-border/70">{actions}</div>
        <div className="min-h-0 flex-1 overflow-y-auto px-1 py-1">{sessions}</div>
      </aside>}
    </div>
    {closing && <Dialog open onOpenChange={open=>{if(!open) confirm(undefined);}}>
      <DialogPopup className="term-dialog">
        <DialogHeader><DialogTitle>{t.termConfirm}</DialogTitle>
          <DialogDescription>{title(closing)} · {t.termDiscard}</DialogDescription></DialogHeader>
        <DialogFooter>
          <Button size="sm" variant="outline" onClick={()=>confirm(undefined)}>{t.cancelMedia}</Button>
          <Button size="sm" disabled={!!busy} onClick={()=>{
            confirm(undefined);
            void book.act({action:"close",id:closing.id}).then(ok=>{if(ok) requestFocus(true);});
          }}>{t.termClose}</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>}
  </aside>;
}

export function TerminalDrawer({book}:{book:TerminalBook}){
  const open=useSyncExternalStore(book.subscribe,()=>book.get().layout.terminalOpen);
  return open?<Drawer book={book}/>:null;
}
