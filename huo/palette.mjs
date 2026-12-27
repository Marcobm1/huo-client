// Select reviewed declarations verbatim from the audited web stylesheet.
// Do not import its runtime selectors, third-party layers, or branded presets.
import assert from "node:assert/strict";

export function defaultPalette(css) {
  function block(start) {
    const index = css.indexOf(start);
    assert(index >= 0, "Original rule changed: " + start);
    const text = css.slice(index, css.indexOf("\n}", index));
    return text.split("@variant dark {");
  }
  function select(text, keys) {
    return keys.split(" ").map(key => {
      const match = text.match(new RegExp("(?:^|\\n)\\s*(--" + key + ":[^;]+;)"));
      assert(match, "Missing original role: " + key);
      return "  " + match[1].trim();
    }).join("\n");
  }
  const [base, night] = block(":root {\n  --app-scrollbar-width:");
  const [paper, dark] = block(":root {\n  color-scheme: light;\n  --radius:");
  const [sidebar, inverse] = block("[data-app-sidebar] {\n  --background:");
  const roles = "background foreground card primary secondary muted muted-foreground accent border input message-surface surface-raised sidebar sidebar-row-active sidebar-row-hover";
  const nav = "sidebar foreground muted-foreground border sidebar-row-hover sidebar-row-active";
  const glass = css.match(/@utility glass-backdrop \{[^}]*\}/);
  assert(glass, "Original backdrop utility changed");
  const lane = css.match(/\.chat-composer-lane \{[^}]*\}/);
  assert(lane, "Original composer gutter changed");
  return [
    glass[0], lane[0],
    ":root {",
    select(css, "color-zinc-25 font-sans font-mono shadow-composer"),
    select(base, "app-scrollbar-width control-radius sidebar-content-inset sidebar-row-content-inset glass-blur glass-opacity glass-saturation chat-content-max-width thread-details-panel-width appearance-contrast-border-boost app-scrollbar-thumb"),
    select(paper, roles + " primary-foreground ring secondary-label"),
    "}",
    ":root.dark {",
    select(night, "glass-blur glass-saturation app-scrollbar-thumb"),
    select(dark, roles),
    "}",
    ':root[data-look="neutral"] [data-app-sidebar] {',
    select(sidebar, nav),
    "}",
    ':root.dark[data-look="neutral"] [data-app-sidebar] {',
    select(inverse, nav + " card secondary-label"),
    "}",
  ].join("\n") + "\n";
}
