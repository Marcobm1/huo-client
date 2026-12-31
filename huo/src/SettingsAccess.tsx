import {useEffect,useRef,useState,useSyncExternalStore} from "react";
import {Check,Clock3,Eye,Laptop,Monitor,Plus,ShieldCheck,Smartphone,Unplug} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {Radio,RadioGroup} from "./source/radio-group";
import {SettingsSection} from "./source/settingsLayout";
import {RevisionBook} from "./revisionBook";
import {isStale} from "./pilotSession";
import {AccessFailure,type AccessRequest,type AccessSource,type Data,type Device,type Mode} from "./accessWorkspace";

type Issue="stChanged"|"stMax"|"stDenied"|"stError";
export class AccessBook extends RevisionBook<AccessRequest,Data,Issue>{
  constructor(source:AccessSource){
    super({source,channel:"access",read:{action:"read"},failure:error=>{
      if(error instanceof AccessFailure){
        if(error.status===409)return "stChanged";
        if(error.status===422)return "stMax";
        if(error.status===401 || error.status===403)return "stDenied";
      }
      return "stError";
    }});
  }
}

function Role({mode}:{mode:Mode}){
  const t=useLabels();
  return <span className="st-role" data-read={mode==="read"}>
    {mode==="read"?<><Eye/>{t.readOnly}</>:<><ShieldCheck/>{t.stFull}</>}
  </span>;
}

type Notice="stPaired"|"stRevoked"|"stCancelled"|"stExpired";
function Devices({book,data,busy}:{book:AccessBook;data:Data;busy:boolean}){
  const t=useLabels();
  const {revision,pending}=data;
  const [mode,setMode]=useState<Mode>("read");
  const [confirm,setConfirm]=useState<{id:string;revision:number}>();
  const [notice,announce]=useState<{text:Notice;revision:number}>();
  const section=useRef<HTMLDivElement>(null);
  const limit=data.devices.length>=8 || data.serial>=999;
  const show=(id:string)=>confirm?.id===id && confirm.revision===revision;
  function focus(selector:string){
    requestAnimationFrame(()=>section.current?.querySelector<HTMLElement>(selector)?.focus());
  }
  async function act(input:Exclude<AccessRequest,{action:"read"}>,text?:Notice){
    if(busy)return;
    const result=await book.write(input);
    if(!result)return;
    setConfirm(undefined);
    setMode("read");
    if(text)announce({text,revision:result.revision});
    focus(result.pending?"[data-pending]":"[data-notice]");
  }
  function display({id}:Device){
    switch(id){
      case "d1":return t.accountPC;
      case "d2":return t.stPhone;
      case "d3":return t.stLaptop;
      default:return t.stDeviceOne+" "+id.slice(1);
    }
  }
  function cancel(id:string){
    setConfirm(undefined);
    focus('[data-device="'+id+'"] button');
  }
  return <div className="st-devices" ref={section} data-pref="devices">
    <SettingsSection title={t.stConnected} description={t.stDemo} headerAction={<span className="st-total">{data.devices.length} / 8</span>}>
      {data.devices.map(device=>{
        const {id,mode}=device;
        const Icon=id==="d1"?Monitor:id==="d3"?Laptop:Smartphone;
        return <div key={id} data-slot="settings-row" data-device={id} className="st-device">
          <div className="st-line">
            <Icon/><div className="st-device-name"><strong>{display(device)}</strong>
              {id==="d1" && <small>{t.stCurrent}</small>}</div>
            <Role mode={mode}/>
            {id!=="d1" && !show(id) &&
              <Button variant="ghost" size="compact" disabled={busy} title={t.stRevoke}
                aria-label={t.stRevoke+" · "+display(device)} onClick={()=>{
                  setConfirm({id,revision});
                  focus("[data-cancel]");
                }}><Unplug/><span>{t.stRevoke}</span></Button>}
          </div>
          {show(id) && <div role="group" aria-label={t.stReally} className="st-confirm"
            onKeyDown={e=>{if(e.key==="Escape" && !busy){e.preventDefault();cancel(id);}}}>
            <strong>{t.stReally}</strong><p>{t.stAgain}</p>
            <div className="st-actions">
              <Button data-cancel="" variant="outline" size="sm" disabled={busy} onClick={()=>cancel(id)}>{t.stCancelEdit}</Button>
              <Button variant="destructive" size="sm" disabled={busy}
                onClick={()=>act({action:"revoke",revision,id},"stRevoked")}>{t.stRevoke}</Button>
            </div>
          </div>}
        </div>;
      })}
    </SettingsSection>
    {notice?.revision===revision && <p className="st-notice" data-notice="" tabIndex={-1} role="status"><Check/>{t[notice.text]}</p>}
    <SettingsSection id="st-pair" data-pref="pair" title={t.stPair}>
      {pending?<div className="st-pad" data-pending="" tabIndex={-1}>
        <div className="st-line"><Clock3/><strong>{t.stPending+" · "+display(pending)}</strong><Role mode={pending.mode}/></div>
        <p>{t.stOne}</p>
        <div className="st-actions">
          <Button size="sm" disabled={busy} onClick={()=>act({action:"accept",id:pending.id,revision},"stPaired")}>{t.stApprove}</Button>
          <Button variant="outline" size="sm" disabled={busy} onClick={()=>act({action:"cancel",id:pending.id,revision},"stCancelled")}>{t.stCancel}</Button>
          <Button variant="ghost" size="sm" disabled={busy} onClick={()=>act({action:"expire",id:pending.id,revision},"stExpired")}>{t.stExpire}</Button>
        </div>
      </div>:limit?<p className="st-pad" role="status">{t.stMax}</p>:<div className="st-pad">
        <RadioGroup className="st-levels" value={mode} aria-label={t.stRole} disabled={busy}
          onValueChange={value=>setMode(value==="full"?"full":"read")}>
          {(["read","full"] as const).map(item=><label key={item} data-chosen={mode===item}>
            <Radio value={item}/><span><strong>{item==="read"?t.readOnly:t.stFull}</strong>
              <small>{item==="read"?t.stReadDesc:t.stFullDesc}</small></span></label>)}
        </RadioGroup>
        <Button size="sm" disabled={busy} onClick={()=>act({action:"pair",mode,revision})}><Plus/>{t.stPendingLabel}</Button>
      </div>}
    </SettingsSection>
  </div>;
}

export function SettingsAccess({book}:{book:AccessBook}){
  const t=useLabels();
  const {data,busy,error}=useSyncExternalStore(book.subscribe,book.get);
  useEffect(()=>book.refresh(),[book]);
  if(isStale() || error==="stDenied")return <p role="alert">{t.stDenied}</p>;
  if(error)return <div role="alert" className="st-actions">
    {t[error]}<Button variant="outline" size="sm" disabled={busy} onClick={book.refresh}>{t.retry}</Button></div>;
  if(!data)return <p role="status">{t.loading}</p>;
  return <Devices book={book} data={data} busy={!!busy}/>;
}
