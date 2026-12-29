import {createContext,useContext,useEffect,useRef,useState,useSyncExternalStore} from "react";
import {Check,ChevronDown,FileText,Folder,FolderGit2,GitBranch,GitCommitHorizontal,GitFork,
  Plus,RefreshCw,Trash2} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Tool} from "./Controls";
import {Button} from "./source/button";
import {ComposerSurface} from "./source/ComposerSurface";
import {Popover,PopoverPopup,PopoverTrigger} from "./source/popover";
import {ComboboxSearchInput} from "./source/combobox";
import {Dialog,DialogDescription,DialogFooter,DialogHeader,DialogPanel,DialogPopup,DialogTitle} from "./source/dialog";
import {BranchPickerRefItem,CheckoutLabel,CommitFiles,filterBranches,ProjectScript,sanitizeNewRefName,
  SetupStage,stripClass} from "./source/GitControls";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {branchConflict,validBranch,type Checkout,type GitAction,type GitProject,type GitState,type GitTarget} from "./gitWorkspace";
import type {GitBook,GitRoom} from "./gitBook";

export const GitContext=createContext<{book:GitBook;go:(project:GitProject)=>void}|undefined>(undefined);
export const useGit=()=>useContext(GitContext);

export function useGitThread(id:string){
  const git=useGit();
  // Only the four seeded chats have an associated rehearsal. A matching title
  // or folder label cannot opt any other conversation in.
  const key=id==="beacon"?"beacon":["pilot-a","pilot-b","pilot-empty"].includes(id)?"atlas":undefined;
  return key && git?.book.room(key);
}

function useRoom(room:GitRoom){
  const view=useSyncExternalStore(room.subscribe,room.get);
  useEffect(room.open,[room]);
  return view;
}

type Prompt={kind:"switch";branch:string}|{kind:"copy"|"create";branch?:string}|{kind:"commit"|"remove"|"script"|"setup"};
type Current={room:GitRoom;state:GitState;target:GitTarget;checkout:Checkout;busy:boolean};
type Open=(prompt:Prompt)=>void;
function BranchPicker({current,show}:{current:Current;show:Open}){
  const {checkout,state,target,busy}=current,t=useLabels();
  const [open,setOpen]=useState(false),[query,search]=useState("");
  const input=useRef<HTMLInputElement>(null);
  const items=filterBranches(checkout.branches,query);
  const name=sanitizeNewRefName(query);
  const locked=target==="copy",dirty=!!checkout.files.length;
  const choose=(choice:Prompt)=>{setOpen(false);show(choice);};
  return <Popover open={open} onOpenChange={value=>{setOpen(value);if(!value) search("");}}>
    <PopoverTrigger render={<Button size="xs" variant="ghost"/>} className="git-trigger"
      aria-label={t.branch+" · "+checkout.branch} title={checkout.branch} disabled={busy}>
      <GitBranch/><bdi className="truncate">{checkout.branch}</bdi><ChevronDown/>
    </PopoverTrigger>
    <PopoverPopup align="start" padding="none" className="git-picker" initialFocus={input} aria-label={t.branch}
      onKeyDown={event=>{
        if(!["ArrowUp","ArrowDown"].includes(event.key)) return;
        event.preventDefault();
        const controls=Array.from(event.currentTarget.querySelectorAll<HTMLElement>("input,button:not(:disabled)"));
        const index=controls.indexOf(event.target as HTMLElement);
        controls[(index+(event.key==="ArrowUp"?-1:1)+controls.length)%controls.length]?.focus();
      }}>
      <ComboboxSearchInput ref={input} value={query} placeholder={t.gitSearch} onChange={event=>search(event.target.value)}/>
      <div className="git-refs">
        {items.map((branch,index)=><BranchPickerRefItem key={branch} index={index} projectCwd={target}
          branch={{name:branch,current:checkout.branch===branch,isDefault:branch==="main",
            worktreePath:state.copy?.branch===branch?"copy":state.local?.branch===branch?"local":undefined}}
          disabled={locked || dirty || branch===checkout.branch || branch===state.copy?.branch}
          onClick={()=>choose({kind:"switch",branch})}/>)}
        {!items.length && <p>{t.gitEmpty}</p>}
      </div>
      {(locked || dirty) && <p className="git-tip">{locked?t.gitLocked:t.gitDirty}</p>}
      {!locked && <div className="git-picker-actions">
        {!dirty && <Button variant="ghost" size="sm" onClick={()=>choose({kind:"create",branch:name})}><Plus/>{t.gitNew}</Button>}
        {dirty && <Button variant="ghost" size="sm" onClick={()=>choose({kind:"commit"})}><GitCommitHorizontal/>{t.gitCommit}</Button>}
        {!state.copy && <Button variant="ghost" size="sm" onClick={()=>choose({kind:"copy",branch:name})}><FolderGit2/>{t.gitNewCopy}</Button>}
      </div>}
    </PopoverPopup>
  </Popover>;
}

