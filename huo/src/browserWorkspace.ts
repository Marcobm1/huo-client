import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

const home="http://localhost:4173/",reports="http://localhost:4173/reports";
export type BrowserRequest={
  thread:"pilot-a"|"pilot-b";
  url:typeof home|typeof reports;
  width:number;
  height:number;
  dark:boolean;
  point:{x:number;y:number}|null;
};
export type BrowserSelection={selector:string;text:string;box:[number,number,number,number]};
export type BrowserSnapshot=BrowserRequest & {
  frame:string|null;
  title:"Atlas";
  lines:{level:"log"|"warn"|"error";text:string}[];
  selection:BrowserSelection|null;
};
export interface BrowserWorkspace {
  render(request:BrowserRequest,signal:AbortSignal):Promise<BrowserSnapshot>;
}
export class BrowserFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Browser operation failed: "+status);
    this.status=status;
  }
}

// These are two fixture identifiers. URL parsing would also accept normalized paths and aliases.
export function browserAddress(input:string):BrowserRequest["url"]|undefined {
  if(typeof input!=="string") return;
  switch(input.trim()) {
    case "localhost:4173":
    case "localhost:4173/":
    case "http://localhost:4173":
    case home: return home;
    case "localhost:4173/reports":
    case reports: return reports;
  }
}

const requestKeys=["thread","url","width","height","dark","point"];
const snapshotKeys=[...requestKeys,"frame","title","lines","selection"];
const pointKeys=["x","y"],lineKeys=["level","text"],selectionKeys=["selector","text","box"];
function exact(value:unknown,keys:string[]):value is Record<string,unknown> {
  return !!value && typeof value==="object" && !Array.isArray(value) &&
    Reflect.ownKeys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
}
function within(value:unknown,min:number,max:number):value is number {
  return typeof value==="number" && Number.isInteger(value) && value>=min && value<=max;
}

// Copy each primitive once. Neither a caller's serializer nor later UI edits can change the request.
function request(input:unknown):BrowserRequest|undefined {
  if(!exact(input,requestKeys)) return;
  const {thread,url,width,height,dark,point}=input;
  if((thread!=="pilot-a" && thread!=="pilot-b") || (url!==home && url!==reports) ||
    !within(width,320,1440) || !within(height,320,1440) || typeof dark!=="boolean") return;
  if(point===null) return {thread,url,width,height,dark,point};
  if(!exact(point,pointKeys)) return;
  const {x,y}=point;
  if(within(x,0,width-1) && within(y,0,height-1)) return {thread,url,width,height,dark,point:{x,y}};
}
export function validBrowserRequest(input:unknown):input is BrowserRequest {
  return request(input)!==undefined;
}

