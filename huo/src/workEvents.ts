// Read-only events. Commands and tool output are text and never reach a shell.
type Read = Readonly<{kind:"read"; path:string}>;
type Tool = Readonly<{kind:"tool"; label:string; detail:string}>;
type Command = Readonly<{kind:"command"; command:string; output:string; exitCode:number|null; failed?:boolean}>;
export type WorkEvent = Read | Tool | Command;

function pathSegment(segment:string) {
  return /^[a-z0-9_-][a-z0-9_.-]*$/i.test(segment) && !segment.endsWith(".") &&
    !/^(?:con|nul|prn|aux|com\d|lpt\d)(?:\.|$)/i.test(segment);
}

export function parseWorkEvents(raw:unknown):WorkEvent[] {
  if (!Array.isArray(raw) || raw.length>512) throw new Error("Invalid work event list");
  let remaining = 1024*1024;
  function text(value:unknown,limit:number,multiline=false) {
    if (typeof value !== "string" || value.length>limit || (remaining-=value.length)<0 ||
        (!multiline && (!value.trim() || /[\u0000-\u001f\u007f]/.test(value)))) {
      throw new Error("Invalid work event text");
    }
    return value;
  }
  return Array.from(raw,(event:unknown):WorkEvent=>{
    if (!event || typeof event !== "object" || Array.isArray(event)) throw new Error("Invalid work event");
    const e = event as Record<string,unknown>;
    switch (e.kind) {
      case "read": {
        const path = text(e.path,256);
        // Only project-relative names from the fictional file catalogue. No URLs,
        // device names, dot segments, encoded separators or Windows drive paths.
        if (!path.split("/").every(pathSegment)) throw new Error("Invalid read path");
        return {kind:e.kind,path};
      }
      case "tool":
        return {kind:e.kind,label:text(e.label,256),detail:text(e.detail,16384,true)};
      case "command":
        if (e.exitCode!==null && (typeof e.exitCode !== "number" || !Number.isSafeInteger(e.exitCode))) {
          throw new Error("Invalid command exit code");
        }
        return {kind:e.kind,command:text(e.command,4096),output:text(e.output,262144,true),exitCode:e.exitCode,...(e.failed===true ? {failed:true} : {})};
      default:
        throw new Error("Unknown work event");
    }
  });
}

export function sampleWorkEvents():WorkEvent[] {
  const reads = Array.from({length:160},(_,i)=>({
    kind:"read",
    path:i===0 ? "docs/guide.md" : i===1 ? "src/atlas.ts" : "maps/"+String(i+1).padStart(3,"0")+".json",
  }));
  return parseWorkEvents([
    ...reads,
    {kind:"tool",label:"Checked the atlas index",detail:"Atlas index: 160 entries, 0 duplicates."},
    {kind:"command",command:"npm run verify:maps",exitCode:0,
      output:["Checking 160 maps",...reads.map(({path},i)=>"ok "+(i+1)+"  "+path),"160 maps verified."].join("\n")},
  ]);
}

export type WorkGroup = Readonly<{
  start:number;
  steps:number;
  event:Tool | Command | {kind:"read"; paths:string[]};
}>;

// Plan once per transcript. Only consecutive reads collapse together. A command
// or other tool always keeps its original position between batches of reads.
export function workPlan(events:readonly WorkEvent[]) {
  const groups:WorkGroup[] = [];
  let duration=0;
  for (let i=0;i<events.length;) {
    const current=events[i++];
    let event:WorkGroup["event"];
    let steps=1;
    if (current.kind==="read") {
      const paths=[current.path];
      while (i<events.length) {
        const next=events[i];
        if (next.kind!=="read") break;
        paths.push(next.path);
        i++;
      }
      event={kind:"read",paths};
      steps=Math.ceil(paths.length / 8);
    } else {
      event=current;
      if (current.kind==="command") steps=Math.min(20,1+Math.ceil(current.output.length / 128));
    }
    groups.push({event,start:duration,steps});
    duration+=steps;
  }
  return {groups,duration};
}

export function visibleReads(count:number,step:number) {
  return Math.min(count,step*8);
}

export function visibleOutput(output:string,step:number,steps:number) {
  if (step>=steps) return output;
  let end=Math.floor(output.length*step/steps);
  if (end>0 && output.charCodeAt(end)>=0xdc00 && output.charCodeAt(end)<=0xdfff) end--;
  return output.slice(0,end);
}
