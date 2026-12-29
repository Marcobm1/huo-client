import {InboxFailure,type InboxRequest,type InboxSnapshot,type InboxWorkspace} from "./inboxWorkspace.ts";
import {createThreadNotificationGate} from "./source/inboxNotifications.ts";
import {isStale,session,updateEvent} from "./pilotSession.ts";

type View={data?:InboxSnapshot;busy?:boolean;error?:"conflict"|"failed";alert?:boolean};
type Mutation=Exclude<InboxRequest,{action:"read"}>;
const idle={attention:null,requestId:null,settled:false,completedAt:null,backgroundWake:false};

// A wake-up is never a command. Only the authenticated snapshot can supply rows,
// and only a successful compare-and-set can raise the shared notification.
export class InboxBook {
  private source:InboxWorkspace;
  private view:View={};
  private listeners=new Set<()=>void>();
  private channel?:BroadcastChannel;
  private controller?:AbortController;
  private wake?:ReturnType<typeof setTimeout>;
  private fallback?:ReturnType<typeof setInterval>;
  private dirty=false;
  private gate=createThreadNotificationGate<string>(()=>{void this.claim();});
  constructor(source:InboxWorkspace){this.source=source;}
  subscribe=(notify:()=>void)=>{this.listeners.add(notify);return ()=>{this.listeners.delete(notify);};};
  get=()=>this.view;
  private update(patch:Partial<View>){
    this.view={...this.view,...patch};
    for(const notify of this.listeners) notify();
  }
  close=()=>this.update({alert:false});
  private changed=()=>{
    this.controller?.abort();
    this.controller=undefined;
    this.dirty=false;
    this.channel?.close();
    this.channel=undefined;
    clearTimeout(this.wake);
    clearInterval(this.fallback);
    this.gate.clear();
    this.update({data:undefined,busy:false,error:"failed",alert:false});
  };
  private onVisible=()=>{
    if(!document.hidden) this.refresh();
  };
  start=()=>{
    if(session) {
      // Only a build-scoped invalidation crosses tabs. A message carries no item or action.
      if(typeof BroadcastChannel!=="undefined") {
        try {
          this.channel=new BroadcastChannel("huo:pilot:inbox:"+session.digest);
          this.channel.onmessage=event=>{if(event.data==="invalidate") this.refresh();};
        } catch {
          console.warn("Inbox sync channel unavailable. Using periodic refresh.");
        }
      }
      if(!this.channel) this.fallback=setInterval(this.onVisible,15000);
      window.addEventListener(updateEvent,this.changed);
    }
    document.addEventListener("visibilitychange",this.onVisible);
    window.addEventListener("focus",this.onVisible);
    window.addEventListener("pageshow",this.onVisible);
    this.refresh();
    return ()=>{
      document.removeEventListener("visibilitychange",this.onVisible);
      window.removeEventListener("focus",this.onVisible);
      window.removeEventListener("pageshow",this.onVisible);
      window.removeEventListener(updateEvent,this.changed);
      this.changed();
    };
  };
  private publish(data:InboxSnapshot){
    clearTimeout(this.wake);
    const until=Math.min(...data.items.filter(row=>row.until>data.now).map(row=>row.until));
    if(Number.isFinite(until)) this.wake=setTimeout(this.refresh,until-data.now+1);
    this.update({data,alert:this.view.alert && data.items.some(row=>row.id==="arrival" && !row.seen)});
  }
  private offer(){
    const data=this.view.data;
    if(document.hidden || !data || data.claimed || !data.items.some(row=>row.id==="arrival" && !row.seen)) return;
    this.gate.observe("arrival",idle,{...idle,settled:true,completedAt:1},
      {quiet:false,archived:false,snoozed:false});
  }
  private async claim(){
    const data=this.view.data;
    if(!data || document.hidden) return;
    if(await this.request({action:"claim",revision:data.revision})) this.update({alert:true});
    else this.gate.clear();
  }
  refresh=()=>{
    if(isStale()) return;
    if(this.controller) this.dirty=true;
    else void this.request({action:"read"});
  };
  send=(input:Mutation)=>this.request(input);
  private async request(input:InboxRequest):Promise<boolean>{
    const write=input.action!=="read";
    if(this.view.busy) return false;
    // A user operation supersedes a refresh, never another operation.
    if(this.controller) {this.controller.abort();this.dirty=true;}
    const controller=this.controller=new AbortController();
    const {signal}=controller;
    if(write) this.update({busy:true,error:undefined});
    let success=false;
    try {
      const data=await this.source.request(input,signal);
      if(signal.aborted) return false;
      this.publish(data);
      if(write) this.channel?.postMessage("invalidate");
      success=true;
      return true;
    } catch(error) {
      if(signal.aborted) return false;
      const conflict=error instanceof InboxFailure && error.status===409;
      if(conflict && write) this.dirty=true;
      if(!conflict || input.action!=="claim") this.update({error:conflict?"conflict":"failed"});
      return false;
    } finally {
      if(!signal.aborted) {
        this.controller=undefined;
        if(write) this.update({busy:false});
        if(this.dirty) {this.dirty=false;this.refresh();}
        else if(success) this.offer();
      }
    }
  }
  retry=()=>{if(isStale()) return;this.update({error:undefined});this.refresh();};
}
