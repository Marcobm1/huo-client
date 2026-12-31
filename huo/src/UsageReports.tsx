import {useState} from "react";
import {ChevronRight} from "lucide-react";
import {useLabels} from "./controlsContext";
import {ProviderMark} from "./ProviderMark";
import {WindowBar} from "./source/UsageLimits";
import {UsageProviderChart} from "./source/UsageProviderChart";
import {UsageShareBar} from "./source/UsageShareBar";
import {Table,TableBody,TableCell,TableHead,TableHeader,TableRow} from "./source/table";
import {amount,order,reports,series,shortDay,windows,type Metric,type Filter,type WindowReport} from "./usageData";
import {useUsageLocale} from "./usageLocale";

export type Period={days:7|14;period:(days:7|14)=>void};
export function PeriodChoice({days,period}:Period) {
  const t=useLabels();
  return <select value={days} aria-label={t.usPeriod} onChange={event=>period(event.target.value==="7"?7:14)}>
    {[7,14].map(n=><option key={n} value={n}>{t.usDays.replace("{n}",String(n))}</option>)}
  </select>;
}

function Quota({row}:{row:WindowReport}){
  const t=useLabels(),locale=useUsageLocale();
  const {remaining,reset,weekly,waiting,renewed}=row;
  const left=remaining===undefined?t.usMissing:t.accountLeft.replace("{value}",String(remaining));
  const when=reset?new Intl.DateTimeFormat(locale,{day:"numeric",month:"short",hour:"2-digit",
    minute:"2-digit",timeZone:"UTC",hour12:false}).format(new Date(reset))+" UTC":"";
  const detail=waiting?t.usWaiting:reset?t.usReset.replace("{date}",when):"";
  return <div className="us-window" data-window={weekly?"week":"short"}>
    <div className="us-between">
      <span>{weekly?t.usWeek:t.usShort}</span>
      <strong data-low={remaining!==undefined && remaining<=10}>{left}</strong>
    </div>
    {remaining!==undefined && <WindowBar displayed={remaining} color={remaining<=10?"var(--warning-foreground)":series[row.provider].color}
      summary={left+" · "+detail}/>}
    {renewed && <small className="us-good">{t.usRenewed}</small>}
    {detail && <small>{detail}</small>}
  </div>;
}

export function Reports({days,period}:Period){
  const t=useLabels(),locale=useUsageLocale();
  const [metric,setMetric]=useState<Metric>("tokens");
  const [provider,choose]=useState<Filter>("all");
  const {totals,daily}=reports(days,provider,metric);
  const available=[...order,"gemini"] as const;
  const active=totals.map(row=>row.provider);
  const segments=totals.map(row=>({...series[row.provider],
    value:metric==="tokens"?row.input+row.output:row.cents!/100}));
  const format=(value:number)=>amount(value,metric,locale);
  const total=segments.reduce((sum,row)=>sum+row.value,0);
  const title=metric==="tokens"?t.usDaily:t.usDailyCost;
  return <>
    <div className="us-between us-controls">
      <h2>{title}</h2>
      <div className="us-line">
        <select aria-label={t.usFilter} value={provider} onChange={event=>choose(event.target.value as Filter)}>
          <option value="all">{t.usAll}</option>
          {available.map(key=><option value={key} key={key}>{series[key].label}</option>)}
        </select>
        <PeriodChoice days={days} period={period}/>
        <select aria-label={t.usMetrics} value={metric} onChange={event=>setMetric(event.target.value as Metric)}>
          <option value="tokens">{t.usTokens}</option><option value="cost">{t.usCost}</option>
        </select>
      </div>
    </div>
    {active.length?<section className="us-trend" aria-label={title}>
      <div className="us-summary">
        <div><small>{t.usTotal}</small><strong>{format(total)}</strong></div>
        {available.filter(key=>provider==="all" || provider===key).map(key=>{
          const item=series[key];
          const row=segments.find(row=>row.driverKind===key);
          return <div key={key}>
            <div className="us-line"><ProviderMark agent={key}/>{item.label}</div>
            {row?<strong style={{color:item.color}}>{format(row.value)}</strong>:<small>{t.usMissing}</small>}
          </div>;
        })}
      </div>
      <UsageProviderChart providers={active} days={daily.map(row=>row.day)} daily={daily} metric={metric}/>
      <UsageShareBar label={t.usShare} segments={segments} format={format}/>
    </section>:<p role="status" className="us-empty">{t.usNoSeries}</p>}
    <section>
      <h2>{t.usWindows}</h2>
      <div className="us-windows">
        {available.filter(key=>provider==="all" || provider===key).map(key=>
          <div key={key} data-quota={key}>
            <h3><ProviderMark agent={key} size={16}/>{series[key].label}</h3>
            {windows.filter(row=>row.provider===key).map(row=><Quota row={row} key={String(row.weekly)}/>)}
          </div>)}
      </div>
    </section>
    {!!active.length && <details className="us-history">
      <summary><ChevronRight size={15}/>{t.usHistory}</summary>
      <Table aria-label={t.usHistory}>
        <TableHeader><TableRow><TableHead>{t.usDay}</TableHead>
          {active.map(key=><TableHead key={key}>{series[key].label}</TableHead>)}</TableRow></TableHeader>
        <TableBody>{daily.toReversed().map(row=><TableRow key={row.day}>
          <TableCell>{shortDay(row.day,locale)}</TableCell>
          {active.map(key=>{
            const value=row.byProvider.get(key)!;
            return <TableCell key={key}>{metric==="tokens"?value.totalTokens.toLocaleString(locale):format(value.costUsd!)}</TableCell>;
          })}
        </TableRow>)}</TableBody>
      </Table>
    </details>}
  </>;
}
