import type {DetailsSource, Worker, Pull} from "./details";

// Same fictional task relationships as the disposable Huo profile. No transport in the portable file.
function completed(id:string, title:string, agent:string, model:string, number:number,
  checks:Pull["checks"], merged:boolean, request:string, summary:string, added:number, removed:number):Worker {
  return {id,title,agent,model,request,summary,status:"done",decision:"",
    pull:{number,title,checks,merged},added,removed};
}

function workersFor(id:string):Worker[] {
  if (id === "pilot-a") return [
    completed("pilot-review","Align the workspace","codex","Astra",42,"passed",true,
      "Align the conversation and draft area with the project header.",
      "Aligned the conversation and draft area with the project header.",86,24),
    {id:"pilot-access",title:"Review visual snapshots",agent:"claude-code",model:"Opus",status:"waiting",
      request:"Compare the mobile layout at both text sizes.",
      summary:"The larger text now wraps without clipping the controls.",
      decision:"Approve the updated mobile snapshots?",pull:null,added:0,removed:0},
    completed("pilot-keys","Restore keyboard focus","gemini","Neon",43,"passed",true,
      "Return focus to the selected conversation after closing search.",
      "Restored keyboard focus when search closes.",32,9),
    completed("pilot-tabs","Keep related tabs open","codex","Astra",44,"failed",false,
      "Keep related tabs open when switching workers.",
      "Kept both tabs open. The keyboard navigation check needs review.",23,11),
    completed("pilot-sheet","Fit the mobile sheet","claude-code","Opus",45,"pending",false,
      "Keep the panel within the mobile viewport.",
      "Adjusted the sheet height for small screens.",17,4),
  ];
  if (id === "pilot-b") return [
    {id:"pilot-notes",title:"Prepare release notes",agent:"claude-code",model:"Opus",status:"queued",
      request:"Summarise the workspace changes.",summary:"Describe the new shortcuts and saved reading position.",
      decision:"",pull:null,added:0,removed:0},
  ];
  return [];
}

export const sampleDetails:DetailsSource = {
  async read(id,signal) {
    signal.throwIfAborted();
    const workers = workersFor(id).map((w):Worker=>{
      // The queued task's summary is a brief, not a report.
      const reported = w.status !== "queued" && !!w.summary;
      return {...w,lineage:{kind:"worker",execution:w.status === "working" ? "running" : w.status,
        report:reported ? "available" : "pending",messages:[
          {role:"user",text:w.request},...(reported ? [{role:"assistant" as const,text:w.summary}] : []),
        ]}};
    });
    return {id,workers,pulls:workers.flatMap(w=>w.pull ? [w.pull] : []),
      added:workers.reduce((n,w)=>n+w.added,0),removed:workers.reduce((n,w)=>n+w.removed,0)};
  },
};
