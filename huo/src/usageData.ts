import type {Price, Rating} from "./usageWorkspace.ts";
import type {Provider} from "./models.ts";

export const order=["codex","claude-code","opencode"] as const;
export type Series=typeof order[number];
export type Filter=Series|"gemini"|"all";
export type Metric="tokens"|"cost";
export const series={
  codex:{label:"Codex",driverKind:"codex",color:"var(--success-foreground)",model:"Astra"},
  "claude-code":{label:"Claude Code",driverKind:"claude-code",color:"var(--warning-foreground)",model:"Opus"},
  opencode:{label:"OpenCode",driverKind:"opencode",color:"var(--info-foreground)",model:"Orbit"},
  gemini:{label:"Gemini",driverKind:"gemini",color:"var(--muted-foreground)",model:"Neon"},
} as const;
export type Daily={day:string;byProvider:Map<Series,{totalTokens:number;costUsd?:number}>};
export type WindowReport={provider:Exclude<Filter,"all">;weekly?:boolean;remaining?:number;reset?:string;renewed?:boolean;waiting?:boolean};
// Fixed 31 December sample, 18:00 UTC. A passed reset never implies 100%.
export const windows:WindowReport[]=[
  {provider:"codex",remaining:72,reset:"2026-12-31T20:10Z"},
  {provider:"claude-code",remaining:5,reset:"2026-12-31T18:35Z"},
  {provider:"gemini"},
  {provider:"opencode",weekly:true,remaining:100,renewed:true,reset:"2027-01-07T18:00Z"},
  {provider:"codex",weekly:true,remaining:36,reset:"2027-01-03T11:00Z"},
  {provider:"claude-code",weekly:true,waiting:true},
];

// Each triplet is a sample report: input, output, reported cents.
// Orbit only reports tokens. There are no Gemini reports in this period.
type Report=readonly [number,number,number?];
const history:readonly (readonly [string,Report,Report,Report])[]=[
  ["2026-12-18",[61000,11400,28],[28500,6100,24],[18000,1800]],
  ["2026-12-19",[46000,8200,19],[38000,9200,31],[7500,2100]],
  ["2026-12-20",[52000,12200,23],[23000,3800,18],[22000,2700]],
  ["2026-12-21",[115000,18500,54],[64000,8100,45],[31000,7900]],
  ["2026-12-22",[77000,21100,39],[102000,16400,68],[16000,4800]],
  ["2026-12-23",[43000,7300,17],[81000,15200,54],[29000,7600]],
  ["2026-12-24",[82000,18300,40],[47000,6100,32],[21500,3900]],
  ["2026-12-25",[62000,11300,29],[26000,6800,21],[8450,1200]],
  ["2026-12-26",[123000,17000,57],[43000,6700,28],[13000,2100]],
  ["2026-12-27",[97000,14400,44],[75500,18100,61],[38000,6600]],
  ["2026-12-28",[75000,15800,35],[56200,12300,43],[15000,3900]],
  ["2026-12-29",[141000,26000,70],[42000,8300,32],[33000,4400]],
  ["2026-12-30",[96000,17300,47],[79000,17100,54],[52000,10200]],
  ["2026-12-31",[65000,8100,29],[74000,13200,49],[24100,6100]],
];
export type Totals={provider:Series;input:number;output:number;cents?:number};
export function reports(days:7|14,filter:Filter,metric:Metric) {
  const period=history.slice(-days);
  const totals:Totals[]=[];
  const daily:Daily[]=period.map(([day])=>({day,byProvider:new Map()}));
  for (const [i,provider] of order.entries()){
    if(filter!=="all" && filter!==provider)continue;
    const values=period.map(([, ...entries])=>entries[i]);
    const priced=values.every(row=>row[2]!==undefined);
    if(!priced && metric==="cost")continue;
    const total:Totals={provider,input:0,output:0,cents:priced?0:undefined};
    values.forEach(([input,output,cents],index)=>{
      total.input+=input;
      total.output+=output;
      if(total.cents!==undefined && cents!==undefined)total.cents+=cents;
      // The chart uses only the requested metric. Never draw an unreported cost.
      daily[index].byProvider.set(provider,{totalTokens:input+output,costUsd:cents===undefined?undefined:cents/100});
    });
    totals.push(total);
  }
  return {daily,totals};
}
export function estimate(price:Price,row:Totals) {
  return (price.input*row.input+price.output*row.output)/1_000_000;
}
export function priceNumber(raw:string){
  const value=raw.trim().replace(",",".");
  return /^\d{1,5}(\.\d{1,4})?$/.test(value) && Number(value)<=10000 ? Number(value) : undefined;
}
export function amount(n:number,metric:Metric,locale:string){
  return n.toLocaleString(locale,metric==="tokens"?{notation:"compact",maximumFractionDigits:1}:
    {style:"currency",currency:"USD",currencyDisplay:"narrowSymbol"});
}
export function shortDay(iso:string,locale:string) {
  return new Date(iso).toLocaleDateString(locale,{day:"numeric",month:"short",timeZone:"UTC"});
}
export const origins=["all","delegation","task"] as const;
export type Origin=typeof origins[number];
type Job={id:string;model:string;provider:Provider;origin:Exclude<Origin,"all">;title:`usJob${1|2|3|4|5|6}`;proof:`usProof${1|2|3|4|5|6}`;agent?:readonly [number,number,number]};
export const jobs:Job[]=[
  {id:"j1",model:"Astra",provider:"codex",origin:"delegation",title:"usJob1",proof:"usProof1",agent:[10,9,9]},
  {id:"j2",model:"Orbit",provider:"opencode",origin:"delegation",title:"usJob2",proof:"usProof2",agent:[9,9,8]},
  {id:"j3",model:"Astra",provider:"codex",origin:"task",title:"usJob3",proof:"usProof3",agent:[8,6,7]},
  {id:"j4",model:"Opus",provider:"claude-code",origin:"task",title:"usJob4",proof:"usProof4",agent:[8,8,7]},
  {id:"j5",model:"Ember 7B",provider:"local",origin:"delegation",title:"usJob5",proof:"usProof5"},
  {id:"j6",model:"Neon",provider:"gemini",origin:"task",title:"usJob6",proof:"usProof6"},
];
const mean=(scores:readonly number[])=>scores.length?scores.reduce((a,b)=>a+b,0)/scores.length:undefined;
export function ranking(origin:Origin,ratings:Record<string,Rating>){
  const rows=jobs.filter(row=>origin==="all" || row.origin===origin);
  const models=[...new Set(rows.map(row=>row.model))].map(model=>{
    const same=rows.filter(row=>row.model===model);
    const agents:number[]=[],humans:number[]=[],pairs:number[]=[];
    for(const job of same){
      const human=ratings[job.id];
      const a=job.agent && mean(job.agent);
      const h=human && mean([human.fulfillment,human.correctness,human.rework]);
      if(a!==undefined)agents.push(a);
      if(h!==undefined)humans.push(h);
      if(a!==undefined && h!==undefined)pairs.push((a+h)/2);
    }
    return {model,count:same.length,provider:same[0].provider,agent:mean(agents),human:mean(humans),both:mean(pairs)};
  }).sort((a,b)=>(b.human??0)-(a.human??0) || (b.agent??0)-(a.agent??0));
  return {rows,models};
}
