import assert from "node:assert/strict";

// Isolate the original list logic. Huo has saved user/assistant messages,
// no projected work log, router, provider store or executing tools.
export function prepareTimeline(source,save) {
  function section(text,first,last) {
    const start=text.indexOf(first), end=text.indexOf(last,start);
    assert(start>=0 && end>start, "Review timeline boundary: "+first);
    return text.slice(start,end);
  }
  const timeline=source.get("MessagesTimeline.tsx");
  const user=source.get("TimelineUserMessageRow.tsx");
  const assistant=source.get("TimelineAssistantRows.tsx");
  const styles=(text,start)=>{
    const value=text.split('"').find(s=>s.startsWith(start));
    assert(value,"Review timeline style: "+start);
    return value;
  };
  const logic=source.get("MessagesTimeline.logic.ts");
  const anchor=source.get("timelineScrollAnchoring.ts");
  const restore=source.get("useTimelinePositionRestore.ts");
  save("scrollAnchor.ts",source.get("scrollAnchor.ts"));
  save("timelineScrollAnchoring.ts",[
    section(anchor,"export const CHAT_TIMELINE_ANCHOR_OFFSET","export type TimelineScrollMode"),
    section(anchor,"export interface RememberedTimelinePosition","  readonly disclosures?:"),"}",
    anchor.slice(anchor.indexOf("const rememberedTimelinePositions")),
  ].join("\n"));
  save("useTimelinePositionRestore.ts",[
    'import type {LegendListRef} from "@legendapp/list/react";',
    section(restore,"// A streaming reply","export const lastUserMessageRowIndex")
      .replace("function rowTargetOffset(","export function rowTargetOffset("),
  ].join("\n"));
  save("MessagesTimeline.logic.ts",section(logic,"interface TimelineEndState","export function resolveTimelineMinimapHeightStyle"));
  save("threadFind.ts",section(source.get("threadFind.ts"),"function clampThreadFindIndex","export interface ThreadFindAnnouncement"));
  const jump=source.get("TimelineOverlays.tsx");
  save("TimelineOverlays.tsx",[
    'import {ChevronDownIcon} from "lucide-react";',
    'import {Button} from "./button";',
    'import {useLabels} from "../controlsContext";',
    jump.slice(jump.indexOf("export function ScrollToEndButton"))
      .replace("  return (","  const labels = useLabels();\n  return (")
      .replace("<T>Scroll to end</T>","{labels.jumpEnd}")
      .replace('className="chat-scroll-to-bottom','className="jump chat-scroll-to-bottom'),
  ].join("\n"));
  const classes={
    list:styles(timeline,"messages-timeline-scroll scrollbar-gutter-both"),
    user:styles(user,"group @container flex flex-col items-end gap-1"),
    bubble:styles(user,"relative min-w-0 max-w-[80%] rounded-2xl text-message-foreground"),
    userActions:styles(user,"items-center text-xs tabular-nums opacity-0"),
    answer:styles(assistant,"relative min-w-0 px-1 py-0.5"),
    answerActions:styles(assistant,"flex items-center gap-2 text-xs tabular-nums transition-opacity"),
    reveal:styles(assistant,"opacity-0 pointer-coarse:opacity-100 focus-within:opacity-100 group-hover/assistant"),
  };
  save("MessagesTimeline.tsx",[
    'import {useState,useEffect} from "react";',
    'import type {MaintainScrollAtEndOptions} from "@legendapp/list/react";',
    'import type {Message} from "../adapter";',
    'export type MessagesTimelineRow = {id:string; kind:"message"; message:Message};',
    'export const timelineClasses = '+JSON.stringify(classes,null,2)+';',
    section(timeline,"const TIMELINE_LIST_HEADER","const TIMELINE_LIST_FADE_HEADER").replace("const ","export const "),
    section(timeline,"const TIMELINE_MAINTAIN_SCROLL_AT_END =","const EMPTY_RUN_IDS").replace("const ","export const "),
    "export "+section(timeline,"const maintainVisibleContentPosition =","  const refreshMinimap"),
    'export const listDefaults = {estimatedItemSize:'+section(timeline,'estimatedItemSize={','}').split('{')[1]+'};',
    section(timeline,"// LegendList recycles a row's container","const TimelineRowContent = memo")
      .replaceAll("\nfunction ", "\nexport function "),
  ].join("\n"));
}
