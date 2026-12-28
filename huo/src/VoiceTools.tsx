import {useLayoutEffect,useRef,useState} from "react";
import {Mic,ScanLine,X} from "lucide-react";
import {VoiceInputPill} from "./source/VoiceInputPill";
import {useLabels} from "./controlsContext";
import {capture,denied,dictate} from "./voiceDevice";

type Action="dictateLocal"|"captureLocal";
type Issue="mediaDenied"|"voiceMissing"|"captureMissing";
type Props={thread:string;insert:(text:string)=>void;add:(files:File[])=>void;close:()=>void};

export function VoiceTools({thread,insert,add,close}:Props) {
  const t=useLabels();
  const request=useRef<AbortController|null>(null);
  const [active,setActive]=useState<Action>();
  const [issue,report]=useState<Issue>();

  function cancel() {
    request.current?.abort();
    request.current=null;
    setActive(undefined);
  }
  useLayoutEffect(()=>{
    cancel();
    report(undefined);
    window.addEventListener("pagehide",cancel);
    return ()=>{
      window.removeEventListener("pagehide",cancel);
      request.current?.abort();
    };
  },[thread]);

  async function begin(action:Action) {
    if (request.current) return;
    const controller=new AbortController();
    request.current=controller;
    const {signal}=controller;
    setActive(action);
    report(undefined);
    const voice=action==="dictateLocal";
    let result:string|File;
    try {
      result=voice ? await dictate(signal,document.documentElement.lang==="es"?"es-ES":"en-US") : await capture(signal);
    } catch (error) {
      if (!signal.aborted) report(denied(error)?"mediaDenied":voice?"voiceMissing":"captureMissing");
      return;
    } finally {
      if (!signal.aborted) {
        request.current=null;
        setActive(undefined);
      }
    }
    if (signal.aborted) return;
    close();
    if (typeof result==="string") insert(result);
    else add([result]);
  }

  if (active) return <VoiceInputPill size="compact">
    <span role="status">{active==="dictateLocal"?t.voiceListening:t.captureWaiting}</span>
    <button type="button" onClick={cancel}><X/>{t.cancelMedia}</button>
  </VoiceInputPill>;
  return <>
    <button type="button" onClick={()=>void begin("dictateLocal")}><Mic/>{t.dictateLocal}</button>
    <button type="button" onClick={()=>void begin("captureLocal")}><ScanLine/>{t.captureLocal}</button>
    {issue && <span role="alert">{t[issue]}</span>}
  </>;
}
