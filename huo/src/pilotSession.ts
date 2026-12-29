// Only the signed-in, same-origin rehearsal has these two server markers.
// The portable file and standalone fixture retain their original transports.
export type Build = {digest:string;server:string};
export function sessionBuild(url:URL,marker:string,server:string):Build|undefined {
  if(url.pathname!=="/pilot/" || !/^https?:$/.test(url.protocol) ||
    !["127.0.0.1","localhost","[::1]"].includes(url.hostname) ||
    !/^huo-pilot-v1:[a-f0-9]{64}$/.test(marker) || !/^[\w.-]{1,128}$/.test(server)) return;
  return {digest:marker.split(":")[1],server};
}
function marker(name:string) {
  return document.querySelector<HTMLMetaElement>('meta[name="'+name+'"]')?.content??"";
}
export const session=typeof document==="undefined" ? undefined :
  sessionBuild(new URL(location.href),marker("huo-pilot"),marker("huo-build"));
let changed=false;
export function isStale(){return changed;}
export const updateEvent="huo:preview-changed";

export function readPath(path:string) {
  // History is Baton's own API. Extra read-only projections live under the
  // disposable prefix, including the bounded, older-message page.
  if(/^\/api\/chat-threads(?:\?[\w=&%+.*-]*|\/[\w-]+(?:\/card)?)?$/.test(path)) return path;
  if(/^\/api\/(?:chat-threads\/[\w-]+\/messages\?before=\d+|pilot-details\/[\w-]+|pilot-resources|pilot-accounts\?[\w=&%+.-]+|agent-models\?[\w=&%+.-]+)$/.test(path))
    return "/pilot"+path;
  if(path==="/pilot/status") return path;
  throw new Error("Unsupported preview read");
}

export async function pilotRead(path:string,options:RequestInit) {
  if(!session) return fetch(path,options);
  if(changed || (options.method && options.method!=="GET") || options.body) throw new Error("Preview read unavailable");
  const headers=new Headers(options.headers);
  headers.set("X-Huo-Pilot",session.digest);
  const response=await fetch(readPath(path),{...options,headers,credentials:"same-origin",mode:"same-origin",
    cache:"no-store",redirect:"error",referrerPolicy:"no-referrer"});
  checkPilotResponse(response);
  return response;
}

export function checkPilotResponse(response:Response) {
  if(!session || changed) throw new Error("Preview read unavailable");
  if(response.status===401 || response.headers.get("X-Huo-Build")!==session.server ||
      response.headers.get("X-Huo-Pilot")!==session.digest) {
    changed=true;
    window.dispatchEvent(new Event(updateEvent));
    throw new Error("Preview changed");
  }
}
