import {pilotRead} from "./pilotSession.ts";
export const accountAgents = ["codex", "claude-code", "gemini"] as const;
export type AccountAgent = typeof accountAgents[number];
export type Target = "pc" | "sandbox";
const states = ["ready", "signed-out", "missing", "unavailable", "off", "unknown"] as const;
export type Health = typeof states[number];
export type AccountResult = {state:Health; quota?:{remaining:number; resetMinutes:number}};
export type AccountSource = {
  read(agent:AccountAgent, target:Target, signal:AbortSignal):Promise<AccountResult>;
};

export function checkScope(agent:AccountAgent, target:Target) {
  if (!accountAgents.includes(agent) || (target !== "pc" && target !== "sandbox")) {
    throw new Error("Invalid account scope");
  }
}

function record(value:unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid account record");
  return value as Record<string,unknown>;
}

function count(value:unknown, max:number) {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0 || value > max) {
    throw new Error("Invalid quota");
  }
  return value;
}

// Only the requested session's state and numeric quota can reach the component.
// A quota on the computer never implies that the container is signed in.
function project(agent:AccountAgent, target:Target, raw:unknown):AccountResult {
  const data = record(raw);
  if (data.agent !== agent || data.target !== target) throw new Error("Mismatched account scope");
  const state = states.find(value => value === data.state);
  if (!state) throw new Error("Invalid account state");
  if (data.quota === undefined) return {state};
  if (target !== "pc" || state !== "ready") throw new Error("Unexpected quota");
  const quota = record(data.quota);
  const remaining = count(quota.remaining, 100);
  const resetMinutes = count(quota.resetMinutes, 31 * 24 * 60);
  return {state, quota:{remaining, resetMinutes}};
}

async function readBody(response:Response):Promise<unknown> {
  if (!response.body) throw new Error("Missing account response");
  let bytes = 0;
  const limited = response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
    transform(chunk, controller) {
      bytes += chunk.byteLength;
      if (bytes > 4096) throw new Error("Account response too large");
      controller.enqueue(chunk);
    },
  }));
  const text = await new Response(limited).text();
  try {
    return JSON.parse(text);
  } catch {
    // SyntaxError messages can contain excerpts from the response.
    throw new Error("Invalid account response");
  }
}

export const accounts:AccountSource = {
  async read(agent, target, signal) {
    signal.throwIfAborted();
    checkScope(agent, target);
    const origin = globalThis.location;
    if (!origin || !["http:", "https:"].includes(origin.protocol) ||
        !["127.0.0.1", "[::1]", "localhost"].includes(origin.hostname)) {
      throw new Error("Account samples require a loopback host");
    }
    const response = await pilotRead("/api/pilot-accounts?agent="+agent+"&target="+target, {
      signal, mode:"same-origin", redirect:"error", cache:"no-store", credentials:"omit",
      referrerPolicy:"no-referrer", headers:{Accept:"application/json"},
    });
    signal.throwIfAborted();
    if (response.status !== 200 || response.redirected) throw new Error("Account read failed: "+response.status);
    const raw = await readBody(response);
    signal.throwIfAborted();
    return project(agent, target, raw);
  },
};
