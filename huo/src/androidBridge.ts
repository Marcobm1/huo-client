type Listener=(event:{data:unknown})=>void;
export type AndroidPort={
  postMessage(text:string):void;
  addEventListener(type:"message",listener:Listener):void;
  removeEventListener?(type:"message",listener:Listener):void;
};

const states=["current","checking","available","downloading","ready","installing","failed","off"] as const;
export type AndroidState={
  version:string;
  update?:{state:typeof states[number];version:string;percent:number;error:""};
};

export function readAndroidState(raw:unknown):AndroidState|undefined {
  if(typeof raw!=="string" || raw.length>8192)return;
  let message;
  try {message=JSON.parse(raw);}
  catch {return;}
  if(message?.shell!=="android" || message.os!=="android")return;
  const {version,update}=message;
  // Gradle emits 0.1.<run> and appends -debug for development builds.
  if(typeof version!=="string" || version.length>40 || !/^\d+(?:\.\d+){0,3}(?:-debug)?$/.test(version))return;
  if(!Object.hasOwn(message,"update"))return {version};
  if(!update || !states.includes(update.state) || typeof update.version!=="string" ||
     !/^[0-9A-Za-z.+-]{0,40}$/.test(update.version) || typeof update.error!=="string" ||
     !Number.isInteger(update.percent) || update.percent<0 || update.percent>100)return;
  // Keep the release label accepted by Release.kt, never native diagnostics.
  return {version,update:{state:update.state,version:update.version,percent:update.percent,error:""}};
}

type Look={dark:boolean;bar:string};
type Command=({do:"look"} & Look) | {do:"viewing";link:string} | {do:"options"|"check"};

export function connectAndroid(port:AndroidPort,onState:(state:AndroidState)=>void,onError:()=>void) {
  let closed=false;
  let connected=false;
  let canCheck=false;
  function retire(failed:boolean){
    if(closed)return;
    closed=true;
    try {port.removeEventListener?.("message",receive);}
    catch {failed=true;}
    if(failed)onError();
  }
  function receive(event:{data:unknown}){
    if(closed)return;
    const state=readAndroidState(event?.data);
    if(!state)return;
    connected=true;
    canCheck=!!state.update && ["current","available","ready","failed"].includes(state.update.state);
    onState(state);
  }
  function send(message:Command){
    if(closed || !connected)return;
    try {port.postMessage(JSON.stringify(message));}
    catch {retire(true);}
  }
  try {
    port.addEventListener("message",receive);
    port.postMessage('{"do":"hello"}');
  } catch {retire(true);}
  return {
    look({dark,bar}:Look){
      if(typeof dark==="boolean" && typeof bar==="string" && /^#[0-9a-f]{6}$/i.test(bar))
        send({do:"look",dark,bar});
    },
    viewing(thread:string|undefined){
      const known=thread==="pilot-a" || thread==="pilot-b" || thread==="pilot-empty";
      send({do:"viewing",link:known ? "/chat?thread="+thread : ""});
    },
    options(){send({do:"options"});},
    check(){if(canCheck)send({do:"check"});},
    close(){retire(false);}
  };
}
