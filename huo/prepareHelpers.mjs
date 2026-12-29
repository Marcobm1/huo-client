import assert from "node:assert/strict";

// Adapt the row's plain-button branch without the orchestration store, hover
// actions or remote timestamps. Huo owns every helper, scope and decision.
export function prepareHelpers(source,save){
  const panel=source.get("ThreadSubagentsPanel.tsx"),notes=source.get("GuideNotes.tsx");
  function take(text,from,to){
    const start=text.indexOf(from),end=text.indexOf(to,start);
    assert.ok(start>=0 && end>start,from);
    return text.slice(start,end);
  }
  save("HelperRow.tsx",[
    'import type {ReactNode,ComponentProps} from "react";',
    take(panel,"const ROW_CLASS","const HOVER_HIDE_CLASS"),
    take(panel,"const TRIGGER_CLASS","interface PanelCtxValue"),
    'export function HelperRow(props:{rowId:string;avatar:ReactNode;title:string;meta:ReactNode;triggerProps:ComponentProps<"button">;titleBadge?:ReactNode;endAccessory?:ReactNode}){',
    take(panel,"const body = (","{props.trailing ?").replace("dir={textDirection(props.title)}",'dir="auto"'),
    '</span>',
    take(panel,"{props.meta || props.updatedAt ?","{props.updatedAt ?").replace("props.meta || props.updatedAt","props.meta"),
    '</span>) : null}</span></>);',
    take(panel,'return (\n    <div\n      data-subagent-panel-row','{props.rail ?').replace('0.5 + clampedDepth * 1.25','0.5'),
    take(panel,'<button type="button" {...props.triggerProps} className={TRIGGER_CLASS}>','</button>'),
    '{props.endAccessory}</button></div>);}',
  ].join("\n"));
  save("HelperNotes.tsx",[
    'import type {ReactNode} from "react";',
    take(notes,"export function GuideNoteMarker","export function GuideNotes"),
    'export function HelperNotes({notes}:{notes:{marker:string;note:ReactNode}[]}){return (',
    take(notes,'<ol className="flex flex-col gap-3">','<div className="flex min-w-0 flex-col gap-0.5">'),
    '{note}</li>))}</ol>);}',
  ].join("\n"));
  save("switch.tsx",source.get("switch.tsx").replace('from "~/lib/utils"','from "./cn"'));
}
