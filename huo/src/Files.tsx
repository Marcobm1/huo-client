import {useEffect,useLayoutEffect,useMemo,useRef,useState,useSyncExternalStore,type KeyboardEvent} from "react";
import {
  ArrowLeft,ChevronDown,ChevronRight,ChevronsDownUp,ChevronsUpDown,Code2,Eye,File,
  FileCode2,FileText,Folder,FolderOpen,PanelRight,RefreshCw,Save,Search,X,
} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Tool} from "./Controls";
import {Button} from "./source/button";
import {Dialog,DialogDescription,DialogFooter,DialogHeader,DialogPopup,DialogTitle} from "./source/dialog";
import {FileExplorerPane} from "./source/FileExplorerPane";
import {FileSearchField,buildTreeEntries,fileHeader,type ProjectEntry} from "./source/FileBrowserPanel";
import {fileBreadcrumbs} from "./source/filePath";
import {BreadcrumbLabel} from "./source/FileBreadcrumbs";
import {PanelTabCloseButton} from "./source/panel-tab-close-button";
import {preventTabMiddleButtonDefault,tabStyles} from "./source/RightPanelTabs";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {observeResize} from "./source/observeResize";
import {codeLines} from "./richContent";
import {RichOutput} from "./RichOutput";
import {dirty,type Entry,type FileBook} from "./fileBook";
import type {FileWorkspace} from "./fileWorkspace";
import type {Place} from "./routes";

type Open=(path:string,line?:number)=>void;
type Action=(entry:Entry,kind:"close"|"reload")=>void;
const leaf=(path:string)=>path.split("/").at(-1)!;
const icon=(path:string)=>path.endsWith(".md")?FileText:/\.(ts|js|json)$/.test(path)?FileCode2:File;

function FolderRows({book,path,selected,open}:{book:FileBook;path:string;selected?:string;open:Open}) {
  const t=useLabels();
  const data=book.folders.get(path);
  const [failed,setFailed]=useState(false);
  const [retry,again]=useState(0);
  useEffect(()=>{
    if(data) return;
    const controller=new AbortController();
    setFailed(false);
    book.source.tree(path,controller.signal).then(result=>{
      if(!controller.signal.aborted) {book.folders.set(path,result);book.update();}
    },()=>{if(!controller.signal.aborted) setFailed(true);});
    return ()=>controller.abort();
  },[book,path,data,retry]);
  if(failed) return <button className="file-note" onClick={()=>again(n=>n+1)}>{t.fileUnavailable} {t.retry}</button>;
  if(!data) return <span className="file-note" role="status">{t.loading}</span>;
  return <>
    {data.entries.map(({name,dir,ignored})=>{
      const full=path?path+"/"+name:name;
      const expanded=book.expanded.has(full);
      const Icon=dir?(expanded?FolderOpen:Folder):icon(name);
      const Arrow=expanded?ChevronDown:ChevronRight;
      return <div key={full} role="none">
        <button type="button" className="file-row" data-path={full} title={full}
          role="treeitem" aria-expanded={dir?expanded:undefined} aria-selected={full===selected}
          aria-level={full.split("/").length} data-ignored={ignored||undefined}
          onClick={()=>{
            if(!dir) return open(full);
            if(expanded) book.expanded.delete(full);else book.expanded.add(full);
            book.update();
          }}>
          {dir?<Arrow size={13}/>:<span className="file-spacer"/>}<Icon size={15}/><bdi>{name}</bdi>
        </button>
        {dir && expanded && <div role="group" aria-label={name}>
          <FolderRows book={book} path={full} open={open} selected={selected}/>
        </div>}
      </div>;
    })}
    {data.more && <span className="file-note">{t.fileShort}</span>}
  </>;
}

function moveRows(event:KeyboardEvent<HTMLDivElement>) {
  if(!(event.target instanceof HTMLButtonElement) || event.altKey || event.ctrlKey || event.metaKey) return;
  const rows=Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(".file-row"));
  const row=event.target,index=rows.indexOf(row);
  if(index<0) return;
  const expanded=row.getAttribute("aria-expanded");
  let next:number;
  switch(event.key) {
    case "ArrowUp": next=index-1; break;
    case "ArrowDown": next=index+1; break;
    case "Home": next=0; break;
    case "End": next=rows.length-1; break;
    case "ArrowRight":
      if(expanded===null) return;
      if(expanded==="false") {event.preventDefault();row.click();return;}
      next=index+1;break;
    case "ArrowLeft":
      if(expanded==="true") {event.preventDefault();row.click();return;}
      next=rows.findIndex(r=>r.dataset.path===row.dataset.path?.split("/").slice(0,-1).join("/"));break;
    default:return;
  }
  event.preventDefault();
  rows[next]?.focus();
}

