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
  const roles = "background foreground card primary secondary muted muted-foreground accent border input message-surface surface-raised sidebar sidebar-row-active sidebar-row-hover info-foreground success-foreground error-foreground warning-foreground";
  const nav = "sidebar foreground muted-foreground border sidebar-row-hover sidebar-row-active";
  const glass = css.match(/@utility glass-backdrop \{[^}]*\}/);
  assert(glass, "Original backdrop utility changed");
  function extract(first,last) {
    const start = css.indexOf(first);
    const end = css.indexOf(last,start);
    assert(start >= 0 && end > start,"Original frame rule changed: " + first);
    return css.slice(start,end);
  }
  const lanes = extract("@layer components {\n  .chat-composer-lane {", "/* A workspace area with no control");
  const content = extract("  .chat-content-lane {","  /* ChatCanvas sets these");
  const drag = extract(".drag-region {\n  -webkit-app-region: drag;", "/* Keep parent scrollbar");
  const geometry = extract("  --workspace-topbar-height: 52px;", "  --workspace-titlebar-scroll-fade-height:");
  const gutters = extract("  --workspace-gutter: 0.75rem;", "  @variant dark {");
  // These utilities contain indented variants. Copy through their top-level brace.
  const overlays = ["surface-glass", "dialog-glass", "dialog-backdrop", "dropdown-glass", "visible-animate-spin"].map(name => {
    const start = css.indexOf("@utility " + name + " {");
    const end = css.indexOf("\n}", start);
    assert(start >= 0 && end > start, "Missing control utility: " + name);
    return css.slice(start,end+2);
  });
  return [
    glass[0], lanes, content, drag, ...overlays,
    ":root {", geometry, gutters,
    select(css, "contrast-command-selected contrast-command-highlight"),
    select(base, "z-sheet command-content-inset command-shell-inset floating-content-inset app-scrollbar-thumb-hover"),
    select(css, "color-zinc-25 font-sans font-mono shadow-composer"),
    select(base, "app-scrollbar-width control-radius sidebar-content-inset sidebar-row-content-inset glass-blur glass-opacity glass-saturation chat-content-max-width thread-details-panel-width appearance-contrast-border-boost app-scrollbar-thumb"),
    select(paper, roles + " primary-foreground ring secondary-label"),
    "}",
    ":root.dark {",
    select(night, "app-scrollbar-thumb-hover glass-blur glass-saturation app-scrollbar-thumb"),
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
