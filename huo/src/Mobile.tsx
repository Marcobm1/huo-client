import {createContext,use,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from "react";
import {ArrowUpRight,Bell,CloudOff,Ellipsis,MonitorSmartphone,Settings2,Smartphone,X} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {Menu,MenuGroupLabel,MenuGroup,MenuItem,MenuItemLabel,MenuPopup,MenuTrigger} from "./source/menu";
import {SettingsSection} from "./source/settingsLayout";
import {useSidebar} from "./source/sidebar";
import {connectAndroid,type AndroidPort,type AndroidState} from "./androidBridge";
import {installMobileViewport} from "./mobileViewport";
import {noticeTarget} from "./mobileLinks";
import {acknowledge,mobileEntry} from "./mobileSession";
import {isStale,updateEvent} from "./pilotSession";
import {hex} from "./shellColor";
import {UpdateLine} from "./Windows";
import type {Place} from "./routes";

type Connection=ReturnType<typeof connectAndroid>;
type Mobile={active:boolean;ack?:typeof acknowledge;status?:AndroidState;bridge?:Connection;error?:"mobShellError"|"mobWorkerError"};
export const MobileContext=createContext<Mobile>({active:false});

export function MobileHost({children}:{children:ReactNode}){
  const [state,set]=useState<Mobile>({active:mobileEntry});
  useLayoutEffect(()=>{
    if(!mobileEntry || isStale())return;
    const cleanup=installMobileViewport();
    const events=new AbortController();
    const {signal}=events;
    let connection:Connection|undefined;
    function stop(){
      events.abort();
      connection?.viewing(undefined);
      connection?.close();
      cleanup();
    }
    function fail(){
      if(!signal.aborted)set({active:true,error:"mobShellError"});
    }
    window.addEventListener(updateEvent,()=>{stop();set({active:false});},{signal});
    try {
      const port=(window as Window & {HuoShell?:AndroidPort}).HuoShell;
      if(port && typeof port.postMessage==="function" && typeof port.addEventListener==="function"){
        connection=connectAndroid(port,status=>{
          // WebView can reply synchronously, before the connection has been assigned.
          queueMicrotask(()=>{if(!signal.aborted && connection)set(old=>({...old,status,bridge:connection}));});
        },fail);
      }
    } catch {fail();}
    const unavailable=()=>{if(!signal.aborted)set(old=>({...old,error:"mobWorkerError"}));};
    // Only the disposable mobile origin grants this. Keep Huo's existing worker
    // and share target, without caching a transcript or subscribing to push.
    try {
      if(navigator.serviceWorker)void navigator.serviceWorker.register("/sw.js",{scope:"/"}).catch(unavailable);
      else unavailable();
    } catch {unavailable();}
    return stop;
  },[]);
  const bridge=state.bridge;
  useEffect(()=>{
    if(!bridge)return;
    const paint=()=>{
      const bar=hex(getComputedStyle(document.body).backgroundColor);
      if(bar)bridge.look({dark:window.huoAppearance.value().dark,bar});
      else set(old=>({...old,error:"mobShellError"}));
    };
    paint();
    return window.huoAppearance.subscribe(paint);
  },[bridge]);
  return <MobileContext value={state.active?{...state,ack:acknowledge}:state}>{children}</MobileContext>;
}

type Go=(next:Place)=>void;

export function MobileMenu({go,classic,access}:{go:Go;classic?:()=>void;access:boolean}){
  const {active,status,bridge}=use(MobileContext);
  const t=useLabels();
  const [open,setOpen]=useState(false);
  useMobileLayer(active && open?()=>setOpen(false):undefined);
  if(!active)return null;
  return <Menu open={open} onOpenChange={setOpen}>
    <MenuTrigger aria-label={t.mobTitle} data-mobile-menu="" render={<Button size="icon-sm" variant="ghost-muted"/>}><Ellipsis/></MenuTrigger>
    <MenuPopup align="end" className="win-menu" aria-label={t.mobTitle}>
      <MenuGroup>
        <MenuGroupLabel><span className="win-version"><Smartphone/>{status?t.mobNative:t.mobWeb}<bdi>{status?.version}</bdi></span></MenuGroupLabel>
        {classic && <MenuItem className="win-classic" onClick={classic}><ArrowUpRight/><MenuItemLabel>{t.openClassic}</MenuItemLabel></MenuItem>}
        {access && <MenuItem data-mobile-access="" onClick={()=>go({view:"settings",id:"access"})}><MonitorSmartphone/><MenuItemLabel>{t.mobAccess}</MenuItemLabel></MenuItem>}
        <MenuItem data-mobile-settings="" onClick={()=>go({view:"settings",id:"window"})}><Settings2/><MenuItemLabel>{t.winPreferences}</MenuItemLabel></MenuItem>
        {bridge && <MenuItem data-android-options="" onClick={bridge.options}><Bell/><MenuItemLabel>{t.mobOptions}</MenuItemLabel></MenuItem>}
      </MenuGroup>
    </MenuPopup>
  </Menu>;
}

export function MobileSettings(){
  const {active,status,bridge}=use(MobileContext);
  const t=useLabels();
  const [sharing,setSharing]=useState(false);
  useEffect(()=>{
    if(!active || bridge || !navigator.serviceWorker)return;
    const sw=navigator.serviceWorker;
    const changed=()=>setSharing(!!sw.controller);
    sw.addEventListener("controllerchange",changed);
    changed();
    return ()=>sw.removeEventListener("controllerchange",changed);
  },[active,bridge]);
  if(!active)return null;
  return <div data-pref="mobile" className="win-panel">
    <SettingsSection title={status?t.mobNative:t.mobWeb} icon={<Smartphone/>} description={status?t.mobNativeDesc:t.mobWebDesc}>
      {status && bridge?<><div className="win-row"><div>{t.winVersion} <bdi>{status.version}</bdi></div>
        <Button size="sm" variant="outline" onClick={bridge.options}><Settings2/>{t.mobOptions}</Button>
      </div>
      <div className="win-row"><div>{t.winUpdate}<UpdateLine status={status} legacy={t.mobLegacy}/></div>
        {status.update && ["current","failed"].includes(status.update.state) &&
          <Button size="sm" data-android-check="" variant="outline" onClick={bridge.check}>{t.winCheck}</Button>}
      </div></>:<div className="win-row"><span>{t.mobShare}</span><span>{sharing?t.mobReady:t.mobWorkerError}</span></div>}
    </SettingsSection>
  </div>;
}

export function MobileEvents({thread,go,reload}:{thread?:string;go:Go;reload:()=>void}){
  const {active,bridge,error}=use(MobileContext);
  const t=useLabels();
  const [offline,setOffline]=useState(!navigator.onLine);
  const [notice,show]=useState<ReturnType<typeof noticeTarget>>();
  useEffect(()=>{
    if(!active)return;
    const controller=new AbortController();
    const {signal}=controller;
    const visible=()=>bridge?.viewing(document.hidden?undefined:thread);
    const wake=()=>{
      visible();
      setOffline(!navigator.onLine);
      if(!document.hidden && navigator.onLine && !isStale())reload();
    };
    visible();
    document.addEventListener("visibilitychange",visible,{signal});
    window.addEventListener("pagehide",()=>bridge?.viewing(undefined),{signal});
    window.addEventListener("pageshow",e=>{if(e.persisted)wake();},{signal});
    window.addEventListener("online",wake,{signal});
    window.addEventListener("offline",()=>setOffline(true),{signal});
    if(!bridge)navigator.serviceWorker?.addEventListener("message",e=>{
      if(!e.source || e.source!==navigator.serviceWorker.controller || document.hidden || isStale())return;
      const next=noticeTarget(e.data);
      if(next && next.chat!==thread)show(next);
    },{signal});
    return ()=>controller.abort();
  },[active,bridge,thread,reload]);
  useEffect(()=>{if(bridge || notice?.chat===thread)show(undefined);},[bridge,thread,notice]);
  if(!active)return null;
  return <>{error && <p className="preview-notice" role="alert">{t[error]}</p>}
    {offline && <div role="status" className="mob-line"><CloudOff/>{t.mobOffline}</div>}
    {notice && !bridge && <div className="mob-line" role="status" data-mobile-notice="">
      <Bell/><bdi>{notice.title || t.mobNotice}</bdi>
      <Button variant="ghost" size="sm" onClick={()=>{go({view:"chat",id:notice.chat});show(undefined);}}>{t.mobOpen}</Button>
      <Button variant="ghost" size="icon-sm" aria-label={t.close} onClick={()=>show(undefined)}><X/></Button>
    </div>}
  </>;
}

// WebView calls goBack(). Put one history step above the current route
// while a covering pane is open. An actual navigation consumes that step.
export function MobileBack({close}:{close?:()=>void}){
  const {active}=use(MobileContext);
  const {openMobile,setOpenMobile,isMobile}=useSidebar();
  useMobileLayer(active?(close??(isMobile && openMobile?()=>setOpenMobile(false):undefined)):undefined);
  return null;
}

function useMobileLayer(close?:()=>void){
  const dismiss=useRef(close);
  dismiss.current=close;
  const covered=!!close;
  useLayoutEffect(()=>{
    if(!covered)return;
    const marker=crypto.randomUUID();
    history.pushState({...history.state,huoLayer:marker},"");
    function back(){dismiss.current?.();}
    window.addEventListener("popstate",back,{once:true});
    return ()=>{
      window.removeEventListener("popstate",back);
      if(history.state?.huoLayer===marker)history.back();
    };
  },[covered]);
}
