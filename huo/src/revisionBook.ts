import {isStale,session,updateEvent} from "./pilotSession.ts";

type View<D,E>={data?:D;busy?:boolean;error?:E};
type Options<R,D,E>={
  source:{request:(input:R,signal:AbortSignal)=>Promise<D>};
  read:Extract<R,{action:"read"}>;
  channel:string;
  failure:(cause:unknown)=>E;
  reset?:()=>void;
};

// Keep an in-flight write alive when the user changes pages. Only reads can
// be coalesced or repeated, and no broadcast can supply data or an action.
export class RevisionBook<R extends {action:string},D,E extends string> {
  private view:View<D,E>={};
  private listeners=new Set<()=>void>();
  private channel?:BroadcastChannel;
  private active?:AbortController;
  private dirty=false;
  private options:Options<R,D,E>;
  constructor(options:Options<R,D,E>){this.options=options;}
  subscribe=(notify:()=>void)=>{
    this.listeners.add(notify);
    return ()=>{this.listeners.delete(notify);};
  };
  get=()=>this.view;
  pending=()=>!!this.active;
  private publish(view:View<D,E>){
    this.view=view;
    for(const notify of this.listeners) notify();
  }
  private reset=()=>{
    this.active?.abort();
    this.active=undefined;
    this.dirty=false;
    this.channel?.close();
    this.channel=undefined;
    this.options.reset?.();
    this.publish({});
  };
  private invalidate=()=>{
    if(!this.listeners.size || document.hidden) return;
    if(this.active) this.dirty=true;
    else void this.run(this.options.read,this.view.error);
  };
  start=()=>{
    if(!session || isStale()) return this.reset;
    if(typeof BroadcastChannel!=="undefined"){
      try {
        this.channel=new BroadcastChannel("huo:pilot:"+this.options.channel+":"+session.digest);
        this.channel.onmessage=event=>{if(event.data==="invalidate") this.invalidate();};
      } catch {console.warn("Workspace sync unavailable. Refresh on focus.");}
    }
    window.addEventListener(updateEvent,this.reset);
    window.addEventListener("focus",this.invalidate);
    document.addEventListener("visibilitychange",this.invalidate);
    return ()=>{
      window.removeEventListener(updateEvent,this.reset);
      window.removeEventListener("focus",this.invalidate);
      document.removeEventListener("visibilitychange",this.invalidate);
      this.reset();
    };
  };
  refresh=()=>{void this.run(this.options.read);};
  write=(input:Exclude<R,{action:"read"}>)=>this.run(input);
  private async run(input:R,keep?:E):Promise<D|undefined>{
    if(this.active || isStale()) return;
    const controller=this.active=new AbortController();
    const writing=input.action!=="read";
    this.publish({data:this.view.data,busy:true,error:keep});
    let data:D|undefined;
    let error=keep;
    try {
      data=await this.options.source.request(input,controller.signal);
    } catch (cause) {
      error=this.options.failure(cause);
    }
    if(this.active!==controller || isStale()) return;
    this.active=undefined;
    this.publish({data:data??this.view.data,error});
    if(writing && data){
      try {this.channel?.postMessage("invalidate");}
      catch {console.warn("Workspace update could not notify other tabs.");}
    }
    if(this.dirty || writing && !data){
      this.dirty=false;
      void this.run(this.options.read,error);
    }
    return data;
  }
}
