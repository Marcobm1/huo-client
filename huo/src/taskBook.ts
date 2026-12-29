import {TaskFailure,type TaskRequest,type TaskSnapshot,type TaskWorkspace} from "./taskWorkspace.ts";
import {isStale,session,updateEvent} from "./pilotSession.ts";

type View={data?:TaskSnapshot;busy?:boolean;error?:"tkConflict"|"tkError"};
type Write=Exclude<TaskRequest,{action:"read"}>;

// Keep an in-flight write alive when the user changes pages. Only reads can
// be coalesced or repeated, and no broadcast can supply data or an action.
export class TaskBook {
  private view:View={};
  private listeners=new Set<()=>void>();
  private channel?:BroadcastChannel;
  private active?:AbortController;
  private dirty=false;
  private source:TaskWorkspace;
  constructor(source:TaskWorkspace){this.source=source;}
  subscribe=(notify:()=>void)=>{
    this.listeners.add(notify);
    return ()=>{this.listeners.delete(notify);};
  };
  get=()=>this.view;
  pending=()=>!!this.active;
  private publish(view:View){
    this.view=view;
    for(const notify of this.listeners) notify();
  }
  private reset=()=>{
    this.active?.abort();
    this.active=undefined;
    this.dirty=false;
    this.channel?.close();
    this.channel=undefined;
    this.publish({});
  };
  private invalidate=()=>{
    if(!this.listeners.size || document.hidden) return;
    if(this.active) this.dirty=true;
    else void this.run({action:"read"},this.view.error);
  };
  start=()=>{
    if(session && !isStale()){
      if(typeof BroadcastChannel!=="undefined"){
        try {
          this.channel=new BroadcastChannel("huo:pilot:tasks:"+session.digest);
          this.channel.onmessage=event=>{if(event.data==="invalidate") this.invalidate();};
        } catch {console.warn("Task sync unavailable. Refresh on focus.");}
      }
      window.addEventListener(updateEvent,this.reset);
      window.addEventListener("focus",this.invalidate);
      document.addEventListener("visibilitychange",this.invalidate);
    }
    return ()=>{
      window.removeEventListener(updateEvent,this.reset);
      window.removeEventListener("focus",this.invalidate);
      document.removeEventListener("visibilitychange",this.invalidate);
      this.reset();
    };
  };
  refresh=()=>{void this.run({action:"read"});};
  write=(input:Write)=>this.run(input);
  private async run(input:TaskRequest,keep?:View["error"]):Promise<TaskSnapshot|undefined>{
    if(this.active || isStale()) return;
    const controller=this.active=new AbortController();
    const writing=input.action!=="read";
    this.publish({data:this.view.data,busy:true,error:keep});
    let data:TaskSnapshot|undefined;
    let error=keep;
    try {
      data=await this.source.request(input,controller.signal);
    } catch (cause) {
      error=cause instanceof TaskFailure && cause.status===409 ? "tkConflict" : "tkError";
    }
    if(this.active!==controller || isStale()) return;
    this.active=undefined;
    this.publish({data:data??this.view.data,error});
    if(writing && data){
      try {this.channel?.postMessage("invalidate");}
      catch {console.warn("Task update could not notify other tabs.");}
    }
    if(this.dirty || writing && !data){
      this.dirty=false;
      void this.run({action:"read"},error);
    }
    return data;
  }
}
