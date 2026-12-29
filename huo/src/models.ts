import {pilotRead} from "./pilotSession.ts";
export const providers = ["codex", "claude-code", "gemini", "opencode", "local"] as const;
export type Provider = typeof providers[number];
export type Model = Readonly<{
  id: string;
  label: string;
  efforts: string[];
  fast: boolean;
  disabled: boolean;
  favorite: boolean;
}>;
export type ModelSource = {list(provider:Provider, signal:AbortSignal):Promise<Model[]>};

export function isProvider(value:unknown):value is Provider {
  return providers.some(provider => provider === value);
}

// Local models have no agent-models composer profile. Both pilots use this fixed list.
export function localModels():Model[] {
  return [
    {id:"ember:7b", label:"Ember 7B", efforts:[], fast:false, disabled:false, favorite:false},
    {id:"ember:32b", label:"Ember 32B", efforts:[], fast:false, disabled:true, favorite:false},
  ];
}

const maxModels = 2000;
const levels = ["none", "low", "medium", "high", "xhigh", "max"];

function record(raw:unknown) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid model record");
  return raw as Record<string,unknown>;
}

function ids(raw:unknown, limit = maxModels):string[] {
  if (!Array.isArray(raw) || raw.length > limit || new Set(raw).size !== raw.length ||
      raw.some(id => typeof id !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,119}$/.test(id) ||
        id.split("/").some(part => !part || part === "." || part === ".."))) {
    throw new Error("Invalid model IDs");
  }
  return raw;
}

function label(value:unknown, id:string) {
  if (value === undefined) return id;
  if (typeof value !== "string" || value.length > 200 || !value.trim() || /[\u0000-\u001f\u007f]/.test(value)) {
    throw new Error("Invalid model label");
  }
  return value.trim();
}

function supported(raw:unknown) {
  if (raw === undefined) return [];
  if (!Array.isArray(raw) || raw.length > 16 || new Set(raw).size !== raw.length ||
      raw.some(level => typeof level !== "string" || !/^[a-z]{1,24}$/.test(level))) {
    throw new Error("Invalid model efforts");
  }
  // A new CLI level is not selectable until Huo's chat contract supports it.
  return levels.filter(level => raw.includes(level));
}

// Project only the choices in Huo's composer groups. Never pass through sessions or settings.
export function readModels(provider:Provider, raw:unknown):Model[] {
  const data = record(raw);
  if (!isProvider(provider) || provider === "local" || record(data.profile).agent !== provider ||
      !Array.isArray(data.groups) || data.groups.length > 256) {
    throw new Error("Invalid provider catalogue");
  }
  const labels = record(data.labels);
  const efforts = data.efforts === null && provider === "opencode" ? {} : record(data.efforts);
  const favorite = new Set(ids(data.fav));
  const fast = new Set(ids(data.fast));
  // Only pilot responses mark unavailable examples. Huo normally omits hidden rows.
  const disabled = new Set(ids(data.disabled === undefined ? [] : data.disabled));
  const seen = new Set<string>();
  const rows:Model[] = [];
  for (const rawGroup of data.groups) {
    const group = record(rawGroup);
    const home = group.provider;
    if (typeof home !== "string" || !/^[\w.-]{1,120}$/.test(home) ||
        (home !== "fav" && provider !== "opencode" && home !== provider)) {
      throw new Error("Invalid model group");
    }
    for (const id of ids(group.models, maxModels - rows.length)) {
      if (seen.has(id) || favorite.has(id) !== (home === "fav") ||
          (provider === "opencode" && (!/^[\w.-]+\//.test(id) || (home !== "fav" && !id.startsWith(home+"/"))))) {
        throw new Error("Inconsistent model group");
      }
      seen.add(id);
      rows.push({
        id, label:label(Object.hasOwn(labels,id) ? labels[id] : undefined, id),
        favorite:favorite.has(id), disabled:disabled.has(id),
        fast:(provider === "codex" || provider === "claude-code") && fast.has(id),
        efforts:provider === "opencode" || !Object.hasOwn(efforts,id) ? [] : supported(efforts[id]),
      });
    }
  }
  for (const keys of [favorite, fast, disabled, Object.keys(labels), Object.keys(efforts)]) {
    for (const key of keys) if (!seen.has(key)) throw new Error("Unknown model in catalogue");
  }
  return rows;
}

// Bound the decoded response before parsing, including chunked profile metadata.
async function catalogue(response:Response):Promise<unknown> {
  if (!response.body) throw new Error("Missing model catalogue");
  let bytes = 0;
  const limited = response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > 2 * 1024 * 1024) throw new Error("Model catalogue too large");
      controller.enqueue(chunk);
    },
  }));
  return new Response(limited).json();
}

export const models:ModelSource = {
  async list(provider, signal) {
    signal.throwIfAborted();
    if (!isProvider(provider)) throw new Error("Invalid model provider");
    if (provider === "local") return localModels();
    const origin = globalThis.location;
    if (!origin || !["http:", "https:"].includes(origin.protocol) ||
        !["127.0.0.1", "[::1]", "localhost"].includes(origin.hostname)) {
      throw new Error("The model pilot requires a loopback host");
    }
    const response = await pilotRead("/api/agent-models?agent="+provider+"&composer=1", {
      signal, mode:"same-origin", redirect:"error", cache:"no-store", credentials:"omit",
      headers:{Accept:"application/json"},
    });
    if (!response.ok) throw new Error("Model read failed: "+response.status);
    const raw = await catalogue(response);
    signal.throwIfAborted();
    return readModels(provider, raw);
  },
};
