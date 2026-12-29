import {createContext,Fragment,useContext,useEffect,useLayoutEffect,useMemo,useReducer,useRef,useState} from "react";
import {ArrowDown,ArrowLeft,ArrowUp,ChevronDown,ChevronLeft,ChevronRight,FileCode2,FileText,Folder,
  FolderOpen,MessageSquare,PanelRight,Plus,RefreshCw,Trash2} from "lucide-react";
import {Button} from "./source/button";
import {Tool} from "./Controls";
import {useLabels} from "./controlsContext";
import {FileExplorerPane} from "./source/FileExplorerPane";
import {DiffFileTree} from "./source/DiffFileTree";
import {DiffFileStatus} from "./source/DiffFileStatus";
import {DiffCommentAnnotation} from "./source/DiffCommentAnnotation";
import {DiffToolbar} from "./source/DiffToolbar";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {observeResize} from "./source/observeResize";
import {codeLines} from "./richContent";
import {ReviewFailure,type ReviewFile,type ReviewPatch,type ReviewSource} from "./reviewWorkspace";
import {displayRows,treeRows,type Comparison,type Note,type ReviewBook} from "./reviewBook";

export const ReviewContext=createContext<ReviewBook|undefined>(undefined);
export const useReview=()=>useContext(ReviewContext);
type Open=(path:string,row?:number)=>void;

function Counts({added,removed}:Pick<ReviewFile,"added"|"removed">) {
  return <span className="diff-count"><span>+{added}</span><span>−{removed}</span></span>;
}

