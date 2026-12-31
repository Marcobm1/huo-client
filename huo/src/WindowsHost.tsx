import {useEffect,useRef,useState,type ReactNode} from "react";
import {isStale,session,updateEvent} from "./pilotSession";
import {connectWindows,type WindowsPort,type WindowsState} from "./windowsBridge";
import {WindowsContext} from "./Windows";

// Only the signed-in entry imports this module. The portable copy never
// discovers a host, even if a browser extension defines the same global.
function discover(){
  const url=new URL(location.href);
  if(!session || isStale() || window!==window.top || location.protocol!=="http:" ||
    url.username || url.password || location.pathname!=="/pilot/" ||
    !document.querySelector('meta[name="huo-windows"][content="1"]'))return;
  const port=(window as Window & {HuoShell?:WindowsPort}).HuoShell;
  if(typeof port?.postMessage==="function" && typeof port.addEventListener==="function")return port;
}

// Chromium may serialize a token as oklch or color(srgb ...). Sample that
// one CSS color into sRGB for the shell's #rrggbb contract.
function hex(css:string){
  const pixel=document.createElement("canvas");
  pixel.width=pixel.height=1;
  const ctx=pixel.getContext("2d");
  if(!ctx || !CSS.supports("color",css))return;
  ctx.fillStyle=css;
  ctx.fillRect(0,0,1,1);
  const [r,g,b,a]=ctx.getImageData(0,0,1,1).data;
  if(a===255)return "#"+[r,g,b].map(n=>n.toString(16).padStart(2,"0")).join("");
}

export function WindowsHost({children}:{children:ReactNode}){
  const channel=useRef<ReturnType<typeof connectWindows>|undefined>(undefined);
  const [status,setStatus]=useState<WindowsState>();
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    function stop(){
      channel.current?.close();
      channel.current=undefined;
      setStatus(undefined);
    }
    function fail(){
      stop();
      setFailed(true);
    }
    try {
      const port=discover();
      if(!port)return;
      channel.current=connectWindows(port,setStatus,fail);
    } catch {fail();return;}
    function retire(){
      // Stop suppressing notifications for a chat that can no longer refresh.
      channel.current?.viewing(undefined);
      stop();
    }
    window.addEventListener(updateEvent,retire);
    return ()=>{
      window.removeEventListener(updateEvent,retire);
      channel.current?.close();
      channel.current=undefined;
    };
  },[]);
  const bridge=status && channel.current;
  useEffect(()=>{
    if(!bridge)return;
    const root=document.documentElement;
    const store=window.huoAppearance;
    const query=matchMedia("(min-width:768px)");
    const paint=()=>{
      try {
        const bar=hex(getComputedStyle(document.body).backgroundColor);
        const ink=hex(getComputedStyle(document.body).color);
        // Use the desired height, not the native overlay's rounded response.
        // Echoing that height can grow the bar at fractional Windows zoom.
        const high=parseFloat(getComputedStyle(root).getPropertyValue("--workspace-topbar-height"));
        if(!bar || !ink || !Number.isFinite(high))throw Error("Missing title bar tokens");
        bridge.look({dark:store.value().dark,bar,ink,high});
      } catch {setFailed(true);}
    };
    paint();
    const off=store.subscribe(paint);
    query.addEventListener("change",paint);
    return ()=>{off();query.removeEventListener("change",paint);};
  },[bridge]);
  return <WindowsContext value={status && bridge?{status,bridge,failed}:{failed}}>{children}</WindowsContext>;
}
