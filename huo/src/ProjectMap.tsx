import {useLayoutEffect,useRef,useState} from "react";
import {ArrowRight,Network,Check,ChevronRight,Circle,CircleCheck,Clipboard,FileCheck2,GitPullRequest,
  ListTree,LockKeyhole,Pencil,Plus,UserRound,X} from "lucide-react";
import {useLabels} from "./controlsContext";
import {useMotionDuration} from "./frameSettings";
import {usePulls} from "./Pulls";
import {Button} from "./source/button";
import {RightPanelSheet} from "./source/RightPanelSheet";
import {ThreadDetailsCard} from "./source/ThreadDetailsCard";
import {ThreadDetailsSection as Section} from "./source/ThreadDetailsSection";
import {Table,TableBody,TableRow,TableCell} from "./source/table";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {levels,newStep,nextStep,setStep,stateOf,statusText,validPlan,type MapTask,type ProjectPlan} from "./projectPlan";
import type {ProjectDefaults,ProjectRepo} from "./projectWorkspace";
import type {Place} from "./routes";

type Props={openDraft?:(text:string)=>boolean;plan:ProjectPlan;repo:ProjectRepo;tab:string;defaults?:ProjectDefaults;
  update:(plan:ProjectPlan)=>void;go:(place:Place)=>void};
const icons={pjDone:CircleCheck,pjReady:Circle,pjOwner:UserRound,pjBlocked:LockKeyhole};
const links:Record<string,{task:string;pull?:string}>={
  "WS-01":{task:"pilot-review",pull:"42"},"RL-01":{task:"pilot-notes"},
};

