import {isStale} from "./pilotSession";
import {useCallback, useEffect, useMemo, useReducer, useState} from "react";
import type {History, Row, Counts, Card} from "./adapter";
import type {Snapshot} from "./live";

export type Section = "active" | "settled" | "archived" | "snoozed";
export type Change = "pin" | "unpin" | "restore" | "settle" | "archive" | "snooze";
type Patch = Partial<Pick<Row,"archived"|"done"|"snoozedUntil"|"pinned">>;
type Edits = Map<string,Patch>;

export function section(row:Row, now:number): Section {
  return row.archived ? "archived" : row.done ? "settled" :
    row.snoozedUntil > now ? "snoozed" : "active";
}

function patch(change:Change, now:number): Patch {
  if (change === "pin" || change === "unpin") return {pinned:change === "pin"};
  return {archived:change === "archive",done:change === "settle",snoozedUntil:change === "snooze" ? now+3600 : 0};
}

// Never store conversation identifiers or mutations in the browser profile.
type Undo = {current:Edits; previous?:Edits};
function edit(state:Undo, action:{ids:string[];change:Change;now:number} | "undo" | "dismiss"): Undo {
  if (action === "undo") return {current:state.previous ?? state.current};
  if (action === "dismiss") return {current:state.current};
  const current = new Map(state.current);
  const fields = patch(action.change, action.now);
  for (const id of action.ids) current.set(id,{...current.get(id),...fields});
  return {current,previous:state.current};
}

function reconcile(previous:Row[], next:Row[]) {
  // Compare the normalised fields including the pull summary, never a transcript.
  const old = new Map(previous.map(row=>[row.id,row]));
  const mapped = next.map(row=>{
    const saved = old.get(row.id);
    return saved && JSON.stringify(row) === JSON.stringify(saved) ? saved : row;
  });
  return mapped.length === previous.length && mapped.every((row,i)=>row === previous[i]) ? previous : mapped;
}

// Keep just one speculative request. A click may claim the transcript started
// by pointerdown. A hover only reads the small card, never the whole transcript.
export function readAhead(history:History) {
  type Pending<T> = {id:string;data:Promise<T>;stop:()=>void};
  let preview: Pending<Card> | undefined;
  let thread: Pending<Snapshot> | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let generation = 0;
  function start<T>(id:string, read:(signal:AbortSignal)=>Promise<T>) {
    const controller = new AbortController();
    const data = read(controller.signal);
    // A speculative read may be abandoned without a consumer.
    data.catch(err=>{
      if (!controller.signal.aborted) console.warn("History read failed",err instanceof Error ? err.name : "Error");
    });
    return {id,data,stop:()=>controller.abort()};
  }
  function stop() {
    generation++;
    clearTimeout(timer);
    preview?.stop();
    thread?.stop();
    preview = thread = undefined;
  }
  return {
    stop,
    older: history.older,
    fresh: history.read,
    get generation() {return generation;},
    card(id:string) {
      if (preview?.id === id) return preview;
      stop();
      const request = start(id, signal=>history.card(id,signal));
      preview = {...request,stop:()=>{
        request.stop();
        if (preview?.id === id && preview.data === request.data) preview = undefined;
      }};
      return preview;
    },
    press(id:string) {
      stop();
      thread = start(id,signal=>history.read(id,signal));
      timer = setTimeout(stop,1000);
    },
    read(id:string,signal:AbortSignal) {
      const match = thread?.id === id ? thread : undefined;
      if (match) thread = undefined;
      stop();
      if (!match) return history.read(id,signal);
      signal.addEventListener("abort",match.stop,{once:true});
      return match.data;
    },
  };
}

