// The text transcript includes one filename per line for clients without a viewer.
// Remove only the generated suffix so an identical line typed by the user survives.
export function messageText(text:string,files?:readonly File[]) {
  if(!files?.length) return text;
  const suffix=files.map(file=>"["+file.name+"]").join("\n");
  if(text===suffix) return "";
  return text.endsWith("\n"+suffix)?text.slice(0,-suffix.length-1):text;
}

// Treat clipboard and share-sheet text as inert input. Never dereference a URL.
export type Intake={text:string;files:File[];hidden:boolean;shared:boolean};
export type IntakeIssue="pasteSensitive"|"pasteLimit"|"sharedLost";
const hidden=/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f\ufeff\u{e0000}-\u{e007f}]/gu;
const credential=/(?:-----BEGIN (?:[\w ]+ )?PRIVATE KEY-----|\b(?:sk-[\w-]{16,}|AIza[\w-]{30,}|gh[pousr]_[\w-]{20,}|github_pat_[\w-]{20,})|\bBearer\s+\S{10,}|(?:api[_-]?key|password|access[_-]?token|secret)["']?\s*[:=]\s*["']?[^\s"']{6,})/i;

export function intake(raw:string,files:File[]=[],shared=false):Intake|IntakeIssue {
  if(raw.length>120000) return "pasteLimit";
  const normalized=raw.replace(/\r\n?/g,"\n");
  const text=normalized.replace(hidden,"");
  if(credential.test(text)) return "pasteSensitive";
  return {text,files,hidden:text!==normalized,shared};
}

export function sharedDraft(value:unknown):Intake|IntakeIssue {
  if(!value || typeof value!=="object") return "sharedLost";
  const {title,text,url,files}=value as Record<string,unknown>;
  if(!Array.isArray(files) || !files.every(file=>file instanceof File)) return "sharedLost";
  const lines:string[]=[];
  for(const part of [title,text,url]) {
    if(typeof part!=="string") return "sharedLost";
    const line=part.trim();
    if(line && !lines.some(before=>before.includes(line))) lines.push(line);
  }
  if(!lines.length && !files.length) return "sharedLost";
  return intake(lines.join("\n\n"),files,true);
}

// Consume the existing Huo service worker's one-shot MessagePort only on a
// share landing. A late reply cannot reach a different conversation.
export function receiveShare(done:(result:Intake|IntakeIssue)=>void) {
  const url=new URL(location.href);
  if(!url.searchParams.has("shared")) return;
  const requested=url.searchParams.get("shared")==="1";
  url.searchParams.delete("shared");
  history.replaceState(history.state,"",url);
  const channel=new MessageChannel();
  const close=()=>{clearTimeout(timer);channel.port1.close();};
  const timer=setTimeout(()=>{close();done("sharedLost");},5000);
  channel.port1.onmessage=event=>{close();done(sharedDraft(event.data));};
  try {
    const controller=requested && navigator.serviceWorker?.controller;
    if(!controller) throw new Error("Missing share");
    controller.postMessage({type:"huo-shared"},[channel.port2]);
  } catch {close();done("sharedLost");}
  return close;
}
