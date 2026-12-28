import {accountAgents,type AccountAgent,type AccountResult,type AccountSource,type Target} from "./accounts.ts";

export type Session=AccountResult|{state:"idle"|"checking"|"error";quota?:never};
export type Pair=Record<Target,Session>;
export const targets=["pc","sandbox"] as const;
type Snapshot=Record<AccountAgent,Pair>;
const idle=():Pair=>({pc:{state:"idle"},sandbox:{state:"idle"}});
export function busy(row:Pair) {
  return targets.some(target=>row[target].state==="checking");
}

// A provider can be retried as soon as its own pair finishes. No read is
// scheduled on construction, navigation, focus, reconnection or a timer.
export class AccountScan {
  private snapshot:Snapshot={codex:idle(),"claude-code":idle(),gemini:idle()};
  private pending=new Map<string,AbortController>();
  private total=0;
  private listeners=new Set<()=>void>();
  private source:AccountSource;
  constructor(source:AccountSource) { this.source=source; }
  read=()=>this.snapshot;
  subscribe=(notify:()=>void)=>{
    this.listeners.add(notify);
    return ()=>{this.listeners.delete(notify);};
  };
  private publish(snapshot:Snapshot) {
    this.snapshot=snapshot;
    this.listeners.forEach(notify=>notify());
  }
  progress() {
    return this.total ? 100*(1-this.pending.size/this.total) : 0;
  }
  check(agent?:AccountAgent) {
    const agents=agent ? [agent] : accountAgents;
    if (agents.some(id=>busy(this.snapshot[id]))) return;
    const next={...this.snapshot};
    for (const id of agents) next[id]={pc:{state:"checking"},sandbox:{state:"checking"}};
    // A retry can overlap a slower provider. Count only outstanding targets
    // and the new batch, excluding previous results from the progress bar.
    for (const id of agents) for (const target of targets) this.probe(id,target);
    this.total=this.pending.size;
    this.publish(next);
  }
  private probe(id:AccountAgent,target:Target) {
    const key=id+"/"+target;
    const controller=new AbortController();
    this.pending.set(key,controller);
    const finish=(session:Session)=>{
      clearTimeout(timer);
      if (this.pending.get(key)!==controller) return;
      this.pending.delete(key);
      this.publish({...this.snapshot,[id]:{...this.snapshot[id],[target]:session}});
    };
    const timer=setTimeout(()=>{
      controller.abort();
      finish({state:"error"});
    },15000);
    controller.signal.addEventListener("abort",()=>clearTimeout(timer),{once:true});
    this.source.read(id,target,controller.signal).then(finish,()=>finish({state:"error"}));
  }
  cancel() {
    if (!this.pending.size) return;
    const next={...this.snapshot};
    for (const id of accountAgents) for (const target of targets) {
      const key=id+"/"+target;
      const task=this.pending.get(key);
      if (!task) continue;
      this.pending.delete(key);
      task.abort();
      next[id]={...next[id],[target]:{state:"idle"}};
    }
    this.publish(next);
  }
}
