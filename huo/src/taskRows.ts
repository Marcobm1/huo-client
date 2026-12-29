import type {useLabels} from "./controlsContext";
import type {Choice} from "./modelSelection";
import {failed,type TaskDraft,type TaskSnapshot} from "./taskWorkspace.ts";
import {queuedRunMoves} from "./source/taskMoves.ts";

type Labels=ReturnType<typeof useLabels>;
export type TaskRow=TaskDraft & {
  id:string;number:number;status:"finished"|"failed"|"tkCancelled"|"queued";
  ago?:string;seconds?:number;thread?:string;original?:string;
};
const titles=(t:Labels)=>[t.tkA,t.tkB,t.tkC,t.tkD,t.tkE,t.tkF,t.tkG,t.tkH,t.tkI,
  t.tkJ,t.tkK,t.tkL,t.tkM,t.tkN,t.tkO,t.tkP,t.tkQ,t.tkR];

export function taskChoice({model,effort,fast}:TaskDraft):Choice {
  const provider=["Astra","Astra-mini"].includes(model) ? "codex" :
    ["Opus","Sonnet"].includes(model) ? "claude-code" : ["Flash","Neon"].includes(model) ? "gemini" :
    model==="ember:7b" ? "local" : "opencode";
  const labels:Record<string,string>={"Astra-mini":"Astra Mini","ember:7b":"Ember 7B","ollama/local":"Local","opencode-go/orbit":"Orbit"};
  return {provider,id:model,label:labels[model]??model,effort,fast};
}
function example(n:number,title:string):TaskDraft {
  const model=["Astra","Opus","Neon","Sonnet","Flash","Astra-mini","ember:7b"][n%7];
  return {title,description:"",project:n%3===2 ? "Beacon" : "Atlas",model,
    effort:n%7<4 ? ["high","medium","low"][n%3] : "",fast:false};
}
export function historyRows(t:Labels):TaskRow[]{
  const names=titles(t);
  return Array.from({length:381},(_,n)=>{
    const id=n ? "h-"+n : "pilot-review";
    const minutes=26+n*38;
    const ago=minutes<60 ? t.tkAge.replace("{n}",String(minutes)) :
      minutes<1440 ? t.tkHours.replace("{n}",String(Math.floor(minutes/60))) :
      t.tkDays.replace("{n}",String(Math.floor(minutes/1440)));
    const status=failed(id) ? "failed" : n && n%9===0 ? "tkCancelled" : "finished";
    return {...example(n,n ? names[(n-1)%names.length] : t.tkLayout),id,number:381-n,status,ago,
      thread:n ? undefined : "pilot-a",seconds:status==="tkCancelled" ? 0 : n ? 60+(n*97)%3000 : 42};
  });
}
export function queueRows(t:Labels,data:TaskSnapshot,history:TaskRow[]):TaskRow[]{
  const names=titles(t);
  return data.order.map(id=>{
    const n=Number(id.split("-")[1]);
    const queue={status:"queued" as const,id};
    if(id==="pilot-notes") return {...example(1,t.tkNotes),...queue,thread:"pilot-b",description:t.tkNotesBody,number:382};
    if(id.startsWith("q-")) return {...example(n+1,names[(n+4)%names.length]),...queue,number:382+n};
    if(id.startsWith("new-")) return {...data.created[n-1],...queue,number:394+2*n-1};
    const {title,description,project,model,effort,fast}=history[n];
    const original="h-"+n;
    return {title,description,project,model,effort,fast,...queue,original,number:396+2*data.retries.indexOf(original)};
  });
}
const fold=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").trim().toLowerCase();
export function matching(rows:TaskRow[],t:Labels,search:string,project:string,status:string){
  const needle=fold(search);
  return rows.filter(r=>(!project || r.project===project) && (!status || r.status===status) &&
    (!needle || fold(["#"+r.number,r.title,r.project,r.model,t[r.status],r.description].join(" ")).includes(needle)));
}

// The source menu uses a before-id anchor. The rehearsal accepts a final
// zero-based position after removing the moving row.
export function moves(order:string[],index:number,t:Labels){
  const others=order.filter((_,i)=>i!==index);
  return queuedRunMoves(order.map(id=>({run:{id}})),index,t).map(move=>({
    ...move,target:move.beforeRunId===undefined ? -1 : move.beforeRunId===null ? others.length : others.indexOf(move.beforeRunId),
  }));
}
