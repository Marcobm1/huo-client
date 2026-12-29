import {intake} from "./intake.ts";
import type {Participant,Proposal} from "./debateIntent.ts";
import {sampleCatalogue} from "./sampleModels.ts";
import {isProvider} from "./models.ts";

export type Plan={
  topic:string;people:Participant[];moderator:number;mode:"council"|"open_floor";
  turns:number;rounds:number;confirm_cost:boolean;
};
export type Run=Omit<Plan,"confirm_cost"> & {
  id:string;once:string;state:"running"|"synthesizing"|"failed"|"done"|"stopped";
  entries:{speaker:number;text:string}[];summary:string;
};
export type Board={
  thread:string;branch:string;agent:string;csrf:string;revision:number;write:boolean;runs:Run[];
};
export type Action=({action:"start";agent:string}&Plan)|{action:"stop"|"retry";id:string};
export type DebateSource={
  read:(thread:string,branch:string,agent:string)=>Promise<Board>;
  prepare:(board:Board,words:string)=>Promise<Proposal>;
  apply:(board:Board,action:Action,once:string)=>Promise<Board>;
  step?:(board:Board,lines:string[],finish:boolean)=>Board;
};

export function plan(proposal:Proposal):Plan {
  const people=proposal.people.slice();
  while(people.length<Math.max(2,proposal.slots)) people.push({provider:"",model:""});
  return {topic:proposal.topic,people,mode:"council",moderator:0,turns:6,rounds:1,
    ...proposal.settings,confirm_cost:false};
}
export function lookup({provider,model}:Participant) {
  return isProvider(provider) ? sampleCatalogue(provider).find(m=>m.id===model && !m.disabled):undefined;
}
export function duplicate({people}:Plan) {
  return people.some((p,i)=>p.model && people.slice(0,i).some(q=>q.provider===p.provider && q.model===p.model));
}
export function metered({people}:Plan) {
  return people.some(p=>p.provider==="opencode" && p.model && !p.model.startsWith("opencode-go/"));
}
export function questionIssue(text:string) {
  if(text.length>12000) return "hallLimit";
  const checked=intake(text);
  if(typeof checked==="string" || checked.hidden) return "hallSensitive";
}
export function valid(p:Plan) {
  const {topic,people,moderator,turns,rounds,mode}=p;
  return !!topic.trim() && !questionIssue(topic) && people.length>=2 && people.length<=4 &&
    people.every(person=>{
      const model=lookup(person);
      return model && (!person.effort || model.efforts.includes(person.effort));
    }) && !duplicate(p) && (!metered(p) || p.confirm_cost===true) &&
    Number.isInteger(moderator) && !!people[moderator] && ["council","open_floor"].includes(mode) &&
    Number.isInteger(turns) && turns>=2 && turns<=30 && Number.isInteger(rounds) && rounds>=0 && rounds<=3;
}
export const total=(run:Run)=>run.mode==="council" ? (run.rounds+1)*run.people.length : run.turns;
export const running=(run:Run)=>run.state==="running" || run.state==="synthesizing";

type Failure="hallUnavailable"|"turnStale"|"turnDenied"|"hallActive"|"hallLimit"|"hallSensitive";
export class DebateError extends Error {
  reason:Failure;
  constructor(reason:Failure) {super(reason);this.reason=reason;}
}
type State={board?:Board;busy?:boolean;error?:Failure};
type Receipt={once:string;accepted:()=>void};

