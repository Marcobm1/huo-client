import {DebateError,valid,running,total,type Board,type DebateSource} from "./debates.ts";
import {unpackDebate,type Proposal} from "./debateIntent.ts";
import {isProvider} from "./models.ts";

function check(value:unknown):asserts value {
  if(!value) throw new Error("Invalid debate response");
}
const key=(value:unknown)=>typeof value==="string" && /^[\w-]{1,128}$/.test(value);
export function parseBoard(thread:string,reply:unknown) {
  const board=reply as Board;
  check(board && board.thread===thread && key(board.branch) && isProvider(board.agent) &&
    Number.isSafeInteger(board.revision) && board.revision>=0 && typeof board.write==="boolean" &&
    typeof board.csrf==="string" && board.csrf.length>0 && Array.isArray(board.runs) && board.runs.length<=512);
  const ids=new Set<string>(),receipts=new Set<string>();
  for(const run of board.runs) {
    check(key(run.id) && key(run.once) && !ids.has(run.id) && !receipts.has(run.once));
    ids.add(run.id);receipts.add(run.once);
    check(typeof run.topic==="string" && Array.isArray(run.people) && valid({...run,confirm_cost:true}) &&
      ["running","synthesizing","failed","done","stopped"].includes(run.state) &&
      Array.isArray(run.entries) && run.entries.length<=total(run) && typeof run.summary==="string");
    check(run.state==="stopped" || (run.state==="running")===(run.entries.length<total(run)));
    check((run.state==="done")===!!run.summary);
    for(const entry of run.entries) check(Number.isInteger(entry.speaker) && run.people[entry.speaker] && typeof entry.text==="string");
  }
  check(board.runs.filter(running).length<=1);
  return board;
}

async function request(thread:string,board?:Board,body?:object):Promise<unknown> {
  check(["127.0.0.1","localhost","[::1]"].includes(location.hostname) && /^pilot-(a|b|empty)$/.test(thread));
  check(!board || (board.write && board.thread===thread));
  const result=await fetch("/api/pilot-debates/"+thread,{
    mode:"same-origin",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000),
    method:board?"POST":"GET",headers:{Accept:"application/json",
      ...(board?{"Content-Type":"application/json","X-Baton-CSRF":board.csrf}:{})},
    body:board ? JSON.stringify({...body,revision:board.revision,branch:board.branch}):undefined,
  });
  if(result.status===403) throw new DebateError("turnDenied");
  if(result.status===409) throw new DebateError("turnStale");
  check(result.status===200 && !result.redirected);
  return result.json();
}

export const debateApi:DebateSource={
  async read(thread) {return parseBoard(thread,await request(thread));},
  async prepare(board,words) {
    const proposal=await request(board.thread,board,{action:"prepare",once:crypto.randomUUID(),words}) as Proposal;
    check(proposal && typeof proposal.topic==="string" && proposal.topic.length<=12000 &&
      typeof proposal.complete==="boolean" && typeof proposal.timing==="boolean" &&
      typeof proposal.context_needed==="boolean" && typeof proposal.unmatched==="boolean" &&
      Number.isInteger(proposal.slots) && proposal.slots>=0 && proposal.slots<=4 &&
      Array.isArray(proposal.people) && proposal.people.length<=4 &&
      proposal.people.every(p=>isProvider(p.provider) && typeof p.model==="string"));
    check(proposal.settings && Object.keys(proposal.settings).every(k=>["mode","turns","rounds","moderator"].includes(k)));
    // Require agreement on an automatic start. A provider and a model can
    // share a name, even in this small sample catalogue.
    if(proposal.complete) {
      const local=unpackDebate(words);
      if(!local.complete || local.topic!==proposal.topic || local.people.length!==proposal.people.length ||
        local.people.some((p,i)=>p.provider!==proposal.people[i].provider || p.model!==proposal.people[i].model))
        return {...proposal,complete:false,unmatched:true};
    }
    return proposal;
  },
  async apply(board,action,once) {
    return parseBoard(board.thread,await request(board.thread,board,{...action,once}));
  },
};