function ActionDialog({current,prompt,close}:{current:Current;prompt:Prompt;close:()=>void}){
  const {room,state,target,checkout,busy}=current,t=useLabels();
  const key=target+":"+checkout.branch;
  const [message,setMessage]=useState(()=>room.draft(key));
  const [branch,setBranch]=useState("branch" in prompt?prompt.branch??"":"");
  const [base,setBase]=useState(checkout.branch);
  // A restored message is never permission to include a new set of files.
  const [excluded,setExcluded]=useState(()=>new Set<string>(message?checkout.files.map(file=>file.path):[]));
  const kind=prompt.kind,creating=kind==="create" || kind==="copy";
  const issue=creating && (!validBranch(branch)?t.gitInvalid:branchConflict(branch,checkout.branches)?t.gitExists:"");
  const paths=checkout.files.filter(file=>!excluded.has(file.path)).map(file=>file.path);
  const title={create:t.gitNew,switch:t.gitSwitch,copy:t.gitNewCopy,commit:t.gitCommit,setup:t.gitSetup,
    remove:t.gitRemove,script:state.project==="atlas"?t.gitMaps:t.gitFlights}[kind];
  const description=kind==="copy"?t.gitFrom:kind==="remove"?t.gitKeep:kind==="setup" || kind==="script"?t.gitNotice:
    kind==="switch"?checkout.branch+" → "+branch:kind==="commit"?t.gitPilot:checkout.branch;
  const disabled=busy || !!issue || (kind==="commit" && (!paths.length || !message.trim()));
  const submit=()=>{
    if(disabled) return;
    let input:GitAction;
    switch(kind){
      case "commit":input={action:kind,message:message.trim(),paths};break;
      case "copy":input={action:kind,base,branch};break;
      case "switch":case "create":input={action:kind,branch};break;
      default:input={action:kind};
    }
    void room.apply(state.revision,target,input);
    close();
  };
  return <Dialog open onOpenChange={open=>{if(!open)close();}}>
    <DialogPopup className="git-dialog">
      <DialogHeader><DialogTitle>{title}</DialogTitle><DialogDescription>{description}</DialogDescription></DialogHeader>
      {creating || kind==="commit" ? <DialogPanel>
        {kind==="copy" && <label>{t.gitBase}
          <select value={base} onChange={event=>setBase(event.target.value)}>
            {checkout.branches.map(name=><option key={name}>{name}</option>)}
          </select></label>}
        {creating && <><label>{t.gitNew}
          <input value={branch} dir="ltr" spellCheck={false} aria-invalid={!!branch && !!issue}
            maxLength={80} onChange={event=>setBranch(event.target.value)}/></label>
          {branch && issue && <p role="alert">{issue}</p>}</>}
        {kind==="commit" && <>
          <CommitFiles name={state.project==="atlas"?"Atlas":"Beacon"} checkout={checkout}
            excludedFiles={excluded} setExcludedFiles={setExcluded}/>
          <label>{t.gitMessage}<input value={message} maxLength={200} dir="auto"
            onChange={event=>{room.edit(key,event.target.value);setMessage(event.target.value);}}/></label>
        </>}
      </DialogPanel> : <DialogPanel><div className="git-confirm"><GitBranch size={15}/><bdi>{checkout.branch}</bdi></div></DialogPanel>}
      <DialogFooter>
        <Button size="sm" variant="outline" onClick={close}>{t.cancelMedia}</Button>
        <Button size="sm" variant={kind==="remove"?"destructive":"default"} disabled={disabled}
          onClick={submit}>{kind==="create"?t.gitCreate:kind==="setup" || kind==="script"?t.gitSimulate:title}</Button>
      </DialogFooter>
    </DialogPopup>
  </Dialog>;
}

