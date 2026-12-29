import {useLayoutEffect,useMemo,useRef,useState} from "react";
import {ArrowDownAZ,ArrowLeft,ChevronRight,Clock3,FileText,FolderGit2,GitBranch,GitPullRequest,
  ListFilter,ListTree,MessageSquare,MessagesSquare,Search,Settings2,X} from "lucide-react";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {Button} from "./source/button";
import {ProjectPinButton} from "./source/ProjectPinButton";
import {ProjectMark} from "./Frame";
import {age} from "./HistoryRow";
import {useLabels} from "./controlsContext";
import {useGit} from "./Git";
import {usePulls} from "./Pulls";
import {existingChoice} from "./modelSelection";
import {ProjectSettings} from "./ProjectSettings";
import {ProjectMap} from "./ProjectMap";
import {projectFor,nextStep,type ProjectPlan} from "./projectPlan";
import type {ProjectDefaults,ProjectRepo,ProjectWorkspace} from "./projectWorkspace";
import type {Place} from "./routes";
import type {Row} from "./adapter";
import maps from "./projectMaps.json";

// Local plans, pins and settings belong to a single workspace. Never derive a repository
// identifier from user text, or pass key metadata into the conversation model.
export class ProjectBook {
  plans:Record<ProjectRepo,ProjectPlan>=structuredClone(maps);
  pins=new Set<string>();
  defaults=new Map<ProjectRepo,ProjectDefaults>();
  source?:ProjectWorkspace;
  constructor(source?:ProjectWorkspace){this.source=source;}
  remember=(repo:ProjectRepo,defaults:ProjectDefaults)=>{this.defaults.set(repo,defaults);};
  initialChoice(row:Row) {
    if(row.id!=="pilot-empty" || row.project!=="Atlas" || row.count) return;
    const saved=this.defaults.get("atlas");
    return saved?.agent ? existingChoice(saved.agent,saved.model,saved.effort):undefined;
  }
}
function groupByProject(rows:Row[],book:ProjectBook) {
  const groups=new Map<string,Row[]>();
  for(const row of rows) {
    const group=groups.get(row.project)??[];
    group.push(row);
    groups.set(row.project,group);
  }
  // The signed rehearsal includes a repository without a conversation.
  if(book.source && !groups.has("Beacon")) groups.set("Beacon",[]);
  return Array.from(groups,([name,threads])=>{
    const repo=projectFor(name,threads,!!book.source);
    const latest=threads.reduce<Row|undefined>((best,row)=>!best || row.updated>best.updated ? row:best,undefined);
    return {name,threads,repo,latest,messages:threads.reduce((n,row)=>n+row.count,0)};
  });
}
type Props={openDraft:(text:string)=>boolean;rows:Row[];project?:string;tab?:string;book:ProjectBook;go:(place:Place)=>void;
  onProject:(name?:string)=>void;onSelect:(id:string)=>void};