// A room belongs to a draft slot. A late reply can only acknowledge that
// exact edit, even if another branch is on screen when the reply arrives.
export class DebateRoom {
  readonly source:DebateSource;
  readonly thread:string;
  readonly branch:string;
  private agent:string;
  private state:State={};
  private listeners=new Set<()=>void>();
  private reading=false;
  private again=false;
  private receipt?:Receipt;
  private writeError?:Failure;
  constructor(source:DebateSource,thread:string,branch:string,agent:string) {
    this.source=source;this.thread=thread;this.branch=branch;this.agent=agent;
  }
  get=()=>this.state;
  subscribe=(notify:()=>void)=>{
    this.listeners.add(notify);
    return ()=>{this.listeners.delete(notify);};
  };
  private update(patch:Partial<State>) {
    this.state={...this.state,...patch};
    this.listeners.forEach(f=>f());
  }
  private accept(board:Board) {
    if(board.thread!==this.thread || board.branch!==this.branch ||
        board.revision<(this.state.board?.revision??0)) throw new DebateError("turnStale");
    const receipt=this.receipt;
    if(receipt && board.runs.some(run=>run.once===receipt.once)) {
      this.receipt=undefined;
      this.writeError=undefined;
      receipt.accepted();
    }
    this.update({board,error:this.writeError});
  }
  private fail(error:unknown) {
    this.update({error:error instanceof DebateError ? error.reason:"hallUnavailable"});
  }
  refresh=async()=>{
    if(this.reading || this.state.busy) {this.again=true;return;}
    this.reading=true;
    const before=this.state.board;
    try {
      const board=await this.source.read(this.thread,this.branch,this.agent);
      if(before===this.state.board && !this.state.busy) {
        this.accept(board);
        if(this.receipt) {
          this.receipt=undefined;
          this.fail(new DebateError("hallUnavailable"));
        }
      }
    } catch(error) {
      if(before===this.state.board && !this.state.busy) this.fail(error);
    } finally {
      this.reading=false;this.flush();
    }
  };
  private flush() {
    if(this.again) {this.again=false;void this.refresh();}
  }
  dismiss=()=>{this.writeError=undefined;this.update({error:undefined});};
  retry=async()=>{
    this.dismiss();
    await this.refresh();
  };
  async prepare(words:string,review:boolean,current:()=>boolean,accepted:()=>void) {
    const {board,busy}=this.state;
    if(busy) return;
    if(this.receipt) {await this.retry();return;}
    if(!board?.write) {this.fail(new DebateError(board?"turnDenied":"hallUnavailable"));return;}
    if(board.runs.some(running)) {this.fail(new DebateError("hallActive"));return;}
    const issue=questionIssue(words);
    if(issue) {this.fail(new DebateError(issue));return;}
    this.writeError=undefined;
    this.update({busy:true,error:undefined});
    try {
      const proposal=await this.source.prepare(board,words);
      if(!current()) return;
      const p=plan(proposal);
      if(review || !proposal.complete || proposal.timing || proposal.context_needed || proposal.unmatched || !valid(p))
        return {proposal,board};
      await this.write(board,{...p,action:"start",agent:board.agent},accepted);
    } catch(error) {
      this.fail(error);
    } finally {this.update({busy:false});this.flush();}
  }
  async apply(board:Board,action:Action,accepted?:()=>void) {
    if(this.state.busy) return;
    if(this.receipt) {await this.retry();return;}
    if(!board.write || !this.state.board?.write) {this.fail(new DebateError("turnDenied"));return;}
    if(board.revision!==this.state.board.revision || board.agent!==this.state.board.agent) {
      this.fail(new DebateError("turnStale"));return;
    }
    if(action.action==="start" && (!valid(action) || action.agent!==board.agent)) {
      this.fail(new DebateError("hallUnavailable"));return;
    }
    this.writeError=undefined;
    this.update({busy:true,error:undefined});
    try {await this.write(board,action,accepted);}
    finally {this.update({busy:false});this.flush();}
  }
  private async write(board:Board,action:Action,accepted?:()=>void) {
    const once=crypto.randomUUID();
    this.receipt=accepted ? {once,accepted}:undefined;
    try {
      const reply=await this.source.apply(board,action,once);
      this.accept(reply);
      if(this.receipt) throw new Error("Missing start receipt");
    } catch(error) {
      // Read back an uncertain write. Never replay a start to discover its outcome.
      try {
        this.accept(await this.source.read(this.thread,this.branch,this.agent));
        if(action.action==="start" && this.state.board?.runs.some(run=>run.once===once)) return;
      } catch(readError) {this.fail(readError);return;}
      this.receipt=undefined;
      this.writeError=error instanceof DebateError ? error.reason:"hallUnavailable";
      this.fail(error);
    }
  }
  private timer?:number;
  simulate(lines:string[]) {
    if(!this.source.step || this.timer!==undefined || !this.state.board?.runs.some(running)) return;
    this.timer=window.setTimeout(()=>{
      this.timer=undefined;
      this.step(lines);
      this.simulate(lines);
    },1800);
  }
  step(lines:string[],finish=false) {
    const {board,busy}=this.state;
    if(board && !busy && this.source.step) this.accept(this.source.step(board,lines,finish));
  }
}