function FileTree({view,open,back}:{view:Comparison;open:Open;back?:()=>void}) {
  const t=useLabels();
  const files=view.list!.files;
  const index=useMemo(()=>new Map(files.map(f=>[f.path,f])),[files]);
  const [stamp,draw]=useReducer(x=>x+1,0);
  const {rows,directories}=useMemo(()=>treeRows([...index.keys()],view.closed),[view,index,stamp]);
  const host=useRef<HTMLDivElement>(null);
  const [focus,setFocus]=useState(view.path);
  const cursor=rows.some(r=>r.path===focus)?focus:rows[0]?.path;
  const expanded=directories.every(path=>!view.closed.has(path));
  useLayoutEffect(()=>{
    const item=host.current?.querySelector<HTMLElement>('[aria-selected="true"]');
    if(!item) return;
    item.scrollIntoView({block:"nearest"});
    if(!host.current?.contains(document.activeElement)) {
      setFocus(view.path);
      if(back) item.focus({preventScroll:true});
    }
  },[view.path,index]);
  function toggle(path:string) {
    if(!view.closed.delete(path)) view.closed.add(path);
    draw();
  }
  function move(i:number) {
    const row=rows[i];
    if(!row) return;
    setFocus(row.path);
    host.current?.querySelectorAll<HTMLButtonElement>('[role=treeitem]')[i]?.focus();
  }
  return <div className="review-tree" {...workspaceAreaProps("review-tree",21,t.diffFiles)}>
    {back && <Button variant="ghost" size="sm" onClick={back}><ArrowLeft/>{t.diffBack}</Button>}
    <DiffFileTree entries={files} directoryPaths={directories} allDirectoriesExpanded={expanded}
      toggle={()=>{view.closed=new Set(expanded?directories:[]);draw();}}>
      <div className="file-tree" role="tree" ref={host} aria-label={t.diffFiles}>
        {rows.map(({path,depth},i)=>{
          const file=index.get(path),name=path.split("/").at(file?-1:-2)!;
          const show=!view.closed.has(path);
          const Icon=file ? path.endsWith(".md")?FileText:FileCode2 : show?FolderOpen:Folder;
          const Chevron=show?ChevronDown:ChevronRight;
          const kind=!file?undefined:file.status==="binary"?t.diffBinary:file.status==="added"?t.diffAdded:
            file.status==="deleted"?t.diffRemoved:undefined;
          return <button role="treeitem" key={path} tabIndex={cursor===path?0:-1}
            aria-level={depth} aria-selected={file?view.path===path:undefined} aria-expanded={!file?show:undefined}
            className="file-row" style={{paddingInlineStart:6+(depth-1)*13}} title={path} aria-label={path}
            onFocus={()=>setFocus(path)} onClick={()=>file?open(path):toggle(path)} onKeyDown={e=>{
              if(e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
              switch(e.key) {
                case "ArrowUp": move(i-1);break;
                case "ArrowDown": move(i+1);break;
                case "Home": move(0);break;
                case "End": move(rows.length-1);break;
                case "ArrowRight": if(!file) {if(show) move(i+1);else toggle(path);} break;
                case "ArrowLeft":
                  if(!file && show) toggle(path);
                  else move(rows.findLastIndex((row,n)=>n<i && row.depth===depth-1));
                  break;
                default:return;
              }
              e.preventDefault();
            }}>
            {file?<span className="file-spacer"/>:<Chevron size={13}/>}
            <Icon size={14}/><bdi>{name}</bdi>
            {file && <span className="rv-stat" data-status={file.status} title={kind}>
              {file.status==="binary" ? <span>{t.diffBinary}</span> : <Counts {...file}/>}
            </span>}
          </button>;
        })}
      </div>
    </DiffFileTree>
  </div>;
}

function Tokens({text,language,before,after}:{text:string;language:string;before:number;after:number}) {
  const tokens=useMemo(()=>codeLines(text,language)[0],[text,language]);
  return <>{tokens.map(({content,kind,offset})=>{
    const a=Math.max(0,before-offset),b=Math.min(content.length,text.length-after-offset);
    return <span key={offset} data-token={kind}>{!before && !after || a>=b ? content :
      <>{content.slice(0,a)}<mark>{content.slice(a,b)}</mark>{content.slice(b)}</>}</span>;
  })}</>;
}

// Highlight only a shared prefix/suffix replacement. Never split a surrogate pair.
function edges(text:string,other?:string) {
  if(!other || text===other) return {before:0,after:0};
  const max=Math.min(text.length,other.length);
  let before=0,after=0;
  while(before<max && text[before]===other[before]) before++;
  while(after<max-before && text[text.length-1-after]===other[other.length-1-after]) after++;
  if(before && /[\uD800-\uDBFF]/.test(text[before-1])) before--;
  if(after && /[\uDC00-\uDFFF]/.test(text[text.length-after])) after--;
  return {before,after};
}

function countFiles(files:ReviewFile[]) {
  return files.reduce((total,f)=>({added:total.added+f.added,removed:total.removed+f.removed}),{added:0,removed:0});
}

export function Review({book,initial,navigate}:{book:ReviewBook;initial:ReviewSource;navigate?:(value:ReviewSource)=>void}) {
  const t=useLabels();
  const host=useRef<HTMLDivElement>(null),body=useRef<HTMLDivElement>(null);
  const [width,size]=useState(0);
  const [local,choose]=useState(initial);
  const scope=navigate?initial:local;
  const [tree,setTree]=useState(false),[folded,fold]=useState(false),[notes,showNotes]=useState(false);
  const [retry,refresh]=useReducer(x=>x+1,0);
  const conflict=useRef<unknown>(null);
  const [stamp,update]=useReducer(x=>x+1,0);
  const [,redrawDraft]=useReducer(x=>x+1,0);
  const [checked,accept]=useState<{scope:ReviewSource;retry:number;error?:boolean}>();
  const [result,receive]=useState<{request:unknown;value?:ReviewPatch}>();
  const [checking,verify]=useState<Note>();
  const [error,warn]=useState<Note>();
  const saving=useRef<AbortController|null>(null);
  const [change,selectChange]=useState(-1);
  const [cursor,setCursor]=useState<number>();
  const reveal=useRef<number|undefined>(undefined);
  const view=book.views[scope];
  const ready=checked?.scope===scope && checked.retry===retry;
  const list=ready && !checked.error ? view.list:undefined;
  const files=list?.files??[];
  const totals=useMemo(()=>countFiles(files),[list]);
  const index=files.findIndex(f=>f.path===view.path);
  const file=files[index];
  const query=file?view.query?.(index):null;
  const patch=result && query && result.request===query ? result.value:undefined;
  const failed=query && result?.request===query && !patch;
  const narrow=width<690,showTree=narrow?tree:!folded,onlyTree=showTree && narrow;
  const lines=patch?.lines;
  const currentNotes=view.notes.filter(n=>n.revision===list?.revision && n.path===file?.path);
  const wide=width>=(showTree?980:710);
  const split=wide && book.layout==="split";
  const {rows,changes}=useMemo(()=>displayRows(lines??[],split,book.ignore,new Set(currentNotes.map(n=>n.row))),
    [lines,split,book.ignore,stamp]);
  const lineIds=useMemo(()=>rows.flatMap(r=>[r.unified,r.left,r.right].filter((i):i is number=>i!==undefined && lines?.[i].kind!=="hunk")),[rows,lines]);
  const active=cursor!==undefined && lineIds.includes(cursor)?cursor:lineIds[0];

  useLayoutEffect(()=>{
    const el=host.current!;
    const measure=()=>size(el.clientWidth);
    measure();
    return observeResize(el,measure);
  },[]);
  useEffect(()=>{
    verify(undefined);warn(undefined);selectChange(-1);setCursor(undefined);
    reveal.current=undefined;
    const controller=new AbortController();
    const {signal}=controller;
    book.api.list(scope,signal).then(data=>{
      if(!signal.aborted) {view.accept(book.api,data);accept({scope,retry});}
    },()=>{if(!signal.aborted) accept({scope,retry,error:true});});
    return ()=>{controller.abort();saving.current?.abort();};
  },[scope,retry,book,view]);
  useEffect(()=>{
    if(!query || !file) return;
    const controller=new AbortController();
    const {signal}=controller;
    receive(undefined);
    query(signal).then(value=>{if(!signal.aborted) receive({request:query,value});},err=>{
      if(signal.aborted) return;
      if(err instanceof ReviewFailure && err.status===409 && conflict.current!==query) {
        conflict.current=query;
        selectChange(-1);setCursor(undefined);reveal.current=undefined;
        refresh();
      } else receive({request:query});
    });
    return ()=>controller.abort();
  },[query,file]);

  function jump(id:number,focus=true) {
    const el=body.current?.querySelector<HTMLButtonElement>('[data-row="'+id+'"]');
    if(el) {
      setCursor(id);
      if(focus) el.focus({preventScroll:true});
      el.scrollIntoView({block:"nearest",inline:"nearest"});
    }
  }
  useLayoutEffect(()=>{
    if(!patch || onlyTree || notes) return;
    if(reveal.current!==undefined) {
      const row=reveal.current;
      reveal.current=undefined;
      jump(row);
    } else if(body.current) body.current.scrollTop=0;
  },[patch,onlyTree,notes]);
  function open(path:string,row?:number) {
    const same=view.path===path;
    if(!same) {selectChange(-1);setCursor(undefined);}
    view.path=path;
    for(const dir of view.closed) if(path.startsWith(dir)) view.closed.delete(dir);
    reveal.current=row;
    if(narrow) setTree(false);
    showNotes(false);
    update();
    if(same && !onlyTree && !notes && row!==undefined) {jump(row);reveal.current=undefined;}
  }
  function changeSource(next:ReviewSource) {
    if(scope===next) return;
    reveal.current=undefined;
    verify(undefined);warn(undefined);selectChange(-1);setCursor(undefined);
    setTree(false);showNotes(false);
    if(navigate) navigate(next);else choose(next);
  }
  function move(next:number) {
    if(!changes.length) return;
    const pos=(next+changes.length)%changes.length;
    const row=rows[changes[pos]];
    selectChange(pos);
    jump(row.unified??row.left??row.right!);
  }
  function remove(note:Note) {
    view.notes=view.notes.filter(n=>n!==note);
    if(checking===note) {saving.current?.abort();verify(undefined);}
    update();
    if(!notes) jump(note.row);
  }
  function add(row:number) {
    if(!patch) return;
    const existing=currentNotes.find(n=>n.row===row && n.draft);
    if(existing) {body.current?.querySelector<HTMLTextAreaElement>('[data-draft="'+row+'"] textarea')?.focus();return;}
    const line=patch.lines[row];
    view.notes.push({revision:patch.revision,path:patch.path,row,line:line.new||line.old,text:"",draft:true});
    update();
  }
  async function save(note:Note,text:string) {
    if(!text.trim() || checking) return;
    const controller=new AbortController();
    saving.current=controller;
    verify(note);warn(undefined);
    try {
      // A cached patch may have changed since the user began typing.
      const current=await book.api.list(scope,controller.signal);
      if(controller.signal.aborted) return;
      if(current.revision!==note.revision) {
        reveal.current=undefined;
        selectChange(-1);setCursor(undefined);
        view.accept(book.api,current);
        accept({scope,retry});
        showNotes(true);
      } else {
        note.text=text;note.draft=false;
        jump(note.row);
      }
      update();
    } catch {if(!controller.signal.aborted) warn(note);}
    finally {if(!controller.signal.aborted) verify(undefined);}
  }
  function cell(id:number|undefined,muted=false,side?:"old"|"new",opposite?:number) {
    if(id===undefined || !lines) return <div aria-hidden className="rv-fill"/>;
    const line=lines[id];
    const kind=muted?"context":line.kind;
    const added=kind==="add",removed=kind==="remove";
    const lineNumber=line.new||line.old;
    const label=(side ? (side==="old"?t.diffOld:t.diffNew)+" · ":"")+(added?t.diffAdded:removed?t.diffRemoved:t.diffContext)+" · "+t.diffLine+" "+lineNumber;
    const detail=edges(line.text,opposite===undefined || muted?undefined:lines[opposite].text);
    const duplicate=side==="old" && line.kind==="context";
    return <div className="rv-cell" data-kind={kind}>
      <button className="rv-ln" data-row={duplicate?undefined:id} aria-label={t.diffNote+" · "+label}
        onFocus={()=>setCursor(id)} tabIndex={!duplicate && active===id?0:-1} onClick={()=>add(id)}
        onKeyDown={e=>{
          if(e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
          let pos=lineIds.indexOf(id);
          switch(e.key) {
            case "ArrowUp":pos--;break;
            case "ArrowDown":pos++;break;
            case "Home":pos=0;break;
            case "End":pos=lineIds.length-1;break;
            default:return;
          }
          e.preventDefault();
          if(lineIds[pos]!==undefined) jump(lineIds[pos]);
        }}>
        {side!=="new" && <span>{line.old||""}</span>}
        {side!=="old" && <span>{line.new||""}</span>}
        <Plus size={14} aria-hidden/>
      </button>
      <span className="rv-sign" aria-hidden>{added?"+":removed?"−":""}</span>
      <code><Tokens text={line.text} {...detail} language={file.path.split(".").at(-1)??""}/></code>
    </div>;
  }

  function annotation(note:Note) {
    return <div key={view.notes.indexOf(note)} data-draft={note.draft?note.row:undefined}>
      <DiffCommentAnnotation kind={note.draft?"draft":"comment"} rangeLabel={String(note.line)}
        text={note.text} onTextChange={value=>{note.text=value;redrawDraft();}} pending={!!checking}
        onComment={value=>void save(note,value)} onDelete={()=>remove(note)} onCancel={()=>remove(note)}/>
      {error===note && <p role="alert" className="rv-notice">{t.diffRetry}</p>}
    </div>;
  }
  function changeFile(step:number) {
    const target=files[index+step];
    if(target) open(target.path);
  }
  const back=()=>{setTree(false);showNotes(false);host.current?.querySelector<HTMLButtonElement>(".rv-top button")?.focus();};
  const pageError=ready && checked.error;
  const stale=list && view.notes.some(n=>n.revision!==list.revision);
  return <section className="rv" ref={host} aria-label={t.diffOpen}
    onKeyDown={event=>{
      if(event.defaultPrevented || event.nativeEvent.isComposing || event.target instanceof HTMLTextAreaElement) return;
      if(event.key==="Escape" && (onlyTree || notes)) {event.preventDefault();event.stopPropagation();back();return;}
      if(!event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || notes || onlyTree) return;
      if(event.key==="ArrowDown" || event.key==="ArrowUp") {
        event.preventDefault();
        move(event.key==="ArrowDown"?change+1:change<0?-1:change-1);
      }
    }}>
    <div className="rv-top">
      <div role="group" aria-label={t.diffSource} className="rv-source">
        {(["task","turn"] as const).map(s=><button key={s} onClick={()=>changeSource(s)}
          aria-pressed={scope===s}>{s==="task"?t.diffTask:t.diffTurn}</button>)}
      </div>
      {list && <span className="rv-count"><span>{files.length} {t.files.toLocaleLowerCase()}</span><Counts {...totals}/></span>}
      <span className="rv-space"/>
      <Tool label={t.diffRefresh} disabled={!ready || !!checking} onClick={()=>{selectChange(-1);setCursor(undefined);refresh();}}><RefreshCw/></Tool>
      <span className="rv-comments">
        <Tool label={t.diffComments} active={notes} onClick={()=>{setTree(false);showNotes(!notes);}}><MessageSquare/></Tool>
        {view.notes.length>0 && <small>{view.notes.length}</small>}
      </span>
      <Tool label={t.diffFiles} active={showTree && !notes} onClick={()=>{
        showNotes(false);
        if(narrow) setTree(!onlyTree);else fold(!notes && !folded);
      }}><PanelRight/></Tool>
    </div>
    {!ready?<p className="file-blank" role="status">{t.loading}</p>:
      pageError?<div role="alert" className="file-blank">{t.diffError}<Button variant="secondary" onClick={refresh}>{t.retry}</Button></div>:
      !list || !file?<p role="status" className="file-blank">{t.noChanges}</p>:<>
      {stale && <div role="status" className="rv-notice">{t.diffStale}</div>}
      {checking && <span className="sr-only" role="status">{t.diffCheck}</span>}
      {notes ? <div className="rv-notes">
        <Button size="sm" variant="ghost" onClick={back}><ArrowLeft/>{t.diffBack}</Button>
        {!view.notes.length && <p>{t.diffNotesEmpty}</p>}
        {view.notes.map((note,i)=>{
          const old=note.revision!==list.revision;
          const label=<><bdi>{note.path}</bdi> · {old?t.diffOlder:t.diffLine+" "+note.line}</>;
          return <div key={i} className="rv-note">
            {old?<span>{label}</span>:<button onClick={()=>{book.ignore=false;open(note.path,note.row);}}>{label}</button>}
            <Tool label={t.diffDelete} onClick={()=>remove(note)}><Trash2/></Tool>
            <p dir="auto">{note.text || t.diffHint}</p>
          </div>;
        })}
      </div> : <div className="rv-main">
        {!onlyTree && <div className="rv-code" {...workspaceAreaProps("changes",20,t.changes)}>
          <div className="rv-actions">
            <div className="rv-move" role="group" aria-label={t.diffFiles}>
              <Tool label={t.diffPrevFile} disabled={index<=0} onClick={()=>changeFile(-1)}><ChevronLeft/></Tool>
              <span>{index+1} / {files.length}</span>
              <Tool label={t.diffNextFile} disabled={index+1>=files.length} onClick={()=>changeFile(1)}><ChevronRight/></Tool>
            </div>
            <div className="rv-move">
              <Tool label={t.diffPrev} disabled={!changes.length} onClick={()=>move(change<0?-1:change-1)}><ArrowUp/></Tool>
              <Tool label={t.diffNext} disabled={!changes.length} onClick={()=>move(change+1)}><ArrowDown/></Tool>
            </div>
            <span className="rv-space"/>
            <DiffToolbar wide={wide} diffLayout={book.layout} layout={value=>{book.layout=value;update();}}
              wordWrap={book.wrap} setWordWrapOverride={value=>{book.wrap=value;update();}}
              diffIgnoreWhitespace={book.ignore} ignore={value=>{book.ignore=value;selectChange(-1);update();}}/>
          </div>
          <div className="rv-path">
            <FileCode2 size={15}/><bdi title={file.path}>{file.path}</bdi><Counts {...file}/>
          </div>
          {failed?<div className="file-blank" role="alert">{t.diffError}<DiffFileStatus error retry={()=>{conflict.current=null;refresh();}}/></div>:
            !patch?<div role="status" className="file-blank">{t.loading}</div>:
            !patch.lines.length?<div role="status" className="file-blank">{file.status==="binary"?t.diffBinary:t.noChanges}</div>:
            <div className="rv-body" ref={body} data-wrap={book.wrap} data-split={split} tabIndex={0} role="region" aria-label={file.path}>
              {!changes.length && book.ignore && <span role="status" className="rv-notice">{t.diffOnly}</span>}
              <div className="rv-table">
                {split && <div className="rv-pair rv-legend"><span>{t.diffOld}</span><span>{t.diffNew}</span></div>}
                {rows.map(({unified,left,right,muted},i)=>{
                  const line=unified!==undefined?patch.lines[unified]:undefined;
                  if(line?.kind==="hunk") return <div key={i} className="rv-hunk">{line.text}</div>;
                  const annotations=currentNotes.filter(n=>[unified,left,right].includes(n.row));
                  return <Fragment key={i}>
                    <div className={split?"rv-pair":"rv-single"} data-current={changes[change]===i||undefined}>
                      {split ? unified!==undefined?
                        <>{cell(unified,muted,"old")}{cell(unified,muted,"new")}</>:
                        <>{cell(left,muted,"old",right)}{cell(right,muted,"new",left)}</>:
                        cell(unified,muted)}
                    </div>
                    {annotations.map(annotation)}
                  </Fragment>;
                })}
              </div>
            </div>}
        </div>}
        {showTree && <FileExplorerPane resizable={!narrow} storageKey="huo-client:changes-width:v1"
          defaultWidth={264} defaultWidthFraction={0.29} minWidth={186} resizeLabel={t.diffResize}>
          <FileTree view={view} open={open} back={narrow?back:undefined}/>
        </FileExplorerPane>}
      </div>}
    </>}
  </section>;
}
