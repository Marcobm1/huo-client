type DraftStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const lifetime = 7 * 24 * 60 * 60 * 1000;

// One instance per open chat. The editor owns live text, selection and files.
// An empty saved string keeps the chat opted in. Removing its key opts out.
export class Draft {
  readonly key: string;
  enabled = false;
  text = "";
  conflict = false;
  error = false;
  private observed: string | null = null;
  private readonly storage: () => DraftStorage;
  private readonly now: () => number;

  constructor(chatId: string, storage: () => DraftStorage = () => window.localStorage, now = Date.now) {
    this.key = "huo-client:draft:v1:" + chatId;
    this.storage = storage;
    this.now = now;
    this.update("open");
  }

  savedAt():number|undefined {
    if(!this.enabled || !this.observed || this.conflict || this.error)return;
    return JSON.parse(this.observed).at;
  }

  check() {
    return this.update("check");
  }

  setEnabled(on: boolean, text: string) {
    return on ? this.update("write", text) : this.update("off");
  }

  save(text: string) {
    if (!this.enabled) return !this.conflict && !this.error;
    return this.update("write", text);
  }

  clear() {
    return this.save("");
  }

  resolve(choice: "mine" | "theirs", text: string) {
    return this.conflict && this.update(choice, text);
  }

  private update(action: "open" | "check" | "write" | "off" | "mine" | "theirs", text: string | null = null) {
    try {
      const store = this.storage();
      const raw = store.getItem(this.key);
      // Storage events can arrive after a flush. Recheck even on explicit
      // resolution in case the other tab edited or removed its draft again.
      if (action !== "open" && raw !== this.observed) {
        this.observed = raw;
        this.conflict = true;
        return false;
      }
      if (this.conflict && action !== "mine" && action !== "theirs") return false;
      if (action === "check") return !this.error;

      if (action === "open" || action === "theirs") {
        this.observed = raw;
        text = null;
        if (raw !== null) {
          const value = JSON.parse(raw);
          if (!Number.isFinite(value?.at) || typeof value.text !== "string") {
            throw new Error("Invalid draft");
          }
          if (this.now() - value.at >= lifetime) {
            store.removeItem(this.key);
            this.observed = null;
          } else {
            text = value.text;
          }
        }
      } else if (action === "off") {
        store.removeItem(this.key);
        this.observed = null;
      } else if (action === "mine" || !this.enabled || text !== this.text) {
        if (typeof text !== "string") throw new Error("Expected draft text");
        const next = JSON.stringify({at: this.now(), text});
        store.setItem(this.key, next);
        this.observed = next;
      }
      this.enabled = text !== null;
      this.text = text ?? "";
      this.conflict = false;
      this.error = false;
      return true;
    } catch {
      this.error = true;
      return false;
    }
  }
}
