import {useEffect,useRef,useState} from "react";
import {Activity,ChevronRight,CircleAlert,Cpu,HardDrive,Info,ListTree,MemoryStick,ScrollText,Square} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {Input} from "./source/input";
import {SettingsSection} from "./source/settingsLayout";
import {DetailRow,DiagnosticsTable,EmptyRows,IconStat,ProcessNameCell,ResourceHistoryChart,StatsGrid,visibleProcessTree} from "./source/MachineDiagnostics";
import {history,processes,type PanelProps} from "./machineData";

export function Processes({data,prepare,busy}:PanelProps){
  const t=useLabels();
  const [minutes,setMinutes]=useState<15|60>(15);
  const [query,search]=useState("");
  const [folded,toggle]=useState(false);
  const [selected,inspect]=useState<number>();
  const all=processes(data.worker);
  const buckets=history(minutes);
  const match=query.trim().toLowerCase();
  const rows=visibleProcessTree(all,new Set(folded && !match?[410]:[]))
    .filter(p=>(p.name+" "+p.pid).toLowerCase().includes(match));
  const detail=rows.find(p=>p.pid===selected);
  const inspector=useRef<HTMLDivElement>(null);
  useEffect(()=>{inspector.current?.scrollIntoView({block:"nearest"});},[selected]);
  const headers=[t.mcProcess,"PID","CPU","RAM",t.mcInspect];
  const sample=buckets.at(-1)!;
  return <>
    <SettingsSection title={t.mcHistory} icon={<Activity/>} headerAction={
      <div className="mc-range">{([15,60] as const).map(n=>
        <Button size="sm" key={n} variant="ghost" aria-pressed={n===minutes} onClick={()=>setMinutes(n)}>{n} min</Button>)}</div>}>
      <StatsGrid>
        <IconStat label="CPU" icon={<Cpu/>} value={all.reduce((n,p)=>n+p.cpu,0)+"%"}/>
        <IconStat label={t.mcMemory} icon={<MemoryStick/>} value={all.reduce((n,p)=>n+p.ram,0)+" MB"}/>
        <IconStat label={t.mcDisk} icon={<HardDrive/>} value={(sample.ioReadBytes+sample.ioWriteBytes)/1048576+" MB"}/>
        <IconStat label={t.mcProcesses} icon={<ListTree/>} value={String(all.length)}/>
      </StatsGrid>
      <ResourceHistoryChart buckets={buckets}/>
      <details className="mc-details"><summary>{t.mcValues}</summary>
        <table className="mc-values"><thead><tr>{[t.mcTime,t.mcAvg,t.mcPeak,t.mcReads,t.mcWrites].map(h=><th key={h}>{h}</th>)}</tr></thead>
          <tbody>{buckets.map(b=><tr key={b.startedAt}><td>{b.startedAt}</td><td>{b.avgCpuPercent}%</td><td>{b.maxCpuPercent}%</td>
            <td>{b.ioReadBytes/1048576} MB</td><td>{b.ioWriteBytes/1048576} MB</td></tr>)}</tbody>
        </table>
      </details>
    </SettingsSection>
    <SettingsSection title={t.mcProcesses} icon={<ListTree/>}
      headerAction={<Input aria-label={t.mcFind} type="search" value={query} placeholder={t.mcFind}
        onChange={event=>search(event.target.value)}/>}>
      {!rows.length?<EmptyRows label={t.mcEmpty}/>:<div className="mc-tree">
        <DiagnosticsTable headers={headers} minTableWidth="">
          {rows.map(p=><tr key={p.pid} data-pid={p.pid} data-selected={detail===p}>
            <td><ProcessNameCell process={match?{...p,childPids:[],depth:0}:p} isExpanded={!folded} onToggle={()=>toggle(!folded)}/></td>
            <td>#{p.pid}</td><td>{p.cpu}%</td><td>{p.ram} MB</td>
            <td><Button size="icon-sm" variant="ghost-muted" aria-expanded={detail===p} aria-label={t.mcInspect+" · "+p.name}
              onClick={()=>inspect(detail===p?undefined:p.pid)}><ChevronRight/></Button></td>
          </tr>)}
        </DiagnosticsTable>
      </div>}
      {detail && <div className="mc-pad" ref={inspector} data-inspector={detail.pid}>
        <DetailRow label={t.mcCommand} value={detail.command}/>
        {detail.depth>0 && <DetailRow label={t.mcParent} value="Huo · 410"/>}
        <div className="mc-line"><small>{detail.pid===614?t.mcStopInfo:t.mcProtected}</small>
          <Button size="sm" variant="outline" disabled={busy || detail.pid!==614} onClick={()=>prepare("stop")}>
            <Square/>{t.mcStop}</Button></div>
      </div>}
    </SettingsSection>
  </>;
}

export function Logs({data}:Pick<PanelProps,"data">){
  const t=useLabels();
  const [level,setLevel]=useState("all");
  const [query,search]=useState("");
  const events=[
    {time:"11:40",title:t.mcStarted,source:"Huo"},
    {time:"11:41",title:t.mcReady,source:"Web"},
    {time:"11:42",title:t.mcSkipped,source:"MCP",warning:true},
    {time:"11:45",title:t.mcIndexed,source:"Indexer"},
    ...(!data.worker?[{time:"12:00",title:t.mcStopped,source:"Indexer"}]:[]),
    ...(!data.cache?[{time:"12:00",title:t.mcCleaned,source:"Huo"}]:[]),
    {time:"12:00",title:t.mcSearch+" · "+(data.tool?t.mcOn:t.mcOff),source:"Huo"},
    {time:"12:00",title:t.mcLocal+" · "+(data.mcp?t.mcOn:t.mcOff),source:"MCP"},
  ].reverse().filter(e=>(level==="all" || level===(e.warning?"warn":"info")) &&
    (e.title+" "+e.source).toLowerCase().includes(query.trim().toLowerCase()));
  return <SettingsSection icon={<ScrollText/>} title={t.mcLogs} description={t.mcLogIntro}>
    <div className="mc-line mc-pad">
      <Input type="search" aria-label={t.mcFilter} placeholder={t.mcFilter} value={query} onChange={e=>search(e.target.value)}/>
      <select aria-label={t.mcLevel} value={level} onChange={e=>setLevel(e.target.value)}>
        <option value="all">{t.mcAll}</option><option value="info">{t.mcInfo}</option><option value="warn">{t.mcWarn}</option>
      </select>
    </div>
    {!events.length && <EmptyRows label={t.mcEmpty}/>}
    {events.map(e=><details key={e.title} className="mc-details mc-log">
      <summary><time>{e.time}</time>{e.warning?<CircleAlert aria-label={t.mcWarn}/>:<Info aria-label={t.mcInfo}/>}{e.title}</summary>
      <div className="mc-pad"><DetailRow label={t.mcLevel} value={e.warning?t.mcWarn:t.mcInfo}/>
        <DetailRow label={t.mcProcess} value={e.source}/></div>
    </details>)}
  </SettingsSection>;
}
