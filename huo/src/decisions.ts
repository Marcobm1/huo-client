import type catalogue from "./catalogue.json";

export const modes=["confirm","host","full"] as const;
export const levels=["each","edits","auto"] as const;
export type Mode=typeof modes[number];
export type Level=typeof levels[number];
type Option={label:string;description:string};
type Question={question:string;multi:boolean;options:Option[]};
type Worker={agent:string;model:string;effort:string};
export type Card={id:string;title:string;detail:string} & (
  {kind:"question";questions:Question[]} | {kind:"permission";offer?:{id:string;label:string}} |
  {kind:"plan";round:number} | {kind:"worker";choices:Worker[]}
);
export type Review={
  thread:string;chat:string;revision:number;csrf:string;write:boolean;busy:boolean;
  goal:{text:string;paused:boolean}|null;mode:Mode;modes:Mode[];level:Level;levels:Level[];cards:Card[];
};
export type Reply={choices:string[];other:string};
export type Decision=
  | {kind:"permission";id:string;payload:{allow:true;always?:string}|{allow:false;note?:string}}
  | {kind:"question";id:string;payload:{answers:Reply[]}|{skip:true}}
  | {kind:"plan";id:string;payload:{round:number;action:"approve"|"cancel"|"change";note?:string}}
  | {kind:"worker";id:string;payload:{action:"deny"}|{action:"change";note:string}|({action:"approve";give_result:boolean}&Worker)}
  | {kind:"goal";id:string;payload:{action:"pause"|"resume"|"stop"}}
  | {kind:"mode";id:string;payload:{mode:Mode}}
  | {kind:"asks";id:string;payload:{level:Level}}
  | {kind:"cancel";id:string;payload:Record<string,never>};
export type DecisionSource={
  read:(thread:string,signal:AbortSignal)=>Promise<Review|null>;
  apply:(review:Review,decision:Decision,signal:AbortSignal)=>Promise<void>;
  start?:(labels:typeof catalogue.en)=>void;
};
export class Refused extends Error {}
export class Outdated extends Error {}

// A rendered button never supplies a URL or authority. Recheck the currently
// displayed offer, even when a stale event handler fires after a refresh.
export function offered(review:Review,action:Decision) {
  if (!review.write) return false;
  const {kind,id}=action;
  switch (kind) {
    case "cancel": return review.chat===id && review.busy;
    case "mode": return review.chat===id && !review.busy && review.modes.includes(action.payload.mode);
    case "asks": return review.chat===id && review.levels.includes(action.payload.level);
    case "goal": return review.chat===id && !!review.goal && (action.payload.action==="stop" ||
      action.payload.action===(review.goal.paused ? "resume":"pause"));
  }
  const card=review.cards.find(c=>c.id===id);
  if (!card || card.kind!==kind) return false;
  if (action.kind==="plan" && card.kind==="plan") return card.round===action.payload.round;
  if (action.kind==="permission" && card.kind==="permission" && action.payload.allow &&
      action.payload.always!==undefined) return action.payload.always===card.offer?.id;
  if (action.kind==="worker" && card.kind==="worker") {
    const p=action.payload;
    if (p.action==="approve") return card.choices.some(c=>c.agent===p.agent && c.model===p.model && c.effort===p.effort);
  }
  return true;
}
