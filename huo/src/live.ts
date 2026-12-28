import {projectTools, type Message} from "./adapter.ts";

export type Session = {id:string; after:number};
export type Snapshot = {branch?:string; messages:Message[]; total?:number; session?:Session};
export type Cursor = {id:string; next:number};
export type Frame = {event:string; data:string; id?:string};
export type Feed = (cursor:Cursor|undefined,signal:AbortSignal,receive:(frame:Frame)=>void)=>Promise<void>;
export type Phase = "connected"|"connecting"|"reconnecting"|"error"|"idle";

// The same cursor survives wire retries. A different live session, or a new
// persisted boundary, starts from the saved snapshot instead.
export class Turn {
  id:string;
  next:number;
  text="";
  private tools=new Map<string,Record<string,unknown>>();
  constructor(session:Session) {
    this.id=session.id;
    this.next=session.after;
  }
  accept(frame:Frame) {
    if (frame.event==="ping") return "ping";
    if (frame.event==="idle") return "idle";
    if (frame.event!=="message") throw new Error("Unexpected chat frame");
    let e:Record<string,unknown>;
    try { e=JSON.parse(frame.data); } catch { throw new Error("Invalid chat frame"); }
    if (!e || typeof e.type!=="string" || typeof e.seq!=="number" || !Number.isSafeInteger(e.seq) ||
        e.seq<0 || e.seq===Number.MAX_SAFE_INTEGER || String(e.seq)!==frame.id ||
        (e.chat_id!==undefined && e.chat_id!==this.id)) throw new Error("Invalid event position");
    if (e.seq<this.next) return "duplicate";
    if (e.seq!==this.next) throw new Error("Missing chat event");
    let action="progress";
    if (e.type==="text") {
      const undo=e.undo??0;
      if (typeof e.text!=="string" || typeof undo!=="number" || !Number.isSafeInteger(undo) ||
          undo<0 || undo>this.text.length) throw new Error("Invalid text update");
      // Python counts Unicode code points. Walk only the corrected suffix,
      // including both UTF-16 units of any supplementary character.
      let end=this.text.length;
      for (let n=undo;n>0;n--) {
        if (!end) throw new Error("Invalid text update");
        const unit=this.text.charCodeAt(--end);
        if (unit>=0xdc00 && unit<=0xdfff && end && this.text.codePointAt(end-1)!>0xffff) end--;
      }
      if (end+e.text.length>4_194_304) throw new Error("Invalid text update");
      this.text=this.text.slice(0,end)+e.text;
      action="render";
    } else if (e.type==="tool" && typeof e.id==="string" && e.id && e.id.length<=300) {
      // Retain a bounded presentation snapshot only, never raw arguments.
      if (this.tools.has(e.id) || this.tools.size<512) {
        const tool:Record<string,unknown>={...this.tools.get(e.id),id:e.id};
        for (const key of ["name","title","status","kind"]) {
          if (typeof e[key]==="string") tool[key]=e[key].slice(0,256).replace(/[\u0000-\u001f\u007f]/g," ").trim();
        }
        this.tools.set(e.id,tool);
        action="render";
      }
    } else if (["done","closed","error","user"].includes(e.type)) {
      action="refresh";
    }
    this.next++;
    return action;
  }
  preview():Message|undefined {
    if (!this.text && !this.tools.size) return;
    const tools=Array.from(this.tools.values(),tool=>({
      ...tool,kind:"activity",title:tool.title || tool.name || tool.status || "…",
    }));
    return {role:"assistant",id:0,text:this.text,at:0,work:projectTools(tools)};
  }
}

// An EOF without an explicit idle frame is a lost transport. A watchdog also
// covers a socket which never closes after the machine wakes from sleep.
export function follow(feed:Feed,turn:Turn|undefined,receive:(frame:Frame)=>void,failed:()=>void) {
  let stopped=false, delay=500;
  let active:AbortController|undefined;
  let timer:ReturnType<typeof setTimeout>;
  function schedule() {
    clearTimeout(timer);
    active?.abort();
    failed();
    if (stopped) return;
    timer=setTimeout(connect,delay);
    delay=Math.min(delay*2,30_000);
  }
  function connect() {
    if (stopped) return;
    const controller=active=new AbortController();
    const {signal}=controller;
    function heartbeat() {
      clearTimeout(timer);
      timer=setTimeout(()=>{
        controller.abort();
        schedule();
      },40_000);
    }
    heartbeat();
    let idle=false;
    const cursor=turn && {id:turn.id,next:turn.next};
    void feed(cursor,signal,frame=>{
      if (signal.aborted || idle) return;
      receive(frame);
      if (signal.aborted) return;
      idle=!!turn && frame.event==="idle";
      if (idle) {
        clearTimeout(timer);
        controller.abort();
      } else {
        heartbeat();
        delay=500;
      }
    }).then(()=>{
      if (!signal.aborted) schedule();
    },()=>{
      if (!signal.aborted) schedule();
    });
  }
  connect();
  return ()=>{stopped=true;clearTimeout(timer);active?.abort();};
}
