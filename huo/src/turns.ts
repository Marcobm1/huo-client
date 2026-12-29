import type {Worker} from "./details";

export type Agent="codex"|"claude-code"|"local";
export type BranchAction="fork"|"rewind"|"handoff";
export type Action=BranchAction|"send"|"queue"|"steer"|"stop"|"resume"|"now"|"remove"|"helper"|"stopHelper"|"switch"|"finish";
export type Item={id:string;text:string;attachmentId?:string};
export type TurnState={
  thread:string;revision:number;csrf:string;write:boolean;busy:boolean;chat:string;
  agent:Agent;owner:Agent;queue:Item[];helpers:Item[];relations?:Worker[];
  branches:{id:string;action:BranchAction;agent:Agent}[];branch:string;
  canFork:boolean;canRewind:boolean;canResume:boolean;canSteer:boolean;
};
export type Intent={action:Action;text:string;target:string;once:string;revision:number;files?:readonly File[]};
export type Transport={
  read:(thread:string,signal:AbortSignal)=>Promise<TurnState|null>;
  apply:(view:TurnState,request:Intent,signal:AbortSignal)=>Promise<void>;
  start?:()=>void;
  confirmed?:(thread:string,request:Intent,signal:AbortSignal)=>Promise<boolean>;
};
type Failure="turnDenied"|"turnStale"|"turnFailed"|"turnInvalid"|"turnUnknown";
export class Rejected extends Error {
  reason:Exclude<Failure,"turnUnknown">;
  constructor(reason:Rejected["reason"]){super(reason);this.reason=reason;}
}
export function allowed(v:TurnState,a:Action,target:string) {
  if (!v.write) return false;
  const idle=!v.busy && !v.queue.length;
  switch (a) {
    case "stop":case "finish":return v.busy;
    case "resume":return !v.busy && v.canResume;
    case "send":return idle && (!target || target==="local");
    case "queue":return v.busy;
    case "steer":return v.busy && v.canSteer;
    case "helper":return true;
    case "remove":case "now":return v.queue.some(item=>item.id===target);
    case "stopHelper":return v.helpers.some(item=>item.id===target);
    case "switch":return idle && target!==v.branch && (target==="main" || v.branches.some(b=>b.id===target));
    case "handoff":return idle && target!==v.owner && ["codex","claude-code"].includes(target);
    case "fork":return idle && v.canFork;
    case "rewind":return idle && v.canRewind;
    default:return false;
  }
}
type Pending={view:TurnState;request:Intent;ack?:()=>void};
type View={data?:TurnState|null;pending?:boolean;uncertain?:boolean;stale?:boolean;error?:Failure;changed:number};

// A session belongs to one thread for the lifetime of the tab. Navigating away
// never forgets an unconfirmed request or replays it on mount.
export class TurnSession {
  private view:View={changed:0};
  private request?:Pending;
  private attachments=new Map<string,readonly File[]>();
  files=(id?:string)=>id ? this.attachments.get(id):undefined;
  private active?:AbortController;
  private listeners=new Set<()=>void>();
  private source:Transport;
  private thread:string;
  constructor(source:Transport,thread:string){this.source=source;this.thread=thread;}
  subscribe=(notify:()=>void)=>{
    this.listeners.add(notify);
    return ()=>{this.listeners.delete(notify);};
  };
  snapshot=()=>this.view;
  private patch(update:Partial<View>){
    this.view={...this.view,...update};
    for (const listener of this.listeners) listener();
  }
  refresh=async()=>{
    this.active?.abort();
    const {signal}=this.active=new AbortController();
    try {
      const data=await this.source.read(this.thread,AbortSignal.any([signal,AbortSignal.timeout(15000)]));
      if(signal.aborted) return;
      const previous=this.view.data;
      if (previous && (!data || data.revision<previous.revision)) throw new Error("Old turn state");
      if (data && data.thread!==this.thread) throw new Error("Wrong thread");
      this.patch({data,stale:false});
    } catch {
      if(!signal.aborted) this.patch({stale:true});
    }
  };
  start=()=>{this.source.start?.();void this.refresh();};
  dismiss=()=>{if(!this.request)this.patch({error:undefined});};
  submit=(view:TurnState,action:Action,text="",target="",ack?:()=>void,files?:readonly File[])=>{
    if (this.request || this.view.pending || this.view.stale || this.view.data!==view ||
        !allowed(view,action,target)) return;
    if (["send","queue","steer","helper","handoff"].includes(action) &&
        (!text.trim() || Array.from(text).length>(action==="handoff"?2000:8000))) {
      this.patch({error:"turnInvalid"});
      return;
    }
    if(files?.length && (action!=="send" && action!=="queue" || files.length>10 ||
        files.reduce((total,file)=>total+file.size,0)>4*1024*1024)) {
      this.patch({error:"turnInvalid"});
      return;
    }
    const request={action,text,target,revision:view.revision,once:crypto.randomUUID(),...(files?.length?{files}:{})};
    this.request={view,request,ack};
    return this.deliver(this.request);
  };
  retry=()=>{
    if (this.request && this.view.uncertain && !this.view.pending && this.view.data?.write && !this.view.stale)
      return this.deliver(this.request);
  };
  private async deliver(p:Pending){
    this.patch({pending:true,uncertain:false,error:undefined});
    let error:Failure|undefined;
    try {
      await this.source.apply(p.view,p.request,AbortSignal.timeout(15000));
    } catch(e) {
      error=e instanceof Rejected ? e.reason : "turnUnknown";
    }
    if(error==="turnUnknown" && this.source.confirmed) {
      try {
        if(await this.source.confirmed(this.thread,p.request,AbortSignal.timeout(10000))) error=undefined;
      } catch {
        // The original result is still ambiguous. Keep the same intent for an explicit retry.
        error="turnUnknown";
      }
    }
    if (!error) {
      if(p.request.files) this.attachments.set(p.request.once,p.request.files);
      p.ack?.();
    }
    if (error!=="turnUnknown") this.request=undefined;
    this.patch({stale:true});
    await this.refresh();
    this.patch({pending:false,uncertain:error==="turnUnknown",error,changed:this.view.changed+1});
  }
}
