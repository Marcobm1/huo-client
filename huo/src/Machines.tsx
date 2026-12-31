import {useEffect,useRef,useState,useSyncExternalStore} from "react";
import {Activity,Blocks,Check,CircleArrowUp,HardDrive,Monitor,RefreshCw,ScrollText,Wrench} from "lucide-react";
import {useLabels} from "./controlsContext";
import {isStale} from "./pilotSession";
import {RevisionBook} from "./revisionBook";
import {Button} from "./source/button";
import {Dialog,DialogDescription,DialogFooter,DialogHeader,DialogPanel,DialogPopup,DialogTitle} from "./source/dialog";
import {handleSettingsSectionKeyDown} from "./source/settingsSectionNavigation";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {MachineFailure,type MachineSource,type MachineRequest,type Operation,type Data} from "./machineWorkspace";
import {actions} from "./machineData";
import {Processes,Logs} from "./MachineProcesses";
import {Tools,Storage,Updates} from "./MachineTools";
import type {Place} from "./routes";

export class MachineBook extends RevisionBook<MachineRequest,Data,"mcChanged"|"mcDenied"|"mcFailed">{
  constructor(source:MachineSource){
    super({source,channel:"machines",read:{action:"read"},failure(error){
      if(error instanceof MachineFailure){
        if(error.status===409)return "mcChanged";
        if(error.status===401 || error.status===403)return "mcDenied";
      }
      return "mcFailed";
    }});
  }
}

type Consent={revision:number;ticket:string;operation:Operation};
type Props={book:MachineBook;id?:string;go:(place:Place)=>void};
export function Machines({book,id="processes",go}:Props){
  const t=useLabels();
  const tabs=[
    ["processes",t.mcProcesses,Activity],["logs",t.mcLogs,ScrollText],["tools",t.mcTools,Wrench],
    ["mcp","MCP",Blocks],["storage",t.mcStorage,HardDrive,t.mcSpace],["updates",t.mcUpdates,CircleArrowUp,t.mcUpdate],
  ] as const;
  return <div className="st-container"><div className="settings-page mc-page" data-machine={id}>
    <nav className="st-nav" {...workspaceAreaProps("settings",10)} aria-label={t.machines}>
      <div className="mc-host"><Monitor/>{t.mcSample}</div>
      <div className="st-sections" onKeyDown={handleSettingsSectionKeyDown}>
        {tabs.map(([key,label,Icon,short])=>
          <Button data-settings-section={key} variant="ghost" key={key} aria-current={id===key?"page":undefined}
            aria-label={label} onClick={()=>go({view:"machines",id:key})}>
            <Icon/><span className="full-tab">{label}</span><span className="short-tab">{short??label}</span>
          </Button>)}
      </div>
    </nav>
    <div key={id} {...workspaceAreaProps("preferences",20,t.machines)}>
      <MachinePanel book={book} id={id}/>
    </div>
  </div></div>;
}

function MachinePanel({book,id}:Pick<Props,"book"|"id">){
  const t=useLabels();
  const {data,busy,error}=useSyncExternalStore(book.subscribe,book.get);
  const [consent,setConsent]=useState<Consent>();
  const [saved,notice]=useState<number>();
  const trigger=useRef<HTMLElement|null>(null);
  const denied=isStale() || error==="mcDenied";
  useEffect(()=>book.refresh(),[book]);
  useEffect(()=>{if(denied)setConsent(undefined);},[denied]);
  if(denied)return <p role="alert">{t.mcDenied}</p>;
  if(error)return <div className="mc-line" role="alert">{t[error]}
    <Button size="sm" variant="outline" disabled={busy} onClick={book.refresh}>{t.retry}</Button></div>;
  if(!data)return <p role="status">{t.loading}</p>;

  async function prepare(operation:Operation){
    if(!data || busy || consent)return;
    trigger.current=document.activeElement as HTMLElement;
    notice(undefined);
    const result=await book.write({action:"prepare",revision:data.revision,operation});
    if(result?.ticket)setConsent({operation,revision:result.revision,ticket:result.ticket});
  }
  async function finish(action:"cancel"|"confirm"){
    if(!consent || busy)return;
    setConsent(undefined);
    const result=consent.revision===book.get().data?.revision ? await book.write({action,...consent}) : undefined;
    if(result && action==="confirm")notice(result.revision);
    requestAnimationFrame(()=>{
      if(trigger.current?.isConnected && !trigger.current.matches(":disabled"))trigger.current.focus();
      else document.querySelector<HTMLElement>(".mc-page [aria-current=page]")?.focus();
    });
  }
  const props={data,busy:!!busy,prepare};
  const changed=consent && consent.revision!==data.revision;
  return <div className="mc-body">
    <div className="mc-line mc-banner">
      {saved===data.revision?<span className="mc-success" role="status"><Check/>{t.mcDone}</span>:<small>{t.mcIntro}</small>}
      <Button size="icon-sm" variant="ghost-muted" disabled={busy} aria-label={t.mcRefresh}
        onClick={()=>{notice(undefined);book.refresh();}}><RefreshCw/></Button>
    </div>
    {id==="logs"?<Logs data={data}/>:id==="storage"?<Storage {...props}/>:id==="updates"?<Updates/>:
      id==="tools" || id==="mcp"?<Tools {...props} mcp={id==="mcp"}/>:<Processes {...props}/>}
    {consent && <Dialog open onOpenChange={open=>{if(!open)void finish("cancel");}}>
      <DialogPopup className="mc-dialog">
        <DialogHeader>
          <DialogTitle>{t[actions[consent.operation][0]]}</DialogTitle>
          <DialogDescription>{t.mcSample} · {consent.operation==="stop"?"Indexer · 614":t.machines}</DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {changed?<p role="alert">{t.mcChanged}</p>:<>
            <p>{t[actions[consent.operation][1]]}</p>
            {consent.operation==="clean" && <p>{t.mcKeep}</p>}
            <p className="mt-3 text-xs text-muted-foreground">{t.mcConsent}</p>
          </>}
        </DialogPanel>
        <DialogFooter>
          <Button size="sm" variant="outline" data-slot="dialog-action" disabled={busy}
            onClick={()=>void finish("cancel")}>{t.usCancel}</Button>
          <Button size="sm" disabled={busy || changed} data-confirm={consent.operation}
            onClick={()=>void finish("confirm")}>{t[actions[consent.operation][0]]}</Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>}
  </div>;
}
