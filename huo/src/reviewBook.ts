import type {ReviewLine,ReviewList,ReviewPatch,ReviewSource,ReviewWorkspace} from "./reviewWorkspace.ts";
import {reviewFilePatchQueries} from "./source/reviewQueries.ts";
import {collectDirectoryPaths,compareDiffFileTreeEntries,diffFileTreePositions} from "./source/diffFileTree.logic.ts";

export type Note={revision:string;path:string;row:number;line:number;text:string;draft:boolean};
export type DisplayRow={left?:number;right?:number;unified?:number;muted?:boolean;change?:number};

// Keep the original patch indices even in split mode, which can display two
// independent comments at the same row. Filtering never renumbers a line.
export function displayRows(lines:ReviewLine[],split:boolean,ignore:boolean,annotated:Set<number>) {
  const rows:DisplayRow[]=[],changes:number[]=[];
  for(let i=0;i<lines.length;) {
    const start=i;
    if(lines[i].kind==="hunk" || lines[i].kind==="context") {
      rows.push({unified:i++});
      continue;
    }
    const before:number[]=[],after:number[]=[];
    while(lines[i]?.kind==="remove") before.push(i++);
    while(lines[i]?.kind==="add") after.push(i++);
    const pairs=Array.from({length:Math.max(before.length,after.length)},(_,j)=>{
      const left=before[j],right=after[j];
      const muted=ignore && left!==undefined && right!==undefined &&
        !annotated.has(left) && !annotated.has(right) &&
        lines[left].text.replace(/\s+/g,"")===lines[right].text.replace(/\s+/g,"");
      return {left,right,muted};
    });
    const first=rows.length;
    if(split) rows.push(...pairs);
    else {
      for(const {left,muted} of pairs) if(left!==undefined && !muted) rows.push({unified:left});
      for(const {right,muted} of pairs) if(right!==undefined) rows.push({unified:right,muted});
    }
    if(pairs.some(pair=>!pair.muted)) {
      rows[first].change=start;
      changes.push(first);
    }
  }
  return {rows,changes};
}

export function treeRows(paths:string[],closed:Set<string>) {
  const directories=collectDirectoryPaths(paths),positions=diffFileTreePositions(paths);
  const children=new Map<string,{path:string;depth:number}[]>();
  for(const path of [...directories,...paths]) {
    const dir=path.endsWith("/");
    const parent=path.slice(0,path.lastIndexOf("/",path.length-(dir?2:1))+1);
    const group=children.get(parent)??[];
    group.push({path,depth:path.split("/").length-(dir?1:0)});
    children.set(parent,group);
  }
  const compare=compareDiffFileTreeEntries(()=>positions);
  const rows:{path:string;depth:number}[]=[];
  function append(parent:string) {
    for(const entry of children.get(parent)?.sort(compare)??[]) {
      rows.push(entry);
      if(entry.path.endsWith("/") && !closed.has(entry.path)) append(entry.path);
    }
  }
  append("");
  return {rows,directories};
}

// One query index per source revision. An aborted or failed read is never
// cached, and an obsolete reader cannot populate a newer list.
function requests(api:ReviewWorkspace,{revision,source,files}:ReviewList) {
  const recent=new Map<string,ReviewPatch>();
  return reviewFilePatchQueries(({input})=>async(signal:AbortSignal)=>{
    const {path}=input.request.file;
    signal.throwIfAborted();
    const cached=recent.get(path);
    if(cached) return cached;
    const value=await api.patch(source,revision,path,signal);
    signal.throwIfAborted();
    if(recent.size>=8) recent.delete(recent.keys().next().value!);
    recent.set(path,value);
    return value;
  },{environmentId:source,sourceKind:source,files,input:{revision,request:{}}});
}

export class Comparison {
  list?:ReviewList;
  query?:ReturnType<typeof requests>;
  path="";
  notes:Note[]=[];
  closed=new Set<string>();
  accept(api:ReviewWorkspace,next:ReviewList) {
    if(next.revision===this.list?.revision && next.source===this.list?.source) return false;
    const changed=!!this.list;
    this.list=next;
    this.query=requests(api,next);
    if(!next.files.some(f=>f.path===this.path)) this.path=next.files[0]?.path??"";
    if(changed) this.notes=this.notes.filter(n=>n.text.trim());
    return changed;
  }
}

export class ReviewBook {
  api:ReviewWorkspace;
  views:Record<ReviewSource,Comparison>={task:new Comparison(),turn:new Comparison()};
  layout:"stacked"|"split"="stacked";
  wrap=true;
  ignore=false;
  constructor(api:ReviewWorkspace) {this.api=api;}
  pending=()=>Object.values(this.views).some(view=>view.notes.some(note=>note.text.trim()));
}