export function ProjectMap({openDraft,plan,repo,tab,update,defaults,go}:Props) {
  const t=useLabels(),duration=useMotionDuration(),pulls=usePulls();
  const project=repo==="atlas"?"Atlas":"Beacon";
  const {tasks,groups}=plan;
  const [diagram,toggle]=useState(tab==="map");
  const [picked,pick]=useState<string>();
  const [edit,change]=useState<MapTask>();
  const [message,report]=useState<"pjBusy"|"pjLoop"|"pjCopied"|"pjCopyFail"|"pjValid"|"pjInvalid">();
  const [draft,prepare]=useState(false);
  const [filter,show]=useState("");
  const layout=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement|null>(null);
  const [compact,collapsed]=useState(false);
  const [height,resize]=useState(560);
  useLayoutEffect(()=>{
    const box=layout.current;
    if(!box) return;
    const measure=()=>{
      collapsed(box.clientWidth<parseFloat(getComputedStyle(document.documentElement).fontSize)*53);
      resize(Math.max(320,(box.closest(".projects-pane")?.clientHeight??600)-140));
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(box);
    return ()=>observer.disconnect();
  },[]);
  const list=tasks.filter(task=>tab==="done"?task.done:tab==="next"?!task.done:!filter || stateOf(task,tasks)===filter);
  const first=nextStep({...plan,tasks:tab==="map"?tasks:list});
  const current=tasks.find(task=>task.id===picked) ?? (first && list.includes(first)?first:list[0]);
  const selected=edit??current;
  const state=selected && stateOf(selected,tasks);
  const link=repo==="atlas" && selected ? links[selected.id]:undefined;
  const open=!!picked || !!edit;
  function select(id?:string) {
    pick(id);change(undefined);prepare(false);report(undefined);
  }
  function close(){
    select();
    if(trigger.current?.isConnected) trigger.current.focus({preventScroll:true});
  }
  function save(task:MapTask) {
    const next=setStep(plan,task);
    if(!next){report("pjLoop");return;}
    update(next);select(task.id);
    if((tab==="done" && !task.done) || (tab==="next" && task.done) || filter) close();
  }
  const pointer=(item:MapTask)=><button type="button" className="pj-dep" key={item.id} onClick={()=>select(item.id)}>
    <code>{item.id}</code><span>{item.title}</span><ChevronRight size={14}/></button>;
  const draftText=selected && ["["+selected.id+"] "+selected.title,selected.desc,
    ...selected.subs.map(sub=>"- ["+(sub.done?"x":" ")+"] "+sub.text)].filter(Boolean).join("\n");
  const inspector=selected && <div className="pj-inspector" {...workspaceAreaProps("project-task",20,t.pjDetails)}>
    <Section title={selected.id} headingId="pj-selected" actions={<>
      {!edit && <Button size="icon-sm" variant="ghost" title={t.pjEdit} aria-label={t.pjEdit}
        onClick={()=>{change(selected);prepare(false);report(undefined);}}><Pencil/></Button>}
      {(compact || open) && <Button size="icon-sm" variant="ghost" aria-label={t.close} onClick={close}><X/></Button>}
    </>}>
      {edit ? <div className="pj-editor">
        <label>{t.pjName}<input autoFocus maxLength={200} value={edit.title} onChange={e=>change({...edit,title:e.target.value})}/></label>
        <label>{t.pjNotes}<textarea maxLength={500} rows={3} value={edit.desc} onChange={e=>change({...edit,desc:e.target.value})}/></label>
        <label className="pj-check"><input type="checkbox" checked={edit.owner} onChange={e=>change({...edit,owner:e.target.checked})}/>{t.pjOwner}</label>
        <fieldset><legend>{t.pjAfter}</legend>
          {tasks.filter(item=>item.id!==edit.id).map(item=><label key={item.id} className="pj-check">
            <input type="checkbox" checked={edit.deps.includes(item.id)} onChange={e=>{
              report(undefined);
              change({...edit,deps:e.target.checked?[...edit.deps,item.id]:edit.deps.filter(id=>id!==item.id)});
            }}/><span>{item.id} · {item.title}</span></label>)}
        </fieldset>
        {message==="pjLoop" && <div role="alert">{t.pjLoop}</div>}
        <div className="pj-actions">
          <Button size="sm" variant="ghost" onClick={()=>{if(!picked) close();else {change(undefined);report(undefined);}}}>{t.pjCancel}</Button>
          <Button size="sm" disabled={!edit.title.trim()} onClick={()=>save({...edit,title:edit.title.trim()})}><Check/>{t.pjSave}</Button>
        </div>
      </div> : <div className="pj-task-info">
        <strong>{selected.title}</strong>
        {selected.desc && <p>{selected.desc}</p>}
        {selected.subs.map((sub,i)=><label className="pj-check" key={i}>
          <input type="checkbox" disabled={selected.done} checked={sub.done} onChange={()=>
            save({...selected,subs:selected.subs.map((s,index)=>i===index?{...s,done:!s.done}:s)})}/>{sub.text}</label>)}
        {state==="pjReady" && <Button variant="secondary" size="sm" onClick={()=>prepare(!draft)} aria-expanded={draft}>
          <ArrowRight/>{t.pjDraft}</Button>}
        {draft && draftText && <div className="pj-draft">
          <p>{t.pjDraftHint}</p>
          <small>{[defaults?.model,defaults?.effort,defaults?.place==="copy"?t.pjCheckout:defaults?.place==="folder"?t.pjFolder:""]
            .filter(Boolean).join(" · ") || t.pjGlobal}</small>
          <textarea readOnly aria-label={t.pjReview} rows={5} value={draftText} onFocus={e=>e.target.select()}/>
          {openDraft && <Button size="sm-multiline" onClick={()=>{if(!openDraft(draftText)) report("pjBusy");}}>
            <ArrowRight/>{t.pjChat}</Button>}
          {message==="pjBusy" && <span role="alert">{t.pjBusy}</span>}
          <Button size="sm" variant="secondary" onClick={async()=>{
            try {await navigator.clipboard.writeText(draftText);report("pjCopied");}
            catch {report("pjCopyFail");}
          }}><Clipboard/>{t.pjCopy}</Button>
          {(message==="pjCopied" || message==="pjCopyFail") && <span role="status">{t[message]}</span>}
        </div>}
        {state!=="pjBlocked" && <Button variant="ghost" size="sm" onClick={()=>save({...selected,done:!selected.done})}>
          <CircleCheck/>{selected.done?t.pjReopen:t.pjAction}</Button>}
        {link && <Button size="sm" variant="ghost" onClick={()=>go({view:"tasks",id:link.task})}><ListTree/>{t.pjOpenTask}</Button>}
        {link?.pull && pulls && <Button size="sm" variant="ghost" onClick={()=>go({view:"pulls",id:link.pull})}>
          <GitPullRequest/>{t.pjOpenPull} #{link.pull}</Button>}
      </div>}
    </Section>
    {!edit && selected.deps.length>0 && <Section title={t.pjAfter} headingId="pj-parents">
      {selected.deps.map(id=>pointer(tasks.find(item=>item.id===id)!))}
    </Section>}
    {!edit && tasks.some(task=>task.deps.includes(selected.id)) && <Section title={t.pjUnlocks} headingId="pj-children">
      {tasks.filter(task=>task.deps.includes(selected.id)).map(pointer)}
    </Section>}
  </div>;
  if(tab==="status" || tab==="notes") return <article className="pj-status">
    <div className="pj-bar">
      <Button size="sm" variant="secondary" onClick={()=>go({view:"projects",project,id:"map"})}><ListTree/>{t.pjOpenMap}</Button>
      <Button size="sm" variant="ghost" onClick={()=>report(validPlan(tasks)?"pjValid":"pjInvalid")}>
        <FileCheck2/>{t.pjCheck}</Button>
      {(message==="pjValid" || message==="pjInvalid") && <span role="status">{t[message]}</span>}
    </div>
    {tab==="status" ? <pre>{statusText(project,plan)}</pre> :
      tasks.filter(task=>task.desc).map(task=><section key={task.id}>
        <h3>{task.id} · {task.title}</h3><p>{task.desc}</p>
      </section>)}
  </article>;
  return <div ref={layout} className="pj-map" data-compact={compact}
    onKeyDown={event=>{
      if(event.key==="Escape" && !compact && open && !event.nativeEvent.isComposing){
        event.preventDefault();event.stopPropagation();close();
      }
    }}>
    <div>
      <div className="pj-bar">
        {tab==="map" && <div className="pj-switch">
          <Button size="icon-sm" variant="ghost" aria-pressed={diagram} title={t.pjGraph} aria-label={t.pjGraph}
            onClick={()=>{toggle(true);show("");select();}}><Network/></Button>
          <Button size="icon-sm" variant="ghost" aria-pressed={!diagram} title={t.pjTable} aria-label={t.pjTable}
            onClick={()=>{toggle(false);select();}}><ListTree/></Button>
        </div>}
        {diagram && tasks.length<200 && <Button variant="ghost" size="sm" onClick={event=>{
          trigger.current=event.currentTarget;select();change(newStep(plan,selected?.group??groups[0].id));
        }}><Plus/>{t.pjAdd}</Button>}
        {tab==="map" && !diagram && <select aria-label={t.pjAll} value={filter} onChange={event=>{show(event.target.value);select();}}>
          <option value="">{t.pjAll}</option>
          {(["pjReady","pjOwner","pjBlocked","pjDone"] as const).map(key=><option key={key} value={key}>{t[key]}</option>)}
        </select>}
        <span>{t.pjProgress} · {tasks.filter(task=>task.done).length} / {tasks.length}</span>
      </div>
      {diagram ? <Graph tasks={tasks} active={selected?.id} onPick={(task,button)=>{
        trigger.current=button;select(task.id);
      }}/> : groups.map(group=>{
        const items=list.filter(task=>task.group===group.id);
        if(!items.length && (tab!=="map" || filter)) return null;
        return <section className="pj-group" key={group.id}>
          <div className="pj-group-head"><h2>{group.name} <small>{items.length}</small></h2>
            {tab==="map" && !filter && tasks.length<200 && <Button size="icon-sm" variant="ghost" title={t.pjAdd}
              aria-label={t.pjAdd+" · "+group.name} onClick={event=>{
                trigger.current=event.currentTarget;select();change(newStep(plan,group.id));
              }}><Plus/></Button>}
          </div>
          <Table aria-label={group.name} layout="fixed"><TableBody>
            {items.map(item=>{
              const status=stateOf(item,tasks),Icon=icons[status];
              const active=selected?.id===item.id && (!compact || open);
              return <TableRow key={item.id} data-state={active?"selected":undefined}>
                <TableCell><button type="button" aria-pressed={active} data-step={item.id} data-state={status}
                  onClick={event=>{trigger.current=event.currentTarget;select(item.id);}}>
                  <Icon size={16}/><code>{item.id}</code>
                  <span>{item.title}{item.deps.length>0 && <small>{t.pjAfter} · {item.deps.join(", ")}</small>}</span>
                  <span className="pj-state">{status==="pjDone"?t.pjComplete:t[status]}</span><ChevronRight size={14}/>
                </button></TableCell>
              </TableRow>;
            })}
          </TableBody></Table>
        </section>;
      })}
      {!list.length && <p role="status">{t.pjEmpty}</p>}
      <p className="pj-note">{t.pjLocal}</p>
    </div>
    {compact ? <RightPanelSheet animationDurationMs={duration} open={open} onClose={close}>{inspector}</RightPanelSheet> :
      inspector && <aside><ThreadDetailsCard height={height} measurementKey={selected.id}>{()=>inspector}</ThreadDetailsCard></aside>}
  </div>;
}

type Edge={from:string;to:string;path:string};
function Graph({tasks,active,onPick}:{tasks:MapTask[];active?:string;onPick:(task:MapTask,button:HTMLButtonElement)=>void}) {
  const box=useRef<HTMLDivElement>(null);
  const t=useLabels();
  const [edges,draw]=useState<Edge[]>([]);
  useLayoutEffect(()=>{
    const canvas=box.current!;
    const nodes=Array.from(canvas.querySelectorAll<HTMLButtonElement>("[data-step]"));
    const measure=()=>{
      const origin=canvas.getBoundingClientRect();
      const bounds=new Map(nodes.map(node=>[node.dataset.step!,node.getBoundingClientRect()]));
      const paths:Edge[]=[];
      for(const task of tasks) {
        const to=bounds.get(task.id)!;
        for(const dependency of task.deps) {
          const from=bounds.get(dependency)!;
          const x=from.left+from.width/2-origin.left,y=from.bottom-origin.top;
          const end=to.left+to.width/2-origin.left,top=to.top-origin.top;
          const mid=(top+y)/2;
          const path=top-y<62 ? "M"+x+" "+y+" C"+x+" "+mid+" "+end+" "+mid+" "+end+" "+top :
            "M"+x+" "+y+" v8 Q"+x+" "+(y+14)+" "+(x-8)+" "+(y+14)+" H10 Q3 "+(y+14)+" 3 "+(y+22)+
            " V"+(top-22)+" Q3 "+(top-14)+" 10 "+(top-14)+" H"+(end-8)+" Q"+end+" "+(top-14)+" "+end+" "+(top-8)+" V"+top;
          paths.push({from:dependency,to:task.id,path});
        }
      }
      draw(paths);
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(canvas);
    for(const node of nodes) observer.observe(node);
    return ()=>observer.disconnect();
  },[tasks]);
  return <div ref={box} className="pj-graph" role="group" aria-label={t.pjGraph}>
    <svg aria-hidden="true" width="100%" height="100%">
      {edges.map(edge=><path key={edge.from+"-"+edge.to} d={edge.path} data-active={active===edge.from || active===edge.to}/>)}
    </svg>
    {levels(tasks).map(row=><div key={row[0].id} className="pj-level">
      {row.map(item=>{
        const state=stateOf(item,tasks),Icon=icons[state];
        return <button type="button" key={item.id} data-step={item.id} data-state={state} aria-pressed={active===item.id}
          aria-description={item.deps.length?t.pjAfter+" "+item.deps.join(", "):undefined}
          onClick={event=>onPick(item,event.currentTarget)}>
          <span><Icon size={14}/><code>{item.id}</code><small>{state==="pjDone"?t.pjComplete:t[state]}</small></span>
          <b>{item.title}</b>
        </button>;
      })}
    </div>)}
  </div>;
}
