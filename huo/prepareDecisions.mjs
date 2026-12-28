import assert from "node:assert/strict";

// Keep the fork's presentation and interaction primitives. Only Huo decides
// which actions exist, provides translated labels and handles each response.
export function prepareDecisions(source,save) {
  function extract(file) {
    return (start,end)=>{
      const input=source.get(file);
      const from=input.indexOf(start),to=input.indexOf(end,from+start.length);
      assert(from>=0 && to>from,file+" "+start);
      return input.slice(from,to);
    };
  }
  save("ComposerBanner.tsx",source.get("ComposerBanner.tsx")
    .split("\n").filter(line=>!line.includes("data-theme-id")).join("\n")
    .replace('"~/lib/utils"','"./cn"').replaceAll('"../ui/','"./'));

  // Only transient decisions come through these primary actions. A rule
  // with a wider scope has a separate, explicit control in the pilot.
  const approval=extract("ComposerPendingApprovalActions.tsx");
  save("ComposerPendingApprovalActions.tsx",[
    'import {TriangleAlertIcon} from "lucide-react";',
    'import {Button} from "./button";',
    'import {SharedTooltipTrigger} from "./shared-tooltip";',
    'type Decision="accept"|"decline";',
    'export function ComposerPendingApprovalActions({options,onRespond,disabled=false,isResponding=false,canRespond=true}:{',
    '  options:readonly {decision:Decision;label:string;warning?:string}[]; onRespond:(decision:Decision)=>void;',
    '  disabled?:boolean; isResponding?:boolean; canRespond?:boolean;',
    '}) {',
    approval("  const primaryOptions = options.filter(","  const moreOptions"),
    approval("  return (\n    <>\n      {primaryOptions.map(","      {moreOptions.length")
      .replace("onRespondToApproval(requestId, option.decision)","onRespond(option.decision)")
      .replace('size="sm-multiline"','data-decision-option={option.decision} size="sm-multiline" className="max-w-full wrap-anywhere pointer-coarse:min-h-11"'),
    '    </>\n  );\n}',
  ].join("\n"));

  // Keep the labelled group, visual controls and pressed state. No global
  // number keys, auto-submit, external previews or optimistic selection.
  const question=extract("ComposerPendingUserInputPanel.tsx");
  save("ComposerPendingUserInputPanel.tsx",[
    'import {useId} from "react";',
    'import {cn} from "./cn";',
    'import {CheckboxMark} from "./checkbox";',
    'import {ComposerBanner} from "./ComposerBanner";',
    'export function ComposerPendingUserInputPanel({question,options,selected,onSelect,multiSelect=false,disabled=false}:{',
    '  question:string; options:readonly {label:string;description?:string;value?:string}[];',
    '  selected:readonly string[]; onSelect:(value:string)=>void; multiSelect?:boolean; disabled?:boolean;',
    '}) {',
    '  const questionTextId=useId();',
    '  const questionTextAlign="text-start";',
    '  return (',
    question("          <ComposerBanner.Body", "            <div id={questionTextId}>"),
    '            <div id={questionTextId} dir="auto" className="pt-0.5 whitespace-pre-wrap text-foreground/85">{question}</div>',
    question('              role="group"', "                const isOptimisticallySelected")
      .replace('              role="group"','            <div role="group"')
      .replace("activeQuestion.options.map((option, index)","options.map((option)"),
    '                const isSelected=selected.includes(optionValue);',
    question("                const className = cn(", "                    {index < 9 ?")
      .replaceAll("activeQuestion.multiSelect","multiSelect")
      .replaceAll(/dir=\{textDirection\(option\.(?:label|description)\)\}/g,'dir="auto"')
      .replace("text-2xs","text-xs")
      .replace("flex w-full items-start","flex w-full pointer-coarse:min-h-11 items-start")
      .replace("(disabled || isResponding)","disabled").replace("!disabled && !isResponding","!disabled"),
    '                  </>\n                );',
    '                return (',
    question('                    <button\n                      type="button"\n                      aria-pressed={isSelected}', "                    {option.preview ?")
      .replace('type="button"','key={optionValue} type="button"')
      .replace("disabled || isResponding","disabled")
      .replace("handleOptionSelection(activeQuestion.id, optionValue)","onSelect(optionValue)"),
    '                );\n              })}\n            </div>\n          </ComposerBanner.Body>\n  );\n}',
    question("function OptionRadio(","function isComposerEditorElement("),
  ].join("\n"));

  // Render plan contents supplied by Huo. Omit the workspace write menu.
  const plan=extract("ProposedPlanCard.tsx");
  save("ProposedPlanCard.tsx",[
    'import type {ReactNode} from "react";',
    'import {Badge} from "./badge";',
    'export function ProposedPlanCard({title,badge,children}:{title:string;badge:string;children:ReactNode}){',
    plan('  return (\n    <div className="rounded-2xl border border-border/80', '        <Menu>')
      .replace(/<Badge variant="secondary">.*<\/Badge>\n          \{\}/,'<Badge variant="secondary">{badge}</Badge>')
      .replace("truncate text-sm","min-w-0 wrap-anywhere text-sm")
      .replace("dir={textDirection(title)}",'dir="auto"'),
    '      </div>\n      <div className="mt-4 wrap-anywhere">{children}</div>\n    </div>\n  );\n}',
  ].join("\n"));

  // The pending state follows the authoritative request. Never re-enable Stop
  // on a client timer while the server may still be reconciling an action.
  const primary=extract("ComposerPrimaryActions.tsx");
  save("ComposerPrimaryActions.tsx",[
    'import type {PointerEventHandler} from "react";',
    'import {cn} from "./cn";',
    'import {SharedTooltipTrigger} from "./shared-tooltip";',
    primary("const preventPointerFocus:","type StopPhase"),
    'export function StopGenerationButton({label,onStop,disabled=false,pending=false,compact=false}:{',
    '  label:string; onStop:()=>void; disabled?:boolean; pending?:boolean; compact?:boolean;',
    '}) {',
    primary('  return (\n    <SharedTooltipTrigger\n      render={\n        <button', '          aria-label={stopPhase')
      .replace('type="button"', 'type="button" data-decision-stop="" aria-busy={pending}')
      .replace("insidePendingAction ?","compact ?")
      .replace("flex shrink-0 cursor-pointer","flex shrink-0 cursor-pointer pointer-coarse:size-11 focus-visible:ring-2 focus-visible:ring-ring")
      .replace("preserveComposerFocusOnPointerDown ? preventPointerFocus : undefined","preventPointerFocus")
      .replace("!canOperateThread || isStopDisabled","disabled || pending"),
    '          aria-label={label}\n        />\n      }\n      label={label}',
    primary('    >\n      <svg width="12" height="12"','/** The collapsed mobile composer'),
  ].join("\n"));
}
