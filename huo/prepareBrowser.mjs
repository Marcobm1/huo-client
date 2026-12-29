import assert from "node:assert/strict";

// Adapt the pinned browser controls. Keep the upstream host, RPC, recording,
// popup and external browser actions out of the rehearsal entirely.
export function prepareBrowser(source,save){
  const cut=(file,start,end)=>{
    const text=source.get(file),a=text.indexOf(start),b=end?text.indexOf(end,a+start.length):text.length;
    assert.ok(a>=0 && b>a,file+" "+start);
    return text.slice(a,b).trimEnd();
  };
  const labels={
    "Navigation":"Nav","Back":"Back","Forward":"Forward","Stop":"Stop","Refresh":"Refresh",
    "Search or enter URL":"Address","Cancel annotation":"Cancel","Annotate preview":"Pick",
    "Cancel annotation (Esc)":"Cancel","Annotate elements, regions, and drawings":"Pick",
    "Browser device toolbar":"Devices","Browser device preset":"Preset","Viewport dimensions":"Dimensions",
    "Viewport width":"Width","Viewport height":"Height","Lock viewport aspect ratio":"Lock",
    "Unlock viewport aspect ratio":"Unlock","Rotate viewport":"Rotate","Close device toolbar":"Hide",
  };
  const translate=text=>text.replace(/gt(?:\(\{[^}]*\}\))?\x60([^\x60]+)\x60/g,(_,key)=>{
    assert.ok(labels[key],key);
    return "t.web"+labels[key];
  }).replace("const gt = useGT();","const t = useLabels();");
  const layout="browserViewportLayout.ts";
  save("browserLayout.ts",[
    'export type PreviewViewportSize={width:number;height:number};',
    'export type PreviewViewportSetting={_tag:"fill"}|(PreviewViewportSize&({_tag:"freeform"}|{_tag:"preset";presetId:string}));',
    'export const PREVIEW_VIEWPORT_MIN_DIMENSION=320,PREVIEW_VIEWPORT_MAX_DIMENSION=1440,PREVIEW_VIEWPORT_MAX_AREA=1440*1440;',
    cut(layout,"export interface BrowserViewportLayout","export const browserViewportSettingKey"),
    cut(layout,"const normalizeZoomFactor","// Convert guest"),
    cut(layout,"export function resolveBrowserViewportLayout","/**"),
    cut(layout,"const clampViewportDimension","const resizeFromEndRail"),
    cut("browserDeviceToolbarState.ts","export async function commitViewport"),
  ].join("\n"));

  save("input-group.tsx",source.get("input-group.tsx").replace("~/lib/utils","./cn").replace("~/components/ui/input","./input"));
  const chrome="PreviewChromeRow.tsx";
  const bar=cut(chrome,"interface Props","        {onCapture ?")
    .replace(/  onOpenInBrowser\?:[\s\S]*?  onPickElement\?:/,"  onPickElement?:")
    .replace(/  onOpenInBrowser,\n[\s\S]*?  onPickElement,/,"  onPickElement,")
    .replaceAll("inputRef.current?.blur();",'inputRef.current?.closest<HTMLElement>("[data-browser-panel]")?.focus({preventScroll:true});')
    .replace(/<T context="browser navigation">(\w+)<\/T>/g,"{t.web$1}")
    .replace(/<RefreshIcon refreshing=\{loading\} \/>/,"{loading?<X/>:<RefreshCw/>}")
    .replace(/<Tooltip>\s*<TooltipTrigger\s*render=\{\s*<InputGroupInput/,"<InputGroupInput autoComplete=\"off\" dir=\"ltr\"")
    .replace(/size="sm"\s*\/>\s*\}\s*\/>\s*<\/Tooltip>[\s\S]*?<\/InputGroup>/,'size="sm" />\n        </InputGroup>')
    .replace("event.preventDefault();\n                      setDraft(url);","event.preventDefault();\n                      event.stopPropagation();\n                      setDraft(url);");
  save("PreviewChromeRow.tsx",[
    'import {ArrowLeft,ArrowRight,MousePointerClick,RefreshCw,X} from "lucide-react";',
    'import {type FormEvent,type KeyboardEvent,type ReactNode,type RefObject,useState} from "react";',
    'import {Button} from "./button";',
    'import {InputGroup,InputGroupInput} from "./input-group";',
    'import {useLabels} from "../controlsContext";',
    'import {SharedTooltipTrigger} from "./shared-tooltip";',
    'import {cn} from "./cn";',
    'import {canReturnFocusTo} from "./workspaceFocus";',
    translate(bar),
    cut(chrome,"        {trailingActions}"),
    "export "+cut("PreviewPanelShell.tsx","function returnFocus","// A pointer press")
      .replace("[data-right-panel-toggle]","[data-browser-toggle]"),
  ].join("\n"));

  // Native select keeps touch and system keyboard behavior in the portable file.
  const toolbar=cut("BrowserDeviceToolbar.tsx","interface Props")
    .replace("const m = useMessages();","")
    .replace("resolvePreviewViewport({ mode: \"preset\", preset: preset.id })",
      '{_tag:"preset",presetId:preset.id,width:preset.width,height:preset.height}')
    .replace("<T>Dimensions</T>","{t.webDimensions}")
    .replace(/<Select\n[\s\S]*?<\/Select>/,[
      '<select value={selectedValue} aria-label={t.webPreset} disabled={pending}',
      ' onChange={event=>selectViewport(event.target.value)}>',
      '  <option value={RESPONSIVE_VALUE}>{t.webResponsive}</option>',
      '  {PREVIEW_VIEWPORT_PRESETS.map(p=><option key={p.id} value={p.id}>{t[p.id]}</option>)}',
      '</select>',
    ].join("\n"))
    .replaceAll('aria-invalid={!customValid}', 'title={t.webRange} aria-invalid={!customValid}')
    .replace(/label=\{aspectRatio === null \? <T>Lock.*$/m,"label={aspectRatio === null ? t.webLock : t.webUnlock}")
    .replace("() => setPending(false),","(error) => {setPending(false); console.error('Viewport update failed', typeof error);},");
  save("BrowserDeviceToolbar.tsx",[
    'import {Link2,Unlink2,X} from "lucide-react";',
    'import {useState} from "react";',
    'import {Button} from "./button";',
    'import {Input} from "./input";',
    'import {SharedTooltipTrigger} from "./shared-tooltip";',
    'import {useLabels} from "../controlsContext";',
    'import {cn} from "./cn";',
    'import {type PreviewViewportSetting,PREVIEW_VIEWPORT_MAX_AREA,PREVIEW_VIEWPORT_MAX_DIMENSION,PREVIEW_VIEWPORT_MIN_DIMENSION,BROWSER_DEVICE_TOOLBAR_HEIGHT,resizeFreeformViewport,commitViewportAndAspectRatio} from "./browserLayout";',
    source.get("ScreenRotationIcon.tsx"),
    'const RESPONSIVE_VALUE="responsive";',
    'const PREVIEW_VIEWPORT_PRESETS=[{id:"webPhone",width:390,height:844},{id:"webTablet",width:820,height:1180},{id:"webDesktop",width:1440,height:900}] as const;',
    translate(toolbar),
  ].join("\n"));
}
