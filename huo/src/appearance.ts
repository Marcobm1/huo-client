// A blocking local entry in <head>. Resolve before CSS and before mounting React.
import {appearanceKey, defaults, load, resolve, validated, type Preferences} from "./preferences";

const system = matchMedia("(prefers-color-scheme: dark)");
const listeners = new Set<() => void>();
let prefs: Preferences = {...defaults};
let failed = false;
try {
  prefs = load(key => localStorage.getItem(key), location.protocol !== "file:");
} catch {
  // A denied store or corrupted input must leave the interface usable.
  failed = true;
}

function apply() {
  const root = document.documentElement;
  const {dark,look} = resolve(prefs, system.matches);
  root.classList.toggle("dark",dark);
  Object.assign(root.dataset, {look, mode:prefs.mode, ui:prefs.ui, chat:prefs.chat,
    wide:prefs.wide, font:prefs.font, contrast:prefs.contrast, still:prefs.still, solid:prefs.solid});
  return {prefs, dark, look, failed};
}

let current = apply();
function refresh() {
  current = apply();
  listeners.forEach(listener => listener());
}
system.addEventListener("change", () => {if (prefs.mode === "auto") refresh();});

const appearance = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {listeners.delete(listener);};
  },
  value: () => current,
  change(patch: Partial<Preferences>) {
    prefs = validated({...prefs, ...patch});
    try {
      localStorage.setItem(appearanceKey, JSON.stringify(prefs));
      failed = false;
    } catch {
      failed = true;
    }
    refresh();
  },
  reset: () => appearance.change(defaults),
};
declare global { interface Window { huoAppearance: typeof appearance } }
window.huoAppearance = appearance;