function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new BrowserFailure(status);
}
function plain(value:unknown,max:number):value is string {
  return typeof value==="string" && value.length<=max &&
    !/[\x00-\x08\x0b-\x1f\x7f-\x9f\p{Surrogate}]|<[^>]*>/u.test(value) &&
    !/\/\/|\\|\b(?:file|data|javascript):|\b[a-z]:\/|(?:^|[\s("'=])\/[\w.]|\blocalhost\b|\b127\.\d+\.\d+\.\d+\b|\[::1\]/i.test(value);
}
function jpeg(frame:unknown):frame is string {
  if(typeof frame!=="string" || frame.length>3_000_000 || frame.length%4 || !frame.startsWith("/9j/")) return false;
  try {
    // atob accepts whitespace and noncanonical padding. Require an exact round trip and JPEG end marker.
    const bytes=atob(frame);
    if(!bytes.endsWith("\xff\xd9") || btoa(bytes)!==frame) return false;
    // Skip length-prefixed metadata. A frame header must precede the first scan.
    let hasFrame=false;
    for(let i=2;i<bytes.length-5;) {
      if(bytes.charCodeAt(i++)!==0xff) return false;
      while(bytes.charCodeAt(i)===0xff) i++;
      const marker=bytes.charCodeAt(i++);
      const length=bytes.charCodeAt(i)*256+bytes.charCodeAt(i+1);
      if(length<2 || i+length>=bytes.length-2) return false;
      if(marker===0xda) return hasFrame && length>=8;
      if(marker>=0xc0 && marker<=0xcf && ![0xc4,0xc8,0xcc].includes(marker)) {
        if(length<11 || length!==8+3*bytes.charCodeAt(i+7)) return false;
        hasFrame=true;
      }
      i+=length;
    }
    return false;
  } catch {
    return false;
  }
}
function selection(value:unknown,{point,width,height}:BrowserRequest):BrowserSelection|null {
  if(value===null) return null;
  check(point && exact(value,selectionKeys));
  const {selector,text,box}=value;
  check(plain(selector,400) && plain(text,300) && Array.isArray(box) && box.length===4);
  const [x,y,w,h]=box;
  check(within(x,0,width-1) && within(y,0,height-1) && within(w,1,width-x) && within(h,1,height-y));
  return {selector,text,box:[x,y,w,h]};
}

function decode(bytes:ArrayBuffer,expected:BrowserRequest):BrowserSnapshot {
  let raw:string,value:unknown;
  try {
    raw=new TextDecoder("utf-8",{fatal:true}).decode(bytes);
    value=JSON.parse(raw);
  } catch {
    throw new BrowserFailure(502);
  }
  check(exact(value,snapshotKeys));
  const {thread,url,width,height,dark,point,title,frame,lines}=value;
  check(thread===expected.thread && url===expected.url && width===expected.width &&
    height===expected.height && dark===expected.dark);
  check(expected.point===null ? point===null :
    exact(point,pointKeys) && point.x===expected.point.x && point.y===expected.point.y);
  check(title==="Atlas" && jpeg(frame) && Array.isArray(lines) && lines.length<=30);
  for(const line of lines) {
    check(exact(line,lineKeys) && (line.level==="log" || line.level==="warn" || line.level==="error") &&
      plain(line.text,500));
  }
  const picked=selection(value.selection,expected);
  // JSON.parse overwrites duplicate keys. Count fields outside strings against the exact schema.
  let quoted=false,fields=0;
  for(let i=0;i<raw.length;i++) {
    if(quoted && raw[i]==="\\") i++;
    else if(raw[i]==='"') quoted=!quoted;
    else if(!quoted && raw[i]===":") fields++;
  }
  check(fields===snapshotKeys.length+(point ? pointKeys.length : 0)+lines.length*lineKeys.length+
    (picked ? selectionKeys.length : 0));
  return {...expected,title,frame,lines,selection:picked};
}

export function browserWorkspace():BrowserWorkspace|undefined {
  if(!session || isStale()) return;
  const grant=()=>document.querySelector<HTMLMetaElement>('meta[name="huo-browser"]')?.content;
  const csrf=grant();
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const headers={Accept:"application/json","Content-Type":"application/json","X-Baton-CSRF":csrf,
    "X-Huo-Pilot":session.digest,"X-Huo-Build":session.server};
  const path="/pilot/api/browser";
  return {
    async render(input,signal) {
      signal.throwIfAborted();
      const expected=request(input);
      check(expected,400);
      check(!isStale() && grant()===csrf,0);
      try {
        const response=await fetch(path,{method:"POST",mode:"same-origin",credentials:"same-origin",
          cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",headers,body:JSON.stringify(expected),signal});
        checkPilotResponse(response);
        signal.throwIfAborted();
        if(!response.ok) throw new BrowserFailure(response.status);
        check(response.status===200 && !response.redirected && response.body &&
          (!response.url || response.url===location.origin+path) &&
          response.headers.get("content-type")?.split(";")[0]==="application/json");
        let bytes=0;
        const limited=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
          transform(chunk,controller) {
            bytes+=chunk.byteLength;
            check(bytes<=4*1024*1024);
            controller.enqueue(chunk);
          },
        }),{signal});
        const data=await new Response(limited).arrayBuffer();
        signal.throwIfAborted();
        check(!isStale() && grant()===csrf,0);
        return decode(data,expected);
      } catch(error) {
        signal.throwIfAborted();
        if(error instanceof BrowserFailure) throw error;
        throw new BrowserFailure(0);
      }
    },
  };
}
