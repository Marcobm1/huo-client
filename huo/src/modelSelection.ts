import {isProvider,type Model,type Provider} from "./models.ts";

export type Choice=Readonly<{provider:Provider;id:string;label:string;effort:string;fast:boolean}>;
export const defaultChoice:Choice={provider:"codex",id:"Astra",label:"Astra",effort:"",fast:false};

export function existingChoice(agent:string,model:string,effort:string):Choice | undefined {
  const provider=agent==="claude" ? "claude-code" : agent==="local-ai" ? "local" : agent;
  if (!isProvider(provider)) return;
  return {provider,id:model,label:model,effort,fast:false};
}

export function resolveChoice(value:Choice,models:Model[]):Choice {
  if (models.some(model=>model.id===value.id)) return value;
  const matches=models.filter(model=>model.label===value.id);
  return matches.length===1 ? {...value,id:matches[0].id} : value;
}

export function sameChoice(left:Choice,right:Choice) {
  return left.provider===right.provider && left.id===right.id &&
    left.effort===right.effort && left.fast===right.fast;
}

// An old conversation can name an option that is no longer offered. Keep
// its original selection until the user explicitly accepts a supported one.
export function candidate(provider:Provider,model:Model,prior?:Choice):Choice|undefined {
  if (model.disabled) return;
  const matching=prior?.provider===provider && prior.id===model.id;
  return {provider,id:model.id,label:model.label,
    effort:matching && model.efforts.includes(prior.effort) ? prior.effort : "",
    fast:!!(matching && model.fast && prior.fast)};
}

export function canPick(choice:Choice,model?:Model) {
  return !!model && !model.disabled && choice.id===model.id && (!choice.fast || model.fast)
    && (!choice.effort || model.efforts.includes(choice.effort));
}
