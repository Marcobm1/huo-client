import assert from "node:assert/strict";

// Cut the pinned controls at the boundary with the upstream host. The fixture
// has local ASCII refs only. No path, script text, remote or terminal bridge.
export function prepareGit(source,save) {
  function section(file,from,to) {
    const text=source.get(file), start=text.indexOf(from), end=to?text.indexOf(to,start+from.length):text.length;
    assert(start>=0 && end>start,"Review Git extraction in "+file+": "+from);
    return text.slice(start,end);
  }
  const action=(a,b)=>section("GitActionsControl.tsx",a,b);
  const setup=(a,b)=>section("WorktreeSetupCard.tsx",a,b);
  save("GitControls.tsx",[
    'import type {ComponentProps,Dispatch,SetStateAction} from "react";',
    'import {FolderGit2Icon, FolderIcon, CheckIcon, XIcon, CircleAlertIcon, MinusIcon, CircleIcon,PlayIcon} from "lucide-react";',
    'import type {Checkout,GitTarget} from "../gitWorkspace";',
    'import {useLabels} from "../controlsContext";',
    'import {cn} from "./cn";',
    'import {Spinner} from "./spinner";',
    'import {WorkLogRow} from "./WorkLog";',
    'import {Checkbox} from "./checkbox";',
    'const trimAsciiWhitespace=(s:string)=>s.trim();',
    'const refSearchMatches=(name:string,query:string)=>name.toLowerCase().includes(query);',
    section("git.ts","export function sanitizeNewRefName","export function dedupeRemoteBranches"),
    section("BranchToolbar.logic.ts","export function shouldIncludeBranchPickerItem"),
    'export function filterBranches(names:string[],query:string){const branches={refs:names.map(name=>({name}))};',
    section("WorktreeBaseBranchPicker.tsx","const branchByName","const hasNextPage"),
    'return filteredItems;}',
    'export const stripClass='+section("BranchToolbar.tsx",'cn("gap-1 text-xs font-normal','\n').trim().replace(/}$/, "")+';',
    'export function CheckoutLabel({target}:{target:GitTarget}){const t=useLabels();return target==="local"?(',
    section("BranchToolbarEnvModeSelector.tsx",'<SelectItem value="local">','{showPreviousWorktree &&')
      .replace('<SelectItem value="local">',"").replace(/\{activeWorktreePath \?.*?\)\}/s,'<FolderIcon className="size-3" />')
      .replace(/<\/SelectItem>\s*<SelectItem value="worktree">/,'):(').replace('</SelectItem>',"")
      .replace('resolveCurrentWorkspaceLabel(activeWorktreePath, m)','t.gitLocal')
      .replace('resolveEnvModeLabel("worktree", m)','t.gitWorktree'),
    ');}',
    'type VcsRef={name:string;current:boolean;worktreePath?:GitTarget;isDefault:boolean};',
    'function ComboboxItem({hideIndicator,index,...props}:ComponentProps<"button">&{hideIndicator:boolean;index:number}){',
    'return <button type="button" className="git-ref" data-index={index} {...props}/>;}',
    section("BranchPicker.tsx","export function BranchPickerRefItem(")
      .replace("const gt = useGT();","const t = useLabels();")
      .replace(/: refName.isRemote.*?: refName.isDefault/s,": refName.isDefault")
      .replace(/gt\(\{ context: [^\n]*?\}\)`(current|worktree|default)`/g,
        (_,kind)=>({current:"t.gitCurrent",worktree:'refName.worktreePath==="local"?t.gitLocal:t.gitWorktree',default:"t.gitDefault"})[kind])
      .replace('<MiddleTruncate value={itemValue} className="flex-1" />','<bdi title={itemValue} className="truncate">{itemValue}</bdi>')
      .replace('text-3xs text-muted-foreground/45','text-xs text-muted-foreground'),
    'type WorktreeSetupStage={id:string;status:"done"|"failed"|"pending"|"running"|"warning"|"skipped"};',
    setup('function StageIcon','function ShimmerOverlay').replaceAll("text-secondary-label","text-muted-foreground")
      .replace("text-destructive-foreground","text-destructive").replace("opacity-40","opacity-90"),
    'export function SetupStage({status,label}:{status:WorktreeSetupStage["status"];label:string}){const stage={id:"setup",status};',
    'return (',
    setup('<WorkLogRow\n      data-worktree-setup-stage','trailing={')
      .replace(/ref=\{running[^\n]+/,"").replace(/\{running \? <ShimmerOverlay>.*?null\}/,""),
    '/>);}',
    'export function ProjectScript({primaryScriptLabel}:{primaryScriptLabel:string}){return <><PlayIcon className="size-3.5"/>',
    section("ProjectScriptsControl.tsx",'<span\n              dir="auto"\n              className={cn(', '</SharedTooltipTrigger>')
      .replace(/className=\{cn\([\s\S]+?\)\}/,'className="min-w-0 truncate"'),
    '</>;}',
    'export function CommitFiles({name,checkout,excludedFiles,setExcludedFiles}:{name:string;checkout:Checkout;',
    'excludedFiles:Set<string>;setExcludedFiles:Dispatch<SetStateAction<Set<string>>>}){',
    'const t=useLabels(),allFiles=checkout.files,allSelected=!excludedFiles.size,noneSelected=allFiles.length===excludedFiles.size;',
    'return (',
    action('<div className="space-y-3 rounded-xl bg-zinc-25','<div className="space-y-1">')
      .replace(/bg-zinc-25.*?dark:ring-white\/5/,'bg-muted/40 p-3 text-sm ring-1 ring-border')
      .replace(/<T context="the folder Git actions run in">Folder<\/T>/,"{t.project}")
      .replace("{target?.name}","{name}").replace('<T context="git branch">Branch</T>',"{t.branch}")
      .replace(/\{commitFilesStatus\?.*?\}/,'{checkout.branch}').replace("commitDialogIsDefaultRef",'checkout.branch==="main"')
      .replace("<T>Default branch</T>","{t.gitDefault}"),
    '<div className="flex items-center gap-2 px-2">',
    action('<Checkbox\n                        aria-label={gt`Include all files`','{!allSelected && !isEditingFiles')
      .replace("gt`Include all files`","t.gitInclude").replace(/\n\s*\)\}\n/,"\n").replace("<T>Files</T>","{t.files}"),
    '<span className="ms-auto">{allFiles.length-excludedFiles.size} / {allFiles.length}</span></div>',
    action("{allFiles.map((file) => {","<button")
      .replace("{isEditingFiles && (","").replace(/\)\}\s*$/,"").replace("gt`Include ${{ path: file.path }}`","file.path"),
    '<button type="button" className="truncate text-start" onClick={toggleExcluded}>{file.path}</button></div>);})}</div>);}'
  ].join("\n"));
}
