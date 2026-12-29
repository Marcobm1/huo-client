import {createContext,useContext,useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from "react";
import {ArrowLeft,Check,ChevronRight,CircleDot,Eye,EyeOff,GitMerge,GitPullRequest,Link2,MessageSquare,
  RefreshCw,Search,TriangleAlert,X} from "lucide-react";
import {useLabels} from "./controlsContext";
import type {Row} from "./adapter";
import type {Place} from "./routes";
import type {Detail,PullKind,Summary,Verdict} from "./pullWorkspace";
import type {PullBook,Pane} from "./pullBook";
import {Tool} from "./Controls";
import {Button} from "./source/button";
import {observeResize} from "./source/observeResize";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {Dialog,DialogDescription,DialogFooter,DialogHeader,DialogPanel,DialogPopup,DialogTitle} from "./source/dialog";
import {Toggle,ToggleGroup} from "./source/toggle-group";
import {ActivityCard,CheckRows,CommentCount,CommentSubmit,EntryRow,IssueStateGlyph,PullRequestCheckStatusIcon,
  PullRequestDetailHeaderBody,PullRequestDetailTabBar,PullRequestDetailTitleRow,PullRequestDiffStat,PullRequestStateGlyph,
  useVerdicts} from "./source/PullControls";

type Workspace={book:PullBook;go:(place:Place)=>void;threads:readonly Row[]};
export const PullContext=createContext<Workspace|undefined>(undefined);
export const usePulls=()=>useContext(PullContext);

function destination(kind:PullKind,number?:number):Place{
  return {view:kind==="pr"?"pulls":"issues",id:number?.toString()};
}
function useList(kind:PullKind){
  const list=usePulls()!.book.lists[kind];
  const snapshot=useSyncExternalStore(list.subscribe,list.get);
  useEffect(list.open,[list]);
  return snapshot;
}

export function OpenPull({number}:{number:number}){
  const space=usePulls(),t=useLabels();
  if(!space || number<42 || number>48) return null;
  return <Button variant="outline" size="sm" onClick={()=>space.go(destination("pr",number))}>
    <GitPullRequest/>{t.prView}</Button>;
}

type LinkProps={thread:string;visible:readonly number[]};
export function LinkedItems({thread,visible}:LinkProps){
  const space=usePulls();
  return space && (thread==="pilot-a" || thread==="pilot-b")?<Links thread={thread} visible={visible}/>:null;
}
function Links({thread,visible}:LinkProps){
  const {book,go}=usePulls()!,pr=useList("pr"),issue=useList("issue"),t=useLabels();
  const linked=[...pr.data??[],...issue.data??[]].filter(item=>
    item.thread===thread && item.state==="open" && !visible.includes(item.number));
  if(pr.error || issue.error) return <Button size="xs" variant="ghost" onClick={()=>{
    void book.lists.pr.load();void book.lists.issue.load();
  }}>{t.prError} {t.retry}</Button>;
  return linked.length?<div className="pr-linked" data-thread-details-issue-list="" role="group" aria-label={t.prArea}>
    {linked.map(row=><Button variant="ghost" size="sm" key={row.number} data-linked={row.number}
      title={row.title} onClick={()=>go(destination(row.kind,row.number))}>
      {row.kind==="pr"?<GitPullRequest/>:<CircleDot/>}
      <bdi className="truncate">#{row.number} · {row.title}</bdi>
      {row.watching && <Eye aria-label={t.prWatching}/>}
    </Button>)}
  </div>:null;
}

function Checks({entry}:{entry:Summary}){
  const t=useLabels();
  if(entry.conflict) return <span className="pr-conflict"><TriangleAlert/>{t.prConflict}</span>;
  if(!entry.checks) return null;
  const full=entry.checks==="failed"?t.checksFailed:entry.checks==="pending"?t.checksPending:t.checksPassed;
  return <span className="pr-status" title={full}><PullRequestCheckStatusIcon status={entry.checks}/>
    <span>{full}</span><span>{entry.checks==="failed"?t.prFail:entry.checks==="pending"?t.prPending:t.prPass}</span></span>;
}

function FilterBar({kind,change}:{kind:PullKind;change:()=>void}){
  const {book,go}=usePulls()!,t=useLabels(),filter=book.filters[kind];
  const input=useRef<HTMLInputElement>(null);
  return <div className="pr-filters">
    <div className="pr-switch">
      <Button size="sm" aria-pressed={kind==="pr"} variant="ghost" onClick={()=>go({view:"pulls"})}>
        <GitPullRequest/>{t.pulls}</Button>
      <Button size="sm" aria-pressed={kind==="issue"} variant="ghost" onClick={()=>go({view:"issues"})}>
        <CircleDot/>{t.issues}</Button>
    </div>
    <div className="pr-search"><Search aria-hidden/>
      <input ref={input} type="search" maxLength={150} value={filter.search} placeholder={t.prSearch} aria-label={t.prSearch}
        onChange={event=>{filter.search=event.target.value;change();}}/>
      {filter.search && <Tool label={t.clearSearch} onClick={()=>{filter.search="";change();input.current?.focus();}}><X/></Tool>}
    </div>
    <ToggleGroup aria-label={t.prArea} size="segmented" variant="segmented" value={[filter.state]}
      onValueChange={([next])=>{
        if(next==="all" || next==="open" || next==="closed"){filter.state=next;change();}
      }}>
      <Toggle value="all">{t.prAll}</Toggle><Toggle value="open">{t.prOpen}</Toggle><Toggle value="closed">{t.prClosed}</Toggle>
    </ToggleGroup>
  </div>;
}

export function PullPage({kind,id}:{kind:PullKind;id?:string}){
  const t=useLabels(),{book,go}=usePulls()!,list=useList(kind),filter=book.filters[kind];
  const root=useRef<HTMLDivElement>(null);
  const [narrow,setNarrow]=useState(true);
  const [,redraw]=useState(0);
  const last=useRef(id);
  const query=filter.search.trim().toLowerCase();
  const rows=list.data?.filter(item=>(filter.state==="all" || (filter.state==="open")===(item.state==="open")) &&
    [item.title,item.author,"#"+item.number,...item.labels].some(text=>text.toLowerCase().includes(query)));
  const selected=id?list.data?.find(row=>String(row.number)===id):!narrow?rows?.[0]:undefined;
  useLayoutEffect(()=>{
    const node=root.current!;
    const measure=()=>setNarrow(node.clientWidth<49*parseFloat(getComputedStyle(document.documentElement).fontSize));
    measure();
    return observeResize(node,measure);
  },[]);
  useLayoutEffect(()=>{
    if(narrow && id && last.current!==id) root.current?.querySelector<HTMLButtonElement>(".pr-back")?.focus();
    if(!id && last.current) root.current?.querySelector<HTMLButtonElement>('[data-item="'+last.current+'"] button')?.focus();
    last.current=id;
  },[id,narrow]);
  function filterChanged(){
    redraw(n=>n+1);
    if(id) go(destination(kind));
  }
  return <div ref={root} className="pr-page" data-kind={kind} data-narrow={narrow}>
    <div hidden={narrow && !!id} className="pr-browser @container/pr-list" {...workspaceAreaProps("pull-list",10,t.prArea)}>
      <FilterBar kind={kind} change={filterChanged}/>
      <div className="pr-repo"><span>sample/atlas</span><span>{rows?.length}</span>
        <Tool label={t.prRefresh} disabled={!!list.pending} onClick={()=>{
          void book.lists[kind].load();
          if(selected) void book.item(selected.number).load();
        }}><RefreshCw/></Tool>
      </div>
      <div className="pr-rows">
        {list.error?<p role="alert">{t.prError}</p>:!rows?<p role="status">{t.loading}</p>:
          !rows.length?<p role="status">{t.prNoHits}</p>:rows.map(entry=>
          <div data-item={entry.number} key={entry.number}>
            <EntryRow entry={entry} selected={entry.number===selected?.number} onSelect={row=>go(destination(kind,row.number))}
              signals={<>{entry.watching && <Eye aria-label={t.prWatching}/>}{entry.thread && <Link2 aria-label={t.prLinked}/>}</>}
              status={<CommentCount entry={entry}/>}
              meta={<><span className="truncate">{entry.author}</span>
                {entry.labels.slice(0,1).map(label=><span className="pr-label" key={label}>{label}</span>)}
                <span className="ms-auto shrink-0">{entry.state==="merged"?t.merged:entry.state==="closed"?t.prDone:<Checks entry={entry}/>}</span></>}/>
          </div>)}
      </div>
    </div>
    {(!narrow || id) && <div className="pr-reader" {...workspaceAreaProps("pull-detail",20,t.prTabs)}>
      {narrow && <Button className="pr-back" variant="ghost" size="sm" onClick={()=>go(destination(kind))}>
        <ArrowLeft/>{t.prList}</Button>}
      {selected?<Reader key={selected.number} entry={selected}/>:
        <div className="pr-blank" role="status">{list.error?t.prError:!list.data?t.loading:id?t.prMissing:t.prEmpty}
          {list.error && <Button size="sm" variant="outline" onClick={()=>void book.lists[kind].load()}>{t.retry}</Button>}
        </div>}
    </div>}
  </div>;
}

const chatIds=["pilot-a","pilot-b"] as const;
function useChatTitle(){
  const {threads}=usePulls()!;
  return (id:string)=>threads.find(row=>row.id===id)?.title || id;
}
function SummaryLine({one}:{one:Detail}){
  const t=useLabels(),pr=one.kind==="pr";
  const title=<PullRequestDetailTitleRow>
    {pr?<PullRequestStateGlyph state={one.state} isDraft={false}/>:<IssueStateGlyph state={one.state}/>}
    <h2><bdi>{one.title}</bdi> <span>#{one.number}</span></h2>
  </PullRequestDetailTitleRow>;
  const state=one.state==="open"?t.pullOpen:one.state==="merged"?t.merged:t.prDone;
  const author=<span className="pr-author">{one.author}</span>;
  const info=<span className="pr-state">{state}</span>;
  const labels=<div className="pr-labels">{one.labels.map(label=><span key={label} className="pr-label">{label}</span>)}</div>;
  if(!pr) return <div className="pr-issue">{title}<div>{author} · {info}{labels}</div></div>;
  return <PullRequestDetailHeaderBody title={title} author={author} updated={info} checkout={labels}
    base={<bdi className="truncate" title={one.base}>{one.base}</bdi>}
    head={<bdi className="truncate" title={one.branch}>{one.branch}</bdi>}
    files={<code title={one.sha}>{one.sha.slice(0,7)}</code>}
    diffStat={<PullRequestDiffStat additions={one.added} deletions={one.removed}/>}/>;
}

function Confirmation({one,merge,close}:{one:Detail;merge:boolean;close:()=>void}){
  const t=useLabels(),{book}=usePulls()!,name=useChatTitle();
  const [thread,select]=useState(one.thread);
  const save=()=>{
    if(merge && !one.canMerge || !merge && one.thread===thread) return;
    void book.act(one,merge?{action:"merge"}:{action:"link",thread});
    close();
  };
  return <Dialog open onOpenChange={open=>{if(!open)close();}}>
    <DialogPopup className="pr-dialog">
      <DialogHeader><DialogTitle>{merge?t.prConfirm:t.prLink}</DialogTitle>
        <DialogDescription>sample/atlas #{one.number} · {one.title}</DialogDescription></DialogHeader>
      <DialogPanel>{merge?<>
        <div className="pr-merge"><GitMerge size={16}/><bdi>{one.base}</bdi><ArrowLeft size={14}/><bdi>{one.branch}</bdi></div>
        <code>{one.sha}</code><p>{t.prOnly}</p>
      </>:<>
        {[...chatIds,null].map(id=><Button key={id??"none"} size="sm" variant="ghost" aria-pressed={thread===id}
          onClick={()=>select(id)}><MessageSquare/><bdi className="truncate">{id?name(id):t.prNone}</bdi>{id===thread && <Check/>}</Button>)}
        {one.watching && thread!==one.thread && <p role="status">{t.prStops}</p>}
      </>}</DialogPanel>
      <DialogFooter><Button variant="outline" size="sm" onClick={close}>{t.cancelMedia}</Button>
        <Button size="sm" disabled={merge?!one.canMerge:thread===one.thread} onClick={save}>
          {merge?t.prConfirm:thread?t.prLinkSave:t.prUnlink}</Button>
      </DialogFooter>
    </DialogPopup>
  </Dialog>;
}

function Activity({one,pane,busy}:{one:Detail;pane:Pane;busy:boolean}){
  const t=useLabels(),{book}=usePulls()!,verdicts=useVerdicts();
  const draft=book.draft(one),review=pane==="reviews",field=review?"review":"comment";
  const [,draw]=useState(0);
  const edit=(text:string)=>{draft[field]=text;draw(n=>n+1);};
  const text=draft[field].trim();
  const outdated=review && draft.head!==one.sha;
  const disabled=busy || outdated || !text && (!review || draft.event!=="approve");
  const submit=()=>{
    if(!disabled) void book.act(one,review?{action:"review",event:draft.event,text}:{action:"comment",text});
  };
  const labels={changes:t.prRequested,approve:t.prApproved,comment:t.prCommented};
  return <div className="pr-activity">
    {review?one.reviews.length?one.reviews.map((row,index)=><ActivityCard key={index}
      author={<><bdi>{row.author}</bdi><span data-event={row.event}>{labels[row.event]}</span>
        {row.sha!==one.sha && <span>{t.prPrevious}</span>}</>}>
      {row.text && <p dir="auto">{row.text}</p>}</ActivityCard>):<p>{t.prNoReviews}</p>:
      one.comments.length?one.comments.map((row,index)=>
        <ActivityCard key={index} author={<bdi>{row.author}</bdi>}><p dir="auto">{row.text}</p></ActivityCard>):<p>{t.prNoComments}</p>}
    {(review?one.canReview:one.canComment) && <div className="pr-editor">
      <textarea rows={3} maxLength={2000} dir="auto" disabled={busy} value={draft[field]}
        aria-label={review?t.prReviewText:t.prWrite} placeholder={review?t.prReviewText:t.prWrite}
        onKeyDown={event=>{
          if(event.key==="Enter" && (event.ctrlKey || event.metaKey) && !event.nativeEvent.isComposing){
            event.preventDefault();submit();
          }
        }} onChange={event=>edit(event.target.value)}/>
      {outdated && <div role="status">{t.prPrevious} · {draft.head.slice(0,7)}</div>}
      <div className="pr-submit">
        {review?<><select aria-label={t.prVerdict} disabled={busy} value={outdated?"":draft.event}
          onChange={event=>{draft.head=one.sha;draft.event=event.target.value as Verdict;draw(n=>n+1);}}>
          {outdated && <option value="" disabled>{t.prVerdict}</option>}
          {verdicts.map(v=><option key={v.value} value={v.value}>{v.label}</option>)}
        </select>
        <Button size="xs" disabled={disabled} onClick={submit}>{t.prSend}</Button></>:
          <CommentSubmit submitDisabled={disabled} submit={submit}/>}
      </div>
    </div>}
  </div>;
}

function Reader({entry}:{entry:Summary}){
  const {book,go}=usePulls()!,t=useLabels(),name=useChatTitle();
  const item=book.item(entry.number);
  const {data:one,pending,error}=useSyncExternalStore(item.subscribe,item.get);
  const [pane,choose]=useState<Pane>(book.panes.get(entry.number)??"overview");
  const [prompt,show]=useState<{merge:boolean;item:Detail}>();
  const resource=book.lists[entry.kind];
  const list=useSyncExternalStore(resource.subscribe,resource.get);
  useEffect(item.open,[item]);
  const refresh=()=>{
    show(undefined);
    void item.load();
    void book.lists[entry.kind].load();
  };
  if(error) return <div className="pr-blank" role="alert">{t[error]}
    <Button size="sm" variant="outline" onClick={refresh}><RefreshCw/>{t.prRefresh}</Button></div>;
  if(!one) return <div className="pr-blank" role="status">{t.loading}</div>;
  const pr=one.kind==="pr",open=one.state==="open",busy=!!pending;
  const blocked=pr && !one.watching && one.thread && list.data?.find(other=>other.thread===one.thread && other.number!==one.number && other.watching);
  const tabs:{value:Pane;label:string}[]=[{value:"overview",label:t.prOverview},
    {value:"comments",label:t.prComments+" "+one.commentCount}];
  if(pr) tabs.push({value:"checks",label:t.prChecks+" "+one.jobs.length},{value:"reviews",label:t.prReviews+" "+one.reviews.length});
  const changePane=(next:Pane)=>{book.panes.set(one.number,next);choose(next);};
  const reason={"":"",checks:t.prFailed,running:t.prWait,permission:t.prPermission,conflicts:t.prConflicts,
    changes:t.prRequested,review:t.prRequired,draft:t.prDraft,ended:""}[one.reason];
  const watchIssue=!one.thread?t.prNeedChat:blocked?t.prOtherWatch:"";
  return <div className="pr-content" data-detail={one.number} aria-busy={busy}>
    <div className="pr-top">
      <span>sample/atlas</span>
      <Tool label={t.prRefresh} onClick={refresh} disabled={busy}><RefreshCw/></Tool>
      {pr && open && <Button variant="ghost" size="xs" disabled={busy || !!watchIssue} title={watchIssue || undefined}
        onClick={()=>void book.act(one,{action:"watch",watching:!one.watching})}>
        {one.watching?<EyeOff/>:<Eye/>}{one.watching?t.prUnwatch:t.prWatch}</Button>}
      {pr && open && <Button size="sm" disabled={busy || !one.canMerge} title={reason || undefined}
        onClick={()=>show({merge:true,item:one})}><GitMerge/>{t.prMerge}</Button>}
    </div>
    <SummaryLine one={one}/>
    <div className="pr-thread">
      {one.thread && <Button size="xs" variant="ghost" aria-label={t.prOpenChat} title={name(one.thread)}
        onClick={()=>go({view:"chat",id:one.thread!})}><MessageSquare/><bdi className="truncate">{name(one.thread)}</bdi><ChevronRight/></Button>}
      <Button size="xs" variant="ghost" disabled={busy} onClick={()=>show({merge:false,item:one})}><Link2/>{t.prLink}</Button>
    </div>
    {pr && open && watchIssue && <p className="pr-hint">{watchIssue} {blocked && <button
      onClick={()=>go(destination("pr",blocked.number))}>#{blocked.number}</button>}</p>}
    <PullRequestDetailTabBar tabs={tabs} value={pane} onValueChange={changePane}/>
    <div className="pr-body" key={pane}>
      {pane==="overview"?<>
        <p dir="auto">{one.body}</p>
        {pr && <div className="pr-summary"><button onClick={()=>changePane("checks")}><Checks entry={one}/><ChevronRight/></button>
          {reason && <p><TriangleAlert size={14}/>{reason}</p>}</div>}
      </>:pane==="checks"?<CheckRows jobs={one.jobs}/>:<Activity one={one} pane={pane} busy={busy}/>}
    </div>
    {prompt && prompt.item===one && <Confirmation one={one} merge={prompt.merge} close={()=>show(undefined)}/>}
  </div>;
}
