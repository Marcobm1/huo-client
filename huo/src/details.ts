import {pilotRead} from "./pilotSession.ts";
// The pilot reads a fixed projection of the selected thread. No URLs or actions cross this boundary.
export type Pull = Readonly<{
  number:number;
  title:string;
  checks:"passed"|"pending"|"failed"|"unknown";
  merged:boolean;
}>;
export type Lineage = Readonly<{
  kind:"worker"|"helper"|"handoff"|"fork"|"rewind";
  execution:"queued"|"running"|"waiting"|"done"|"failed"|"stopped"|"idle";
  report:"pending"|"available"|"none";
  messages:Readonly<{role:"user"|"assistant"|"system";text:string}>[];
  from?:string;
  to?:string;
  branch?:string;
}>;
export type Worker = Readonly<{
  id:string;
  title:string;
  agent:string;
  model:string;
  status:"done"|"waiting"|"working"|"queued"|"failed"|"stopped"|"idle";
  lineage?:Lineage;
  summary:string;
  request:string;
  decision:string;
  pull:Pull|null;
  added:number;
  removed:number;
}>;
export type Details = Readonly<{id:string; pulls:Pull[]; workers:Worker[]; added:number; removed:number}>;
export type DetailsSource = {read(id:string,signal:AbortSignal):Promise<Details>};

function record(raw:unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid details record");
  return raw as Record<string,unknown>;
}

function identifier(raw:unknown) {
  if (typeof raw !== "string" || !/^[\w-]{1,128}$/.test(raw)) throw new Error("Invalid details ID");
  return raw;
}

function text(raw:unknown, required = false, limit = 4096) {
  if (typeof raw !== "string" || raw.length > limit || raw.includes("\0") || (required && !raw.trim())) {
    throw new Error("Invalid details text");
  }
  return raw;
}

function count(raw:unknown) {
  if (typeof raw !== "number" || !Number.isSafeInteger(raw) || raw < 0) throw new Error("Invalid details count");
  return raw;
}

function readPull(raw:unknown):Pull {
  const {number:value,title,checks,merged} = record(raw);
  const number = count(value);
  if (!number || typeof merged !== "boolean" ||
      (checks !== "passed" && checks !== "pending" && checks !== "failed" && checks !== "unknown")) {
    throw new Error("Invalid pull request");
  }
  return {number,title:text(title,true),checks,merged};
}

function readLineage(raw:unknown,status:Worker["status"]):Lineage {
  const {kind,execution,report,messages,from,to,branch} = record(raw);
  if ((kind !== "worker" && kind !== "helper" && kind !== "handoff" && kind !== "fork" && kind !== "rewind") ||
      (report !== "pending" && report !== "available" && report !== "none") ||
      !Array.isArray(messages) || messages.length > 128) throw new Error("Invalid lineage");
  const expected = status === "working" ? "running" : status;
  if (execution !== expected) throw new Error("Inconsistent execution");
  if ((kind === "worker" || kind === "helper") && (from !== undefined || to !== undefined || branch !== undefined)) {
    throw new Error("Unexpected version metadata");
  }
  return {kind,execution:expected,report,messages:messages.map(value=>{
    const {role,text:body} = record(value);
    if (role !== "user" && role !== "assistant" && role !== "system") throw new Error("Invalid lineage role");
    return {role,text:text(body,true,40000)};
  }),...(from === undefined ? {} : {from:identifier(from)}),...(to === undefined ? {} : {to:identifier(to)}),
    ...(branch === undefined ? {} : {branch:identifier(branch)})};
}

export function readWorker(raw:unknown,source:"details"|"turn"):Worker {
  const relation = source === "turn";
  const w = record(raw);
  const {status} = w;
  if (status !== "done" && status !== "waiting" && status !== "working" && status !== "queued" &&
      status !== "failed" && status !== "stopped" && status !== "idle") {
    throw new Error("Invalid worker status");
  }
  const lineage = w.lineage === undefined ? undefined : readLineage(w.lineage,status);
  if (relation ? !lineage || lineage.kind === "worker" : lineage && lineage.kind !== "worker") {
    throw new Error("Invalid worker source");
  }
  const helper = lineage?.kind === "helper";
  if (status === "idle" && (!relation || helper)) throw new Error("Invalid idle worker");
  const decision = text(w.decision);
  // A helper can signal that it is waiting without supplying the question.
  const waiting = status === "waiting";
  if (decision.trim() ? !waiting : waiting && !helper) throw new Error("Invalid worker decision");
  return {id:identifier(w.id),title:text(w.title,true),agent:text(w.agent,!helper),model:text(w.model),
    status,...(lineage ? {lineage} : {}),summary:text(w.summary,false,relation ? 40000 : 4096),
    request:text(w.request,false,relation ? 16000 : 4096),decision,pull:w.pull === null ? null : readPull(w.pull),
    added:count(w.added),removed:count(w.removed)};
}

export function readDetails(id:string,raw:unknown):Details {
  const data = record(raw);
  if (data.id !== identifier(id) || !Array.isArray(data.workers) || data.workers.length > 100 ||
      !Array.isArray(data.pulls) || data.pulls.length > data.workers.length) {
    throw new Error("Invalid thread details");
  }
  const workers = data.workers.map(w=>readWorker(w,"details"));
  const pulls = data.pulls.map(readPull);
  const added = count(data.added), removed = count(data.removed);
  // An old pull summary must never describe a newly selected worker.
  const related = workers.flatMap(worker=>worker.pull ? [worker.pull] : []);
  if (new Set(workers.map(w=>w.id)).size !== workers.length ||
      new Set(pulls.map(p=>p.number)).size !== pulls.length ||
      related.length !== pulls.length || related.some((pull,i)=>{
        const entry = pulls[i];
        return entry.number !== pull.number || entry.title !== pull.title ||
          entry.merged !== pull.merged || entry.checks !== pull.checks;
      }) ||
      workers.reduce((n,w)=>n+w.added,0) !== added || workers.reduce((n,w)=>n+w.removed,0) !== removed) {
    throw new Error("Inconsistent worker details");
  }
  return {id,pulls,workers,added,removed};
}

export const details:DetailsSource = {
  async read(id,signal) {
    signal.throwIfAborted();
    const origin = globalThis.location;
    if (!origin || !["http:", "https:"].includes(origin.protocol) ||
        !["127.0.0.1", "[::1]", "localhost"].includes(origin.hostname)) {
      throw new Error("The details pilot requires a loopback host");
    }
    const response = await pilotRead("/api/pilot-details/"+identifier(id), {
      signal, mode:"same-origin", redirect:"error", cache:"no-store", credentials:"omit",
      headers:{Accept:"application/json"},
    });
    if (!response.ok) throw new Error("Details read failed: "+response.status);
    const raw:unknown = await response.json();
    signal.throwIfAborted();
    return readDetails(id,raw);
  },
};
