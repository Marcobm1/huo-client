import assert from "node:assert/strict";

// Adapt the original two-pane inbox and its selection rules without the workflow runtime.
export function prepareInbox(source,save) {
  const view=source.get("WorkflowInbox.tsx");
  const logic=source.get("workflowInbox.logic.ts");
  const coordinator=source.get("ThreadNotificationCoordinator.logic.ts");
  function take(s,start,end) {
    const a=s.indexOf(start), b=s.indexOf(end,a);
    assert.ok(a>=0 && b>a,start);
    return s.slice(a,b);
  }
  const styles={
    pane:"flex min-h-0 w-full flex-col border-r md:w-[42%]",
    tools:"flex shrink-0 flex-wrap items-center gap-1.5 border-b",
    row:"group flex h-8 cursor-pointer",
    active:"border-l-primary bg-accent group-focus-visible/list",
    inactive:"border-l-transparent hover:bg-accent/50",
    summary:"flex shrink-0 items-center gap-3 border-t px-3 py-1.5",
    heading:"flex shrink-0 items-start gap-2 border-b px-4",
    body:"max-w-[72ch] px-4 py-3",
  };
  for (const [key,start] of Object.entries(styles)) styles[key]=take(view,start,'"');
  const step=take(logic,"export function workflowInboxNext","/** What a question links");
  save("inboxList.ts",[
    "export const inboxClasses="+JSON.stringify(styles,null,2)+";",
    "type WorkflowInboxRow = {key:string};",step,
    take(view,"function scrollReading(","const failureText").replace("function scrollReading","export function scrollReading"),
  ].join("\n"));
  save("inboxNotifications.ts",[
    take(coordinator,"export type ThreadNotificationKind","/**\n * Whether completion"),
    coordinator.slice(coordinator.indexOf("export function createThreadNotificationGate")),
  ].join("\n"));
}