type Matches=Awaited<ReturnType<FileWorkspace["search"]>>;
function Explorer({book,selected,open,back}:{book:FileBook;selected?:string;open:Open;back?:()=>void}) {
  const t=useLabels();
  const input=useRef<HTMLInputElement>(null),list=useRef<HTMLDivElement>(null);
  const query=book.query;
  const [result,setResult]=useState<Matches|null>();
  const [refresh,renew]=useState(0);
  const term=query.trim();
  const saved=book.contentVersion;
  useEffect(()=>{
    if(!term) return;
    const controller=new AbortController();
    setResult(undefined);
    const timer=setTimeout(()=>book.source.search(term,controller.signal).then(
      data=>{if(!controller.signal.aborted) setResult(data);},
      ()=>{if(!controller.signal.aborted) setResult(null);}),140);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[book,term,refresh,saved]);
  useLayoutEffect(()=>{
    if(list.current && !term) list.current.scrollTop=book.treeTop;
  },[book,term]);
  function expand() {
    const all:ProjectEntry[]=[];
    for(const [path,folder] of book.folders) for(const entry of folder.entries)
      if(entry.dir) all.push({path:(path?path+"/":"")+entry.name,kind:"directory",ignored:entry.ignored});
    for(const path of buildTreeEntries(all,[],false,"").expandableDirectoryPaths)
      book.expanded.add(path.slice(0,-1));
  }
  const collapse=book.expanded.size>0;
  function change(value:string) {
    if(value.trim()!==term) setResult(undefined);
    book.query=value;
    book.update();
  }
  return <div className="file-browser" {...workspaceAreaProps("files",20,t.fileTree)}>
    <div className={fileHeader+" file-search"} onKeyDown={event=>{
      if(event.key==="ArrowDown") {event.preventDefault();list.current?.querySelector<HTMLButtonElement>(".file-row")?.focus();}
    }}>
      {back && <Tool label={t.fileTabBack} onClick={back}><ArrowLeft/></Tool>}
      <Tool label={t.fileRefresh} onClick={()=>{book.folders.clear();renew(n=>n+1);book.update();}}><RefreshCw/></Tool>
      <FileSearchField ref={input} name="project-files-search" ariaLabel={t.fileSearch}
        value={query} onValueChange={change} onClose={()=>change("")}/>
      {query?<Tool label={t.clearSearch} onClick={()=>{change("");input.current?.focus();}}><X/></Tool>:
        <Tool label={collapse?t.fileCollapse:t.fileExpand} onClick={()=>{
          if(collapse) book.expanded.clear();
          else expand();
          book.update();
        }}>{collapse?<ChevronsDownUp/>:<ChevronsUpDown/>}</Tool>}
    </div>
    <div className="file-tree" key={term?"hits":"tree"} ref={list} onKeyDown={moveRows}
      onScroll={event=>{if(!term) book.treeTop=event.currentTarget.scrollTop;}}>
      {!term?<div role="tree" aria-label={t.fileTree}>
        <FolderRows key={refresh} book={book} path="" selected={selected} open={open}/>
      </div>:result===null?<button className="file-note" onClick={()=>renew(n=>n+1)}>{t.fileSearchFailed} {t.retry}</button>:
        !result || !result.hits.length?<p className="file-note" role="status">{result?t.fileNoHits:t.loading}</p>:<>
          {result.hits.map(({path,line,text})=><button type="button" className="file-row file-hit" key={path+":"+line}
            title={path} data-line={line} onClick={()=>open(path,line)}>
            <span><FileText size={14}/><bdi>{path}</bdi>{!!line && <small>{line}</small>}</span>
            {!!line && <code>{text}</code>}
          </button>)}
          {result.more && <span className="file-note" role="status">{t.fileShort}</span>}
        </>}
    </div>
  </div>;
}

function Tabs({book,tab,select,action}:{book:FileBook;tab?:Entry;select:(id:string)=>void;action:Action}) {
  const t=useLabels();
  const list=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const button=list.current?.querySelector<HTMLElement>('[aria-selected=true]');
    button?.parentElement?.scrollIntoView({block:"nearest",inline:"nearest"});
  },[tab]);
  return <div ref={list} className="file-tabs" role="tablist" aria-label={t.fileTabs}>
    {book.tabs.map((item,i)=>{
      const active=tab===item,Icon=icon(item.path);
      const close=()=>action(item,"close");
      return <div role="presentation" key={item.id} title={item.path}
        className={[tabStyles.tab,active?tabStyles.selected:tabStyles.idle].join(" ")}
        onMouseDown={preventTabMiddleButtonDefault} onMouseUp={preventTabMiddleButtonDefault}
        onAuxClick={e=>{if(e.button===1)close();}}>
        <PanelTabCloseButton label={t.closeTab+" "+item.path} onClick={close}>
          <Icon className="size-3"/>
        </PanelTabCloseButton>
        <button role="tab" className={tabStyles.trigger+" h-full"} aria-selected={active}
          tabIndex={active||(!tab&&!i)?0:-1} onClick={()=>select(item.id)}
          onKeyDown={event=>{
            if(event.key==="Delete") {event.preventDefault();close();return;}
            const n=book.tabs.length;
            const next=event.key==="ArrowLeft"?(i+n-1)%n:event.key==="ArrowRight"?(i+1)%n:
              event.key==="Home"?0:event.key==="End"?n-1:-1;
            if(next<0) return;
            event.preventDefault();
            list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
            select(book.tabs[next].id);
          }}>
          <bdi>{leaf(item.path)}</bdi>{dirty(item)&&<span className="file-dot" aria-label={t.fileDirty}/>}
        </button>
      </div>;
    })}
  </div>;
}

