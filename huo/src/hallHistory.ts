import type catalogue from "./catalogue.json";
import type {Run} from "./debates.ts";
import type {ScheduleRun} from "./debateSchedules.ts";

type Labels=typeof catalogue.en;
type Common={id:string;project?:string};
export type Discussion=Common & {kind:"debate";run:Run;dissent:number[];thread?:string;schedule?:string};
export type Goal=Common & {kind:"goal";title:string;lead:string;worker:string;steps:string[];done:number;report:string};
export type RecordItem=Discussion|Goal;
export const topic=(item:RecordItem)=>item.kind==="goal"?item.title:item.run.topic;
export const models=(item:RecordItem)=>item.kind==="goal"?[item.lead,item.worker]:item.run.people.map(p=>p.model);
export const provider=(model:string)=>model==="Astra"?"codex":model==="Neon" || model==="Flash"?"gemini":"claude-code";
export function status(item:RecordItem){
  if(item.kind==="goal") return item.steps.length===item.done?"hallDone":"dhWaiting";
  return ({running:"hallBusy",synthesizing:"hallWriting",failed:"hallFailed",stopped:"hallStopped",done:"hallDone"} as const)[item.run.state];
}

// Example transcripts are read models only. They never enter a DebateRoom or
// acquire the receipt needed to stop, retry or otherwise change a chat run.
function example(id:string,topic:string,names:string[],lines:string[],summary:string,
    state:Run["state"],dissent:number[],project?:string):Discussion{
  const people=names.map(model=>({model,provider:provider(model)}));
  const run:Run={id,topic,people,once:"",moderator:0,rounds:1,mode:"council",turns:6,state,summary,
    entries:lines.map((text,i)=>({text,speaker:i%people.length}))};
  return {kind:"debate",id,project,run,dissent};
}

export function records(t:Labels):RecordItem[]{
  const inspector=example("inspector",t.dhPerf,["Neon","Astra","Sonnet"],
    [t.dhPerfA,t.dhPerfB,t.dhPerfC],"","failed",[1],"Atlas");
  inspector.run.mode="open_floor";
  inspector.run.turns=3;
  return [
    example("navigation",t.ibDebateTitle,["Astra","Sonnet","Neon"],
      [t.dhNavA,t.dhNavB,t.dhNavC,t.dhNavD,t.dhNavE,t.dhNavF],t.ibDebateDetail,"done",[1,4],"Atlas"),
    example("offline",t.dhOffline,["Opus","Flash"],[t.dhOffA,t.dhOffB,t.dhOffC],"","stopped",[1],"Beacon"),
    {kind:"goal",id:"keyboard",title:t.dhGoalA,project:"Atlas",lead:"Astra",worker:"Neon",
      steps:[t.tkC,t.tkI,t.tkB],done:1,report:t.dhGoalNote},
    inspector,
    {kind:"goal",id:"guide",title:t.dhGoalB,project:"Beacon",lead:"Opus",worker:"Sonnet",
      steps:[t.tkNotes,t.dhReview,t.tkQ],done:3,report:t.dhGoalReport},
  ];
}

export function scheduled(t:Labels,plan:ScheduleRun):Discussion{
  const replies=[t.hallDemo1,t.hallDemo2,t.hallDemo3,t.hallDemo4];
  const item=example(plan.id,plan.topic,plan.people,replies.slice(0,plan.people.length),t.hallDemoEnd,"done",[]);
  item.run.moderator=plan.moderator;
  item.run.rounds=0;
  item.schedule=plan.name;
  return item;
}

export type Filters={query:string;kind:string;project:string;model:string;state:string};
export const initial:Filters={query:"",kind:"",project:"",model:"",state:""};
const fold=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").trim().toLowerCase();
export function matches(item:RecordItem,f:Filters){
  if(f.kind && item.kind!==f.kind || f.project && item.project!==f.project ||
    f.model && !models(item).includes(f.model) || f.state && status(item)!==f.state) return false;
  const query=fold(f.query);
  if(!query) return true;
  const parts=item.kind==="goal"?[item.report,...item.steps]:
    [item.schedule,item.run.summary,...item.run.entries.map(entry=>entry.text)];
  return [topic(item),item.project,...models(item),...parts].some(s=>s && fold(s).includes(query));
}
