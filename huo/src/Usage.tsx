import {useEffect,useRef,useState,useSyncExternalStore} from "react";
import {ChartNoAxesColumn,Check,Cpu,Trophy} from "lucide-react";
import {useLabels} from "./controlsContext";
import {isStale} from "./pilotSession";
import {RevisionBook} from "./revisionBook";
import {Button} from "./source/button";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {UsageFailure,type UsageSource,type UsageRequest,type Data} from "./usageWorkspace";
import {Reports} from "./UsageReports";
import {Inventory,Rankings} from "./UsageTables";
import {Editor,type Selection} from "./UsageEditor";
import type {Place} from "./routes";

export class UsageBook extends RevisionBook<UsageRequest,Data,"usChanged"|"usDenied"|"usFailed">{
  constructor(source:UsageSource) {
    super({source,channel:"usage",read:{action:"read"},failure(error){
      if(error instanceof UsageFailure){
        if(error.status===409)return "usChanged";
        if(error.status===401 || error.status===403)return "usDenied";
      }
      return "usFailed";
    }});
  }
}

const pages=[["quotas",ChartNoAxesColumn],["models",Cpu],["ranking",Trophy]] as const;
type Page=typeof pages[number][0];

export function UsagePage({book,view,go}:{book:UsageBook;view:Page;go:(place:Place)=>void}){
  const t=useLabels();
  const {data,busy,error}=useSyncExternalStore(book.subscribe,book.get);
  const [days,period]=useState<7|14>(7);
  const [editing,edit]=useState<{target:Selection;revision:number}>();
  const [saved,notice]=useState<number>();
  const denied=isStale() || error==="usDenied";
  const trigger=useRef<HTMLElement|null>(null);
  useEffect(()=>book.refresh(),[book]);
  useEffect(()=>{edit(undefined);notice(undefined);},[view,denied]);
  function open(target:Selection){
    if(!data || error)return;
    trigger.current=document.activeElement as HTMLElement;
    notice(undefined);
    edit({target,revision:data.revision});
  }
  function close(revision?:number){
    edit(undefined);
    notice(revision);
    requestAnimationFrame(()=>trigger.current?.focus());
  }
  const label=view==="quotas"?t.usUsage:t[view];
  return <div className="us-root" data-report={view}>
    <nav {...workspaceAreaProps("reports",10)} aria-label={t.usUsage}>
      {pages.map(([key,Icon])=><Button size="sm" variant="ghost" key={key}
        aria-current={key===view?"page":undefined} onClick={()=>go({view:key})}>
        <Icon/>{key==="quotas"?t.usUsage:t[key]}</Button>)}
      <small>{t.usSample}</small>
    </nav>
    <div key={view} className="us-scroll" {...workspaceAreaProps("report",20,label)}>
      <div className="us-body">
      {denied ? <p role="alert">{t.usDenied}</p> :
        error ? <div className="us-line" role="alert">{t[error]}
          <Button size="sm" variant="outline" disabled={busy} onClick={book.refresh}>{t.retry}</Button></div> :
        !data ? <p role="status">{t.loading}</p> : <>
          {saved===data.revision && <p role="status" className="us-saved"><Check size={15}/>{t.usSaved}</p>}
          {view==="quotas"?<Reports days={days} period={period}/>:
            view==="models"?<Inventory data={data} open={open} days={days} period={period}/>:
            <Rankings data={data} open={open}/>}
        </>}
      </div>
    </div>
    {!denied && data && editing && <Editor data={data} book={book} busy={!!busy}
      issue={error || (editing.revision!==data.revision?"usChanged":undefined)}
      selection={editing.target} close={close}/>}
  </div>;
}
