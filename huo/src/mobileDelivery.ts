import type {Slot} from "./Composer";
import {receiptScope,type acknowledge} from "./mobileSession.ts";
import {isStale} from "./pilotSession.ts";

export type Delivery={
  once:string; at:number; edit:number; files:File[]; quote?:string; choice:Slot["choice"];
  state:"waiting"|"failed"|"sending";
};
export const hour=60*60*1000;
const key=(id:string)=>"huo-client:mobile-receipt:v1:"+id;

export function sameDraft(item:Delivery,slot:Slot) {
  return item.edit===(slot.edit??0) && item.files===slot.files && item.quote===slot.quote &&
    item.choice===slot.choice && !slot.draft.conflict;
}

export function forgetDelivery(slot:Slot,id:string) {
  slot.delivery=undefined;
  try {sessionStorage.removeItem(key(id));}
  catch {console.warn("Could not remove the pending receipt");}
}

export function restoreDelivery(slot:Slot,id:string) {
  if(slot.delivery || !slot.draft.enabled || !slot.value || slot.files.length || slot.quote || slot.edit)return;
  try {
    const raw=sessionStorage.getItem(key(id));
    if(!raw)return;
    const saved=JSON.parse(raw);
    if(receiptScope && saved?.scope===receiptScope && slot.draft.savedAt()===saved.revision && typeof saved.revision==="number" &&
      typeof saved.once==="string" && /^[0-9a-f]{32}$/.test(saved.once) &&
      Number.isFinite(saved.at) && saved.at<=Date.now() && Date.now()-saved.at<hour){
      slot.delivery={once:saved.once,at:saved.at,edit:0,files:slot.files,choice:slot.choice,state:"waiting"};
    } else forgetDelivery(slot,id);
  } catch {console.warn("Could not restore a pending receipt");}
}

export function prepareDelivery(slot:Slot):Delivery {
  const prior=slot.delivery;
  if(prior && sameDraft(prior,slot) && Date.now()-prior.at<hour)return prior;
  const item:Delivery={once:crypto.randomUUID().replaceAll("-",""),at:Date.now(),edit:slot.edit??0,
    files:slot.files,quote:slot.quote,choice:slot.choice,state:"sending"};
  slot.delivery=item;
  return item;
}

// A pending receipt is local to this tab. The only persisted words are in
// the existing opt-in draft. Never restore an incomplete attachment or quote.
export async function deliver(ack:typeof acknowledge,slot:Slot,id:string,item:Delivery,signal:AbortSignal){
  const result=await ack(id,item.once,signal);
  if(signal.aborted || slot.delivery!==item || isStale())return false;
  if(!sameDraft(item,slot)){
    forgetDelivery(slot,id);
    return false;
  }
  if(result==="sent")return true;
  item.state=result;
  if(result==="waiting" && receiptScope && slot.draft.enabled && !slot.files.length && !slot.quote && slot.value &&
    slot.draft.text===slot.value && slot.draft.check()){
    try {
      sessionStorage.setItem(key(id),JSON.stringify({once:item.once,at:item.at,revision:slot.draft.savedAt(),scope:receiptScope}));
    } catch {console.warn("Pending receipt available in memory only");}
  } else {
    try {sessionStorage.removeItem(key(id));}
    catch {console.warn("Could not reset the pending receipt");}
  }
  return false;
}