function Controls({current,strip=false}:{current:Current;strip?:boolean}){
  const {room,checkout,state,target,busy}=current;
  const t=useLabels(),git=useGit()!;
  const [prompt,show]=useState<Prompt>();
  const copy=target==="copy",script=state.project==="atlas"?t.gitMaps:t.gitFlights;
  const choose=(next:GitTarget)=><Button size="xs" variant="ghost" aria-pressed={target===next}
    onClick={()=>room.choose(next)} disabled={busy}><CheckoutLabel target={next}/></Button>;
  const picker=<BranchPicker current={current} show={show}/>;
  const dialog=prompt && <ActionDialog current={current} prompt={prompt} close={()=>show(undefined)}/>;
  if(strip) return <>
    <Button size="xs" variant="ghost" className="git-location" aria-label={copy?t.gitWorktree:t.gitLocal} onClick={()=>git.go(room.project)}>
      <CheckoutLabel target={target}/></Button>
    {picker}
    <span className="flex-1"/>
    {!!checkout.files.length && <Button variant="ghost" size="xs" disabled={busy}
      aria-label={t.gitCommit} title={t.gitCommit} onClick={()=>show({kind:"commit"})}>
      <GitCommitHorizontal/>{checkout.files.length}</Button>}
    <Tool label={t.gitSpace} onClick={()=>git.go(room.project)}><GitFork/></Tool>
    {dialog}
  </>;
  const status=state.setup==="failed"?"failed":state.setup==="ready"?"done":busy && room.get().busy==="setup"?"running":"pending";
  return <>
    <div className="git-toolbar">
      <div className="git-choice">{choose("local")}{state.copy && choose("copy")}</div>
      {picker}
      {!state.copy && <Button variant="outline" size="sm" disabled={busy}
        onClick={()=>show({kind:"copy"})}><Plus/>{t.gitNewCopy}</Button>}
      {copy && <Tool label={t.gitRemove} disabled={busy || !!checkout.files.length}
        onClick={()=>show({kind:"remove"})}><Trash2/></Tool>}
    </div>
    <div className="git-columns">
      <section>
        <div className="git-heading"><h2>{t.changes} <small>{checkout.files.length}</small></h2>
          {!!checkout.files.length && <Button size="sm" disabled={busy}
            onClick={()=>show({kind:"commit"})}><GitCommitHorizontal/>{t.gitCommit}</Button>}</div>
        {checkout.files.map(file=><div key={file.path} className="git-line">
          <FileText size={15}/><bdi>{file.path}</bdi><span>{file.status==="modified"?t.gitModified:
            file.status==="added"?t.gitAdded:t.gitDeleted}</span></div>)}
        {!checkout.files.length && <div className="git-line"><Check size={15}/>{t.gitClean}</div>}
        <div className="git-heading"><h2>{t.gitHead}</h2></div>
        <div className="git-line"><GitCommitHorizontal size={16}/><bdi>{checkout.subject}</bdi>
          <code>{checkout.head.slice(0,7)}</code></div>
      </section>
      <aside>
        {copy && <section aria-live="polite">
          <h2><FolderGit2 size={15}/>{t.gitWorktree}</h2>
          <SetupStage status={status} label={status==="done"?t.gitReady:status==="failed"?t.gitFailed:status==="running"?t.loading:t.gitPending}/>
          {status!=="done" && <Button size="sm" variant="outline" disabled={busy}
            onClick={()=>show({kind:"setup"})}>{status==="failed"?t.retry:t.gitSetup}</Button>}
        </section>}
        <section>
          <h2>{t.gitScripts}</h2>
          <Button size="sm" variant="ghost" disabled={busy || copy && status!=="done"} onClick={()=>show({kind:"script"})}>
            <ProjectScript primaryScriptLabel={script}/></Button>
          <div className="git-count" role="status">{t.gitCount}<span>{state.checks}</span></div>
        </section>
      </aside>
    </div>
    {dialog}
  </>;
}

function Content({room,strip=false}:{room:GitRoom;strip?:boolean}){
  const {state,target,error,busy}=useRoom(room),t=useLabels();
  if(error) return <div className="git-error" role="alert">
    <span>{t[error]}</span><Tool label={t.gitRefresh} onClick={room.refresh} disabled={!!busy}><RefreshCw/></Tool>
  </div>;
  if(!state) return <span role="status">{t.loading}</span>;
  const checkout=state[target];
  if(!checkout) return <div className="git-line"><Folder size={16}/>{t.gitNoRepo}</div>;
  return <Controls key={state.revision+target} current={{room,state,target,checkout,busy:!!busy}} strip={strip}/>;
}

export function GitStrip({room}:{room:GitRoom}){
  return <ComposerSurface.ContextStrip className={stripClass+" git-strip"}>
    <Content room={room} strip/>
  </ComposerSurface.ContextStrip>;
}

export function GitPage({project}:{project:GitProject}){
  const {book,go}=useGit()!,t=useLabels();
  const room=book.room(project);
  const {busy,error}=useSyncExternalStore(room.subscribe,room.get);
  return <div className="git-page" {...workspaceAreaProps("git",10,t.gitSpace)} data-project={project}>
    <div className="git-body">
      <div className="git-projects">
        {(["atlas","beacon","folder"] as const).map(key=><Button variant="ghost" size="sm" key={key}
          aria-current={key===project?"page":undefined} onClick={()=>go(key)}
          aria-label={key==="folder"?t.gitFolder:undefined} data-folder={key==="folder" || undefined}>
          {key==="folder"?<Folder/>:<FolderGit2/>}{key==="folder"?<span>{t.gitFolder}</span>:key==="atlas"?"Atlas":"Beacon"}</Button>)}
        {!error && <Tool label={t.gitRefresh} onClick={room.refresh} disabled={!!busy}><RefreshCw/></Tool>}
      </div>
      <div aria-busy={!!busy}><Content key={project} room={room}/></div>
    </div>
  </div>;
}
