import assert from "node:assert/strict";

// Extract the review controls and lazy query index without bringing in a host,
// worker pool, filesystem, or the upstream store. Pins guard each boundary.
export function prepareReview(source,save) {
  function section(file,from,to) {
    const text=source.get(file), start=text.indexOf(from), end=text.indexOf(to,start+from.length);
    assert(start>=0 && end>start,"Review the comparison boundary in "+file);
    return text.slice(start,end);
  }
  save("reviewQueries.ts",[
    'import type {ReviewSource as EnvironmentId, ReviewFile, ReviewList} from "../reviewWorkspace";',
    'type ReviewDiffFileStat = Pick<ReviewFile,"path"> & {previousPath?:string;changeType?:string};',
    'type ReviewFilePatchInput={revision:string;request:{file:ReviewDiffFileStat & {sourceKind:EnvironmentId}}};',
    'type ReviewDiffPreviewInput={file:{path:string}};',
    section("review.ts","export function reviewFilePatchQueries<Query>","interface PatchCheckState")
      .replace('ReviewFile["sourceKind"]','ReviewList["source"]')
  ].join("\n"));
  save("diffFileTree.logic.ts",[
    "type Node={path:string;depth:number};",
    "type FileTreeSortComparator=(left:Node,right:Node)=>number;",
    section("diffFileTree.logic.ts","export function collectDirectoryPaths","function withDepth("),
  ].join("\n"));
  save("DiffFileTree.tsx",[
    'import type {ReactNode} from "react";',
    'import {ChevronsDownUpIcon,ChevronsUpDownIcon} from "lucide-react";',
    'import {useLabels} from "../controlsContext";',
    'import {Button} from "./button";',
    'import {cn} from "./cn";',
    'import {SharedTooltipTrigger} from "./shared-tooltip";',
    'export function DiffFileTree({entries,directoryPaths,allDirectoriesExpanded,toggle,children}:{',
    'entries:readonly unknown[];directoryPaths:readonly string[];allDirectoriesExpanded:boolean;toggle:()=>void;children:ReactNode}){',
    'const t=useLabels();',
    section("DiffFileTree.tsx",'return (\n    <div className={cn("flex min-h-0 flex-1 flex-col bg-background"',"<FileTree\n")
      .replace(", className)",")").replace("<T>Files</T>","{t.files}").replace("{headerAccessory}","")
      .replaceAll("gt`Collapse all folders`","t.diffCollapse").replaceAll("gt`Expand all folders`","t.diffExpand")
      .replace("setAllDirectoriesExpanded(model, directoryPaths, !allDirectoriesExpanded)","toggle()"),
    "{children}</div>);}"
  ].join("\n"));
  save("DiffToolbar.tsx",[
    'import {Toggle} from "@base-ui/react/toggle";',
    'import {ToggleGroup} from "@base-ui/react/toggle-group";',
    'import {Rows3Icon,Columns2Icon,PilcrowIcon,WrapText as TextWrapIcon} from "lucide-react";',
    'import {useLabels} from "../controlsContext";',
    'import {SharedTooltipTrigger} from "./shared-tooltip";',
    'export function DiffToolbar({diffLayout,layout,wordWrap,setWordWrapOverride,diffIgnoreWhitespace,ignore,wide}:{',
    'diffLayout:string;layout:(x:"stacked"|"split")=>void;wordWrap:boolean;setWordWrapOverride:(x:boolean)=>void;',
    'diffIgnoreWhitespace:boolean;ignore:(x:boolean)=>void;wide:boolean}){',
    'const t=useLabels();return <>{wide && (',
    section("DiffPanel.tsx",'<ToggleGroup\n            aria-label={gt`Diff layout`}',"{testFileCount > 0 && (")
      .replace('variant="segmented"','data-diff-layout=""').replaceAll('variant="ghost"','data-diff-option=""').replaceAll('size="sm"','')
      .replace("updateClientSettings({ diffLayout: next })","layout(next)")
      .replace("</span>",")}")
      .replace("useDiffPanelSessionStore.getState().setIgnoreWhitespace","ignore")
      .replace("gt`Diff layout`","t.diffLayout").replace("gt`Stacked diff view`","t.diffStack").replace("gt`Split diff view`","t.diffSplit")
      .replace(/gt`Disable (diff )?line wrapping`/g,"t.diffUnwrap").replace(/gt`Enable (diff )?line wrapping`/g,"t.codeWrap")
      .replaceAll("gt`Show whitespace changes`","t.diffShow").replaceAll("gt`Hide whitespace changes`","t.diffHide"),
    "</>}"
  ].join("\n"));
  save("DiffFileStatus.tsx",source.get("DiffFileStatus.tsx")
    .replace('import { useGT } from "gt-react";','import {useLabels} from "../controlsContext";')
    .replaceAll('../ui/','./').replace('const gt = useGT();','const t = useLabels();')
    .replaceAll("gt`Retry loading diff`","t.retry").replace("gt`Partial diff preview`","t.diffPartial")
    .replace("gt`This file is too large to show in full. Counts include all changes.`","t.diffPartial"));
  save("commentSubmitShortcut.ts",source.get("commentSubmitShortcut.ts"));
  const file="DiffCommentAnnotation.tsx";
  save("DiffCommentAnnotation.tsx",[
    'import {MessageCircle,Trash2} from "lucide-react";',
    'import {Button} from "./button";',
    'import {useLabels} from "../controlsContext";',
    'import {isCommentSubmitShortcut} from "./commentSubmitShortcut";',
    'export function DiffCommentAnnotation({kind,rangeLabel,text:displayedText,onTextChange,onDelete,onCancel,onComment,pending}:{',
    'kind:"draft"|"comment";rangeLabel:string;text:string;onTextChange:(value:string)=>void;onDelete:()=>void;',
    'onCancel:()=>void;onComment:(value:string)=>void;pending:boolean}){',
    'const t=useLabels(), trimmedText=displayedText.trim();',
    section(file,'if (kind === "comment") {','const submit = (')
      .replace('dir={markdownProseDirection(displayedText)}','dir="auto"')
      .replace('{onDelete ? (','{(').replace(') : null}',')}')
      .replace("gt`Delete comment`","t.diffDelete"),
    'return (',
    section(file,'<div\n      data-diff-comment-annotation','<TextFieldDictationCover')
      .replace(/if \(speech && speech.state.phase[^]*?else onCancel\(\);/,"onCancel();"),
    '<textarea maxLength={2000} dir="auto" autoFocus aria-label={t.diffNote+" "+rangeLabel} placeholder={t.diffHint} value={displayedText}',
    'onChange={e=>onTextChange(e.currentTarget.value)} readOnly={pending}',
    section(file,'onKeyDown={(event) => {\n            // Unclaimed','{speech ? <TextFieldSpeechControls')
      .replace(", speech?.blocksSubmission","").replace("submit(speech, onComment);","onComment(trimmedText);")
      .replace("</TextFieldDictationCover>","").replace('gt`${{ shortcut }} to send`','t.diffLocal'),
    '<Button variant="ghost-muted" size="xs" onClick={onCancel}>{t.diffCancel}</Button>',
    '<Button size="xs" disabled={pending || !trimmedText} onClick={()=>onComment(trimmedText)}>{t.diffSave}</Button>',
    '</div></div>);}'
  ].join("\n"));
}
