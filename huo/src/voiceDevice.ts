// Web Speech implementations without an explicit on-device path may send audio
// off-device. Never start one, install a language pack or fall back to a server.
interface Recognition {
  processLocally:boolean;
  lang:string;
  onresult:null|((event:{results:ArrayLike<{isFinal:boolean;0:{transcript:string}}>})=>void);
  onerror:null|((event:{error:string})=>void);
  onend:null|(()=>void);
  start():void;
  abort():void;
}
interface Engine {
  new():Recognition;
  available(options:{langs:string[];processLocally:true}):Promise<string>;
}

export function denied(error:unknown) {
  return error instanceof Error && ["NotAllowedError","SecurityError","AbortError"].includes(error.name);
}

export async function dictate(signal:AbortSignal,lang:string,
  engine=(window as Window & {SpeechRecognition?:Engine;webkitSpeechRecognition?:Engine})) {
  signal.throwIfAborted();
  const Speech=engine.SpeechRecognition??engine.webkitSpeechRecognition;
  if (!Speech?.available || await Speech.available({langs:[lang],processLocally:true})!=="available")
    throw new Error("On-device speech unavailable");
  signal.throwIfAborted();
  const mic=new Speech();
  if (!("processLocally" in mic)) throw new Error("No local mode");
  mic.lang=lang;
  mic.processLocally=true;
  if (mic.processLocally!==true) throw new Error("Local mode refused");

  let timer:ReturnType<typeof setTimeout>|undefined;
  const waiting=new AbortController();
  try {
    return await new Promise<string>((resolve,reject)=>{
      signal.addEventListener("abort",()=>reject(signal.reason),{once:true,signal:waiting.signal});
      timer=setTimeout(()=>reject(new Error("Speech timed out")),60000);
      mic.onresult=({results})=>{
        const text=Array.from(results).filter(r=>r.isFinal).map(r=>r[0].transcript).join(" ").trim();
        if (text) resolve(text);
      };
      mic.onerror=({error})=>reject(["not-allowed","service-not-allowed"].includes(error)
        ? new DOMException("Microphone denied","NotAllowedError") : new Error("Speech unavailable"));
      mic.onend=()=>reject(new Error("No speech"));
      mic.start();
    });
  } finally {
    waiting.abort();
    clearTimeout(timer);
    mic.onresult=mic.onerror=mic.onend=null;
    mic.abort();
  }
}

// Huo HX-84: the browser's picker grants one frame. Release every track
// before encoding, even if the request outlives its composer or the video stalls.
export async function capture(signal:AbortSignal,media=navigator.mediaDevices) {
  signal.throwIfAborted();
  const options={video:{frameRate:5,cursor:"never"},audio:false,selfBrowserSurface:"exclude"};
  const stream=await media.getDisplayMedia(options);
  let canvas:HTMLCanvasElement;
  let video:HTMLVideoElement|undefined;
  try {
    signal.throwIfAborted();
    video=document.createElement("video");
    video.muted=true;
    video.srcObject=stream;
    await firstFrame(video,signal);
    signal.throwIfAborted();
    canvas=document.createElement("canvas");
    canvas.width=video.videoWidth;
    canvas.height=video.videoHeight;
    canvas.getContext("2d")!.drawImage(video,0,0);
  } finally {
    stream.getTracks().forEach(track=>track.stop());
    if (video) video.srcObject=null;
  }
  const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
  signal.throwIfAborted();
  if (!blob) throw new Error("Empty frame");
  return new File([blob],"capture.png",{type:"image/png"});
}

async function firstFrame(video:HTMLVideoElement,signal:AbortSignal) {
  let timer:number|undefined;
  let callback:number|undefined;
  const waiting=new AbortController();
  try {
    await new Promise<void>((resolve,reject)=>{
      const options={once:true,signal:waiting.signal};
      const fail=()=>reject(new Error("No frame"));
      signal.addEventListener("abort",()=>reject(signal.reason),options);
      video.addEventListener("error",fail,options);
      timer=window.setTimeout(fail,8000);
      if (video.requestVideoFrameCallback) callback=video.requestVideoFrameCallback(()=>resolve());
      else video.addEventListener("timeupdate",()=>resolve(),options);
      video.play().catch(reject);
    });
  } finally {
    waiting.abort();
    clearTimeout(timer);
    if (callback!==undefined) video.cancelVideoFrameCallback(callback);
  }
}
