import {pilotRead} from "./pilotSession.ts";
// Only navigation metadata and short plain-text excerpts cross this boundary.
export type Task = Readonly<{
  id: string;
  title: string;
  status: "queued" | "done";
  project: string;
  summary: string;
  threadId: string;
}>;
export type FileItem = Readonly<{id: string; path: string; project: string; excerpt: string}>;
export type Resources = {
  list(signal: AbortSignal): Promise<{tasks: Task[]; files: FileItem[]}>;
};

function record(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) throw new Error("Invalid resource");
  return input as Record<string, unknown>;
}

function identifier(input: unknown): string {
  if (typeof input !== "string" || !/^[\w-]{1,128}$/.test(input)) throw new Error("Invalid resource ID");
  return input;
}

function text(value: unknown, limit: number): string {
  if (typeof value !== "string" || !value.trim() || value.length > limit || value.includes("\0")) {
    throw new Error("Invalid resource text");
  }
  return value;
}

function items<T>(input: unknown, parse: (entry: Record<string, unknown>, id: string, project: string) => T): T[] {
  if (!Array.isArray(input) || input.length > 100) throw new Error("Invalid resource list");
  const seen = new Set<string>();
  return input.map(value => {
    const entry = record(value);
    const id = identifier(entry.id);
    if (seen.has(id)) throw new Error("Duplicate resource ID");
    seen.add(id);
    return parse(entry, id, text(entry.project, 160));
  });
}

export function readResources(input: unknown) {
  const data = record(input);
  const tasks = items<Task>(data.tasks, (entry, id, project) => {
    if (entry.status !== "queued" && entry.status !== "done") throw new Error("Invalid task status");
    return {id, project, status:entry.status, title:text(entry.title, 160),
      summary:text(entry.summary, 1024), threadId:identifier(entry.threadId)};
  });
  const files = items<FileItem>(data.files, (entry, id, project) => {
    // Display labels only. The client never resolves a path against a disk or URL.
    const path = text(entry.path, 256);
    if (!path.split("/").every(part => /^[\w-][\w.-]*$/.test(part))) throw new Error("Invalid relative file name");
    return {id, project, path, excerpt:text(entry.excerpt, 4096)};
  });
  return {tasks, files};
}

export const resources: Resources = {
  async list(signal) {
    signal.throwIfAborted();
    const origin = globalThis.location;
    if (!origin || !["http:", "https:"].includes(origin.protocol) ||
        !["127.0.0.1", "[::1]", "localhost"].includes(origin.hostname)) {
      throw new Error("The resource pilot requires a loopback host");
    }
    const response = await pilotRead("/api/pilot-resources", {
      signal, mode:"same-origin", redirect:"error", cache:"no-store", credentials:"omit",
      headers:{Accept:"application/json"},
    });
    if (!response.ok) throw new Error("Resource read failed: " + response.status);
    const data: unknown = await response.json();
    signal.throwIfAborted();
    return readResources(data);
  },
};
