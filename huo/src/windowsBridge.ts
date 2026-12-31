import {address} from "./routes.ts";

export type WindowsPort = {
  postMessage(text:string):void;
  addEventListener(type:"message",listener:(event:{data:unknown})=>void):void;
};

const states=["current","checking","available","downloading","ready","installing","failed","off"] as const;
export type WindowsState = {
  version:string;
  update?:{state:typeof states[number];version:string;percent:number;error:string};
};

function version(value:unknown):value is string {
  return typeof value==="string" && value.length<=64 &&
    /^\d+(?:\.\d+){0,3}(?:-[a-zA-Z0-9.-]+)?(?:\+[a-zA-Z0-9.-]+)?$/.test(value);
}

export function readWindowsState(raw:unknown):WindowsState|undefined {
  if(typeof raw!=="string" || raw.length>8192) return;
  let message;
  try { message=JSON.parse(raw); }
  catch { return; }
  if(message?.shell!=="desktop" || message.os!=="windows" || !version(message.version)) return;
  if(!Object.hasOwn(message,"update")) return {version:message.version};
  const update=message.update;
  if(!update || !states.includes(update.state) || (update.version!=="" && !version(update.version)) ||
     !Number.isInteger(update.percent) || update.percent<0 || update.percent>100 ||
     typeof update.error!=="string") return;
  // The updater may include a URL or a local path. The UI translates the state alone.
  return {version:message.version,update:{
    state:update.state,version:update.version,percent:update.percent,error:""
  }};
}

function pilotChat(thread:string|undefined) {
  return thread==="pilot-a" || thread==="pilot-b" || thread==="pilot-empty";
}

export function pilotPopout(origin:string,thread:string):string|undefined {
  if(!pilotChat(thread) || typeof origin!=="string" || origin.length>64) return;
  // Require a serialized origin, excluding URL aliases, credentials and paths.
  const match=/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::([1-9]\d{0,4}))?$/.exec(origin);
  if(!match || match[1]==="80" || Number(match[1])>65535) return;
  return origin+address({view:"chat",id:thread},true);
}

type Look={dark:boolean;bar:string;ink:string;high:number};
const colour=(value:string)=>typeof value==="string" && /^#[0-9a-f]{6}$/i.test(value);

export function connectWindows(port:WindowsPort,onState:(state:WindowsState)=>void,onError:()=>void) {
  let closed=false;
  let connected=false;
  let canCheck=false;
  function send(message:Record<string,unknown>) {
    if(closed || !connected) return;
    try { port.postMessage(JSON.stringify(message)); }
    catch { onError(); }
  }
  function receive(event:{data:unknown}) {
    if(closed) return;
    const state=readWindowsState(event?.data);
    if(!state) return;
    connected=true;
    canCheck=!!state.update && ["current","available","ready","failed"].includes(state.update.state);
    onState(state);
  }
  try {
    port.addEventListener("message",receive);
    port.postMessage('{"do":"hello"}');
  }
  catch { closed=true; onError(); }
  return {
    look({dark,bar,ink,high}:Look) {
      if(typeof dark==="boolean" && colour(bar) && colour(ink) && Number.isFinite(high))
        send({do:"look",dark,bar,ink,high:Math.round(Math.max(28,Math.min(96,high)))});
    },
    viewing(thread:string|undefined) {
      send({do:"viewing",link:pilotChat(thread) ? "/chat?thread="+thread : ""});
    },
    options(){ send({do:"options"}); },
    check(){ if(canCheck) send({do:"check"}); },
    // The preload exposes no removal API, so retire the listener in place.
    close(){ closed=true; }
  };
}
