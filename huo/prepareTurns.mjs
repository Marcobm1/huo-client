import assert from "node:assert/strict";

// Extract only the presentational pieces of the pinned controls. Huo owns the
// request lifetime, dispatch mode, queue order and translated labels.
export function prepareTurns(source,save) {
  function between(input,start,end) {
    const from=input.indexOf(start),to=input.indexOf(end,from+start.length);
    assert(from!==-1 && to>from,"Missing turn control: "+start);
    return input.slice(from,to);
  }
  function capture(input,pattern) {
    const match=input.match(pattern);
    assert(match,"Missing turn markup: "+pattern);
    return match[1];
  }
  const button=between(source.get("ComposerPrimaryActions.tsx"),"  const sendButton = (","\n  const submit = (");
  const shape=capture(button,/className=\{cn\(\s+"([^"]+)"/);
  // Upstream's neutral message-action tokens are aliases of the primary roles.
  const tone=capture(button,/: "(bg-message-action [^"]+)"/)
    .replace("bg-message-action-hover","bg-[color-mix(in_srgb,var(--primary)_90%,var(--background))]")
    .replaceAll("message-action","primary");
  const icons=between(button,"      {isBusyOrHeld ? (","    </button>")
    .replace("isBusyOrHeld","pending")
    .replace("showResume",'mode==="resume"')
    .replace(/isEditingQueuedMessage \? \([\s\S]*?isRunning && isQueuing/,'mode==="queue"')
    .replace("isRunning",'mode==="steer"');
  const queue=source.get("QueuedRunsControl.tsx");
  const row=capture(queue,/className="(group\/queued [^"]+)"/);
  const bubble=between(queue,"      {/* Dashed and unfilled:","        {fold ? (")
    .replace(/props\.isEditing[\s\S]+?: ("border-muted-foreground\/40 text-muted-foreground"),/,"$1,")
    .replace(/fold === null && ("px-3 py-2"),[\s\S]+?expanded && "w-full",/,"$1,");
  const text=between(queue,'    <p className="whitespace-pre-wrap wrap-anywhere"','\n  );')
    .replace("{markdownProseDirection(prose)}",'"auto"').replace("{parts}","{text}");
  const actions=capture(queue,/className="(flex items-center gap-0\.5 pe-1 text-xs text-muted-foreground)"/);
  const send=capture(queue,/<Button\s+(size="xs"\s+variant="ghost-muted")\s+disabled=\{item\.runId[^]*?<ArrowUpIcon \/>\s+<T>Send now<\/T>/)
    .replace('size="xs"','size="xs-multiline"').replace(/\s+/g," ");
  const remove=capture(queue,/<Button\s+(size="icon-xs"\s+variant="ghost-muted")\s+aria-label=\{gt`Remove queued message`\}/)
    .replace(/\s+/g," ");
  save("TurnActions.tsx",[
    'import type {MouseEvent} from "react";',
    'import {ArrowUpIcon,CornerUpRightIcon,ListPlusIcon,PlayIcon,XIcon} from "lucide-react";',
    'import {Button} from "./button";',
    'import {Spinner} from "./spinner";',
    'import {cn} from "./cn";',
    '',
    'const clickOnce=(run:()=>void)=>(event:MouseEvent<HTMLButtonElement>)=>{',
    '  if (event.detail<=1) run();',
    '};',
    '',
    'export function TurnButton({mode,label,pending,disabled,onClick}:{',
    '  mode:"send"|"queue"|"steer"|"resume"; label:string; pending:boolean; disabled:boolean; onClick:()=>void;',
    '}) {',
    '  return (',
    '    <button type="button" data-turn-action={mode} aria-label={label} aria-busy={pending}',
    '      disabled={disabled || pending} onClick={clickOnce(onClick)}',
    '      onPointerDown={event=>event.preventDefault()}',
    '      className={cn(',
    '        "' + shape + '",',
    '        "' + tone + '",',
    '        "shrink-0 pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px] focus-visible:ring-2 focus-visible:ring-ring",',
    '      )}>',
    icons.trimEnd(),
    '    </button>',
    '  );',
    '}',
    '',
    'export function QueueRow({text,disabled,sendLabel,removeLabel,onSend,onRemove}:{',
    '  text:string; disabled:boolean; sendLabel:string; removeLabel:string; onSend:()=>void; onRemove:()=>void;',
    '}) {',
    '  return (',
    '    <li className="' + row + ' min-w-0">',
    bubble.trimEnd(),
    text.replace(/^/gm,"    "),
    '      </div>',
    '      <div className="' + actions + ' max-w-full flex-wrap justify-end">',
    '        <Button type="button" '+send+' disabled={disabled}',
    '          className="min-w-0 max-w-full wrap-anywhere pointer-coarse:min-h-[44px]"',
    '          aria-label={sendLabel} onClick={clickOnce(onSend)}>',
    '          <ArrowUpIcon aria-hidden/>{sendLabel}',
    '        </Button>',
    '        <Button type="button" '+remove+' disabled={disabled}',
    '          className="pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]"',
    '          aria-label={removeLabel} onClick={clickOnce(onRemove)}>',
    '          <XIcon aria-hidden/>',
    '        </Button>',
    '      </div>',
    '    </li>',
    '  );',
    '}',
  ].join("\n"));
}
