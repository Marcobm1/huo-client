import {useEffect,useState} from "react";
import {ArrowUpRight,RotateCcw} from "lucide-react";
import type {Slot} from "./Composer";
import type catalogue from "./catalogue.json";
import {isStale,pilotRead,session,updateEvent} from "./pilotSession";
import {Button} from "./source/button";
import {Hint} from "./Controls";

function hasDraft(slots:Map<string,Slot>) {
  for(const s of slots.values()) if(s.value || s.quote || s.files.length || s.draft.conflict) return true;
  return false;
}

export function useClassicChat(id:string|undefined,slots:Map<string,Slot>,t:typeof catalogue.en) {
  const [changed,setChanged]=useState(isStale);
  const [protectedDraft,protect]=useState(false);
  useEffect(()=>{
    if(!session) return;
    const stale=()=>setChanged(true);
    function warn(event:BeforeUnloadEvent) {
      if(hasDraft(slots)) {event.preventDefault();event.returnValue=true;}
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
    // The existing history refresh already checks the release on visibility changes.
    window.addEventListener("pageshow",e=>{if(e.persisted) void check();},{signal});
    return ()=>controller.abort();
  },[slots]);
  if(!session) return;
  const thread=id && /^[\w-]{1,128}$/.test(id) ? id:"";
  function visit(path:string) {
    // The slot map also covers editors in background conversations. Never
    // serialise their contents or files to the URL or opt them into storage.
    if(hasDraft(slots)) {
      protect(true);
      window.open(path,"_blank","noopener,noreferrer");
    } else location.assign(path);
  }
  const button=<Hint label={t.openClassic}>
      <Button data-classic-chat="" variant="ghost" size="sm" onClick={()=>visit("/chat"+(thread?"?thread="+thread:""))}>
        <ArrowUpRight/><span className="classic-label">{t.classicChat}</span>
      </Button>
    </Hint>;
  const notice=(changed || protectedDraft) && <div role="alert" className="preview-notice">
      <span>{protectedDraft?t.keepPreview:t.clientChanged}</span>
      {changed && <Button variant="ghost" size="sm" onClick={()=>{
        const route="/pilot/"+(thread?"?thread="+thread:"");
        if(hasDraft(slots)) visit(route);
        else location.reload();
      }}><RotateCcw/>{t.reopen}</Button>}
      {protectedDraft && <Button size="sm" variant="ghost" onClick={()=>protect(false)}>{t.close}</Button>}
    </div>;
  return {button,notice};
}