// Preserve text selection and both scroll axes outside the mounted control.
// Jump only after the requested body has arrived and before the next paint.
function lineOffset(field:HTMLTextAreaElement,index:number,line:number) {
  const step=parseFloat(getComputedStyle(field).lineHeight);
  if(field.wrap==="off") return (line-1)*step;
  // Wrapped rows have no constant height. Measure only on an explicit jump.
  const probe=field.cloneNode(false) as HTMLTextAreaElement;
  probe.tabIndex=-1;
  probe.setAttribute("aria-hidden","true");
  probe.value=field.value.slice(0,index);
  Object.assign(probe.style,{position:"absolute",visibility:"hidden",overflow:"hidden",
    width:field.clientWidth+"px",height:"0",paddingBlock:"0"});
  field.after(probe);
  const height=probe.scrollHeight;
  probe.remove();
  return Math.max(0,height-step);
}
function Source({entry,book,focus,narrow}:{entry:Entry;book:FileBook;focus:boolean;narrow:boolean}) {
  const t=useLabels();
  const field=useRef<HTMLTextAreaElement>(null);
  const [line,setLine]=useState(1);
  const [offset,setOffset]=useState(0);
  const [height,setHeight]=useState(0);
  const [step,setStep]=useState(20);
  const body=entry.body!;
  const target=entry.line;
  useLayoutEffect(()=>{
    const el=field.current!;
    const size=()=>{setHeight(el.clientHeight);setStep(parseFloat(getComputedStyle(el).lineHeight));};
    size();
    return observeResize(el,size);
  },[]);
  useLayoutEffect(()=>{
    const el=field.current!;
    if(target) {
      let start=0;
      for(let n=1;n<target;n++) {
        const pos=el.value.indexOf("\n",start);
        if(pos<0) break;
        start=pos+1;
      }
      const end=el.value.indexOf("\n",start);
      entry.selection=[start,end<0?el.value.length:end];
      entry.top=Math.max(0,lineOffset(el,start,target)-el.clientHeight/3);
      entry.left=0;
      entry.line=undefined;
    }
    el.setSelectionRange(...entry.selection);
    if(focus || target) el.focus({preventScroll:true});
    el.scrollTop=entry.top;
    el.scrollLeft=entry.left;
    setOffset(el.scrollTop);
    setLine(el.value.slice(0,el.selectionStart).split("\n").length);
    return ()=>{
      entry.selection=[el.selectionStart,el.selectionEnd];
      entry.top=el.scrollTop;entry.left=el.scrollLeft;
    };
  },[entry,body.path,target]);
  const first=Math.floor(offset/step);
  const wrap=narrow && !body.cut;
  const count=useMemo(()=>entry.text.split("\n").length,[entry.text]);
  return <div className="file-source" dir="ltr">
    {!wrap && <div className="file-gutter" aria-hidden="true">
      <div style={{transform:"translateY("+(-(offset%step))+"px)"}}>
        {Array.from({length:Math.min(count-first,Math.ceil(height/step)+1)},(_,i)=>
          <div key={first+i} data-current={line===first+i+1}>{first+i+1}</div>)}
      </div>
    </div>}
    <textarea ref={field} value={entry.text} spellCheck={false} autoCorrect="off" autoCapitalize="off"
      aria-label={entry.path} data-workspace-focus-default="" wrap={wrap?"soft":"off"} readOnly={!body.mark || entry.loading}
      onScroll={event=>{if(!wrap)setOffset(event.currentTarget.scrollTop);}}
      onSelect={event=>{
        const el=event.currentTarget;
        setLine(el.value.slice(0,el.selectionStart).split("\n").length);
      }}
      onChange={event=>{
        entry.text=event.currentTarget.value;entry.saved=false;
        if(entry.failure==="long") entry.failure=undefined;
        book.update();
      }}/>
    <output className="file-position" aria-live="off">{t.fileLine} {line} / {count}</output>
  </div>;
}

