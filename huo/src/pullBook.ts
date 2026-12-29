import {PullFailure,type Detail,type PullAction,type PullKind,type PullWorkspace,type Summary,type Verdict} from "./pullWorkspace.ts";

type Failure="prStale"|"prRefused"|"prUnknown"|"prError";
type Snapshot<T>={data?:T;pending?:"load"|PullAction["action"];error?:Failure};

// Each open list and each detail own their reads. A detached view can drop
// a read, but its submitted action must finish in the original item.
class Resource<T> {
  private view:Snapshot<T>={};
  private request?:AbortController;
  private listeners=new Set<()=>void>();
  private readonly read:(signal:AbortSignal)=>Promise<T>;
  constructor(read:(signal:AbortSignal)=>Promise<T>){this.read=read;}
  get=()=>this.view;
  subscribe=(notify:()=>void)=>{
    this.listeners.add(notify);
    return ()=>{
      this.listeners.delete(notify);
      if(!this.listeners.size && this.request){
        this.request.abort();
        this.request=undefined;
        this.view={data:this.view.data};
      }
    };
  };
  set(view:Snapshot<T>){
    this.view=view;
    this.listeners.forEach(fn=>fn());
  }
  load=async()=>{
    if(this.view.pending && this.view.pending!=="load") return;
    this.request?.abort();
    const controller=this.request=new AbortController();
    this.set({data:this.view.data,pending:"load"});
    try {
      const data=await this.read(controller.signal);
      if(!controller.signal.aborted) this.set({data});
    } catch {
      if(!controller.signal.aborted) this.set({error:"prError"});
    } finally {
      if(this.request===controller) this.request=undefined;
    }
  };
  open=()=>{if(!this.view.pending && !this.view.error) void this.load();};
  update(change:(data:T)=>T){
    const {pending,data}=this.view;
    if(data) this.set({...this.view,data:change(data)});
    if(pending==="load") void this.load();
  }
}

export type Draft={comment:string;review:string;event:Verdict;head:string};
export type Pane="overview"|"comments"|"checks"|"reviews";

export class PullBook {
  private readonly source:PullWorkspace;
  readonly lists:Record<PullKind,Resource<Summary[]>>;
  private items=new Map<number,Resource<Detail>>();
  private drafts=new Map<number,Draft>();
  readonly panes=new Map<number,Pane>();
  readonly filters:Record<PullKind,{search:string;state:"open"|"closed"|"all"}>={
    pr:{search:"",state:"all"},issue:{search:"",state:"all"},
  };
  constructor(source:PullWorkspace){
    this.source=source;
    this.lists={pr:new Resource(signal=>source.list("pr",signal)),issue:new Resource(signal=>source.list("issue",signal))};
  }
  item(number:number){
    let item=this.items.get(number);
    if(!item){
      item=new Resource(signal=>this.source.read(number,signal));
      this.items.set(number,item);
    }
    return item;
  }
  draft(one:Detail){
    let draft=this.drafts.get(one.number);
    if(!draft){
      draft={comment:"",review:"",event:"comment",head:one.sha};
      this.drafts.set(one.number,draft);
    }
    if(draft.head!==one.sha && !draft.review) {
      draft.head=one.sha;
      draft.event="comment";
    }
    return draft;
  }
  pending=()=>[...this.drafts.values()].some(d=>d.comment || d.review) ||
    [...this.items.values()].some(r=>r.get().pending && r.get().pending!=="load");

  async act(one:Detail,input:PullAction){
    const item=this.item(one.number);
    const view=item.get();
    // A modal binds to the version that opened it, even across a refresh.
    if(view.pending || view.error || view.data!==one) return;
    item.set({data:one,pending:input.action});
    try{
      const data=await this.source.act(one,input);
      const draft=this.draft(data);
      if(input.action==="review"){draft.event="comment";draft.review="";}
      if(input.action==="comment") draft.comment="";
      this.lists[data.kind].update(rows=>rows.map(row=>row.number===data.number?data:row));
      item.set({data});
    } catch(error){
      const code=error instanceof PullFailure?error.status:0;
      item.set({data:one,error:code===409?"prStale":[400,403,422].includes(code)?"prRefused":"prUnknown"});
    }
  }
}
