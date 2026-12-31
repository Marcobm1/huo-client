// The pilot has daily reports only. Keep the upstream chart geometry,
// scaling, tooltip positioning, accessible table and share bar.
export function prepareUsage(source, save) {
  const chart=source.get("UsageProviderChart.tsx")
    .replace(/^[\s\S]*?const VIEW_WIDTH/,`import {useLayoutEffect,useRef,useState} from "react";
import {cn} from "./cn";
import {observeResize} from "./observeResize";
import {useLabels} from "../controlsContext";
import {ProviderMark} from "../ProviderMark";
import {series as PROVIDER_PRESENTATION, order as PROVIDER_ORDER,
  type Series as UsageProviderKind, type Daily as DailyTotals, shortDay, amount} from "../usageData";
import {useUsageLocale} from "../usageLocale";
const VIEW_WIDTH`)
    .replace(/  readonly hours:[\s\S]*?  readonly metric:/,"  readonly metric:")
    .replace(/  readonly referenceTime:[\s\S]*?  readonly hour12: boolean;/,"")
    .replaceAll("DailyTotals | HourlyTotals","DailyTotals")
    .replace(/  hours,\s+hourly,/,"")
    .replace(/  referenceTime,[\s\S]*?  hour12,/,"")
    .replace(/  const gt = useGT\(\);[\s\S]*?  const \{ columns, scale, paths/, `  const t = useLabels();
  const locale = useUsageLocale();
  const periods = days;
  const byPeriod = new Map(daily.map(entry => [entry.day,entry]));
  const { columns, scale, paths`)
    .replace(/  const format = \(value: number\) =>[\s\S]*?  return \(\n    <div className="flex flex-col gap-1">/,`  const format = (value: number) => amount(value,metric,locale);
  const formatPeriod = (period:string) => shortDay(period,locale);
  const formatTooltipPeriod = formatPeriod;
  return (
    <div className="flex flex-col gap-1">`)
    .replace(/<caption>[\s\S]*?<\/caption>/,'<caption>{metric==="tokens"?t.usDaily:t.usDailyCost}</caption>')
    .replace(/<th scope="col">\{resolution[^<]+<\/th>/,'<th scope="col">{t.usDay}</th>')
    .replace(/<ProviderInstanceIcon[\s\S]*?\/>/,'<ProviderMark agent={driverKind} size={12}/>')
    .replaceAll("<T>Total</T>","{totalLabel}")
    .replace("  const partial =", "  const totalLabel = useLabels().usTotal;\n  const partial =")
    .replace("  const periods = days;", "  const totalLabel = t.usTotal;\n  const periods = days;")
    .replace(": entry.costUsd;",": entry.costUsd ?? 0;")
    .replace('className="relative h-56 flex-1"',`className="relative h-56 flex-1 min-w-0"
      data-usage-plot=""
      onPointerDown={(event)=>{if(event.pointerType!=="mouse")handleMove(event);}}`);
  save("UsageProviderChart.tsx",chart);
  const bar=source.get("UsageShareBar.tsx")
    .replace(/^[\s\S]*?import type \{ ReactNode \}/,'import {useUsageLocale} from "../usageLocale";\nimport type { ReactNode }')
    .replace("../ui/shared-tooltip","./shared-tooltip")
    .replace("string | Msg","string")
    .replace("  const m = useMessages();","")
    .replace("useLocale()","useUsageLocale()")
    .replaceAll("m(segment.label)","segment.label")
    .replaceAll("formatPercent(segment.value / total, undefined, locale)",'(segment.value/total).toLocaleString(locale,{style:"percent"})');
  save("UsageShareBar.tsx",bar);
}
