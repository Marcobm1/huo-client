export const palettes = ["neutral", "huo", "mono", "mist", "plum"] as const;
export const sizes = ["s", "", "l", "xl"] as const;
const choices = {
  mode: ["auto", "light", "dark"], palette: palettes, night: ["", ...palettes],
  ui: sizes, chat: sizes, wide: ["", "l", "xl"], font: ["", "own"],
  contrast: ["", "more"], still: ["", "yes"], solid: ["", "yes"],
} as const;
export type Preferences = {[K in keyof typeof choices]: (typeof choices)[K][number]};
export const defaults: Preferences = {
  mode: "auto", palette: "neutral", night: "", ui: "", chat: "", wide: "",
  font: "", contrast: "", still: "", solid: "",
};

export function validated(value: unknown): Preferences {
  const clean = {...defaults};
  if (!value || typeof value !== "object") return clean;
  for (const key of Object.keys(choices) as (keyof Preferences)[]) {
    const raw = (value as Record<string,unknown>)[key];
    if (typeof raw === "string" && (choices[key] as readonly string[]).includes(raw)) {
      Object.assign(clean, {[key]: raw});
    }
  }
  return clean;
}

export const appearanceKey = "huo-client:appearance:v1";
export function load(read: (key: string) => string | null, sameOrigin: boolean): Preferences {
  const saved = read(appearanceKey);
  if (saved !== null) return validated(JSON.parse(saved));
  if (!sameOrigin) return {...defaults};
  const mode = read("baton-theme");
  const look = read("baton-look");
  const night = read("baton-look-dark");
  const type = read("baton-type");
  const existing = [mode, look, night, type].some(value => value !== null);
  const old = validated(type ? JSON.parse(type) : null);
  return validated({
    mode, palette: look || (existing ? "huo" : "neutral"), night,
    ui:old.ui, chat:old.chat, wide:old.wide, font:old.font, contrast:old.contrast, still:old.still,
  });
}

export function resolve(prefs: Preferences, darkSystem: boolean) {
  const dark = prefs.mode === "auto" ? darkSystem : prefs.mode === "dark";
  return {dark, look: dark && prefs.night ? prefs.night : prefs.palette};
}
