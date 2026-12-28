import {levels,modes,offered,Outdated,type DecisionSource,type Review} from "./decisions.ts";

// A single opt-in exercise. No history, model, permission or device setting
// leaves this tab. The network transport is absent from the portable build.
let current:Review|null=null;
export const sampleDecisions:DecisionSource={
  start(t) {
    current={thread:"pilot-b",chat:"example",revision:(current?.revision??0)+1,csrf:"",write:true,
      busy:true,mode:"confirm",modes:[...modes],level:"each",levels:[...levels],
      goal:{paused:false,text:t.exampleGoal},cards:[
        {kind:"permission",id:"command",title:t.exampleCommand,detail:"git status --short",
          offer:{id:"example-command",label:t.exampleOffer}},
        {kind:"question",id:"layout",title:t.exampleQuestion,detail:"",questions:[
          {question:t.exampleQuestion,multi:true,options:[
            {label:t.examplePhone,description:t.examplePhoneDetail},
            {label:t.exampleDesktop,description:t.exampleDesktopDetail},
          ]},
        ]},
        {kind:"plan",id:"release",title:t.examplePlan,detail:t.exampleSteps,round:2},
        {kind:"worker",id:"verify",title:t.exampleWorker,detail:t.exampleTask,choices:[
          {agent:"opencode",model:"opencode-go/orbit",effort:""},
          {agent:"local",model:"ollama/local",effort:""},
        ]},
      ]};
  },
  async read(thread,signal) {
    signal.throwIfAborted();
    return thread==="pilot-b" ? current : null;
  },
  async apply(review,action,signal) {
    signal.throwIfAborted();
    if (review!==current || !offered(review,action)) throw new Outdated();
    const next={...review,revision:review.revision+1};
    switch (action.kind) {
      case "cancel": next.busy=false;next.cards=[];next.goal=null;break;
      case "goal": next.goal=action.payload.action==="stop" ? null :
        {text:review.goal!.text,paused:action.payload.action==="pause"};break;
      case "mode": next.mode=action.payload.mode;next.level="each";next.levels=next.mode==="full" ? []:[...levels];break;
      case "asks": next.level=action.payload.level;break;
      default:
        next.cards=review.cards.filter(c=>c.id!==action.id);
        next.busy=!!next.cards.length;
    }
    current=next;
  },
};
