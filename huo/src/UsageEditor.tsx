import {useState} from "react";
import {useLabels} from "./controlsContext";
import {Dialog,DialogDescription,DialogFooter,DialogHeader,DialogPanel,DialogPopup,DialogTitle} from "./source/dialog";
import {Input} from "./source/input";
import {Button} from "./source/button";
import {priceNumber,type jobs} from "./usageData";
import type {Data} from "./usageWorkspace";
import type {UsageBook} from "./Usage";

export type Selection={model:string}|{job:typeof jobs[number]};

export function Editor({data,book,selection,busy,issue,close}:{
  data:Data; book:UsageBook; selection:Selection; busy:boolean;
  issue?: "usFailed"|"usChanged"|"usDenied"; close:(revision?:number)=>void;
}){
  const t=useLabels();
  const job="job" in selection?selection.job:undefined;
  const model="model" in selection?selection.model:undefined;
  const previous=model?data.prices[model]:undefined;
  const rating=job && data.ratings[job.id];
  const [scores,mark]=useState([rating?.fulfillment,rating?.correctness,rating?.rework]);
  const [comment,note]=useState(rating?.comment??"");
  const [input,enter]=useState(String(previous?.input??""));
  const [output,setOutput]=useState(String(previous?.output??""));
  const a=priceNumber(input), b=priceNumber(output);
  const invalid=a===undefined || b===undefined;
  const locked=busy || !!issue;
  async function save(reset=false){
    if(locked)return;
    const revision=data.revision;
    let result:Data|undefined;
    const [fulfillment,correctness,rework]=scores;
    if(model && reset)result=await book.write({action:"reset",model,revision});
    else if(model && a!==undefined && b!==undefined)result=await book.write({action:"price",model,input:a,output:b,revision});
    else if(job && fulfillment && correctness && rework)
      result=await book.write({action:"rate",job:job.id,revision,fulfillment,correctness,rework,comment});
    if(result)close(result.revision);
  }
  return <Dialog open onOpenChange={open=>{if(!open && !busy)close();}}>
    <DialogPopup className="us-dialog">
      <DialogHeader>
        <DialogTitle>{job?t[job.title]:t.usPrice+" · "+model}</DialogTitle>
        <DialogDescription>{job?job.model+" · "+(job.origin==="task"?t.usTask:t.usDelegation):t.usUnit}</DialogDescription>
      </DialogHeader>
      <DialogPanel>
        {job?<div className="us-fields">
          <div><h3>{t.usEvidence}</h3><p>{t[job.proof]}</p></div>
          <div><h3>{t.usCriteria}</h3>
            <div className="us-grades"><span/><small>{t.usAgent}</small><small>{t.usHuman}</small></div>
            {[t.usFulfillment,t.usCorrectness,t.usRework].map((item,i)=>
              <label key={item} className="us-grades">
                <span>{item}</span><span>{job.agent?.[i]??"—"}</span>
                <select aria-label={item} disabled={locked} value={scores[i]??""}
                  onChange={event=>mark(scores.map((score,j)=>i===j?Number(event.target.value):score))}>
                  <option disabled value="">—</option>
                  {Array.from({length:10},(_,i)=><option key={i} value={i+1}>{i+1}</option>)}
                </select>
              </label>)}
          </div>
          <label>{t.usNotes}<textarea rows={3} value={comment} disabled={locked} maxLength={500}
            onChange={event=>note(event.target.value)}/></label>
        </div>:<div className="us-fields">
          <p>{t.usPricing}</p>
          <label>{t.usInput}<Input autoFocus inputMode="decimal" maxLength={10} value={input} disabled={locked}
            onChange={event=>enter(event.target.value)}/></label>
          <label>{t.usOutput}<Input inputMode="decimal" maxLength={10} value={output} disabled={locked}
            onChange={event=>setOutput(event.target.value)}/></label>
          {((input && a===undefined) || (output && b===undefined)) && <p role="alert">{t.usInvalid}</p>}
          {previous && <Button variant="outline" size="sm" disabled={locked} onClick={()=>save(true)}>{t.usResetPrice}</Button>}
        </div>}
        {issue && <p role="alert">{t[issue]}</p>}
      </DialogPanel>
      <DialogFooter>
        <Button size="sm" variant="outline" disabled={busy} onClick={()=>close()}>{t.usCancel}</Button>
        <Button size="sm" onClick={()=>save()} disabled={locked || (job?scores.some(value=>!value):invalid)}>{t.usSave}</Button>
      </DialogFooter>
    </DialogPopup>
  </Dialog>;
}
