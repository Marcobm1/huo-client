// Huo's @path and @"path with spaces" are plain prompt text. Never resolve
// arbitrary pasted paths or turn them into file reads or navigable URLs.
export function mention(path:string) {
  if (!path || /["\r\n\0]/.test(path)) throw new Error("Invalid file reference");
  return /\s/.test(path) ? '@"'+path+'"' : "@"+path;
}

export type ComposerContextReferenceOccurrence = {
  contextId:string; source:string; start:number; end:number;
};

export function collectComposerContextReferences(text:string) {
  const found:ComposerContextReferenceOccurrence[]=[];
  for (const match of text.matchAll(/(?:^|\s)(@(?:"([^"\r\n]+)"|([^\s"@]+)))/gu)) {
    const end=match.index+match[0].length;
    found.push({contextId:match[2]??match[3],source:match[1],start:end-match[1].length,end});
  }
  return found;
}

type Segment = {type:"text";text:string} | {type:"mention";path:string;source:string};
export function splitPromptIntoComposerSegments(text:string):Segment[] {
  const parts:Segment[]=[];
  let last=0;
  for (const ref of collectComposerContextReferences(text)) {
    if (ref.start>last) parts.push({type:"text",text:text.slice(last,ref.start)});
    parts.push({type:"mention",path:ref.contextId,source:ref.source});
    last=ref.end;
  }
  if (last<text.length) parts.push({type:"text",text:text.slice(last)});
  return parts;
}

// Keep pasted math as source in the prompt. Rendering belongs to the answer.
export function markdownMathRanges(text:string) {
  return Array.from(text.matchAll(/\$\$[^$]+\$\$|\$[^$\n]+\$/g),m=>({start:m.index,end:m.index+m[0].length}));
}
export function composerMathRanges(text:string,find:typeof markdownMathRanges) {
  return find(text).map(range=>({...range,source:text.slice(range.start,range.end)}));
}
