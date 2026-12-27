import assert from "node:assert/strict";

// Only the view stack, local ranking and browser history calls. No desktop router,
// provider registry or remote search. Source pins are checked by prepare.mjs.
export function prepareCommands(source,save) {
  function section(file,start,end) {
    const text = source.get(file);
    const a = text.indexOf(start), b = text.indexOf(end,a);
    assert(a >= 0 && b > a, file + ": inspect the palette boundaries");
    return text.slice(a,b);
  }
  save("CommandPaletteContent.tsx",source.get("CommandPaletteContent.tsx")
    .replace('import { T } from "gt-react";','import { useLabels } from "../controlsContext";')
    .replaceAll('"./ui/','"./')
    .replace('  const inputDisabled','  const labels = useLabels();\n  const inputDisabled')
    .replace('<T>Navigate</T>', '{labels.navigate}')
    .replace('<T>Back</T>', '{labels.back}')
    .replace('<T>Close</T>', 'labels.close'));
  save("CommandPalette.logic.ts",
    'type CommandPaletteView = {initialQuery?: string; section: "chat"|"projects"|"tasks"|"files"|"settings"};\n' +
    section("CommandPalette.logic.ts","export interface CommandPaletteSearchState {","export type CommandPaletteRow ="));
  save("navigationHistory.ts",
    section("navigationHistory.ts","export type HistoryDirection","function subscribeToNavigationHistory") +
    section("navigationHistory.ts","export function navigateHistory","/** Only for Electron"));
  save("paletteSearch.ts",
    section("paletteSearch.ts","const PICK_PREFIX_MIN_LENGTH",";") + ";\n" +
    section("paletteSearch.ts","const ALPHANUMERIC","// A two-letter Latin substring") +
    section("paletteSearch.ts","export const PALETTE_THREAD_LIMIT","/**\n * Searchable suffix"));
}
