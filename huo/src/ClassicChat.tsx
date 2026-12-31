import {useEffect,useState} from "react";
import {ArrowUpRight,RotateCcw} from "lucide-react";
import type {Slot} from "./Composer";
import type catalogue from "./catalogue.json";
import {mobileEntry} from "./mobileSession";
import {isStale,pilotRead,session,updateEvent} from "./pilotSession";
import {Button} from "./source/button";
import {Hint} from "./Controls";

export function pendingDraft(slot:Slot) {
  return !!(slot.value || slot.review || slot.quote || slot.files.length || slot.draft.conflict);
}

function hasDraft(slots:Map<string,Slot>) {
  for(const slot of slots.values()) if(pendingDraft(slot)) return true;
  return false;
}

export function useClassicChat(id:string|undefined,slots:Map<string,Slot>,t:typeof catalogue.en,filesPending?:()=>boolean) {
  const [changed,setChanged]=useState(isStale);
  const [protectedDraft,protect]=useState(false);
  useEffect(()=>{
    if(!session && !filesPending) return;
    const stale=()=>setChanged(true);
    function warn(event:BeforeUnloadEvent) {
      if((session && hasDraft(slots)) || filesPending?.()) {event.preventDefault();event.returnValue=true;}
    }
    const controller=new AbortController();
    const {signal}=controller;
    async function check() {
      if(document.hidden || isStale()) return;
      try {await pilotRead("/pilot/status",{signal});}
      catch {if(!signal.aborted && !isStale()) console.warn("Preview status unavailable");}
    }
    if(isStale()) stale();
    window.addEventListener(updateEvent,stale,{signal});
    window.addEventListener("beforeunload",warn,{signal});
    if(!session) return ()=>controller.abort();
    // The existing history refresh already checks the release on visibility changes.
    window.addEventListener("pageshow",e=>{if(e.persisted) void check();},{signal});
    return ()=>controller.abort();
  },[slots,filesPending]);
  if(!session) return;
  const thread=id && /^[\w-]{1,128}$/.test(id) ? id:"";
  function visit(path:string) {
    // The slot map also covers editors in background conversations. Never
    // serialise their contents or files to the URL or opt them into storage.
    if(hasDraft(slots) || filesPending?.()) {
      protect(true);
      window.open(path,"_blank","noopener,noreferrer");
    } else if(mobileEntry && history.state?.huoLayer){
      // Consume the menu entry so closing the popup cannot cancel this navigation.
      history.replaceState({...history.state,huoLayer:undefined},"");
      location.replace(path);
    } else location.assign(path);
  }
  const open=()=>visit("/chat"+(thread?"?thread="+thread+(mobileEntry?"&classic=1":""):""));
  const button=<Hint label={t.openClassic}>
      <Button data-classic-chat="" variant="ghost" size="sm" onClick={open}>
        <ArrowUpRight/><span className="classic-label">{t.classicChat}</span>
      </Button>
    </Hint>;
  const notice=(changed || protectedDraft) && <div role="alert" className="preview-notice">
      <span>{protectedDraft?(filesPending?.()?t.fileKeep:t.keepPreview):t.clientChanged}</span>
      {changed && <Button variant="ghost" size="sm" onClick={()=>{
        const route="/pilot/"+(thread?"?thread="+thread:"");
        if(hasDraft(slots) || filesPending?.()) visit(route);
        else location.reload();
      }}><RotateCcw/>{t.reopen}</Button>}
      {protectedDraft && <Button size="sm" variant="ghost" onClick={()=>protect(false)}>{t.close}</Button>}
    </div>;
  return {button,notice,open};
}
