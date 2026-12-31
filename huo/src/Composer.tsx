import {MobileContext} from "./Mobile";
import {mobileEntry,mobileChat} from "./mobileSession";
import {deliver,forgetDelivery,hour,prepareDelivery,restoreDelivery,sameDraft,type Delivery} from "./mobileDelivery";
import {isStale,updateEvent} from "./pilotSession";
import {use,useEffect,useLayoutEffect,useRef,useState,type ClipboardEvent} from "react";
import {ArrowUp, Check, Landmark, Command, Share2, Ellipsis, FileText, Paperclip, Quote, Trash2, X} from "lucide-react";
import type {Editor} from "@tiptap/core";
import {ComposerSurface, composerMainSurfaceClassName} from "./source/ComposerSurface";
import {ComposerAttachInput} from "./source/ComposerAttachmentStrip";
import {Button} from "./source/button";
import {Popover, PopoverPopup, PopoverTitle, PopoverTrigger} from "./source/popover";
import {GitStrip,useGitThread} from "./Git";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {useMediaQuery} from "./source/useMediaQuery";
import {StopGenerationButton} from "./source/ComposerPrimaryActions";
import {DecisionTray,StopReply,type Controls} from "./DecisionTray";
import {TurnPanel,TurnTarget,TurnSubmit,dispatch,type TurnControls,type Route} from "./TurnPanel";
import {AccountLink} from "./AccountPanel";
import {ModelPicker} from "./ModelPicker";
import {existingChoice,type Choice} from "./modelSelection";
import {Hint,Tool} from "./Controls";
import {useLabels} from "./controlsContext";
import type {Message,Row} from "./adapter";
import type {Resources} from "./resources";
import {useResources} from "./WorkspacePages";
import {createEditor,readSelection,insertText,replaceDocument,type BufferState} from "./editor";
import {AttachmentViewer} from "./AttachmentViewer";
import {VoiceTools} from "./VoiceTools";
import {IntakeReview} from "./IntakeReview";
import {intake,sharedDraft,receiveShare,type Intake,type IntakeIssue} from "./intake";
import {DebateEditor,DebateNotice,type DebateControls,type Review} from "./DebatePanel";
import {debateIntent} from "./debateIntent";
import type {DebateRoom} from "./debates";
import {Draft} from "./drafts";
import {mention} from "./references";
import {accepts,image,serializePrompt,type LocalTurn} from "./prompt";

export type Slot = BufferState & {
  tail?:import("./live").Snapshot; draft:Draft; files:File[]; quote?:string; plain:boolean; older?:Message[];
  imported?:boolean; edit?:number; confirmed?:number; room?:DebateRoom; debateConfirmed?:number;
  review?:Intake; delivery?:Delivery; savedId?:string; turns:LocalTurn[]; choice?:Choice;
};

export function openSlot(row:Row,sample:boolean,newChat:Choice):Slot {
  const draft=new Draft((sample?"sample:":"history:")+row.id);
  const choice=row.count ? existingChoice(row.agent,row.model,row.effort) : newChat;
  return {choice,draft,value:draft.text,start:draft.text.length,end:draft.text.length,
    savedId:sample && !row.count ? undefined : row.id,turns:[],files:[],plain:false};
}

// Only small local raster images get a thumbnail. The readable chip stays in
// place for every other type and if the browser cannot decode an image.
function FileChip({file}:{file:File}) {
  const [src,preview]=useState<string>();
  useEffect(()=>{
    preview(undefined);
    if (!image(file)) return;
    const reader=new FileReader();
    reader.onload=()=>{if (typeof reader.result==="string") preview(reader.result);};
    reader.onerror=()=>preview(undefined);
    reader.readAsDataURL(file);
    return ()=>{reader.onload=reader.onerror=null;reader.abort();};
  },[file]);
  return <>{src ? <img alt="" src={src} onError={()=>preview(undefined)}/> : <FileText/>}
    <bdi title={file.name}>{file.name}</bdi></>;
}

