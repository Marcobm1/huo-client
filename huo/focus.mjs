// Use the original area controller, focus memory, dialog boundaries and deferred
// requests. The isolated client has no host router, native menus or panel store.
import assert from "node:assert/strict";

export function prepareFocus(source, save) {
  const text = source.get("workspaceFocus.ts");
  assert(text, "Missing workspace focus input");
  const imports = text.indexOf("import {\n  isElementOfAnyWindow,");
  const router = text.indexOf("/**\n * Starts workspace focus for the app:");
  const local = text.indexOf("/** Starts area focus for one window");
  assert(imports >= 0 && router > imports && local > router, "Review the upstream focus controller");

  const controller = (text.slice(imports, router) + text.slice(local))
    .replace(/    \/\/ HTML context menus[^\n]*\n    dismissContextMenu\(false\);\n/, "")
    // Include controls that expose disabled state through ARIA or Base UI alone.
    .replace("'[hidden], [inert], [data-closed],",
      "'[hidden], [inert], :disabled, [aria-disabled=\"true\"], [data-disabled], [data-closed],");
  assert(!/dismissContextMenu|AnyRouter|useRightPanelStore|threadPopoutWindow/.test(controller));
  assert(controller.includes('[aria-disabled="true"]'));
  save("workspaceFocus.ts", controller);
}
