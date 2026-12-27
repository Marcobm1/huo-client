import {useSyncExternalStore} from "react";
import {useMediaQuery} from "./source/useMediaQuery";

const appearance = window.huoAppearance;

export function useInterfaceSize() {
  useSyncExternalStore(appearance.subscribe, appearance.value);
  return parseFloat(getComputedStyle(document.documentElement).fontSize);
}

export function useMotionDuration() {
  const {prefs} = useSyncExternalStore(appearance.subscribe, appearance.value);
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)");
  return reduce || prefs.still ? 0 : 200;
}

// The pilot owns only its namespaced keys. Never migrate an upstream profile.
function read(key:string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "null");
  } catch {
    console.warn("Sidebar preference unavailable. Using the default.");
    return null;
  }
}
export function readOpen(key:string) {
  const value = read(key);
  return typeof value === "boolean" ? value : null;
}
export function readWidth(key:string) {
  const value = read(key);
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}
export function writeLayout(key:string, value:boolean | number | null) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key,JSON.stringify(value));
  } catch {
    window.dispatchEvent(new Event("huo:layout-unsaved"));
  }
}