function Preview({entry}:{entry:Entry}) {
  const ref=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const el=ref.current!;
    el.scrollTop=entry.previewTop;
    return ()=>{entry.previewTop=el.scrollTop;};
  },[entry]);
  if(!/\.md$/i.test(entry.path)) {
    const lines=codeLines(entry.text,entry.path.split(".").at(-1)!);
    return <div className="file-code chat-markdown" ref={ref} tabIndex={0}>
      {lines.map((tokens,index)=><div key={index}><span aria-hidden>{index+1}</span>
        {tokens.map(({content,kind,offset})=><span key={offset} data-token={kind}>{content}</span>)}
      </div>)}
    </div>;
  }
  return <div tabIndex={0} ref={ref} className="file-markdown">
    <RichOutput message={{role:"assistant",id:0,at:0,text:entry.text}}/>
  </div>;
}

function Editor({book,entry,action,reveal,focus,narrow}:{
  book:FileBook;entry:Entry;action:Action;reveal:(folder:string)=>void;focus:boolean;narrow:boolean;
}) {
  const t=useLabels();
  const {body,path,failure,mode}=entry;
  const modeToggle=body?.kind==="text" && !body.cut && entry.text.length<=64_000 &&
    /\.(md|ts|js|json)$/i.test(path) && entry.text.split("\n",2001).length<=2000;
  const saved=location.protocol==="file:"?t.fileLocal:t.fileSaved;
  const message=failure==="read"?t.fileUnavailable:failure==="changed"?t.fileChanged:
    failure==="long"?t.fileLong:failure==="save"?t.fileSaveError:body?.cut?t.fileCut:null;
  return <div className="file-editor" role="tabpanel" aria-label={path}>
    <div className="file-toolbar">
      <nav className="file-breadcrumbs" aria-label={path}>
        {fileBreadcrumbs("Atlas",path).map(({label,path:key,kind})=>
          <span key={key}>
            {kind!=="project" && <ChevronRight size={13}/>}
            {kind==="file"?<BreadcrumbLabel label={label} pathLabel={path} current dir="ltr"/>:
              <button onClick={()=>reveal(key)}><BreadcrumbLabel label={label} pathLabel={key||label} dir="ltr"/></button>}
          </span>)}
      </nav>
      {modeToggle && <Tool label={mode==="source"?t.preview:t.fileSource}
        onClick={()=>{entry.mode=mode==="source"?"preview":"source"; book.update();}}>
        {mode==="source"?<Eye/>:<Code2/>}
      </Tool>}
      <Tool label={t.fileReload} disabled={entry.loading || entry.saving} onClick={()=>action(entry,"reload")}><RefreshCw/></Tool>
      {!!body?.mark && <Button variant="secondary" size="sm" aria-keyshortcuts="Control+S Meta+S"
        disabled={!dirty(entry) || entry.saving || entry.loading || failure==="read" || failure==="changed"} onClick={()=>void book.save(entry)}>
        <Save/>{t.fileSave}</Button>}
    </div>
    {message && <div className="file-notice" role="alert">
      {message}
      {failure==="changed" && <Button size="sm" variant="outline" onClick={()=>action(entry,"reload")}>{t.fileReload}</Button>}
    </div>}
    {!body ? entry.loading && <p className="file-note" role="status">{t.loading}</p> :
      body.kind!=="text" ? <div className="file-blank"><File size={30}/>{t.fileBinary}</div> :
      modeToggle && mode==="preview"?<Preview entry={entry}/>:<Source entry={entry} book={book} focus={focus} narrow={narrow}/>}
    {body && <div className="file-status" role="status">
      <span>{entry.loading?t.loading:entry.saving?t.fileSaving:!body.mark?t.readOnly:dirty(entry)?t.fileDirty:entry.saved?saved:""}</span>
      <span>{body.size.toLocaleString(document.documentElement.lang)} B</span>
      {body.kind==="text" && <span>UTF-8</span>}
    </div>}
  </div>;
}

