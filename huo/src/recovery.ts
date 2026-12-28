import type {History,Message} from "./adapter.ts";
import type {Snapshot} from "./live.ts";

// A tail can move by more than one page during sleep. Database IDs are shared
// by many chats. Only overlapping rows and the thread count prove continuity.
export async function stitch(thread:string,previous:Snapshot|undefined,next:Snapshot,
  read:History["older"],signal:AbortSignal):Promise<Snapshot> {
  const prior=previous?.messages;
  const total=next.total;
  if (!prior?.length || total===undefined || previous?.total===undefined) return next;
  if (total<previous.total) throw new Error("Stale history");
  let recent=next.messages;
  const oldLast=prior.at(-1)!.id;
  if (!recent.length || recent.at(-1)!.id<oldLast) throw new Error("Stale history");
  const target=prior.length+total-previous.total;
  // Very long absences keep paging on demand. Do not fetch an unbounded
  // backlog at wake-up or claim that two disjoint windows are adjacent.
  if (target>recent.length+prior.length+1000) return next;
  while (recent[0].id>oldLast && recent.length<target) {
    const before=recent[0].id;
    const more=await read(thread,before,signal);
    signal.throwIfAborted();
    if (!more.length || more.at(-1)!.id>=before || recent.length+more.length>total) {
      throw new Error("Invalid history bridge");
    }
    recent=[...more.slice(-(target-recent.length)),...recent];
  }
  const split=prior.findIndex(item=>item.id>=recent[0].id);
  if (split===-1 || recent.length+split<target) throw new Error("Missing history");
  const items=prior.slice(0,split);
  for (const incoming of recent) {
    const old=prior[items.length];
    if (old && old.id!==incoming.id) return next;
    items.push(old && old.role===incoming.role && old.text===incoming.text && old.at===incoming.at &&
      JSON.stringify(old.work)===JSON.stringify(incoming.work) ? old : incoming);
  }
  if (items.length!==target) return next;
  const same=items.length===prior.length && items.every((m,i)=>m===prior[i]);
  return {...next,messages:same ? prior : items};
}

export function prefixBefore(older:Message[]|undefined,tail:Message[],total:number) {
  if (!older?.length || !tail.length) return [];
  const keep=older.filter(m=>m.id<tail[0].id);
  return keep.length+tail.length<=total ? keep : [];
}
