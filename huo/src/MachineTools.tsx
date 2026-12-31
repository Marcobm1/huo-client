import {Blocks,CheckCircle2,CircleArrowUp,HardDrive,Trash2,Wrench} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {Switch} from "./source/switch";
import {SettingsSection} from "./source/settingsLayout";
import {DetailRow} from "./source/MachineDiagnostics";
import {CleanupDetails,EditControl,ServerAddressText,SUBGRID_ROW,TOOLS_GRID_ACTIONS} from "./source/MachineControls";
import {usage,type PanelProps} from "./machineData";

export function Tools({data,prepare,busy,mcp}:PanelProps & {mcp:boolean}){
  const t=useLabels();
  const items=mcp?[
    {name:t.mcLocal,enabled:data.mcp,description:t.mcMcpInfo,server:"studio/catalog",reason:undefined},
    {name:t.mcRemote,enabled:false,description:t.mcBlocked,server:"—",reason:t.mcBlocked},
  ]:[
    {name:t.mcSearch,enabled:data.tool,description:t.mcSearchInfo,reason:undefined},
    {name:t.mcRead,enabled:true,description:t.mcRequired,reason:t.mcRequired},
    {name:t.mcTerminal,enabled:false,description:t.mcNoShell,reason:t.mcNoShell},
  ];
  return <SettingsSection title={mcp?"MCP":t.mcTools} icon={mcp?<Blocks/>:<Wrench/>}
    description={mcp?t.mcMcpIntro:t.mcToolsIntro}>
    <div className="@container/tools-table">
      <div className={TOOLS_GRID_ACTIONS+" divide-y divide-border/60"}>
        {items.map(item=><div key={item.name} className={SUBGRID_ROW+" mc-tool grid items-center gap-y-1 px-4 py-3"}>
          <div className="min-w-0 font-medium">{item.name}
            {"server" in item && <ServerAddressText summary={String(item.server)}/>}</div>
          {mcp && !item.reason?<details className="text-xs"><summary>{t.mcPermissions}</summary>
            <p className="pt-1 text-muted-foreground">{item.description}</p></details>:<small>{item.description}</small>}
          <span className={item.enabled?"mc-success":"text-muted-foreground"}>{item.enabled?t.mcOn:t.mcOff}</span>
          <EditControl lockedReason={undefined} disabledReason={item.reason}>
            <Switch aria-label={item.name} checked={item.enabled} disabled={busy || !!item.reason}
              onCheckedChange={on=>prepare(mcp?(on?"enableMcp":"disableMcp"):(on?"enableTool":"disableTool"))}/>
          </EditControl>
        </div>)}
      </div>
    </div>
  </SettingsSection>;
}

export function Storage({data,prepare,busy}:PanelProps){
  const t=useLabels();
  const space=usage(data.cache);
  return <>
    <SettingsSection title={t.mcStorage} icon={<HardDrive/>}>
      <div className="mc-pad">
        <div className="mc-line"><strong>{t.mcUsed} · {space.used} MB</strong><small>{t.mcAvailable} · {space.free} MB</small></div>
        <div className="mc-meter" aria-hidden="true">
          {[space.projects,space.sessions,space.previews].map((n,i)=><span key={i} style={{width:n/1024*100+"%"}}/>)}
        </div>
        {([[t.mcProjects,space.projects],[t.mcSessions,space.sessions],[t.mcCache,space.previews]] as const).map(([label,n])=>
          <DetailRow key={label} label={label} value={n+" MB"}/>)}
      </div>
    </SettingsSection>
    <SettingsSection title={t.mcCleanup} icon={<Trash2/>} description={t.mcKeep}>
      <div className="mc-pad">
        <div className="mc-line"><strong>{data.cache?t.mcCache+" · 128 MB":t.mcCleanDone}</strong>
          <Button size="sm" variant="outline" disabled={busy || !data.cache} onClick={()=>prepare("clean")}>{t.mcPreview}</Button></div>
        {data.cache && <div className="mt-3 text-xs text-muted-foreground">
          <CleanupDetails environmentLabel="Studio" entry={{projectPath:"Atlas",path:"cache/previews"}}/>
        </div>}
      </div>
    </SettingsSection>
  </>;
}

export function Updates(){
  const t=useLabels();
  return <SettingsSection title={t.mcUpdates} icon={<CircleArrowUp/>}>
    <div className="mc-pad">
      <div className="mc-line"><strong className="mc-success"><CheckCircle2/>{t.mcCurrent}</strong><small>{t.mcAuto}</small></div>
      <DetailRow label={t.mcVersion} value="2.0.0"/>
      <DetailRow label={t.mcChannel} value={t.mcStable}/>
      <DetailRow label={t.mcLast} value={"11:40 · "+t.mcPassed}/>
    </div>
    <div className="mc-line mc-pad">
      <small>{t.mcPolicy}</small>
      <EditControl lockedReason={t.mcPolicy} disabledReason={undefined}>
        <Button size="sm" variant="outline" disabled>{t.mcCheck}</Button>
      </EditControl>
    </div>
  </SettingsSection>;
}