type Props={debates?:DebateControls;turns?:TurnControls;controls?:Controls;stopDemo?:()=>void;slot:Slot;row:Row;last?:Message;resources:Resources;commit?:(turn:LocalTurn)=>void};
export function Composer({debates,turns,controls,stopDemo,slot,row,last,resources,commit}:Props) {
  const t=useLabels();
  const {draft}=slot;
  const mobile=mobileEntry && mobileChat(row.id);
  const {active:available,ack}=use(MobileContext);
  const placeholder=mobile && available && commit?t.draft+" · "+t.decisionSample:t.draft;
  const delivery=useRef<AbortController|undefined>(undefined);
  const [proposal,propose]=useState<Review>();
  const [active,choose]=useState<Route>("normal");
  const current=turns?.view.data;
  const enabled=debates?.state.board?.write && active==="normal";
  const git=useGitThread(row.id);
  const intent=debates && active==="normal" ? debateIntent(slot.value):undefined;
  const [plain,setPlain]=useState(slot.plain);
  const [menu,setMenu]=useState(false);
  const [restored,restore]=useState(!!draft.text && draft.text===slot.value);
  const [issue,report]=useState<"richError"|"fileLimit"|"sampleFailure"|"mediaTooLarge"|IntakeIssue>();
  const [preview,view]=useState<number>();
  // A share has already left the worker. Protect it even before the user accepts it.
  const review=slot.review;
  function inspect(value?:Intake) {slot.review=value;refresh();}
  const mediaBlocked=!!slot.files.length && (active==="helper" || active==="steer");
  const [busy,setBusy]=useState(false);
  const [,render]=useState(0);
  const refresh=()=>render(n=>n+1);
  const host=useRef<HTMLDivElement>(null);
  const field=useRef<HTMLTextAreaElement>(null);
  const input=useRef<HTMLInputElement>(null);
  const editor=useRef<Editor|null>(null);
  const composing=useRef(false);
  const timer=useRef<number|undefined>(undefined);
  const pending=useRef(false);
  const [query,search]=useState<string|null>(null);
  const [index,select]=useState(0);
  const slash=query?.startsWith("/");
  const items=useResources(resources,menu || !!query && !slash);
  const relevant=items.data?.files.filter(file=>file.project===row.project && !/["\r\n]/.test(file.path));
  const commands=[
    {path:"/review",label:t.commandReview},{path:"/explain",label:t.commandExplain},
    {path:"/plan",label:t.commandPlan},{path:"/test",label:t.commandTest},
    ...(enabled?[{path:"/debate",label:t.hallAsk}]:[]),
  ];
  const choices=query===null || menu || plain ? [] : slash ?
    commands.filter(item=>item.path.startsWith(query.toLowerCase())).map(item=>({...item,id:item.path})) :
    relevant?.filter(file=>file.path.toLowerCase().includes(query.slice(1).toLowerCase())).slice(0,5)??[];
  function pick(path:string) {
    const live=editor.current;
    if (!live || query===null) return;
    const {from}=live.state.selection;
    live.commands.setTextSelection({from:from-query.length,to:from});
    insert((slash?path:mention(path))+" ");
    search(null);
  }
  useLayoutEffect(()=>{
    const dom=editor.current?.view.dom;
    if (!dom) return;
    if (choices.length) {
      dom.setAttribute("aria-autocomplete","list");
      dom.setAttribute("aria-controls","draft-paths");
      dom.setAttribute("aria-activedescendant","draft-option-"+index);
      document.getElementById("draft-option-"+index)?.scrollIntoView({block:"nearest"});
    } else {
      for (const attr of ["aria-autocomplete","aria-controls","aria-activedescendant"]) dom.removeAttribute(attr);
    }
  },[choices.length,index]);
  // Keep the entire send button reachable on narrow screens with XL text.
  const clearInMenu=useMediaQuery("max-sm");
  const hasContent=!!(slot.value || slot.files.length || slot.quote);
  const canSend=!!(slot.value.trim() || slot.files.length || slot.quote);

  function flush() {
    clearTimeout(timer.current);
    if (draft.enabled && !draft.conflict && draft.text!==slot.value) draft.save(slot.value);
  }
  function change(text:string) {
    if(slot.delivery)forgetDelivery(slot,row.id);
    slot.edit=(slot.edit??0)+1;
    if(debates?.room.get().error && debates.room.get().board) debates.room.dismiss();
    slot.value=text;
    if(!text) slot.imported=false;
    restore(false);
    clearTimeout(timer.current);
    if (draft.enabled) timer.current=window.setTimeout(()=>{flush();refresh();},400);
    refresh();
  }
  function focus() {
    if (field.current) field.current.focus();
    else editor.current?.view.focus();
  }
  function replace(text:string) {
    search(null);
    if (editor.current) replaceDocument(editor.current,text);
    slot.start=slot.end=text.length;
    change(text);
    focus();
  }
  function clear() {
    slot.files=[];
    slot.quote=undefined;
    report(undefined);
    replace("");
    flush();
  }
  function add(files:readonly File[]) {
    const next=[...slot.files,...files];
    if (!accepts(next)) {report("fileLimit");return false;}
    if(slot.delivery)forgetDelivery(slot,row.id);
    slot.files=next;
    slot.edit=(slot.edit??0)+1;
    report(undefined);
    refresh();
    focus();
    return true;
  }
  function insert(value:string) {
    if (editor.current) insertText(editor.current,value);
    else if (field.current) {
      const area=field.current;
      area.setRangeText(value,area.selectionStart,area.selectionEnd,"end");
      change(area.value);
    }
    focus();
  }
  function insertBundle(text:string,files:readonly File[]) {
    if(files.length && !add(files)) return false;
    if(text) insert(text);
    return true;
  }
  function receive(value:Intake|IntakeIssue) {
    if(typeof value==="string") {report(value);return;}
    if(!accepts([...slot.files,...value.files])) {report("fileLimit");return;}
    report(undefined);
    if(value.text.length>8000 || value.hidden || value.shared) {
      search(null);
      inspect(value);
    } else insertBundle(value.text,value.files);
  }
  useEffect(()=>receiveShare(receive),[slot]);
  function paste(event:ClipboardEvent) {
    event.preventDefault();
    event.stopPropagation();
    const files=Array.from(event.clipboardData.files);
    receive(intake(files.length?"":event.clipboardData.getData("text/plain"),files));
  }

  useLayoutEffect(()=>{
    function check(event?:StorageEvent) {
      if (!event || event.key===null || event.key===draft.key) {draft.check();refresh();}
    }
    function hide(){if (document.hidden) flush();}
    check();
    window.addEventListener("storage",check);
    window.addEventListener("pagehide",flush);
    document.addEventListener("visibilitychange",hide);
    return ()=>{
      pending.current=false;
      window.removeEventListener("storage",check);
      window.removeEventListener("pagehide",flush);
      document.removeEventListener("visibilitychange",hide);
      flush();
    };
  },[draft]);

  useLayoutEffect(()=>{
    const area=field.current;
    if (area) {
      area.setSelectionRange(slot.start,slot.end);
      return ()=>{slot.start=area.selectionStart;slot.end=area.selectionEnd;};
    }
    const root=host.current!;
    try {
      const live=createEditor(root,t.draft,slot,change,q=>{search(q);select(0);});
      editor.current=live;
      return ()=>{
        readSelection(live,slot);
        live.destroy();
        editor.current=null;
      };
    } catch {
      root.replaceChildren();
      slot.plain=true;
      report("richError");
      setPlain(true);
    }
  },[plain,slot]);
  useLayoutEffect(()=>{
    editor.current?.view.dom.setAttribute("aria-label",t.draft);
  },[t.draft]);

  useLayoutEffect(()=>{
    // A reply may arrive after an edit, a thread change or an uncertain POST.
    // Only clear the version that was actually accepted.
    if(slot.confirmed===undefined || !current) return;
    const version=slot.confirmed;
    slot.confirmed=undefined;
    choose("normal");
    if(version!==(slot.edit??0) || draft.conflict || composing.current) return;
    if(draft.enabled && (!draft.check() || !draft.clear())) {refresh();return;}
    clear();
  },[slot,current,turns?.view.changed]);

  const mounted=useRef(false);
  useLayoutEffect(()=>{mounted.current=true;return ()=>{mounted.current=false;};},[]);
  useLayoutEffect(()=>{
    const version=slot.debateConfirmed;
    if(version===undefined) return;
    slot.debateConfirmed=undefined;
    propose(undefined);
    if(version!==(slot.edit??0) || draft.conflict || composing.current) return;
    if(draft.enabled && (!draft.check() || !draft.clear())) {refresh();return;}
    // Only the question was used. Keep quotes and attachments for the next message.
    replace("");
    flush();
  },[slot,debates?.state]);

  function unchanged(edit:number) {
    return mounted.current && edit===(slot.edit??0) && !draft.conflict && !composing.current &&
      !editor.current?.view.composing && (!draft.enabled || draft.check());
  }
  async function prepare(manual=false) {
    const edit=slot.edit??0;
    if(!debates || !unchanged(edit) || busy || turns?.view.pending || turns?.view.uncertain) return;
    const review=manual || restored || slot.imported || !!intent?.review || !!slot.files.length || !!slot.quote;
    const result=await debates.room.prepare(intent?.words??slot.value,review,()=>unchanged(edit),
      ()=>{slot.debateConfirmed=edit;});
    if(result && unchanged(edit)) propose({...result,edit});
  }
  const sendNow=useRef<()=>void>(()=>{});
  sendNow.current=()=>void send();
  useEffect(()=>{
    if(!mobile || !available || !commit || isStale())return;
    restoreDelivery(slot,row.id);
    const controller=new AbortController();
    const {signal}=controller;
    function wake(){
      const item=slot.delivery;
      if(!item || pending.current || item.state!=="waiting")return;
      if(!sameDraft(item,slot) || Date.now()-item.at>=hour || isStale()){
        forgetDelivery(slot,row.id);refresh();return;
      }
      if(navigator.onLine && !document.hidden)sendNow.current();
    }
    function stop(){
      delivery.current?.abort();
      forgetDelivery(slot,row.id);
      refresh();
    }
    window.addEventListener("online",wake,{signal});
    window.addEventListener("pageshow",wake,{signal});
    document.addEventListener("visibilitychange",wake,{signal});
    window.addEventListener(updateEvent,stop,{signal});
    wake();
    refresh();
    return ()=>{
      controller.abort();
      delivery.current?.abort();
      if(slot.delivery?.state==="sending")slot.delivery.state="failed";
    };
  },[mobile,available,slot,row.id,!!commit]);
  useEffect(()=>{
    if(!mobile || !available || !commit || slot.delivery?.state!=="waiting" || busy || !navigator.onLine || document.hidden)return;
    const item=slot.delivery;
    const timer=setTimeout(()=>{
      if(slot.delivery===item && sameDraft(item,slot) && !document.hidden && !isStale() && Date.now()-item.at<hour)
        sendNow.current();
    },5000);
    return ()=>clearTimeout(timer);
  },[mobile,available,slot,slot.delivery,slot.delivery?.state,busy,!!commit]);
  async function send(asMessage=false) {
    if(review || debates?.state.busy || (proposal && !asMessage)) return;
    if(!asMessage && intent) {await prepare();return;}
    if(current && turns) {
      if((active==="local" && current.busy) || !canSend || turns.disabled || composing.current || editor.current?.view.composing ||
         draft.conflict || mediaBlocked || (draft.enabled && !draft.check())) return;
      const version=slot.edit??0;
      const files=slot.files;
      if(files.reduce((sum,file)=>sum+file.size,0)>4*1024*1024){report("mediaTooLarge");return;}
      const text=[(slot.quote ? slot.quote.replace(/^/gm,"> ")+"\n\n":"")+slot.value,
        ...files.map(file=>"["+file.name+"]")].filter(Boolean).join("\n");
      await turns.session.submit(current,dispatch(current,active),text,active==="local"?"local":"",
        ()=>{slot.confirmed=version;},files);
      return;
    }
    if ((mobile && (!available || isStale())) || !commit || pending.current || !canSend || composing.current || editor.current?.view.composing || draft.conflict) return;
    const {value,files,quote,choice}=slot;
    if(mobile && draft.enabled && !draft.save(value)){refresh();return;}
    const receipt=mobile?prepareDelivery(slot):undefined;
    if(receipt)receipt.state="sending";
    pending.current=true;
    setBusy(true);
    try {
      const payload=await serializePrompt(value,files,quote);
      if (!pending.current) return;
      if(receipt){
        if(!ack || !sameDraft(receipt,slot) || isStale() || slot.delivery!==receipt)return;
        delivery.current=new AbortController();
        const accepted=await deliver(ack,slot,row.id,receipt,delivery.current.signal);
        if(!accepted || !pending.current)return;
        forgetDelivery(slot,row.id);
      }
      if (composing.current || slot.value!==value || slot.files!==files || slot.quote!==quote || draft.conflict ||
        (draft.enabled && (!draft.check() || !draft.clear()))) {
        report("sampleFailure");
        return;
      }
      const text=[payload.text,...files.map(file=>"["+file.name+"]")].filter(Boolean).join("\n");
      commit({choice,payload,attachments:files,text,id:(last?.id??0)+1,role:"user",at:Math.floor(Date.now()/1000)});
      clear();
    } catch {
      if(receipt && slot.delivery===receipt)receipt.state="failed";
      if (pending.current) report("sampleFailure");
    } finally {
      if (pending.current) {pending.current=false;setBusy(false);}
    }
  }

  return <div {...workspaceAreaProps("composer",20)} className="dock chat-composer-lane"
    data-draft-state={slot.savedId ? "saved" : "new"}>
    {proposal && debates && <DebateEditor review={proposal} controls={debates}
      files={!!slot.files.length || !!slot.quote} changed={draft.conflict || proposal.edit!==(slot.edit??0)}
      close={()=>{propose(undefined);focus();}}
      message={slot.value.trim() && (commit || current?.write) ? ()=>{propose(undefined);void send(true);} : undefined}
      start={p=>{
        const {board,edit}=proposal;
        if(!unchanged(edit)) {refresh();return;}
        void debates.room.apply(board,{...p,action:"start",agent:board.agent},()=>{slot.debateConfirmed=edit;});
      }}/>}
    {preview!==undefined && <AttachmentViewer files={slot.files} index={preview} onClose={()=>view(undefined)}/>}
    {review && <IntakeReview value={review} thread={row.title} close={()=>{inspect(undefined);focus();}}
      apply={(value,files)=>{inspect(undefined);if(insertBundle(value,files) && value) slot.imported=true;}}/>}
    {mobile && available && slot.delivery && <div role="status" data-mobile-delivery={slot.delivery.state} className="mob-line mob-outbox">
      <span>{slot.delivery.state==="waiting"?t.mobWaiting:slot.delivery.state==="failed"?t.mobFail:t.mobConnecting}</span>
      {!busy && <Button data-keep="" variant="ghost" size="sm" onClick={()=>{forgetDelivery(slot,row.id);refresh();focus();}}>{t.mobKeep}</Button>}
    </div>}
    <ComposerSurface.Shell contextRow={!!git}>
      {turns && <TurnPanel turns={turns} route={active} choose={choose} insert={insertBundle} files={!!slot.files.length}/>}
      {controls && <DecisionTray controls={controls}/>}
      <ComposerSurface.Host>
        <div className={composerMainSurfaceClassName()}
          onPasteCapture={paste}
          onBlur={event=>{if (!event.currentTarget.contains(event.relatedTarget)) search(null);}}
          onDragOver={event=>event.preventDefault()}
          onDropCapture={event=>{
            event.preventDefault();
            event.stopPropagation();
            const files=Array.from(event.dataTransfer.files);
            receive(intake(files.length?"":event.dataTransfer.getData("text/plain"),files));
          }}
          onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;}}
          onKeyDownCapture={event=>{
            if (choices.length && !composing.current && !event.nativeEvent.isComposing && event.keyCode!==229 &&
                !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey &&
                event.target===editor.current?.view.dom && ["ArrowUp","ArrowDown","Enter","Escape"].includes(event.key)) {
              event.preventDefault();
              event.stopPropagation();
              if (event.key==="Escape") search(null);
              else if (event.key==="Enter") pick(choices[index].path);
              else select((index+(event.key==="ArrowUp"?-1:1)+choices.length)%choices.length);
              return;
            }
            if (event.key==="Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing &&
                !composing.current && event.keyCode!==229 && event.target instanceof HTMLElement &&
                event.target.closest("textarea,[contenteditable=true]")) {
              event.preventDefault();
              event.stopPropagation();
              if(!event.repeat) void send();
            }
          }}>
          {!!choices.length && <div id="draft-paths" className="draft-actions draft-suggestions" role="listbox" aria-label={slash?t.commands:t.addReference}>
            {choices.map((file,i)=><button role="option" aria-selected={i===index} key={file.id} id={"draft-option-"+i}
              onMouseDown={event=>event.preventDefault()} onClick={()=>pick(file.path)}>
              {"label" in file?<Command/>:<FileText/>}<bdi>{file.path}</bdi>{"label" in file && <small>{file.label}</small>}
            </button>)}
          </div>}
          {draft.conflict ? <div role="alert" className="draft-note">{t.draftConflict}
            <button onClick={()=>{draft.resolve("mine",slot.value);refresh();}}>{t.draftMine}</button>
            <button onClick={()=>{if (draft.resolve("theirs",slot.value)) replace(draft.text);refresh();}}>{t.draftTheirs}</button>
          </div> : draft.error ? <div className="draft-note" role="alert">{t.draftStorageError}</div> :
          restored && <div role="status" className="draft-note"><Check size={14}/>{t.draftRestored}</div>}
          {debates && !proposal && <DebateNotice controls={debates}/>}
          {issue && <div role="alert" className="draft-note">{t[issue]}
            <button aria-label={t.close} onClick={()=>report(undefined)}><X size={14}/></button></div>}
          {(slot.quote || slot.files.length>0) && <div className="draft-files">
            {slot.quote && <div><Quote/><span>{slot.quote}</span>
              <Tool label={t.removeLocal.replace("{name}",t.quoteLast)} onClick={()=>{if(slot.delivery)forgetDelivery(slot,row.id);slot.quote=undefined;slot.edit=(slot.edit??0)+1;refresh();}}><X/></Tool></div>}
            {slot.files.map((file,i)=><div key={i}>
              <button className="draft-preview" aria-label={t.openAttachment.replace("{name}",file.name)} onClick={()=>view(i)}><FileChip file={file}/></button>
              <Tool label={t.removeLocal.replace("{name}",file.name)} onClick={()=>{
                if(slot.delivery)forgetDelivery(slot,row.id);slot.files=slot.files.filter((_,index)=>index!==i);slot.edit=(slot.edit??0)+1;report(undefined);refresh();
              }}><X/></Tool>
            </div>)}
          </div>}
          {plain ? <textarea data-workspace-focus-default="" ref={field} rows={2} placeholder={placeholder}
            aria-label={t.draft} dir="auto" value={slot.value} spellCheck={false} autoComplete="off"
            onChange={event=>change(event.currentTarget.value)}/> :
            <div className="draft-editor" ref={host} data-placeholder={slot.value ? undefined : placeholder}
              onClick={event=>{if (event.target===host.current) focus();}}/>}
          <ComposerAttachInput ref={input} onPickFiles={add}/>
          <div className="tools">
            <Tool label={t.attachLocal} onClick={()=>input.current?.click()}><Paperclip className="translate-y-px"/></Tool>
            <Popover open={menu} onOpenChange={open=>{search(null);setMenu(open);}}>
              <PopoverTrigger render={<Button size="icon" variant="ghost"/>} aria-label={t.composerOptions}><Ellipsis/></PopoverTrigger>
              <PopoverPopup side="top" align="start" width="sm" padding="compact" aria-label={t.composerOptions}>
                <div className="draft-actions">
                  <PopoverTitle>{t.composerOptions}</PopoverTitle>
                  {enabled && <button disabled={busy || debates.state.busy || draft.conflict}
                    onClick={()=>{setMenu(false);void prepare(true);}}><Landmark/>{t.hallAsk}</button>}
                  {menu && <VoiceTools thread={row.id} insert={insert} add={add} close={()=>setMenu(false)}/>}
                  {(commit || turns?.sample) && <button onClick={()=>{setMenu(false);receive(sharedDraft({
                    title:t.shareSampleText,text:"",url:"",files:[new File(["09:15 · Platform 5"],"schedule.txt",{type:"text/plain"})]
                  }));}}><Share2/>{t.sampleShare}</button>}
                  {hasContent && clearInMenu && <button onClick={()=>{setMenu(false);clear();}}><Trash2/>{t.clear}</button>}
                  {last && <button onClick={()=>{setMenu(false);if(slot.delivery)forgetDelivery(slot,row.id);slot.quote=last.text;slot.edit=(slot.edit??0)+1;refresh();focus();}}><Quote/>{t.quoteLast}</button>}
                  {items.failed && <button onClick={items.retry}>{t.resourceError} {t.retry}</button>}
                  {!!relevant?.length && <div className="draft-references">
                    <span>{t.addReference}</span>
                    {relevant.map(file=><button key={file.id} onClick={()=>{
                      setMenu(false);
                      if (editor.current) readSelection(editor.current,slot);
                      const start=field.current?.selectionStart??slot.start;
                      insert((start && !/\s/.test(slot.value[start-1]) ? " " : "")+mention(file.path)+" ");
                    }}><FileText/><bdi>{file.path}</bdi></button>)}
                  </div>}
                  <label><input type="checkbox" checked={plain} onChange={()=>{slot.plain=!plain;setPlain(!plain);setMenu(false);}}/>{t.plainEditor}</label>
                  <label><input type="checkbox" checked={draft.enabled} disabled={draft.conflict}
                    onChange={()=>{draft.setEnabled(!draft.enabled,slot.value);restore(false);refresh();}}/>{t.keepDraft}</label>
                  <span>{draft.enabled ? t.filesStay : t.memory}</span>
                  {commit && <span>{t.demoOnly}</span>}
                </div>
              </PopoverPopup>
            </Popover>
            {current && turns ? <TurnTarget turns={turns} route={active} choose={choose}/> :
              <><AccountLink compact disabled={busy} agent={slot.choice?.provider}/>
            {slot.choice ? <ModelPicker compact value={slot.choice} session={row.count>0} disabled={busy}
              onChange={choice=>{if(slot.delivery)forgetDelivery(slot,row.id);slot.choice=choice;refresh();}}/> : <bdi className="model">{row.model||t.unknown}</bdi>}</>}
            {hasContent && !clearInMenu && <Tool label={t.clear} onClick={clear}><Trash2/></Tool>}
            {controls && <StopReply controls={controls}/>}
            {stopDemo && <StopGenerationButton label={t.decisionStop} onStop={stopDemo}/>}
            {current && turns && <TurnSubmit turns={turns} route={active} submit={()=>void send()}
              ready={canSend && !debates?.state.busy && !mediaBlocked && !draft.conflict}/>}
            {!commit && !current && enabled && intent && <Button size="icon" aria-label={t.hallAsk}
              disabled={debates.state.busy || draft.conflict} onClick={()=>void send()}><Landmark/></Button>}
            {commit && (!mobile || available) && <Hint label={mobile?t.mobSend:t.trySend}>
              <Button className="sample-send" data-mobile-send={mobile?"":undefined} size="icon" aria-label={mobile?t.mobSend:t.trySend} disabled={busy || debates?.state.busy || !canSend || draft.conflict}
                onClick={()=>void send()}><ArrowUp/></Button>
            </Hint>}
          </div>
        </div>
      </ComposerSurface.Host>
      {git && <GitStrip key={git.project} room={git}/>}
    </ComposerSurface.Shell>
  </div>;
}
