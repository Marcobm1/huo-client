import {unpackDebate} from "./debateIntent.ts";
import {DebateError,running,total,valid,type Board,type DebateSource,type Run} from "./debates.ts";

// The portable file has no endpoints. One synthetic board per thread version,
// retained only for this tab. The four lines come from the selected language.
export function sampleDebates():DebateSource {
  const boards=new Map<string,Board>();
  const key=(thread:string,branch:string)=>JSON.stringify([thread,branch]);
  function save(board:Board) {
    boards.set(key(board.thread,board.branch),board);
    return board;
  }
  return {
    async read(thread,branch,agent) {
      return boards.get(key(thread,branch)) ??
        save({thread,branch,agent,csrf:"",revision:0,write:true,runs:[]});
    },
    async prepare(_,words) {return unpackDebate(words);},
    async apply(board,action,once) {
      if(boards.get(key(board.thread,board.branch))!==board) throw new DebateError("turnStale");
      let runs=board.runs.slice();
      if(action.action!=="stop" && runs.some(running)) throw new DebateError("hallActive");
      if(action.action==="start") {
        if(!valid(action)) throw new DebateError("hallUnavailable");
        const {topic,people,mode,moderator,rounds,turns}=action;
        runs.unshift({topic:topic.trim(),people,mode,moderator,rounds,turns,id:once,once,
          state:"running",entries:[],summary:""});
      } else {
        const index=runs.findIndex(run=>run.id===action.id);
        const run=runs[index];
        if(!run || !(action.action==="stop"?running(run):run.state==="failed")) throw new DebateError("turnStale");
        runs[index]={...run,state:action.action==="stop"?"stopped":"synthesizing"};
      }
      return save({...board,runs,revision:board.revision+1});
    },
    step(board,lines,finish) {
      const current=boards.get(key(board.thread,board.branch))!;
      if(current!==board || !board.runs.some(running)) return current;
      const runs=board.runs.map((run):Run=>{
        if(!running(run)) return run;
        const entries=run.entries.slice();
        const done=finish || run.state==="synthesizing";
        const end=done ? total(run) : entries.length+1;
        while(entries.length<end) {
          const i=entries.length;
          entries.push({speaker:i%run.people.length,text:lines[i%(lines.length-1)]});
        }
        return {...run,entries,state:done?"done":end===total(run)?"synthesizing":"running",summary:done?lines[lines.length-1]:""};
      });
      return save({...board,runs,revision:board.revision+1});
    },
  };
}
