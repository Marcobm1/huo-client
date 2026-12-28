import type {Message} from "./adapter";
import {allowed,Rejected,type Intent,type Transport,type TurnState} from "./turns.ts";

type Branch={data:TurnState;messages:Message[]};
// The portable entry has no network transport. Finish is an explicit action
// so the reader can try queueing, steering and stopping at their own pace.
export class SampleTurns implements Transport {
  private branches=new Map<string,Branch>();
  private current?:Branch;
  private held=false;
  private sequence=0;
  private last=100000;
  private receipts=new Map<string,string>();
  private seed:()=>Message[];
  constructor(seed:()=>Message[]){this.seed=seed;}
  get page(){return this.current;}
  start=()=>{
    if(this.current) return;
    this.current={data:{thread:"beacon",branch:"main",branches:[],agent:"codex",owner:"codex",
      revision:1,write:true,csrf:"",chat:"",busy:false,queue:[],helpers:[],canResume:false,
      canSteer:false,canFork:true,canRewind:true},messages:this.seed()};
    this.branches.set("main",this.current);
  };
  async read(thread:string,signal:AbortSignal){
    signal.throwIfAborted();
    return thread==="beacon" && this.current ? this.current.data:null;
  }
  async apply(view:TurnState,request:Intent,signal:AbortSignal) {
    signal.throwIfAborted();
    const {action,text,target,once,revision}=request;
    const saved=this.receipts.get(once),stamp=JSON.stringify(request);
    if(saved===stamp) return;
    const old=this.current;
    if(saved || !old || old.data!==view || revision!==view.revision || !allowed(view,action,target))
      throw new Rejected("turnStale");
    let data={...view},messages=old.messages;
    const key=()=>"example-"+(++this.sequence);
    const add=(role:Message["role"],value:string,attachmentId?:string)=>{
      messages=[...messages,{id:++this.last,role,text:value,attachmentId,at:Math.floor(Date.now()/1000)}];
    };
    const begin=(value:string,attachmentId?:string)=>{
      if(value) add("user",value,attachmentId);
      data.busy=true;data.chat=key();data.canResume=false;
    };
    switch(action) {
      case "send": data.agent=target==="local"?"local":data.owner;begin(text,request.files?once:undefined);break;
      case "queue":data.queue=[...data.queue,{id:key(),text,attachmentId:request.files?once:undefined}];break;
      case "steer":add("user",text);break;
      case "stop":this.held=!!data.queue.length;data.busy=false;data.canResume=true;break;
      case "resume":begin("");break;
      case "finish":
        add("assistant",text);
        data.busy=false;
        if(data.queue.length && !this.held) {
          const [first,...rest]=data.queue;
          data.queue=rest;
          begin(first.text,first.attachmentId);
        }
        break;
      case "remove":case "now":{
        const item=data.queue.find(i=>i.id===target)!;
        data.queue=data.queue.filter(i=>i!==item);
        if(!data.queue.length) this.held=false;
        if(action==="now") {
          if(data.canSteer) add("user",item.text,item.attachmentId);
          else {this.held=false;begin(item.text,item.attachmentId);}
        }
        break;
      }
      case "helper":data.helpers=[...data.helpers,{id:key(),text}];break;
      case "stopHelper":data.helpers=data.helpers.filter(i=>i.id!==target);break;
      case "switch":{
        const next=this.branches.get(target)!;
        data={...next.data,branches:view.branches};
        messages=next.messages;
        break;
      }
      case "handoff":case "fork":case "rewind":{
        if(view.branches.length>=16) throw new Rejected("turnInvalid");
        const owner=action==="handoff" ? target==="codex"?"codex":"claude-code":data.owner;
        const id=key();
        if(action==="handoff") {messages=[];add("user",text);}
        else {
          const role=action==="fork"?"assistant":"user";
          const at=messages.map(m=>m.role).lastIndexOf(role);
          messages=messages.slice(0,at+(action==="fork"?1:0));
        }
        data={...data,owner,agent:owner,branch:id,helpers:[],chat:"",canResume:false,
          branches:[...data.branches,{id,action,agent:owner}]};
        break;
      }
    }
    data.revision=view.revision+1;
    data.canSteer=data.busy && data.agent==="codex";
    data.canFork=messages.some(m=>m.role==="assistant");
    data.canRewind=messages.some(m=>m.role==="user");
    this.current={data,messages};
    this.branches.set(data.branch,this.current);
    this.receipts.set(once,stamp);
  }
}
