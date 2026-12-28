import assert from "node:assert/strict";

// Adapt the pinned presentation components only. Huo owns every status,
// label, command and click. There is no provider sign-in runtime here.
export function prepareAccounts(source,save) {
  function extract(file) {
    return (start,end)=>{
      const input=source.get(file);
      const from=input.indexOf(start),to=end ? input.indexOf(end,from+start.length) : input.length;
      assert(from>=0 && to>from,file+" "+start);
      return input.slice(from,to);
    };
  }
  save("SettingsGroup.tsx",source.get("SettingsGroup.tsx").replace('"../../lib/utils"','"./cn"'));
  const section=extract("settingsLayout.tsx");
  save("settingsLayout.tsx",[
    'import type {ComponentPropsWithoutRef,ReactNode} from "react";',
    'import {cn} from "./cn";',
    'import {SettingsGroup} from "./SettingsGroup";',
    section("export function SettingsSection(","export function SettingsUnavailableGroup(")
      .replace(/  const targetRef = useSettingsSearchTarget.*\n/,"")
      .replace('      ref={targetRef}',"")
      .replace("textDirection(title)",'"auto"'),
  ].join("\n"));

  const panel=extract("ProviderSettingsPanel.tsx");
  save("ProviderSettingsPanel.tsx",[
    'import type {ReactNode} from "react";',
    'import {SettingsGroup} from "./SettingsGroup";',
    'import {ScrollArea} from "./scroll-area";',
    'export function ProviderPanel({label,rows,children}:{label:string;rows:ReactNode;children:ReactNode}){return (',
    panel('        <SettingsGroup\n          divided={false}\n          className="overflow-hidden @min-[48rem]/providers:grid','                  aria-label={gt')
      .replace(/ @min-\[48rem\]\/providers:h-\S+ @min-\[48rem\]\/providers:min-h-\S+/,"")
      .replace("15rem_minmax","16rem_minmax")
      .replace("{rows.length > 0 ? (",""),
    '                  aria-label={label}',
    panel('                  className="flex w-max gap-0.5 p-1.5','            {openRow ? (')
      .replace("rows.map(renderRow)","rows").replace(") : null}",""),
    '            <div className="space-y-6 py-4">{children}</div>',
    '          </div>',
    '        </SettingsGroup>);}',
  ].join("\n"));

  const row=extract("ProviderInstanceRow.tsx");
  save("ProviderInstanceRow.tsx",[
    'import type {ReactNode} from "react";',
    'import {cn} from "./cn";',
    'import {ProviderMark} from "../ProviderMark";',
    'import type {AccountAgent} from "../accounts";',
    row('function scrollIntoList(','/** A provider beside')
      .replace("row.getBoundingClientRect()",'(row.closest("[data-account]") ?? row).getBoundingClientRect()'),
    'export function ProviderInstanceRow({agent,selected,onSelect,name,enabled,tone,quota,children}:{',
    '  agent:AccountAgent; selected:boolean; onSelect:()=>void; name:string; enabled:boolean;',
    '  tone:keyof typeof DOT_CLASS_NAMES; quota?:string; children:ReactNode;',
    '}) {',
    row('  return (\n    <button','          {versionLabel ? (')
      .replace('type="button"','type="button" data-select-account={agent}')
      .replace('<ProviderTitleIcon instance={instance} />','<ProviderMark agent={agent} size={20}/>')
      .replace('w-56','w-full'),
    '          {quota && <span data-quota="" className="text-xs tabular-nums text-muted-foreground">{quota}</span>}',
    '        </span>',
    row('        <span className="flex items-center gap-1.5 text-xs','          {plan ? ('),
    '          {children}',
    '        </span></span></button>);}',
  ].join("\n"));

  const auth=extract("ProviderAuthenticationSection.tsx");
  save("ProviderAuthenticationSection.tsx",[
    'import type {ReactNode} from "react";',
    'import {Spinner} from "./spinner";',
    auth('export function SignInStatus(', '/** For a browser other than'),
  ].join("\n"));
  save("ProviderSetupSection.tsx",extract("ProviderSetupSection.tsx")("export function DownloadProgress(")
    .replace("DownloadProgress","CheckProgress"));

  const info=extract("ProviderInstanceDetail.tsx");
  save("ProviderInstanceDetail.tsx",[
    'import type {ReactNode} from "react";',
    'import type {AccountAgent} from "../accounts";',
    'import {ProviderMark} from "../ProviderMark";',
    'export function ManualCommand({command,children}:{command:string;children:ReactNode}){',
    info('  return (\n    <div className="flex w-fit max-w-full','      <SharedTooltipTrigger')
      .replace("truncate font-mono","break-all select-all font-mono"),
    '      {children}</div>);}',
    'export function ProviderHeading({agent,name,subtitle,children}:{agent:AccountAgent;name:string;subtitle:string;children:ReactNode}){return (',
    info('      <header className="flex items-center gap-3 px-3','            {driverOption?.badgeLabel ? (')
      .replace('<header','<div').replace('<ProviderTitleIcon instance={instance} />','<ProviderMark agent={agent} size={28}/>'),
    '          </div>',
    '          <div className="text-xs text-muted-foreground">{subtitle}</div>',
    '        </div>{children}</div>);}',
  ].join("\n"));

  const usage=extract("UsageLimits.tsx");
  save("UsageLimits.tsx",[
    'export function WindowBar({displayed,color,summary}:{displayed:number;color:string;summary:string}){return (',
    usage('        <div\n          ref={barRef}','        />\n      }\n      label={')
      .replace("ref={barRef}","").replace("tabIndex={0}",""),
    '        >',
    usage('      <div className="absolute inset-0" style={paceMark?.gap}>','      {paceMark ? (')
      .replace(" style={paceMark?.gap}",""),
    '    </div>);}',
  ].join("\n"));
}
