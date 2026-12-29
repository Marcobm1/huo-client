import type {ProjectRepo} from "./projectWorkspace.ts";
import type {Row} from "./adapter.ts";

export type MapTask={
  id:string;group:string;title:string;desc:string;owner:boolean;done:boolean;deps:string[];
  subs:{text:string;done:boolean}[];
};
export type ProjectPlan={groups:{id:string;name:string}[];tasks:MapTask[]};
export type StepState="pjReady"|"pjOwner"|"pjBlocked"|"pjDone";

export function projectFor(name:string,rows:readonly Row[],fixtures:boolean):ProjectRepo|undefined {
  // A folder label alone must never opt a new conversation into a repository.
  if(name==="Atlas" && rows.some(row=>row.project===name && row.id==="pilot-a")) return "atlas";
  if(name==="Beacon" && (rows.some(row=>row.project===name && row.id==="beacon") ||
      (fixtures && !rows.length))) return "beacon";
}

export function stateOf(task:MapTask,tasks:MapTask[]):StepState {
  if(task.done) return "pjDone";
  if(!task.deps.every(id=>tasks.some(other=>other.id===id && other.done))) return "pjBlocked";
  return task.owner ? "pjOwner" : "pjReady";
}

export function validPlan(tasks:MapTask[]) {
  const index=new Map(tasks.map(task=>[task.id,task]));
  const visiting=new Set<string>(),seen=new Set<string>();
  function visit(id:string):boolean {
    if(seen.has(id)) return true;
    const task=index.get(id);
    if(!task || visiting.has(id)) return false;
    visiting.add(id);
    if(!task.deps.every(visit)) return false;
    visiting.delete(id);
    seen.add(id);
    return true;
  }
  return index.size===tasks.length && tasks.every(task=>visit(task.id));
}

export function setStep(plan:ProjectPlan,step:MapTask):ProjectPlan|undefined {
  const edit=plan.tasks.some(t=>t.id===step.id);
  if(!step.title.trim() || step.title.length>200 || (!edit && plan.tasks.length>=200)) return;
  const tasks=edit ? plan.tasks.map(task=>task.id===step.id?step:task) : [...plan.tasks,step];
  if(validPlan(tasks)) return {...plan,tasks};
}

export function newStep(plan:ProjectPlan,group:string):MapTask {
  let n=1;
  const id=()=>group+"-"+String(n).padStart(2,"0");
  while(plan.tasks.some(task=>task.id===id())) n++;
  return {id:id(),group,title:"",desc:"",owner:false,done:false,subs:[],deps:[]};
}

export function nextStep({tasks}:ProjectPlan) {
  return tasks.find(task=>stateOf(task,tasks)==="pjReady") ??
    tasks.find(task=>stateOf(task,tasks)==="pjOwner");
}

export function statusText(project:string,plan:ProjectPlan) {
  return ["---","name: "+project,"next: "+JSON.stringify(nextStep(plan)?.title??""),"---","","## Next",
    ...plan.groups.flatMap(group=>["### "+group.name+" ("+group.id+")",
      ...plan.tasks.filter(item=>item.group===group.id).flatMap(item=>[
        "- ["+(item.done?"x":" ")+"] ["+item.id+"] "+(item.owner?"(Owner) ":"")+item.title+
          (item.deps.length?" (after: "+item.deps.join(", ")+")":""),
        ...(item.desc?item.desc.split("\n").map(line=>"  "+line):[]),
        ...item.subs.map(sub=>"  - ["+(sub.done?"x":" ")+"] "+sub.text),
      ]),
    ])].join("\n");
}

// Topological levels put the prerequisites of each task in earlier rows.
// An invalid graph has no placement. The editor rejects that revision before publishing it.
export function levels(tasks:MapTask[]) {
  if(!validPlan(tasks)) return [];
  const left=new Set(tasks.map(task=>task.id));
  const result:MapTask[][]=[];
  const positions=new Map<string,number>();
  function center(task:MapTask) {
    return task.deps.reduce((sum,id)=>sum+positions.get(id)!,0)/(task.deps.length||1);
  }
  while(left.size){
    const row=tasks.filter(task=>left.has(task.id) && task.deps.every(id=>!left.has(id)));
    // Place siblings near the centre of their parents to reduce edge crossings.
    row.sort((a,b)=>center(a)-center(b));
    row.forEach((task,i)=>positions.set(task.id,(i+.5)/row.length));
    result.push(row);
    for(const task of row) left.delete(task.id);
  }
  return result;
}
