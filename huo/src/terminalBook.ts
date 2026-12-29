import {TerminalFailure,type TerminalAction,type TerminalEntry,type TerminalSnapshot,type TerminalThread,
  type TerminalWorkspace} from "./terminalWorkspace.ts";
import {createDefaultThreadTerminalUiState,cycleTerminal,newThreadTerminal,reconcileThreadTerminalSessionIds,
  setThreadActiveTerminal,setThreadTerminalHeight,splitThreadTerminal,type ThreadTerminalUiState} from "./source/terminalLayout.ts";

export type Direction="horizontal"|"vertical";
type Failure="termFailed"|"termRefused"|"termRefresh";
type State={layout:ThreadTerminalUiState;data?:TerminalSnapshot;busy?:"read"|TerminalAction["action"];error?:Failure};
type Size={cols:number;rows:number};

export function recall(history:string[],current:string,position:number,step:1|-1){
  const next=Math.max(0,Math.min(history.length,position+step));
  return {position:next,text:history[next]??current};
}

export function dimensions(width:number,height:number,cellWidth:number,cellHeight:number):Size {
  const count=(space:number,unit:number,min:number,max:number)=>
    Math.max(min,Math.min(max,Math.floor(space/unit)||min));
  return {cols:count(width,cellWidth,20,500),rows:count(height,cellHeight,4,300)};
}

// The UI may unmount when a thread is backgrounded. A submitted operation
// still belongs to the originating thread. Re-entering can only read.
export class TerminalBook {
  private view:State={layout:createDefaultThreadTerminalUiState()};
  private source:TerminalWorkspace;
  private thread:TerminalThread;
  private listeners=new Set<()=>void>();
  private reading?:AbortController;
  private sizes=new Map<string,Size>();
  readonly drafts=new Map<string,string>();
  constructor(thread:TerminalThread,source:TerminalWorkspace){
    this.thread=thread;
    this.source=source;
  }
  get=()=>this.view;
  subscribe=(notify:()=>void)=>{
    this.listeners.add(notify);
    return ()=>{this.listeners.delete(notify);};
  };
  private update(patch:Partial<State>){
    this.view={...this.view,...patch};
    this.listeners.forEach(fn=>fn());
  }
  pending=()=>Boolean(this.view.busy && this.view.busy!=="read" && this.view.busy!=="size") ||
    [...this.drafts.values()].some(Boolean);
  hide=()=>{
    this.detach();
    this.update({layout:{...this.view.layout,terminalOpen:false}});
  };
  show=()=>{
    this.update({layout:{...this.view.layout,terminalOpen:true}});
  };
  detach=()=>{
    this.sizes.clear();
    if(this.reading){
      this.reading.abort();
      this.reading=undefined;
      this.update({busy:undefined});
    }
  };
  height=(value:number)=>this.update({layout:setThreadTerminalHeight(this.view.layout,value)});
  activate=(id:string)=>{
    const layout=setThreadActiveTerminal(this.view.layout,id);
    if(layout!==this.view.layout) this.update({layout});
  };
  cycle=(forward:boolean)=>{
    const next=cycleTerminal(this.view.layout,forward?"next":"previous");
    if(next) this.activate(next);
  };
  private fail(error:unknown){
    this.sizes.clear();
    const status=error instanceof TerminalFailure?error.status:0;
    this.update({busy:undefined,error:status===409?"termRefresh":[401,403,404].includes(status)?"termRefused":"termFailed"});
  }
  private accept(data:TerminalSnapshot,split?:Direction|"new",anchor?:string){
    const previous=this.view.layout,ids=data.terminals.map(t=>t.id);
    let layout=previous;
    if(split){
      const id=ids.find(key=>!previous.terminalIds.includes(key));
      if(!id) throw new Error("Missing created terminal");
      layout=split==="new"?newThreadTerminal(layout,id):splitThreadTerminal(setThreadActiveTerminal(layout,anchor!),id,split);
    }
    layout=reconcileThreadTerminalSessionIds(layout,ids,previous.terminalIds);
    for(const id of this.drafts.keys()) if(!ids.includes(id)) this.drafts.delete(id);
    this.update({layout:{...layout,terminalOpen:previous.terminalOpen},data,busy:undefined,error:undefined});
  }
  refresh=async()=>{
    if(this.view.busy && this.view.busy!=="read") return;
    this.detach();
    const reader=this.reading=new AbortController();
    this.update({busy:"read"});
    try {
      const data=await this.source.read(this.thread,reader.signal);
      if(!reader.signal.aborted){
        this.accept(data);
        this.drain();
      }
    } catch(error) {
      if(!reader.signal.aborted) this.fail(error);
    } finally {
      if(this.reading===reader) this.reading=undefined;
    }
  };
  async act(action:TerminalAction,split?:Direction):Promise<boolean>{
    const {busy,data,error,layout}=this.view;
    if(busy || !data || error || !layout.terminalOpen) return false;
    this.update({busy:action.action});
    try {
      const next=await this.source.act(data,action);
      if(action.action==="input" && this.drafts.get(action.id)===action.text) this.drafts.delete(action.id);
      this.accept(next,action.action==="open"?split??"new":undefined,layout.activeTerminalId);
      this.drain();
      return true;
    } catch(error){
      this.fail(error);
      return false;
    }
  }
  measure(entry:TerminalEntry,size:Size){
    if(entry.ended || this.view.error || !this.view.layout.terminalOpen) return;
    this.sizes.set(entry.id,size);
    this.drain();
  }
  private drain(){
    if(this.view.busy || this.view.error) return;
    for(const [id,size] of this.sizes){
      this.sizes.delete(id);
      const entry=this.view.data?.terminals.find(t=>t.id===id);
      if(!entry || entry.ended || (entry.cols===size.cols && entry.rows===size.rows)) continue;
      void this.act({action:"size",id,...size});
      return;
    }
  }
}