export function Files({book,id,go}:{book:FileBook;id?:string;go:(place:Place)=>void}) {
  const t=useLabels();
  const root=useRef<HTMLDivElement>(null);
  const [narrow,setNarrow]=useState(false);
  const [hidden,hide]=useState(false);
  const [browse,show]=useState(!id);
  const [dialog,confirm]=useState<{entry:Entry;kind:"close"|"reload"}>();
  const focus=useRef(false);
  useSyncExternalStore(book.subscribe,book.snapshot);
  const entry=id?book.tabs.find(e=>e.id===id):undefined;
  const panel=narrow ? browse||!entry : !hidden;
  useLayoutEffect(()=>{
    const row=root.current!;
    function measure(){setNarrow(row.clientWidth<parseFloat(getComputedStyle(row).fontSize)*48);}
    measure();
    return observeResize(row,measure);
  },[]);
  useLayoutEffect(()=>{
    if(!id) {show(true);return;}
    const current=book.open(id);
    if(current) {
      for(const crumb of fileBreadcrumbs("Atlas",current.path))
        if(crumb.kind==="directory") book.expanded.add(crumb.path);
      show(false);
    }
  },[book,id]);
  function select(next?:string) {
    show(false);
    go({view:"files",id:next});
  }
  function open(path:string,line?:number) {
    focus.current=true;
    const next=book.handle(path);
    if(next===id && entry) {
      if(line) book.open(next,line);
      else root.current?.querySelector("textarea")?.focus();
      show(false);
    } else {
      if(line) book.open(next,line);
      select(next);
    }
  }
  function reveal(path:string) {
    hide(false);show(true);
    book.query="";
    if(path) book.expanded.add(path);
    book.update();
    requestAnimationFrame(()=>{
      const row=path?root.current?.querySelector<HTMLButtonElement>('[data-path="'+CSS.escape(path)+'"]'):null;
      (row??root.current?.querySelector<HTMLInputElement>('[role="searchbox"]'))?.focus();
    });
  }
  const action:Action=(item,kind)=>{
    if(item.saving) return;
    if(dirty(item)) {confirm({entry:item,kind});return;}
    apply(item,kind);
  };
  function apply(item:Entry,kind:"close"|"reload") {
    confirm(undefined);
    if(kind==="reload") {void book.read(item);return;}
    book.close(item);
    if(id===item.id) select(book.active);
    requestAnimationFrame(()=>root.current?.querySelector<HTMLElement>('[role=tab][aria-selected=true],[role=searchbox]')?.focus());
  }
  return <div ref={root} className="file-workspace" data-narrow={narrow}
    onKeyDown={event=>{
      if(event.defaultPrevented || event.nativeEvent.isComposing || dialog) return;
      if((event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase()==="s" && entry) {
        event.preventDefault();
        if(!event.repeat) void book.save(entry);
      } else if((event.ctrlKey || event.metaKey) && event.shiftKey && event.key.toLowerCase()==="f") {
        event.preventDefault();reveal("");
      } else if(event.key==="Escape" && narrow && panel && entry && !book.query) {
        event.preventDefault();show(false);
      }
    }}>
    {(!narrow || !panel) && <div className="file-center" {...workspaceAreaProps("editor",10,t.fileTabs)}>
      <div className={tabStyles.bar+" file-strip"}>
        <Tabs book={book} tab={entry} select={next=>{focus.current=false;select(next);}} action={action}/>
        <Tool label={panel?t.fileHide:t.fileShow} active={panel}
          onClick={()=>{if(narrow)show(true);else hide(!hidden);}}><PanelRight/></Tool>
      </div>
      {entry?<Editor key={entry.id} book={book} entry={entry} action={action} reveal={reveal} focus={focus.current} narrow={narrow}/>:
        <div className="file-blank"><FolderOpen size={34}/><span>{id?t.fileUnavailable:t.fileEmpty}</span>
          <Button size="sm" variant="outline" onClick={()=>reveal("")}><Search/>{t.fileSearch}</Button>
        </div>}
    </div>}
    {panel && <FileExplorerPane resizable={!narrow} minWidth={208}>
      <Explorer book={book} selected={entry?.path} open={open} back={narrow&&entry?()=>show(false):undefined}/>
    </FileExplorerPane>}
    {dialog && <Dialog open onOpenChange={value=>{if(!value)confirm(undefined);}}>
      <DialogPopup>
        <DialogHeader><DialogTitle>{t.fileConfirm}</DialogTitle><DialogDescription>{dialog.entry.path}</DialogDescription></DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={()=>confirm(undefined)}>{t.cancelMedia}</Button>
          <Button variant="destructive" onClick={()=>apply(dialog.entry,dialog.kind)}>{t.fileDiscard}</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>}
  </div>;
}
