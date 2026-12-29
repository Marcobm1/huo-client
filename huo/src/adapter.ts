import {pilotRead} from "./pilotSession.ts";
import {parseWorkEvents, type WorkEvent} from "./workEvents.ts";

import type {Snapshot} from "./live.ts";

// The pilot uses only fixed read routes. Never use a server-supplied URL.
export type Row = Readonly<{
  id: string;
  title: string;
  project: string;
  agent: string;
  model: string;
  count: number;
  updated: number;
  since: number;
  snoozedUntil: number;
  pinned: boolean;
  archived: boolean;
  done: boolean;
  state: string;
  effort: string;
  branch: string;
  machine: string;
  group: string;
  found: string;
  pull: Readonly<{number: number; state: string}> | null;
}>;
export type Counts = Readonly<{doneCount: number; archivedCount: number; live?:true; decisions?:true; turns?:true; debates?:true}>;
export type Card = Readonly<{
  said: {role: "user" | "assistant"; text: string} | null;
  pulls: {number: number; title: string; merged: boolean}[];
}>;
export type Message = Readonly<{id: number; role: "user" | "assistant"; text: string; at: number; attachments?:readonly File[]; attachmentId?:string; work?:readonly WorkEvent[]}>;
export type History = {
  list(signal: AbortSignal, archived?: boolean, includeDone?: boolean, onCounts?: (counts: Counts) => void): Promise<Row[]>;
  read(id: string, signal: AbortSignal): Promise<Snapshot>;
  older(id: string, before: number, signal: AbortSignal): Promise<Message[]>;
  card(id: string, signal: AbortSignal): Promise<Card>;
  search(query: string, signal: AbortSignal): Promise<Row[]>;
};

export class Missing extends Error {}

function record(x: unknown): Record<string, unknown> {
  if (!x || typeof x !== "object" || Array.isArray(x)) throw new Error("Invalid record");
  return x as Record<string, unknown>;
}
function validId(id: unknown): string {
  if (typeof id !== "string" || !/^[\w-]{1,128}$/.test(id)) throw new Error("Invalid thread ID");
  return id;
}
function label(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}
function count(value: unknown): number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? value : 0;
}
function seconds(value: unknown): number {
  // Huo timestamps are in seconds. Keep fractional seconds and reject dates outside the JS range.
  return typeof value === "number" && value > 0 && value <= 8.64e12 ? value : 0;
}
function pull(value: unknown): Row["pull"] {
  if (value == null) return null;
  const raw = record(value);
  const number = count(raw.number), state = label(raw.state);
  return number && ["open", "draft", "merged", "closed"].includes(state) ? {number, state} : null;
}

export function rows(input: unknown): Row[] {
  const {threads, snoozed = [], done = [], groups = []} = record(input);
  if (!Array.isArray(threads) || !Array.isArray(snoozed) || !Array.isArray(done) || !Array.isArray(groups)) {
    throw new Error("Invalid thread list");
  }
  const names = new Map<string, string>();
  for (const raw of groups) {
    const group = record(raw);
    const id = label(group.id);
    if (!id || names.has(id)) throw new Error("Invalid group ID");
    names.set(id, label(group.name));
  }
  const seen = new Set<string>();
  return [...threads, ...snoozed, ...done].map(raw => {
    const t = record(raw);
    const id = validId(t.id);
    if (seen.has(id)) throw new Error("Duplicate thread ID");
    seen.add(id);
    const state = label(t.state) || (label(t.waits) ? "waiting" : "");
    // The list promotes work that restarted out of a settled or snoozed section.
    const live = ["running", "approval", "question"].includes(state) || t.waits === "helpers";
    return {
      id, title: label(t.title), project: label(t.folder_label),
      agent: label(t.agent), model: label(t.model), count: count(t.msg_count),
      updated: seconds(t.updated_at), since: seconds(t.since),
      snoozedUntil: live || t.back === true ? 0 : seconds(t.snoozed_until),
      pinned: t.pinned === true, archived: t.archived === true, done: !live && t.done === true,
      state, effort: label(t.effort), branch: label(t.branch), machine: label(t.machine),
      group: names.get(label(t.group_id)) ?? label(t.group),
      found: t.found == null ? "" : label(record(t.found).text),
      pull: pull(t.pull),
    };
  });
}
export function card(input: unknown): Card {
  const data = record(input);
  if (!Array.isArray(data.pulls)) throw new Error("Invalid card");
  let said: Card["said"] = null;
  if (data.said !== null) {
    const {role, text} = record(data.said);
    if ((role !== "user" && role !== "assistant") || typeof text !== "string") {
      throw new Error("Invalid card excerpt");
    }
    said = {role, text};
  }
  const pulls: Card["pulls"] = [];
  for (const value of data.pulls.slice(0, 3)) {
    const raw = record(value);
    const match = /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/([1-9]\d*)\/?$/.exec(label(raw.url));
    const number = count(Number(match?.[1]));
    if (number) pulls.push({number, title: label(raw.title), merged: raw.merged === true});
  }
  return {said, pulls};
}
// Project only presentation fields from Huo's tool snapshots. Keep the latest update
// for a repeated call in its original position. Inputs never become executable actions.
export function projectTools(value:unknown) {
  if (!Array.isArray(value) || value.length>512) throw new Error("Invalid tool list");
  const calls=new Map<string,unknown>();
  for (const raw of value) {
    const item=record(raw);
    if (typeof item.id!=="string" || !item.id || item.id.length>300) throw new Error("Invalid tool ID");
    if (item.kind==="read" && item.name==="Read") {
      calls.set(item.id,{kind:"read",path:item.title});
    } else if (item.kind==="execute" && (item.exitCode!=null || item.status==="completed" || item.status==="failed")) {
      calls.set(item.id,{kind:"command",command:item.title,output:item.output ?? "",exitCode:item.exitCode ?? null,
        failed:item.status==="failed"});
    } else {
      calls.set(item.id,{kind:"tool",label:item.title ?? item.name,detail:item.output ?? item.status ?? ""});
    }
  }
  return parseWorkEvents([...calls.values()]);
}

