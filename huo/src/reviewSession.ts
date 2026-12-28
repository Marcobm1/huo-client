import {offered,Outdated,Refused,type Decision,type DecisionSource,type Review} from "./decisions.ts";

type Status="decisionOld"|"decisionDenied"|"decisionUnknown"|"decisionSaved"|"decisionStopped";
type State={review?:Review|null;stale?:boolean;status?:Status;pending?:boolean;stopping?:boolean};
const empty:State={};

// One instance per mounted parent. The inspector and composer share its
// revision and submit locks. Late replies cannot target another parent.
export class ReviewSession {
  private transport:DecisionSource;
  private thread:string;
  private state=empty;
  private readers=new Set<()=>void>();
  private active?:AbortController;
  private lifetime=new AbortController();
  constructor(transport:DecisionSource,thread:string) {
    this.transport=transport;
    this.thread=thread;
  }
  subscribe=(notify:()=>void)=>{
    this.readers.add(notify);
    if (this.lifetime.signal.aborted) this.lifetime=new AbortController();
    return ()=>{
      this.readers.delete(notify);
      if (!this.readers.size) {
        this.active?.abort();
        this.lifetime.abort();
        this.state=empty;
      }
    };
  };
  snapshot=()=>this.state;
  private patch(next:Partial<State>) {
    this.state={...this.state,...next};
    for (const notify of this.readers) notify();
  }
  private reading?:Promise<void>;
  refresh=()=>this.reading=this.read();
  private async read() {
    if (this.lifetime.signal.aborted) return;
    this.active?.abort();
    const {signal}=this.active=new AbortController();
    const timer=setTimeout(()=>{if(!signal.aborted){this.active?.abort();this.patch({stale:true});}},15000);
    try {
      const review=await this.transport.read(this.thread,signal);
      if (signal.aborted) return;
      const previous=this.state.review;
      if (previous && review && review.revision<previous.revision) throw new Outdated();
      this.patch({review,stale:false,...(previous && previous.chat!==review?.chat ? {status:undefined}:{})});
    } catch {
      if (!signal.aborted) this.patch({stale:true});
    } finally {clearTimeout(timer);}
  }
  submit=async(review:Review,decision:Decision)=>{
    const stop=decision.kind==="cancel";
    const {signal}=this.lifetime;
    if (signal.aborted || this.state.review!==review || this.state.stopping ||
        (!stop && (this.state.pending || this.state.stale)) || !offered(review,decision)) return;
    const lock=stop ? "stopping":"pending";
    this.patch({[lock]:true,status:undefined});
    let status:Status;
    try {
      await this.transport.apply(review,decision,AbortSignal.any([signal,AbortSignal.timeout(15000)]));
      status=stop ? "decisionStopped":"decisionSaved";
    } catch (error) {
      status=error instanceof Refused ? "decisionDenied" : error instanceof Outdated ? "decisionOld":"decisionUnknown";
    }
    if (signal.aborted) return;
    // Never replay a POST. Even after an uncertain result, read the current
    // session before another decision. Stop can run while a decision is pending.
    let current=this.refresh();
    // An event may supersede this read while its response is in transit.
    while (true) {
      await current;
      if (signal.aborted) return;
      if (!this.reading || this.reading===current) break;
      current=this.reading;
    }
    const announce=this.state.review?.chat===review.chat &&
      (stop || (!this.state.stopping && this.state.status!=="decisionStopped"));
    this.patch({[lock]:false,...(announce ? {status}:{})});
  };
  clear=()=>this.patch({status:undefined});
}