export function useHistory(history:History, query:string) {
  const [base,setBase] = useState<Row[]>([]);
  const [counts,setCounts] = useState<Counts>({doneCount:0,archivedCount:0});
  const [extra,setExtra] = useState({settled:false,archived:false});
  const [state,setState] = useState<"loading"|"error"|"ready">("loading");
  const [stale,setStale] = useState(false);
  const [refresh,retry] = useReducer(v=>v+1,0);
  const [search,setSearch] = useState<{query:string; rows:Row[];error?:boolean}>({query:"",rows:[]});
  const [past,setPast] = useState<Row[]>([]);
  const [edits,dispatch] = useReducer(edit,{current:new Map<string,Patch>()});
  const [now,setNow] = useState(()=>Date.now()/1000);
  const ahead = useMemo(()=>readAhead(history),[history]);
  useEffect(()=>()=>ahead.stop(),[ahead]);
  useEffect(()=>{
    const controller = new AbortController();
    const {signal} = controller;
    setState(value=>value === "error" ? "loading" : value);
    let summary: Counts | undefined;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const active = await history.list(signal,false,extra.settled,value=>{summary = value;});
        const archived = extra.archived && !signal.aborted ? await history.list(signal,true) : [];
        if (signal.aborted) return;
        const byId = new Map([...active,...archived].map(row=>[row.id,row]));
        setBase(old=>reconcile(old,[...byId.values()]));
        if (summary) setCounts(summary);
        setState("ready");
        setStale(false);
      } catch {
        if (signal.aborted) return;
        setState(value=>value === "ready" ? value : "error");
        if(isStale()) return;
        setStale(true);
      }
      if (!signal.aborted && !summary?.live) timer = setTimeout(()=>{if (!document.hidden) retry();},30000);
    };
    void load();
    const visible = ()=>{if (!document.hidden && !summary?.live && !isStale()) retry();};
    document.addEventListener("visibilitychange",visible);
    return ()=>{
      clearTimeout(timer);
      document.removeEventListener("visibilitychange",visible);
      controller.abort();
    };
  },[history,extra,refresh]);

  const term = query.trim();
  useEffect(()=>{
    if (!term) {setSearch(old=>old.query ? {query:"",rows:[]} : old); return;}
    const controller = new AbortController();
    const {signal} = controller;
    const timer = setTimeout(()=>{
      history.search(term,signal).then(rows=>{
        if (!signal.aborted) setSearch({query:term,rows});
      },()=>{if (!signal.aborted) setSearch({query:term,rows:[],error:true});});
    },200);
    return ()=>{clearTimeout(timer);controller.abort();};
  },[history,term,refresh]);

  useEffect(()=>{
    const clock = setInterval(()=>setNow(Date.now()/1000),30000);
    return ()=>clearInterval(clock);
  },[]);
  const loadSection = (section:Section)=>{
    if (section === "settled" || section === "archived") {
      setExtra(old=>old[section] ? old : {...old,[section]:true});
    }
  };
  const includeInactive = useCallback(()=>{
    setExtra(old=>old.settled && old.archived ? old : {settled:true,archived:true});
  },[]);
  const hits = useMemo(()=>new Map((term && search.query === term ? search.rows : []).map(r=>[r.id,r])),[term,search]);
  // Remember opened search results for tab history, never every query or excerpt.
  const remember = useCallback((row:Row)=>{
    setPast(old=>old.some(item=>item.id === row.id) ? old : [...old.slice(-99),{...row,found:""}]);
  },[]);
  const stored = useMemo(()=>{
    const merged = new Map(base.map(row=>[row.id,row]));
    for (const row of past) if (!merged.has(row.id)) merged.set(row.id,row);
    return [...merged.values()];
  },[base,past]);
  const rows = useMemo(()=>{
    const all = new Map(stored.map(row=>[row.id,row]));
    for (const row of hits.values()) if (!all.has(row.id)) all.set(row.id,row);
    return [...all.values()].map(row=>edits.current.has(row.id) ? {...row,...edits.current.get(row.id)} : row);
  },[stored,hits,edits.current]);
  const totals = {settled:counts.doneCount,archived:counts.archivedCount,active:0,snoozed:0};
  for (const row of rows) {
    const key = section(row,now);
    if (key === "active" || key === "snoozed") totals[key]++;
  }
  for (const row of stored) {
    const fields = edits.current.get(row.id);
    if (!fields) continue;
    const from = section(row,now), to = section({...row,...fields},now);
    if (from === "settled" || from === "archived") totals[from]--;
    if (to === "settled" || to === "archived") totals[to]++;
  }
  const act = useCallback((change:Change,items:Row[])=>{
    for (const row of items) if (hits.has(row.id)) remember(hits.get(row.id)!);
    dispatch({change,ids:items.map(r=>r.id),now:Date.now()/1000});
  },[hits,remember]);
  return {live:counts.live,decisions:counts.decisions,turns:counts.turns,debates:counts.debates,state,stale,retry,rows,stored,totals,now,hits,loadSection,includeInactive,remember,ahead,act,dispatch,
    changed:!!edits.previous,searchError:term === search.query && search.error};
}
export type HistoryModel = ReturnType<typeof useHistory>;
