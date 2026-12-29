import type {Message} from "./adapter";
import type {Worker} from "./details";
import {allowed,Rejected,type Agent,type Intent,type Item,type Transport,type TurnState} from "./turns.ts";

type Branch={data:TurnState;messages:Message[];from:Agent;helperLog:Item[]};

function helper({id,text}:Item,active:boolean):Worker {
  return {id,title:Array.from(text).slice(0,80).join(""),agent:"",model:"",status:active?"working":"stopped",
    request:text,summary:"",decision:"",pull:null,added:0,removed:0,lineage:{
      kind:"helper",execution:active?"running":"stopped",report:active?"pending":"none",
      messages:[{role:"user",text}],
    }};
}

// Mirror Beacon's currentRow. Only the selected version exposes its own transcript.
const models={codex:"Astra","claude-code":"Opus",local:"Local"};
function version({id,action}:TurnState["branches"][number],branch:Branch,selected:boolean):Worker {
  const {data,messages,from}=branch;
  const status=data.busy?"working":data.canResume?"stopped":"idle";
  return {id:"version-"+id,title:action[0].toUpperCase()+action.slice(1)+" "+id,
    agent:data.agent,model:models[data.agent],status,request:selected && action==="handoff"?messages[0].text:"",
    summary:"",decision:"",pull:null,added:0,removed:0,lineage:{
      kind:action,execution:status==="working"?"running":status,report:"none",from,to:data.owner,branch:id,
      messages:selected ? messages.slice(-48).filter(m=>m.text).map(({role,text})=>({role,text})) : [],
    }};
}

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
      revision:1,write:true,csrf:"",chat:"",busy:false,queue:[],helpers:[],relations:[],canResume:false,
      canSteer:false,canFork:true,canRewind:true},messages:this.seed(),from:"codex",helperLog:[]};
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
    let data={...view},messages=old.messages,from=old.from,helperLog=old.helperLog;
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
      case "helper":{
        // Match the server fixture and Baton's per-conversation helper history.
        if(data.helpers.length>=2 || helperLog.length>=60) throw new Rejected("turnInvalid");
        const entry={id:key(),text:text.trim()};
        data.helpers=[...data.helpers,entry];
        helperLog=[...helperLog,entry];
        break;
      }
      case "stopHelper":data.helpers=data.helpers.filter(i=>i.id!==target);break;
      case "switch":{
        const next=this.branches.get(target)!;
        data={...next.data,branches:view.branches};
        messages=next.messages;from=next.from;helperLog=next.helperLog;
        break;
      }
      case "handoff":case "fork":case "rewind":{
        if(view.branches.length>=16) throw new Rejected("turnInvalid");
        const owner=action==="handoff" ? target==="codex"?"codex":"claude-code":data.owner;
        const id=key();
        from=data.owner;helperLog=[];
        if(action==="handoff") {messages=[];add("user",text.replaceAll("\r\n","\n").trim());}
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
    this.current={data,messages,from,helperLog};
    this.branches.set(data.branch,this.current);
    data.relations=[
      ...helperLog.map(entry=>helper(entry,data.helpers.some(h=>h.id===entry.id))),
      ...data.branches.map(b=>version(b,this.branches.get(b.id)!,b.id===data.branch)),
    ];
    this.receipts.set(once,stamp);
  }
}
