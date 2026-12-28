import {useEffect,useLayoutEffect,useReducer,useRef,useState} from "react";
import {Missing,type Message} from "./adapter";
import type {readAhead} from "./historyState";
import {follow,Turn,type Feed,type Phase,type Snapshot} from "./live";
import {ownStream} from "./ownership";
import {stitch} from "./recovery";

export function useWorkspace(feed:Feed|undefined,reload:()=>void) {
  const [phase,setPhase]=useState<Phase>("connecting");
  const [threads,refreshThreads]=useReducer(v=>v+1,0);
  const [tasks,refreshTasks]=useReducer(v=>v+1,0);
  useEffect(()=>{
    if (!feed) return;
    let pending:number|undefined,chats=false,resources=false,visible=false;
    // Invalidation bursts often contain both approvals and chats. Refresh the
    // relevant views once per batch. A heartbeat never reloads any data.
    function change(name:string) {
      if (name==="down") {setPhase("reconnecting");return;}
      setPhase("connected");
      if (name==="pulse") return;
      chats ||= ["chats","marks","approvals","ready"].includes(name);
      resources ||= ["tasks","ready"].includes(name);
      pending ??= window.setTimeout(()=>{
        pending=undefined;
        if (chats) {reload(); refreshThreads();}
        if (resources) refreshTasks();
        chats=resources=false;
      },50);
    }
    const stop=ownStream("workspace",publish=>follow(feed,undefined,frame=>{
      if (frame.event!=="message" || !["ready","tasks","marks","approvals","chats","pulse"].includes(frame.data)) {
        throw new Error("Invalid workspace change");
      }
      publish(frame.data);
    },()=>publish("down")),change,shown=>{
      if (!shown) {
        clearTimeout(pending);
        pending=undefined;
        setPhase("idle");
      } else if (visible) change("ready");
      visible=true;
    });
    return ()=>{clearTimeout(pending);stop();};
  },[feed,reload]);
  return {phase,threads,tasks};
}

type ReadStatus="loading"|"missing"|"unavailable"|"ready";
type View={phase:Phase; preview?:Message; syncing?:boolean; peer?:boolean};
type Cache={tail?:Snapshot;older?:Message[]};

export function useTranscript(thread:string,history:ReturnType<typeof readAhead>,cache:Cache,
    feed:Feed|undefined,revision:number,covered:boolean,branch?:string) {
  const [status,setStatus]=useState<ReadStatus>("loading");
  const [page,setPage]=useState<Snapshot>();
  const [view,setView]=useState<View>({phase:"idle"});
  const [stale,setStale]=useState(false);
  const [interrupted,setInterrupted]=useState(false);
  const [attempt,retry]=useReducer(v=>v+1,0);
  const current=useRef<Snapshot|undefined>(undefined);
  const active=useRef<Turn|undefined>(undefined);
  useEffect(()=>()=>{if (!cache.older?.length) cache.tail=undefined;},[cache]);

  useEffect(()=>{
    const controller=new AbortController();
    const {signal}=controller;
    const previous=current.current;
    if (!previous) setStatus("loading");
    async function read() {
      const incoming=await (previous || branch ? history.fresh : history.read)(thread,signal);
      signal.throwIfAborted();
      if (branch && incoming.branch!==branch) throw new Error("Conversation version changed");
      const last=previous ?? (cache.older?.length ? cache.tail : undefined);
      const next=feed ? await stitch(thread,last,incoming,history.older,signal) : incoming;
      signal.throwIfAborted();
      if (last && next.messages[0]?.id!==last.messages[0]?.id) cache.older=undefined;
      const session=next.session, old=previous?.session;
      if (old?.id!==session?.id || old?.after!==session?.after) {
        setInterrupted(!!old && !!active.current?.text && old.id!==session?.id &&
          previous?.messages.at(-1)?.id===next.messages.at(-1)?.id);
        setView({phase:session ? "connecting":"idle"});
      }
      current.current=next;
      if (feed) cache.tail=next;
      setPage(next);
      setStatus("ready");
      setStale(false);
    }
    void read().catch(error=>{
      if (signal.aborted) return;
      // The reader can keep navigating and typing through a failed refresh.
      if (previous) setStale(true);
      else setStatus(error instanceof Missing ? "missing":"unavailable");
    });
    return ()=>controller.abort();
  },[history,thread,cache,attempt,revision,feed,branch]);

  const id=page?.session?.id, after=page?.session?.after;
  useLayoutEffect(()=>{
    if (!feed || !id || after===undefined || covered) return;
    const turn=active.current=new Turn({id,after});
    let leader=false;
    let paint:number|undefined;
    function draw() {
      if (paint!==undefined) return;
      paint=requestAnimationFrame(()=>{
        paint=undefined;
        setInterrupted(false);
        setView({phase:"connected",preview:turn.preview()});
      });
    }
    const stop=ownStream("chat:"+id,publish=>{
      leader=true;
      setView({phase:"connecting",preview:turn.preview()});
      const disconnect=follow(feed,turn,frame=>{
        const action=turn.accept(frame);
        if (action==="idle" || action==="refresh") {
          cancelAnimationFrame(paint??0);
          paint=undefined;
          setView({phase:"connected",syncing:true,preview:turn.preview()});
          // Saved history is authoritative, including user turns and corrections.
          publish(action);
        } else if (action==="render" || action==="ping" || action==="progress") draw();
      },()=>publish("down"));
      return ()=>{
        disconnect();
        cancelAnimationFrame(paint??0);
        paint=undefined;
        leader=false;
      };
    },event=>{
      if (event==="down") {
        cancelAnimationFrame(paint??0);
        paint=undefined;
        setView({phase:"reconnecting",preview:turn.preview()});
        retry();
      } else if (event==="idle" || event==="refresh") retry();
    },shown=>{
      if (shown && !leader) setView({phase:"idle",peer:true});
    });
    return ()=>{stop();active.current=undefined;};
  },[feed,thread,id,after,covered]);
  return {page,status,retry,stale,view,interrupted};
}
