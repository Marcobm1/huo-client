import {useEffect, useState} from "react";
import {useReview} from "./Review";
import {FileDiff, ArrowLeft, CheckCircle2, ChevronRight, Clock3, FileText, MessageSquare} from "lucide-react";
import {useLabels} from "./controlsContext";
import {SettingsPage,type SettingsProps} from "./Settings";
import {ModelFields} from "./ModelFields";
import {Button} from "./source/button";
import {workspaceAreaProps} from "./source/workspaceFocus";
import type {Resources} from "./resources";

export function useResources(source:Resources, enabled:boolean,revision=0) {
  const [data,setData] = useState<Awaited<ReturnType<Resources["list"]>>>();
  const [loaded,setLoaded] = useState(-1);
  const [failed,setFailed] = useState(false);
  const [attempt,setAttempt] = useState(0);
  useEffect(()=>{
    if (!enabled || loaded===revision) return;
    const controller = new AbortController();
    const {signal} = controller;
    setFailed(false);
    source.list(signal).then(value=>{if (!signal.aborted) {setData(value);setLoaded(revision);}},
      ()=>{if (!signal.aborted) setFailed(true);});
    return ()=>controller.abort();
  },[enabled,loaded,source,attempt,revision]);
  return {data,failed,retry:()=>setAttempt(n=>n+1)};
}
export type ResourceState = ReturnType<typeof useResources>;

export function WorkspacePage({place,go,resources,inbox,helpers,access}:SettingsProps & {resources:ResourceState}) {
  const t = useLabels();
  const review=useReview();
  const {view,id} = place;
  if (view === "settings") return <SettingsPage access={access} helpers={helpers} inbox={inbox} place={place} go={go}/>;
  if (view === "recurring") return <div className="resources" {...workspaceAreaProps(view,10,t[view])}>
    <ModelFields view={view}/>
  </div>;
  if (view !== "tasks" && view !== "files") return <p className="notice" role="status">{t.notFound}</p>;
  const items = resources.data?.[view];
  const selected = id && items?.find(item=>item.id === id);
  const status = (value:string)=>value === "queued" ? t.queued : t.finished;
  return <div className="resources" {...workspaceAreaProps(view,10,t[view])}>
    {!id && view==="tasks" && <ModelFields view="tasks"/>}
    {id && <Button className="resource-back" variant="ghost" onClick={()=>go({view})}>
      <ArrowLeft/>{t[view]}</Button>}
    {resources.failed ? <div className="notice" role="alert">{t.resourceError}
      <Button variant="secondary" onClick={resources.retry}>{t.retry}</Button></div> :
      !items ? <p role="status">{t.loading}</p> :
      selected ? <div className="resource-detail">
        <p>{selected.project}{"status" in selected && " · "+status(selected.status)}</p>
        {"summary" in selected ? <>
          <div dir="auto">{selected.summary}</div>
          <Button variant="secondary" onClick={()=>go({view:"chat",id:selected.threadId})}>
            <MessageSquare/>{t.openChat}</Button>
          {review && selected.id==="pilot-review" && <Button variant="ghost" onClick={()=>go({view:"changes",id:"task"})}>
            <FileDiff/>{t.diffOpen}</Button>}
        </> : <pre><code>{selected.excerpt}</code></pre>}
      </div> : id || !items.length ? <p role="status">{t.notFound}</p> :
      <ul>{items.map(item=>{
        const task = "status" in item;
        const Icon = !task ? FileText : item.status === "queued" ? Clock3 : CheckCircle2;
        return <li key={item.id}>
          <button type="button" className="resource-row" onClick={()=>go({view,id:item.id})}>
            <Icon size={16}/><bdi>{task ? item.title : item.path}</bdi>
            <span>{item.project}</span>{task && <span>{status(item.status)}</span>}
            <ChevronRight size={14}/>
          </button>
        </li>;
      })}</ul>}
  </div>;
}