export function Projects({openDraft,rows,project,onProject,onSelect,tab,go,book}:Props) {
  const t=useLabels(),git=useGit(),pulls=usePulls();
  const [,refresh]=useState(0);
  const groups=useMemo(()=>groupByProject(rows,book),[rows,book]);
  const home=project===undefined;
  const group=groups.find(entry=>entry.name===project);
  const threads=group?.threads??[],repo=group?.repo;
  const [query,filter]=useState("");
  const [alpha,sort]=useState(false);
  const pane=useRef<HTMLDivElement>(null);
  const previous=useRef(project);
  const now=Date.now()/1000;
  const visible=groups.filter(entry=>!query.trim() ||
    (entry.name || t.unknown).toLowerCase().includes(query.trim().toLowerCase()))
    .sort((a,b)=>Number(book.pins.has(b.name))-Number(book.pins.has(a.name)) ||
      (alpha?a.name.localeCompare(b.name):(b.latest?.updated??0)-(a.latest?.updated??0)));
  const current=repo && tab && (tab!=="repository" || book.source) ? tab : undefined;
  const panel=(id?:string)=>go({view:"projects",project,id});
  useLayoutEffect(()=>{
    const from=previous.current;
    previous.current=project;
    if(!pane.current || from===project) return;
    if(home){
      const buttons=pane.current.querySelectorAll<HTMLButtonElement>("[data-project-row]");
      Array.from(buttons).find(button=>button.dataset.projectRow===from)?.focus();
    } else {
      pane.current.scrollTop=0;
      pane.current.querySelector<HTMLButtonElement>("[data-project-back]")?.focus();
    }
  },[home,project]);
  useLayoutEffect(()=>{if(pane.current) pane.current.scrollTop=0;},[current]);
  const sections=[
    [undefined,t.pjOverview,MessagesSquare],["map",t.pjMap,ListTree],["next",t.pjNext,ListFilter],
    ["done",t.pjDone,Clock3],["notes",t.pjNotes,FileText],["repository",t.pjSettings,Settings2],
  ] as const;
  return <div {...workspaceAreaProps("projects",10,t.projects)} data-project-list="" className="projects-pane" ref={pane}
    onKeyDown={event=>{
      if(event.key!=="Escape" || event.defaultPrevented || event.nativeEvent.isComposing || event.repeat) return;
      if(home && query){event.preventDefault();filter("");}
      if(!home){event.preventDefault();onProject();}
    }}>
    {home ? <>
      <div className="pj-tools">
        <label><Search size={15}/><input aria-label={t.pjFind} placeholder={t.pjFind} value={query} onChange={e=>filter(e.target.value)}/>
          {query && <Button variant="ghost" size="icon-sm" aria-label={t.pjClear} onClick={()=>filter("")}><X/></Button>}
        </label>
        <Button size="sm" variant="ghost" aria-label={alpha?t.pjRecent:t.pjSort} title={alpha?t.pjRecent:t.pjSort}
          onClick={()=>sort(!alpha)}>{alpha?<Clock3/>:<ArrowDownAZ/>}<span>{alpha?t.pjRecent:t.pjSort}</span></Button>
      </div>
      {visible.length ? <>
        <div className="pj-grid pj-head" aria-hidden="true"><span>{t.project}</span><span>{t.branch}</span>
          <span>{t.conversations}</span><span>{t.messages}</span><span>{t.updatedAt}</span></div>
        <ul aria-label={t.projects}>{visible.map(({name,latest,repo,threads,messages})=>{
          const plan=repo && book.plans[repo],next=plan && nextStep(plan);
          return <li key={name} className="pj-line">
            <button type="button" className="pj-grid pj-entry" data-project-row={name} aria-label={name||t.unknown}
              aria-description={t.conversations+" "+threads.length+", "+t.messages+" "+messages} onClick={()=>onProject(name)}>
              <span className="pj-identity"><ProjectMark name={name}/><span><bdi>{name||t.unknown}</bdi>
                <small>{next?.title || latest?.title || t.noThreads}</small></span></span>
              <span className="pj-branch">{latest?.branch && <><GitBranch size={13}/><bdi>{latest.branch}</bdi></>}</span>
              <span><MessagesSquare size={13}/>{threads.length}</span>
              <span className="pj-count"><MessageSquare size={13}/>{messages}</span>
              <span>{latest && age(latest.updated,now,t)}</span>
            </button>
            <ProjectPinButton name={name||t.unknown} pinned={book.pins.has(name)} onToggle={()=>{
              if(!book.pins.delete(name)) book.pins.add(name);
              refresh(v=>v+1);
            }}/>
          </li>;
        })}</ul>
      </> : <p role="status">{groups.length?t.pjNoMatch:t.noProjects}</p>}
    </> : <>
      <div className="pj-trail">
        <Button data-project-back="" aria-label={t.projects} title={t.projects} variant="ghost" size="sm" onClick={()=>onProject()}><ArrowLeft/><span>{t.projects}</span></Button>
        {repo && <>
          <span>sample/{repo}</span>
          <Button size="sm" variant="ghost" aria-current={current==="status"?"page":undefined} onClick={()=>panel("status")}><FileText/>STATUS.md</Button>
          {git && <Button size="sm" variant="ghost" title={t.git} aria-label={t.git} onClick={()=>go({view:"git",id:repo})}><FolderGit2/><span>{t.git}</span></Button>}
          {repo==="atlas" && pulls && <Button size="sm" variant="ghost" title={t.pulls} aria-label={t.pulls} onClick={()=>go({view:"pulls"})}><GitPullRequest/><span>{t.pulls}</span></Button>}
        </>}
      </div>
      {repo && <nav className="pj-tabs" aria-label={t.pjPlan}>
        {sections.filter(([id])=>id!=="repository" || book.source).map(([id,title,Icon])=>
          <Button variant="ghost" size="sm" key={title} aria-current={current===id?"page":undefined}
            title={title} aria-label={title} data-project-tab={id??"overview"} onClick={()=>panel(id)}><Icon/><span>{title}</span></Button>)}
      </nav>}
      {current==="repository" && repo && book.source ?
        <ProjectSettings key={repo} repo={repo} source={book.source} remember={book.remember}/> :
        current && repo ? <ProjectMap key={repo+current} repo={repo} plan={book.plans[repo]} tab={current} go={go}
          openDraft={repo==="atlas" && threads.some(row=>row.id==="pilot-empty") ? openDraft:undefined}
          defaults={book.defaults.get(repo)} update={plan=>{book.plans[repo]=plan;refresh(v=>v+1);}}/> :
        <>
          {repo && <Overview plan={book.plans[repo]} open={()=>panel("map")}/>}
          <div className="pj-conversations"><h2>{t.conversations} <small>{threads.length}</small></h2>
            <span>{t.messages} · {group?.messages??0}</span>
          </div>
          {threads.length ? <ul aria-label={t.conversations}>{threads.map(row=><li key={row.id}>
            <button type="button" className="pj-thread" data-project-thread={row.id} aria-label={row.title||t.empty}
              aria-description={(row.model||row.agent||t.unknown)+", "+t.messages+" "+row.count} onClick={()=>onSelect(row.id)}>
              <MessageSquare size={15}/><bdi>{row.title || t.empty}</bdi>
              <span>{row.model||row.agent||t.unknown}</span><span>{age(row.updated,now,t)}</span><ChevronRight size={14}/>
            </button>
          </li>)}</ul> : <p role="status">{t.noThreads}</p>}
        </>}
    </>}
  </div>;
}

function Overview({plan,open}:{plan:ProjectPlan;open:()=>void}) {
  const t=useLabels(),next=nextStep(plan),done=plan.tasks.filter(item=>item.done).length;
  return <button type="button" className="pj-overview dropdown-glass" onClick={open}>
    <span><small>{next?.owner?t.pjOwner:t.pjSummary}</small>
      <strong>{next?.title??t.pjDone}</strong>{next?.desc && <span>{next.desc}</span>}</span>
    <span><small>{t.pjProgress} · {done} / {plan.tasks.length}</small>
      <progress aria-label={t.pjProgress} value={done} max={plan.tasks.length}/><span>{t.pjOpenMap}<ChevronRight size={14}/></span></span>
  </button>;
}
