import assert from "node:assert/strict";

// The host already verifies every input against upstream.json. Adapt the
// application-only bindings here and let the bundle gate check retained code.
export function prepareModels(source,save) {
  function extract(file) {
    return (start,end)=>{
      const input=source.get(file);
      const from=input.indexOf(start),to=end ? input.indexOf(end,from+start.length) : input.length;
      assert(from>=0 && to>from,file+" "+start);
      return input.slice(from,to);
    };
  }
  save("modelPickerKeys.ts",source.get("modelPickerKeys.ts").replace(
    /import type .*?;/,'type ProviderInstanceId=string;'));

  const rail=extract("ModelPickerSidebar.tsx");
  save("ModelPickerSidebar.tsx",[
    'import {Toolbar} from "@base-ui/react/toolbar";',
    'import {memo,useLayoutEffect,useRef,useState} from "react";',
    'import {StarIcon} from "lucide-react";',
    'import {Tooltip,TooltipPopup,TooltipTrigger} from "./tooltip";',
    'import {ProviderMark} from "../ProviderMark";',
    'import {useLabels} from "../controlsContext";',
    'import type {Provider} from "../models";',
    rail("const PICKER_TOOLTIP_SIDE","const ModelPickerSidebarItem"),
    'export const ModelPickerSidebar=memo(function ModelPickerSidebar(props:{',
    '  instanceEntries:readonly Provider[]; selectedInstanceId:Provider|"favorites";',
    '  name:(p:Provider)=>string; onFocusSearch:()=>void;',
    '  onSelectInstance:(p:Provider|"favorites")=>void;',
    '}) { const t=useLabels(); const showFavorites=true;',
    rail("  const sidebarContentRef","          {props.instanceEntries.map")
      .replace('m(msg("Providers"))','t.providers').replace('m(msg("Favorites"))','t.favorites')
      .replace("<T>Favorites</T>","{t.favorites}")
      .replace('<Toolbar.Button','<Toolbar.Button data-provider-id="favorites"'),
    '          {props.instanceEntries.map(id=><div key={id} className="relative w-full" data-model-picker-provider={id}>',
    '            <Tooltip><TooltipTrigger render={<Toolbar.Button type="button" className={RAIL_BUTTON_CLASS_NAME}',
    '              data-provider-id={id} aria-label={props.name(id)} aria-pressed={props.selectedInstanceId===id}',
    '              onClick={()=>props.onSelectInstance(id)}><ProviderMark agent={id} size={20}/></Toolbar.Button>}/>',
    '            <TooltipPopup side={PICKER_TOOLTIP_SIDE} sideOffset={PICKER_TOOLTIP_SIDE_OFFSET}>{props.name(id)}</TooltipPopup></Tooltip>',
    '          </div>)}',
    '        </div></div></Toolbar.Root>);',
    '});',
  ].join("\n"));

  const combo=extract("combobox.tsx");
  save("combobox.tsx",[
    'import type * as React from "react";',
    'import {SearchIcon} from "lucide-react";',
    'import {Spinner} from "./spinner";',
    'import {cn} from "./cn";',
    'export '+combo("function ComboboxSearchInput(","function ComboboxTrigger(")
      .replace("typeof ComboboxInput",'"input"').replace("<ComboboxInput",'<input type="search"')
      .replaceAll("[&_input]:","").replace("flex w-full","flex w-full min-w-0 bg-transparent outline-none")
      .replace(/showTrigger=\{false\}\s+size="sm"\s+unstyled/,""),
  ].join("\n"));

  // Give the model and star separate, fully operable buttons instead of
  // nesting a button in another button. The check, shortcut and star are
  // the upstream row content with Huo labels and local provider marks.
  const row=extract("ModelListRow.tsx");
  save("ModelListRow.tsx",[
    'import {memo} from "react";',
    'import {CheckIcon,StarIcon} from "lucide-react";',
    'import {Button} from "./button";',
    'import {Kbd} from "./kbd";',
    'import {cn} from "./cn";',
    'import {ProviderMark} from "../ProviderMark";',
    'import {useLabels} from "../controlsContext";',
    'import type {Provider} from "../models";',
    'export const ModelListRow=memo(function ModelListRow(props:{',
    '  instanceId:Provider;slug:string;name:string;providerDisplayName:string;isSelected:boolean;',
    '  isFavorite:boolean;favoriteStarOnHover:boolean;disabledReason?:string;jumpLabel?:string;',
    '  highlighted:boolean;onChoose:()=>void;onHighlight:()=>void;onToggleFavorite:(id:Provider,slug:string)=>void;',
    '}){const t=useLabels(); const favorite=(props.isFavorite?t.removeFavorite:t.addFavorite).replace("{name}",props.name);',
    ' return <div className="model-entry group" data-highlighted={props.highlighted||undefined} onPointerMove={props.onHighlight}>',
    ' <button type="button" data-model-id={props.slug} disabled={!!props.disabledReason} aria-pressed={props.isSelected}',
    '   onClick={props.onChoose} title={props.disabledReason} className="flex items-center min-w-0 flex-1 gap-2 text-left">',
    '   <ProviderMark agent={props.instanceId} size={16}/>',
    row('      <div className="min-w-0 flex-1 text-left">',"          {props.subProvider ?").replaceAll("getDisplayModelName(model)","props.name"),
    '        </div></div></button>',
    '   {props.disabledReason ? <span className="model-disabled">{props.disabledReason}</span> : <>',
    row('            <Button\n              size="icon-xs"','          }\n          label={props.isFavorite')
      .replace('aria-label={props.isFavorite ? gt\`Remove from favorites\` : gt\`Add to favorites\`}',
        'data-favorite-id={props.slug} aria-pressed={props.isFavorite} title={favorite} aria-label={favorite}'),
    row('        {props.jumpLabel ?', '      </div>\n    </ComboboxItem>'),
    '   </>}</div>;',
    '});',
  ].join("\n"));

  const content=extract("ModelPickerContent.tsx");
  save("ModelPickerContent.tsx",[
    'import type {ReactNode} from "react";',
    'import type {Provider} from "../models";',
    'export function ModelPickerContent({sidebar,children}:{sidebar:ReactNode;children:ReactNode}){return (',
    '  <div className="relative flex w-screen max-w-90 flex-row overflow-hidden max-sm:h-56 max-sm:w-full max-sm:max-w-none" data-model-picker-content="true">',
    '    {sidebar}<div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-muted/40 border-l border-border/70">{children}</div>',
    '  </div>);}',
    'export function adjacentModelPickerProvider(input:{entries:readonly Provider[];selectedInstanceId:Provider|"favorites";direction:1|-1}){',
    '  const providers: Array<Provider|"favorites">=["favorites",...input.entries];',
    content("  const index = providers.indexOf(input.selectedInstanceId);","const EMPTY_MODEL_JUMP_LABELS"),
  ].join("\n"));

  const picker=extract("ProviderModelPicker.tsx");
  save("ProviderModelPicker.tsx",[
    'import type {ReactNode,RefObject} from "react";',
    'import {isElementOfAnyWindow} from "./ownerWindow";',
    'export '+picker("function lockBackgroundScroll(","/** What a docked effort column"),
    'export function ProviderModelPicker({searchInputRef,picker,...props}:{searchInputRef:RefObject<HTMLInputElement|null>;picker:ReactNode;effortColumn:ReactNode;footer:ReactNode}){return (',
    picker('            <div className="flex max-h-(--available-height)','          </DockedPickerContext>'),
    ');}',
  ].join("\n"));

  const effort=extract("ComposerModelEffort.tsx");
  save("ComposerModelEffort.tsx",[
    'import type {KeyboardEvent,ReactNode} from "react";',
    'import {CheckIcon,ZapIcon} from "lucide-react";',
    effort("const COLUMN_ROW =", "const COLUMN_LABEL"),
    "export "+effort("function ColumnRow(props:", "  if (!props.description)")
      .replace("  const gt = useGT();","").replace('  label: string;', '  value:string; label:string;')
      .replace('"data-effort-row": true,','"data-effort-row": true, "data-effort":props.value,')
      .replace(/          \{props.isDefault[\s\S]*?          <CheckIcon/,"          <CheckIcon")
      .replace(/        <\/>\s*\) : props\.isDefault[\s\S]*?: null\}/,"        </>\n      ) : null}"),
    '  return <button {...rowProps}>{content}</button>;\n}',
    effort("function moveBetweenRows(","function EffortLevels(")
      .replace('nextLevel(surfaceShortcutKey(event.nativeEvent) ?? event.key)','nextLevel(event.code.replace(/^Key/,""))'),
    'export function ComposerEffortColumn({title,name,children}:{title:string;name:string;children:ReactNode}){return <>',
    effort('      <div className="shrink-0 px-3 pt-2.5">','            {controls?.effort?.descriptor.label'),
    '            {title}</span><span className="ms-auto min-w-0 truncate text-muted-foreground text-xs" dir="auto">{name}</span></div></div>',
    effort("      {/* pt-2.5 puts","        {props.traits ? <EffortLevels"),
    '        {children}</div></>;}',
    effort("const FOOTER_SEGMENT =", "  if (!props.description) return <button {...buttonProps}")
      .replace("function SpeedSegment","export function SpeedSegment")
      .replace('role: "radio",','role: "radio", "data-speed":props.speed??"standard",')
      .replace('<FastBolt ultra={speed === "ultrafast"} />','<ZapIcon className="size-3 fill-current" aria-hidden/>'),
    '  return <button {...buttonProps}>{content}</button>;\n}',
    'export function ComposerPickerFooter({children}:{children:ReactNode}){return (',
    effort('    <div className="flex flex-wrap items-center gap-2 border-t border-border/70 bg-muted/40 px-3 py-2">','      {props.traits ? <SpeedControl'),
    '  {children}</div>);}',
  ].join("\n"));
}
