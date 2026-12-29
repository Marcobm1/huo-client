import assert from "node:assert/strict";

// Use the shared page rows and segmented detail bar with a bounded Huo
// projection. Omit external links, remote avatars, stores and host commands.
export function preparePulls(source,save){
  function part(name,from,to){
    const text=source.get(name+".tsx");
    const start=text.indexOf(from),end=to?text.indexOf(to,start+from.length):text.length;
    assert(start>=0 && end>start,"Review pull view boundary in "+name+": "+from);
    return text.slice(start,end);
  }
  for(const name of ["toggle","toggle-group"]) save(name+".tsx",source.get(name+".tsx")
    .replace('"~/lib/utils"','"./cn"').replace('"~/components/ui/toggle"','"./toggle"'));
  const detail=(a,b)=>part("PullRequestDetailLayout",a,b);
  const present=(a,b)=>part("pullRequestPresentation",a,b);
  const beginRow=(file)=>part(file,'className={cn(\n        "flex items-center rounded-md [content-visibility:auto]',"onPointerEnter=")
    .replace("onSelect(entry)","onSelect(entry)").trim();
  save("PullControls.tsx",[
    'import {Children,isValidElement,useEffect,useRef,type ComponentProps,type ReactNode} from "react";',
    'import {ArrowLeftIcon,MessageSquareIcon,CircleDotIcon,CircleCheckIcon,CircleSlashIcon,CheckIcon,XCircleIcon,SendIcon,CircleXIcon} from "lucide-react";',
    'import type {Summary,Detail,CheckState,Verdict} from "../pullWorkspace";',
    'import {useLabels} from "../controlsContext";',
    'import {Button} from "./button";',
    'import {Toggle,ToggleGroup} from "./toggle-group";',
    'import {cn} from "./cn";',
    'type PullRequestState=Summary["state"];type PullRequestMergeability="conflicting"|"clean";',
    'type IssueState={name:string;category:"open"|"closed";closeReason?:"completed"|"other"};',
    part("pullRequestIcons","import {","import type"),
    part("pullRequestIcons","export const PullRequestGlyph"," satisfies Record")
      .replace(/msg\(\{ context: [^\n]+?\}\)`(\w+)`/g,(_,key)=>'"'+({Open:"pullOpen",Merged:"merged",Closed:"prDone",Draft:"prDraft"})[key]+'"')
      .replace(/text-emerald-600 dark:text-emerald-300\/90/,"text-success")
      .replace("text-zinc-500 dark:text-zinc-400/80","text-muted-foreground")
      .replace("text-red-600 dark:text-red-300/90","text-destructive")
      .replace("text-violet-600 dark:text-violet-300/90","pr-merged"),
    'export function PullRequestStateGlyph({state,isDraft}:{state:PullRequestState;isDraft:boolean}){',
    'const t=useLabels();const presentation=PULL_REQUEST_STATE_PRESENTATION[isDraft?"draft":state];return (',
    present('      <presentation.Icon\n        role="img"','</SharedTooltipTrigger>')
      .replaceAll("presentation.label","t[presentation.label]").replace(", className)",")"),
    ');}',
    'function PullRequestConflictGlyph({state,mergeability,className}:{state:PullRequestState;mergeability?:PullRequestMergeability;className:string;baseBranch?:string;isDraft:boolean}){',
    'const t=useLabels();return state==="open" && mergeability==="conflicting"?<PullRequestGlyph.conflicting role="img" aria-label={t.prConflict} className={cn("text-destructive",className)}/>:null;}',
    part("issuePresentation","export function issueStatePresentation","export function IssueStateGlyph"),
    'export function IssueStateGlyph({state}:{state:Summary["state"]}){const t=useLabels();',
    'const presentation=issueStatePresentation(state==="open"?{category:"open",name:t.pullOpen}:{category:"closed",name:t.prDone});',
    'return <presentation.Icon role="img" aria-label={presentation.label} className={cn("size-4 shrink-0",presentation.toneClassName)}/>;}',
    part("PullRequestListRow","export const PULL_REQUEST_ROW_CLASS","export function PullRequestRowAuthor")
      .replace("dir={textDirection(title)}",'dir="auto"')
      .replace("  updatedAt,","").replace(/\{updatedAt \? \([\s\S]*?\) : null\}/,"")
      .replace(/\) : updatedAt \? \([\s\S]*?\) : null\}/,") : null}").replaceAll("text-2xs","text-xs"),
    'type RowProps={entry:Summary;selected:boolean;onSelect:(entry:Summary)=>void;status:ReactNode;signals:ReactNode;meta:ReactNode};',
    'export function EntryRow({entry,selected,onSelect,status,signals,meta}:RowProps){',
    'const lines=<PullRequestRowLines layout="page" title={entry.title} status={status} meta={meta} signals={signals}',
    'number={<span className={PULL_REQUEST_ROW_NUMBER_CLASS}>#{entry.number}</span>}/>;',
    'return entry.kind==="pr"?(<div',beginRow("PullRequestRow"),
    'className={cn(PULL_REQUEST_ROW_CLASS,PULL_REQUEST_PAGE_ROW_CLASS)}>',
    part("PullRequestRow",'<PullRequestRowGlyph\n          state={entry.state}',"<PullRequestRowLines")
      .replace("entry.isDraft","false").replace("entry.mergeability",'entry.conflict?"conflicting":"clean"')
      .replace("baseBranch={entry.baseBranch}",""),
    '{lines}</button></div>):(<div',beginRow("IssueRow"),
    'className={cn(PULL_REQUEST_ROW_CLASS,PULL_REQUEST_PAGE_ROW_CLASS)}><IssueStateGlyph state={entry.state}/>{lines}</button></div>);}',
    'export function CommentCount({entry}:{entry:Summary}){return <>',
    part("IssueRow","{entry.commentCount > 0 ?","</>").replace("formatCount(entry.commentCount, locale)","entry.commentCount"),
    '</>;}',
    'const formatDiffCount=(n:number)=>String(n);',
    present('export function PullRequestDiffStat','/** The short label beside the checks')
      .replace("  const gt = useGT();","").replace(/aria-label=\{gt`[^\n]+/,'aria-label={"+"+additions+" −"+deletions}')
      .replace("text-diff-addition-foreground","text-success").replace("text-diff-deletion","text-destructive"),
    detail("export function PullRequestDetailHeaderBody","export function PullRequestChecksStatusLine")
      .replaceAll("const gt = useGT();","const t=useLabels();")
      .replace(/aria-label=\{gt\(\{[\s\S]*?receives changes from`\}/,'aria-label={t.prFrom}')
      .replace('gt`Pull request tabs`','t.prTabs').replace(/\s*\/\/ oxlint-disable-next-line[^\n]+/,"")
      .replace(/<span className="inline-flex min-w-16[\s\S]+?<\/span>/,'{files}'),
    'const CHECK_STATUS_PRESENTATION={passed:{Icon:CircleCheckIcon,toneClassName:"text-success"},failed:{Icon:CircleXIcon,toneClassName:"text-destructive"},pending:{Icon:CircleDotIcon,toneClassName:"text-warning"}};',
    present("export function PullRequestCheckStatusIcon","const CHECKS_STATE_PRESENTATION").replace("status: PullRequestCheckStatus","status: CheckState"),
    'export function CheckRows({jobs}:{jobs:Detail["jobs"]}){const visibleChecks=jobs,hasDetails=false,t=useLabels();return (',
    part("PullRequestChecksPopover","<ul\n          className={cn(","{check.url === null")
      .replace("status={check.status}","status={check.state}")
      .replace(/<SharedTooltipTrigger[\s\S]+?\/>/,'<span dir="auto" className="min-w-0 truncate" title={check.name}>{check.name}</span>')
      .replace("pullRequestCheckStatusLabel(check, resolve)",'check.state==="passed"?t.prPass:check.state==="failed"?t.prFail:t.prPending'),
    '</li>))}</ul>);}',
    'export function ActivityCard({author,children}:{author:ReactNode;children:ReactNode}){return <article',
    part("IssueDetailPanel",'className={cn(\n                    "flex flex-col gap-2 rounded-lg border border-border/60 p-3"','<PullRequestActorLabel actor={item.comment.author}').replace(/item.comment.internal && [^\n]*/,""),
    '{author}</PullRequestMetaLine></h3>{children}</article>;}',
    'export function useVerdicts(){const t=useLabels();',
    part("PullRequestReviewForm","const VERDICTS:","export function PullRequestReviewForm")
      .replace("PullRequestReviewVerdict","Verdict").replaceAll(" | Msg","").replaceAll('"request-changes"','"changes"')
      .replace(/msg\(\{ context: "review verdict" \}\)`(\w+)`/g,"t.pr$1")
      .replaceAll('msg("Review submitted")',"t.prReviewed").replace('msg("Request changes")',"t.prChange")
      .replace('msg("Changes requested")',"t.prRequested"),
    'return VERDICTS;}',
    'export function CommentSubmit({submitDisabled,submit}:{submitDisabled:boolean;submit:()=>void}){const t=useLabels();return (',
    part("PullRequestCommentForm",'<Button\n          size="xs"\n          variant="outline"\n          disabled={submitDisabled}',"</Button>")
      .replace('() => submitAfterDictation("comment")','submit').replace(/\{submitting === "comment"[\s\S]*/,"{t.prComment}"),
    '</Button>);}'
  ].join("\n"));
}
