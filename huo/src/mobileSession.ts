import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

// The portable file and ordinary signed-in preview have neither capability.
const url=session && new URL(location.href);
const token=url && window.top===window && !url.username && !url.password &&
  document.querySelector<HTMLMetaElement>('meta[name="huo-mobile"]')?.content;
export const mobileEntry=!!token;
// This non-authorizing marker changes when the server loses its receipt ledger,
// the preview is reactivated or another device session replaces this one.
const scope=token && document.querySelector<HTMLMetaElement>('meta[name="huo-receipt-scope"]')?.content;
export const receiptScope=scope && /^[0-9a-f]{32}$/.test(scope) ? scope : undefined;

export function mobileChat(id?:string) {
  return id==="pilot-a" || id==="pilot-b" || id==="pilot-empty";
}

export async function acknowledge(thread:string,once:string,signal:AbortSignal) {
  if(!token || !session || !receiptScope || isStale() || !mobileChat(thread) || !/^[0-9a-f]{32}$/.test(once))return "failed";
  if(!navigator.onLine)return "waiting";
  let response:Response;
  try {
    response=await fetch("/pilot/api/mobile-receipt",{
      method:"POST",signal,mode:"same-origin",credentials:"same-origin",redirect:"error",cache:"no-store",
      referrerPolicy:"no-referrer",headers:{"Content-Type":"text/plain","X-Baton-CSRF":token,
        "X-Huo-Build":session.server,"X-Huo-Pilot":session.digest,"X-Huo-Receipt-Scope":receiptScope},body:thread+":"+once,
    });
  } catch {return signal.aborted?"failed":"waiting";}
  if([502,503,504].includes(response.status) && !response.headers.has("x-huo"))return "waiting";
  try {
    checkPilotResponse(response);
    if(!response.ok)return "failed";
    const receipt:unknown=await response.json();
    return receipt && typeof receipt==="object" && "once" in receipt && receipt.once===once ? "sent":"failed";
  } catch {return "failed";}
}
