import {collectComposerContextReferences} from "./references.ts";

const MiB=1024*1024;
export const image=(file:File)=>/^image\/(?:jpeg|webp|png|gif)$/.test(file.type);
const documentText=(file:File)=>!image(file) && file.size<=MiB &&
  (file.type==="text/plain" || /\.(?:txt|md|csv|json|ts|py)$/i.test(file.name));

export function accepts(files:readonly File[]) {
  return files.length<=10 && files.every(file=>file.size<=(image(file)?4:50)*MiB);
}

// Convert only at commit. File objects stay in one tab. Binary tokens name
// positions in this turn's local file list, never a server upload.
export async function serializePrompt(value:string, attachments:readonly File[], quote?:string) {
  if (!accepts(attachments) || !(attachments.length || value.trim() || quote)) throw new Error("Invalid prompt");
  const text=(quote ? quote.replace(/^/gm,"> ")+"\n\n" : "")+value;
  const images:string[]=[], documents:{name:string;kind:"text";text:string}[]=[];
  const files:{name:string;token:string;size:number}[]=[];
  for (const [index,file] of attachments.entries()) {
    if (image(file)) {
      const bytes=new Uint8Array(await file.arrayBuffer());
      // Encode in small chunks to keep the JS argument list bounded.
      let binary="";
      for (let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192));
      images.push("data:"+file.type+";base64,"+btoa(binary));
    } else if (documentText(file) && documents.length<5) {
      documents.push({name:file.name,kind:"text",text:await file.text()});
    } else {
      files.push({name:file.name,size:file.size,token:"tab-"+index});
    }
  }
  return {text,images,documents,files,references:collectComposerContextReferences(value).map(r=>r.contextId)};
}

export type LocalTurn = {
  choice?:import("./modelSelection.ts").Choice;
  payload:Awaited<ReturnType<typeof serializePrompt>>;
  attachments:readonly File[];
  id:number;
  role:"user";
  text:string;
  at:number;
};
