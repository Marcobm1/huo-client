import {useState} from "react";
import {ChevronRight,Pencil,Search} from "lucide-react";
import {useLabels} from "./controlsContext";
import {ProviderMark} from "./ProviderMark";
import {Button} from "./source/button";
import {Table,TableBody,TableCell,TableHead,TableHeader,TableRow} from "./source/table";
import {providers,type Provider} from "./models";
import {sampleCatalogue} from "./sampleModels";
import {amount,estimate,origins,ranking,reports,series,type Origin} from "./usageData";
import {useUsageLocale} from "./usageLocale";
import {PeriodChoice,type Period} from "./UsageReports";
import type {Selection} from "./UsageEditor";
import type {Data} from "./usageWorkspace";

type Props={data:Data;open:(target:Selection)=>void};
const inventory=providers.flatMap(provider=>sampleCatalogue(provider).map(row=>({...row,provider})));

export function Inventory({data,open,days,period}:Props & Period){
  const t=useLabels(),locale=useUsageLocale();
  const [query,search]=useState("");
  const [filter,choose]=useState<Provider|"all">("all");
  const {totals}=reports(days,"all","tokens");
  const name=(key:Provider)=>key==="local"?t.usLocal:series[key].label;
  const rows=inventory.filter(row=>(filter==="all" || filter===row.provider) &&
    [row.label,row.id,name(row.provider)].some(text=>text.toLowerCase().includes(query.trim().toLowerCase())));
  return <>
    <div className="us-between us-controls">
      <h2>{t.usInventory} <small>{rows.length}</small></h2>
      <div className="us-line">
        <label className="us-find"><Search size={14}/><input type="search" value={query} aria-label={t.searchModels}
          placeholder={t.searchModels} onChange={event=>search(event.target.value)}/></label>
        <select value={filter} onChange={event=>choose(event.target.value as Provider|"all")} aria-label={t.usFilter}>
          <option value="all">{t.usAll}</option>
          {providers.map(key=><option key={key} value={key}>{name(key)}</option>)}
        </select>
        <PeriodChoice days={days} period={period}/>
      </div>
    </div>
    {!rows.length?<p role="status">{t.noModelMatches}</p>:<div className="us-inventory">
      <Table aria-label={t.usInventory}>
        <TableHeader><TableRow>{[t.usPriceModel,t.usFilter,t.usStatus,t.usTokens,t.usCost,t.usEstimate,t.usPrices].map(label=>
          <TableHead key={label}>{label}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{rows.map(row=>{
          const local=row.provider==="local" || row.id.startsWith("ollama/");
          const editable=row.provider!=="local" && series[row.provider].model===row.label;
          const report=totals.find(item=>item.provider===row.provider && series[item.provider].model===row.label);
          const custom=data.prices[row.label];
          const cost=report?.cents;
          return <TableRow key={row.provider+row.id} data-model-row={row.id} data-reported={!!report}>
            <TableCell><b><ProviderMark agent={local?"local":row.provider}/>{row.label}</b>{row.label!==row.id && <small>{row.id}</small>}</TableCell>
            <TableCell data-label={t.usFilter}>{name(row.provider)}</TableCell>
            <TableCell data-label={t.usStatus}><span className={row.disabled?"us-muted":"us-good"}>
              {row.disabled?(local?t.usLocalOffline:t.usUnavailable):local?t.usLocalDetail:t.usAvailable}</span></TableCell>
            <TableCell data-label={t.usTokens}>{report?(report.input+report.output).toLocaleString(locale):"—"}</TableCell>
            <TableCell data-label={t.usCost}>{cost===undefined?"—":amount(cost/100,"cost",locale)}</TableCell>
            <TableCell data-label={t.usEstimate}>{custom && report?amount(estimate(custom,report),"cost",locale):"—"}</TableCell>
            <TableCell>{editable && <Button variant="ghost" size="sm" onClick={()=>open({model:row.label})}
              aria-label={t.usPrice+" · "+row.label}><Pencil/>{custom?
              custom.input.toLocaleString(locale,{maximumFractionDigits:4})+" / "+custom.output.toLocaleString(locale,{maximumFractionDigits:4}):t.usPrice}</Button>}</TableCell>
          </TableRow>;
        })}</TableBody>
      </Table>
    </div>}
    <div className="us-foot"><span>— {t.usMissing}</span>{filter!=="local" && <><span>{t.usUnit} · {t.usInput} / {t.usOutput}</span>
      <span>{t.usPricing}</span></>}</div>
  </>;
}

export function Rankings({data,open}:Props){
  const t=useLabels(),locale=useUsageLocale();
  const [origin,filter]=useState<Origin>("all");
  const {rows,models}=ranking(origin,data.ratings);
  const label={all:t.usEvery,delegation:t.usDelegation,task:t.usTask};
  const axes=[["agent",t.usAgent],["human",t.usHuman],["both",t.usBoth]] as const;
  return <>
    <div className="us-between us-controls">
      <h2>{t.usScores}</h2>
      <select aria-label={t.usOrigin} value={origin} onChange={event=>filter(event.target.value as Origin)}>
        {origins.map(value=><option key={value} value={value}>{label[value]}</option>)}
      </select>
    </div>
    <div className="us-scores">
      <Table aria-label={t.usScores}>
        <TableHeader><TableRow><TableHead>{t.usPriceModel}</TableHead><TableHead>{t.usJobs}</TableHead>
          {axes.map(([key,title])=><TableHead key={key}>{title}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{models.map(row=><TableRow key={row.model} data-score-row={row.model}>
          <TableCell><b><ProviderMark agent={row.provider}/>{row.model}</b></TableCell>
          <TableCell data-label={t.usJobs}>{row.count}</TableCell>
          {axes.map(([key,title])=>{
            const value=row[key];
            return <TableCell data-label={title} key={key}>
              {value===undefined?<span aria-label={t.usNone}>—</span>:<div className="us-score">
                <span aria-hidden="true"><i style={{width:value*10+"%"}}/></span>
                {value.toLocaleString(locale,{minimumFractionDigits:1,maximumFractionDigits:1})}
              </div>}
            </TableCell>;
          })}
        </TableRow>)}</TableBody>
      </Table>
      <small>{t.usPairHint}</small>
    </div>
    <section>
      <h2>{t.usWork} <small>{rows.length}</small></h2>
      {rows.map(job=><button type="button" className="us-job" key={job.id} data-job={job.id}
        onClick={()=>open({job})}>
        <b><ProviderMark agent={job.provider}/>{t[job.title]}</b>
        <small>{job.model} · {label[job.origin]}</small>
        <span>{data.ratings[job.id]?t.usEvidence:t.usRate}<ChevronRight size={14}/></span>
      </button>)}
    </section>
  </>;
}
