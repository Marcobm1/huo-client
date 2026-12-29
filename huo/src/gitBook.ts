import {GitFailure,type GitAction,type GitWorkspace,type GitProject,type GitState,type GitTarget} from "./gitWorkspace.ts";

type View={
  state?:GitState;
  target:GitTarget;
  busy?:GitAction["action"]|"read";
  error?:"gitStale"|"gitRefused"|"gitError";
};

// One room per project, shared between its chat strip and the Git page. A late
// reply can only update its own room. No command is retried or queued.
export class GitRoom {
  private view:View={target:"local"};
  private readonly drafts=new Map<string,string>();
  private readonly listeners=new Set<()=>void>();
  private reader?:AbortController;
  private interrupted=false;
  open=()=>{
    if(this.interrupted || (!this.view.state && !this.view.error)) void this.refresh();
  };
  readonly project:GitProject;
  private readonly source:GitWorkspace;
  constructor(project:GitProject,source:GitWorkspace) {
    this.project=project;
    this.source=source;
  }
  subscribe=(notify:()=>void)=>{
    this.listeners.add(notify);
    return ()=>{
      this.listeners.delete(notify);
      if(!this.listeners.size && this.reader){
        this.interrupted=true;
        this.reader.abort();
        this.reader=undefined;
        this.view={...this.view,busy:undefined};
      }
    };
  };
  get=()=>this.view;
  private publish(view:View) {
    this.view=view;
    this.listeners.forEach(fn=>fn());
  }
  pending=()=>this.drafts.size>0 || (!!this.view.busy && this.view.busy!=="read");
  draft=(key:string)=>this.drafts.get(key)??"";
  edit(key:string,text:string){
    if(text) this.drafts.set(key,text);
    else this.drafts.delete(key);
  }
  choose(target:GitTarget){
    if(!this.view.busy && !this.view.error && this.view.state?.[target]) this.publish({...this.view,target});
  }
  private failed(error:unknown) {
    const status=error instanceof GitFailure ? error.status : 0;
    this.publish({...this.view,busy:undefined,error:status===409?"gitStale":
      [400,403,422].includes(status)?"gitRefused":"gitError"});
  }
  refresh=async()=>{
    if(this.view.busy) return;
    this.interrupted=false;
    const controller=this.reader=new AbortController();
    this.publish({...this.view,busy:"read"});
    try {
      const state=await this.source.read(this.project,controller.signal);
      if(!controller.signal.aborted) this.publish({state,target:state.copy?this.view.target:"local"});
    } catch(error) {
      if(!controller.signal.aborted) this.failed(error);
    } finally {
      if(this.reader===controller) this.reader=undefined;
    }
  };
  async apply(revision:string,target:GitTarget,input:GitAction) {
    const view=this.view;
    if(view.busy || view.error || view.state?.revision!==revision || target!==view.target) return;
    const branch=view.state[target]?.branch;
    if(!branch) return;
    this.publish({...view,busy:input.action});
    try {
      const state=await this.source.act(this.project,revision,target,input);
      if(input.action==="commit") this.drafts.delete(target+":"+branch);
      this.publish({state,target:input.action==="copy"?"copy":state.copy?target:"local"});
    } catch(error) { this.failed(error); }
  }
}

export class GitBook {
  private readonly rooms:Record<GitProject,GitRoom>;
  constructor(source:GitWorkspace) {
    this.rooms={atlas:new GitRoom("atlas",source),beacon:new GitRoom("beacon",source),folder:new GitRoom("folder",source)};
  }
  room=(project:GitProject)=>this.rooms[project];
  pending=()=>Object.values(this.rooms).some(room=>room.pending());
}
