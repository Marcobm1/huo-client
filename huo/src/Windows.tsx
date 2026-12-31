import {createContext,use,useEffect,useRef,useState} from "react";
import {ArrowUpRight,ArrowUpRightFromSquare,CheckCircle2,Ellipsis,Monitor,RefreshCw,Settings2,SlidersHorizontal} from "lucide-react";
import {useLabels} from "./controlsContext";
import {isStale} from "./pilotSession";
import {Button} from "./source/button";
import {Menu,MenuGroup,MenuGroupLabel,MenuItem,MenuItemLabel,MenuPopup,MenuSeparator,MenuShortcut,MenuTrigger} from "./source/menu";
import {SettingsSection} from "./source/settingsLayout";
import {pilotPopout,type connectWindows,type WindowsState} from "./windowsBridge";
import type {Place} from "./routes";

type Connection={status:WindowsState;bridge:ReturnType<typeof connectWindows>;failed:boolean};
export const WindowsContext=createContext<Connection|{failed:boolean;status?:never;bridge?:never}>({failed:false});

const labels={
  current:"winCurrent",checking:"winChecking",available:"winAvailable",downloading:"winDownloading",
  ready:"winReady",installing:"winInstalling",failed:"winFailed",off:"winOff",
} as const;

export function UpdateLine({status,legacy}:{status:WindowsState;legacy?:string}){
  const t=useLabels();
  const update=status.update;
  return <span className="win-update" data-state={update?.state??"legacy"}>
    {update?.state==="current"?<CheckCircle2/>:<RefreshCw/>}
    <span>{update?t[labels[update.state]]:legacy??t.winLegacy}</span>
    {update?.state==="downloading"?<bdi>{update.percent}%</bdi>:update?.version && <bdi>{update.version}</bdi>}
  </span>;
}

export function WindowsMenu({thread,go,classic}:{thread?:string;go:(place:Place)=>void;classic?:()=>void}){
  const t=useLabels();
  const {bridge,status}=use(WindowsContext);
  const trigger=useRef<HTMLButtonElement>(null);
  const [open,setOpen]=useState(false);
  const [blocked,setBlocked]=useState(false);
  const target=bridge && thread && pilotPopout(location.origin,thread);
  useEffect(()=>{
    if(!bridge)return;
    const visible=()=>bridge.viewing(document.hidden?undefined:thread);
    const clear=()=>bridge.viewing(undefined);
    visible();
    document.addEventListener("visibilitychange",visible);
    window.addEventListener("pagehide",clear);
    window.addEventListener("pageshow",visible);
    return ()=>{
      document.removeEventListener("visibilitychange",visible);
      window.removeEventListener("pagehide",clear);
      window.removeEventListener("pageshow",visible);
    };
  },[bridge,thread]);
  useEffect(()=>{
    if(!bridge)return;
    function keys(event:KeyboardEvent){
      if(event.key!=="F10" || event.defaultPrevented || event.isComposing || event.repeat ||
        event.altKey || event.ctrlKey || event.shiftKey || event.metaKey ||
        document.querySelector('[role=dialog][data-open],[role=menu][data-open]') ||
        !trigger.current || trigger.current.closest("[inert]"))return;
      event.preventDefault();
      trigger.current.focus();
      trigger.current.click();
    }
    window.addEventListener("keydown",keys);
    return ()=>window.removeEventListener("keydown",keys);
  },[bridge]);
  if(!bridge)return null;
  const attention=["ready","failed","available"].includes(status.update?.state??"");
  return <Menu open={open} onOpenChange={setOpen}>
    <MenuTrigger ref={trigger} data-windows-menu="" aria-keyshortcuts="F10" aria-label={t.winMenu} title={t.winMenu+" (F10)"}
      render={<Button size="icon-sm" variant="ghost-muted"/>}>
      <Ellipsis/>{attention && <span className="win-dot"/>}
    </MenuTrigger>
    <MenuPopup align="end" className="win-menu" aria-label={t.winMenu}>
      <MenuGroup>
        <MenuGroupLabel><span className="win-version"><Monitor/>{t.winMenu}<bdi>{status.version}</bdi></span></MenuGroupLabel>
        <MenuItem data-windows-popout="" disabled={!target} onClick={()=>{
          if(!target || isStale())return;
          // No referrer, opener, draft, user-provided address or command.
          try {window.open(target,"_blank","noopener,noreferrer");setBlocked(false);}
          catch {setBlocked(true);}
        }}><ArrowUpRightFromSquare/><MenuItemLabel>{t.winWindow}</MenuItemLabel></MenuItem>
        {!target && <p className="win-hint">{t.winNeedChat}</p>}
        {blocked && <p role="alert" className="win-hint">{t.winWindowError}</p>}
        {classic && <MenuItem className="win-classic" onClick={classic}><ArrowUpRight/><MenuItemLabel>{t.openClassic}</MenuItemLabel></MenuItem>}
        <MenuItem onClick={()=>go({view:"settings",id:"window"})}><SlidersHorizontal/><MenuItemLabel>{t.winPreferences}</MenuItemLabel></MenuItem>
        <MenuItem data-windows-options="" onClick={bridge.options}><Settings2/><MenuItemLabel>{t.winOptions}</MenuItemLabel></MenuItem>
      </MenuGroup>
      <MenuSeparator/>
      <MenuItem data-windows-update="" onClick={()=>go({view:"settings",id:"window"})}>
        <UpdateLine status={status}/><MenuShortcut><ArrowUpRight/></MenuShortcut>
      </MenuItem>
    </MenuPopup>
  </Menu>;
}

export function WindowsSettings(){
  const {status,bridge}=use(WindowsContext);
  const t=useLabels();
  if(!bridge)return null;
  const check=status.update && (status.update.state==="current" || status.update.state==="failed");
  return <div data-pref="windows" className="win-panel">
    <SettingsSection title={t.winMenu} icon={<Monitor/>} description={t.winNotice}>
      <div className="win-row">
        <div>{t.winManage}</div>
        <Button size="sm" variant="outline" aria-label={t.winOptions} onClick={bridge.options}>
          <Settings2/>{t.winOptions}</Button>
      </div>
      <div className="win-row"><div>{t.winVersion}</div><bdi>{status.version}</bdi></div>
      <div className="win-row"><div>{t.winUpdate}<UpdateLine status={status}/></div>
        {check?<Button size="sm" data-windows-check="" variant="outline" onClick={bridge.check}>{t.winCheck}</Button>:
          status.update && ["ready","available"].includes(status.update.state) && <small>{t.winHelp}</small>}
      </div>
    </SettingsSection>
  </div>;
}

export function WindowsWarning(){
  const {failed}=use(WindowsContext);
  const t=useLabels();
  return failed?<p role="alert" className="preview-notice">{t.winUnavailable}</p>:null;
}
