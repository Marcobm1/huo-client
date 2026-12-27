// The pilot reads a fixed projection of the selected thread. No URLs or actions cross this boundary.
export type Pull = Readonly<{
  number:number;
  title:string;
  checks:"passed"|"pending"|"failed"|"unknown";
  merged:boolean;
}>;
export type Worker = Readonly<{
  id:string;
  title:string;
  agent:string;
  model:string;
  status:"done"|"waiting"|"working"|"queued"|"failed";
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

function text(raw:unknown, required = false) {
  if (typeof raw !== "string" || raw.length > 4096 || raw.includes("\0") || (required && !raw.trim())) {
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

function readWorker(raw:unknown):Worker {
  const w = record(raw);
  const {status} = w;
  if (status !== "done" && status !== "waiting" && status !== "working" && status !== "queued" && status !== "failed") {
    throw new Error("Invalid worker status");
  }
  const decision = text(w.decision);
  if ((status === "waiting") !== Boolean(decision.trim())) throw new Error("Invalid worker decision");
  return {id:identifier(w.id),title:text(w.title,true),agent:text(w.agent,true),model:text(w.model),
    status,summary:text(w.summary),request:text(w.request),decision,pull:w.pull === null ? null : readPull(w.pull),
    added:count(w.added),removed:count(w.removed)};
}

export function readDetails(id:string,raw:unknown):Details {
  const data = record(raw);
  if (data.id !== identifier(id) || !Array.isArray(data.workers) || data.workers.length > 100 ||
      !Array.isArray(data.pulls) || data.pulls.length > data.workers.length) {
    throw new Error("Invalid thread details");
  }
  const workers = data.workers.map(readWorker);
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
    const response = await fetch("/api/pilot-details/"+identifier(id), {
      signal, mode:"same-origin", redirect:"error", cache:"no-store", credentials:"omit",
      headers:{Accept:"application/json"},
    });
    if (!response.ok) throw new Error("Details read failed: "+response.status);
    const raw:unknown = await response.json();
    signal.throwIfAborted();
    return readDetails(id,raw);
  },
};
