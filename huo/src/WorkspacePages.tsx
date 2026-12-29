import {useEffect, useState} from "react";
import {useReview} from "./Review";
import {FileDiff, ArrowLeft, CheckCircle2, ChevronRight, Clock3, Cpu, FileText, Keyboard, MessageSquare, Palette, Plug} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Accounts} from "./AccountPanel";
import type {DebateRoom} from "./debates";
import {ModelFields} from "./ModelFields";
import {AppearanceOptions} from "./AppearancePanel";
import {Button} from "./source/button";
import {Kbd} from "./source/kbd";
import {workspaceAreaProps} from "./source/workspaceFocus";
import type {Place} from "./routes";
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

type Page = {inbox:boolean;place:Place; go:(place:Place)=>void};

function SettingsPage({place,go,inbox}:Page) {
  const t = useLabels();
  const accounts = place.id === "accounts";
  const models = place.id === "models";
  const keys = place.id === "shortcuts";
  return <div className="settings-page">
    <nav {...workspaceAreaProps("settings",10)} aria-label={t.settings}>
      <Button data-settings-section="" variant="ghost" aria-current={!keys && !models && !accounts ? "page" : undefined}
        onClick={()=>go({view:"settings"})}><Palette/>{t.appearance}</Button>
      <Button aria-label={t.shortcuts} data-settings-section="" variant="ghost" aria-current={keys ? "page" : undefined}
        onClick={()=>go({view:"settings",id:"shortcuts"})}><Keyboard/><span className="full-tab">{t.shortcuts}</span><span className="short-tab">{t.shortKeys}</span></Button>
      <Button aria-label={t.modelDefaults} data-settings-section="" variant="ghost" aria-current={models ? "page" : undefined}
        onClick={()=>go({view:"settings",id:"models"})}><Cpu/><span className="full-tab">{t.modelDefaults}</span><span className="short-tab">{t.models}</span></Button>
      <Button data-settings-section="" variant="ghost" aria-current={accounts ? "page" : undefined}
        onClick={()=>go({view:"settings",id:"accounts"})}><Plug/>{t.accounts}</Button>
    </nav>
    <div {...workspaceAreaProps("preferences",20,accounts ? t.accounts : models ? t.modelDefaults : keys ? t.shortcuts : t.appearance)}>
      {accounts ? <Accounts/> : models ? <ModelFields view="settings"/> : keys ? <dl className="keys">
        {[[t.quick,"Ctrl+K"],[t.commands,">"],[t.projects,"Alt+P"],[t.chat,"Alt+C"],...(inbox ? [[t.inbox,"Alt+I"]]:[]),[t.hide,"Ctrl+B"],
          [t.focusNext,"F6"],[t.focusPrev,"Shift+F6"]].map(([label,key])=>
          <div key={key}><dt>{label}</dt><dd><Kbd>{key}</Kbd></dd></div>)}
      </dl> : <AppearanceOptions t={t}/>}
    </div>
  </div>;
}

export function WorkspacePage({place,go,resources,recent,inbox}:Page & {resources:ResourceState;recent:Map<string,DebateRoom>}) {
  const t = useLabels();
  const review=useReview();
  const {view,id} = place;
  if (view === "settings") return <SettingsPage inbox={inbox} place={place} go={go}/>;
  if (view === "townhall" || view === "recurring") {
    const links=view==="townhall" ? [...recent.values()].reverse().filter(room=>room.get().board?.runs.length) : [];
    return <div className="resources" {...workspaceAreaProps(view,10,t[view])}>
      {!!links.length && <ul aria-label={t.hallTitle}>
        {links.map(room=><li key={room.thread}>
          <button type="button" className="resource-row" onClick={()=>go({view:"chat",id:room.thread})}>
            <MessageSquare size={16}/><bdi>{room.get().board!.runs[0].topic}</bdi>
            <span>{t.openChat}</span><ChevronRight size={14}/>
          </button>
        </li>)}
      </ul>}
      <ModelFields view={view}/>
    </div>;
  }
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