export function messages(id: string, input: unknown): Message[] {
  const t = record(input);
  if (t.id !== validId(id) || !Array.isArray(t.messages)) throw new Error("Invalid history");
  let previous = 0;
  return t.messages.map(raw => {
    const m = record(raw);
    if (typeof m.id !== "number" || !Number.isSafeInteger(m.id) || m.id <= previous
      || (m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string") {
      throw new Error("Unsupported message");
    }
    previous = m.id;
    const work=m.role==="assistant" && m.tools!=null ? projectTools(m.tools) : [];
    return {id: m.id, role: m.role, text: m.content, at: seconds(m.created_at),
      ...(m.role==="user" && m.attachment_id ? {attachmentId:validId(m.attachment_id)}:{}), ...(work.length ? {work} : {})};
  });
}
export function snapshot(id:string,input:unknown):Snapshot {
  const page=record(input);
  const items=messages(id,page);
  const total=page.msg_count;
  if (total!==undefined && (typeof total!=="number" || !Number.isSafeInteger(total) || total<items.length)) {
    throw new Error("Inconsistent history count");
  }
  const result:Snapshot={messages:items,total};
  if(page.pilot_branch!==undefined) result.branch=validId(page.pilot_branch);
  if (page.live!=null) {
    const live=record(page.live);
    const {events,after}=live;
    if (live.thread_id!==id || typeof live.alive!=="boolean" || typeof live.busy!=="boolean" ||
        typeof after!=="number" || typeof events!=="number" || !Number.isSafeInteger(after) ||
        !Number.isSafeInteger(events) || after<0 || events<after) throw new Error("Invalid live session");
    if (live.alive && (live.busy || after<events)) result.session={id:validId(live.id),after};
  }
  return result;
}

async function request(signal: AbortSignal, suffix: string, capability?:(live:boolean,decisions:boolean,turns:boolean,debates:boolean)=>void): Promise<unknown> {
  signal.throwIfAborted();
  const origin = globalThis.location;
  if (origin && !["127.0.0.1", "[::1]", "localhost"].includes(origin.hostname)) {
    throw new Error("The history pilot requires a loopback host");
  }
  const result = await pilotRead("/api/chat-threads" + suffix, {
    signal, mode: "same-origin", redirect: "error", cache: "no-store",
    headers: {Accept: "application/json"},
  });
  if (suffix.startsWith("/") && result.status === 404) throw new Missing();
  if (!result.ok) throw new Error("Read failed: " + result.status);
  const data: unknown = await result.json();
  signal.throwIfAborted();
  capability?.(result.headers?.get("X-Huo-Pilot-Live")==="1",result.headers?.get("X-Huo-Pilot-Decisions")==="1",
    result.headers?.get("X-Huo-Pilot-Turns")==="1",result.headers?.get("X-Huo-Pilot-Debates")==="1");
  return data;
}
export const history: History = {
  async list(signal, archived = false, includeDone = false, onCounts) {
    const suffix = archived ? "?archived=true" : includeDone ? "?done=1000" : "";
    let live=false, decisions=false, turns=false, debates=false;
    const data = record(await request(signal, suffix, (enabled,actions,send,discuss)=>{
      live=enabled;decisions=enabled && actions;turns=enabled && !actions && send;debates=turns && discuss;
    }));
    const result = rows(data);
    signal.throwIfAborted();
    onCounts?.({doneCount: count(data.done_n), archivedCount: count(data.archived),...(live ? {live:true as const} : {}),...(decisions ? {decisions:true as const}:{}),...(turns ? {turns:true as const}:{}),...(debates ? {debates:true as const}:{})});
    return result;
  },
  async read(id, signal) { return snapshot(id, await request(signal, "/" + validId(id))); },
  async older(id, before, signal) {
    if (!Number.isSafeInteger(before) || before <= 0) throw new Error("Invalid message cursor");
    const page = record(await request(signal, "/" + validId(id) + "/messages?before=" + before));
    if (page.before !== before || !Array.isArray(page.messages) || page.messages.length > 100) {
      throw new Error("Invalid history page");
    }
    const items = messages(id, page);
    if (items.length && items[items.length - 1].id >= before) throw new Error("Overlapping history page");
    return items;
  },
  async card(id, signal) { return card(await request(signal, "/" + validId(id) + "/card")); },
  async search(query, signal) {
    const q = query.trim();
    if (!q) return [];
    if (Array.from(q).length > 200) throw new Error("Query too long");
    return rows(await request(signal, "?" + new URLSearchParams({q})));
  },
};
