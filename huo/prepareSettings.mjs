import assert from "node:assert/strict";

// Keep the upstream ranking and keyboard behavior. Only Huo's available
// settings enter the search, with the two translations from its catalogue.
export function prepareSettings(source,save) {
  function extract(file,from,to) {
    const text=source.get(file);
    const begin=text.indexOf(from),end=text.indexOf(to,begin);
    assert(begin>=0 && end>begin,file);
    return text.slice(begin,end);
  }
  save("settingsSectionNavigation.ts",source.get("settingsSectionNavigation.ts"));
  const ranking=extract("settingsSearch.ts","function titleMatchRank(","// These rows only exist")
    .replace("items: ReadonlyArray<SettingsSearchItem> = SETTINGS_SEARCH_ITEMS","items: ReadonlyArray<SettingsSearchItem>")
    .replace("translate: (message: string | Msg) => string = mSource","mSource: Lookup, translate: Lookup")
    .replace("settingsForThisPlatform(items)","items")
    .replaceAll("SETTINGS_NAV_LABELS[item.to]","item.section")
    .replaceAll("SETTINGS_SECTION_LABELS[item.to]","item.section");
  const arrows=extract("SettingsSidebarNav.tsx","const handleSearchKeyDown =","const handleNavKeyDown =")
    .replace("const handleSearchKeyDown =", "return")
    .replaceAll("      setScrollActiveResult(true);","")
    .replaceAll("      const result = results[next];\n      if (result) preloadSection(result.to);","");
  save("settingsSearch.ts",[
    'import type {KeyboardEvent} from "react";',
    'import type catalogue from "../catalogue.json";',
    'type Key=keyof typeof catalogue.en;',
    'type Lookup=(key:Key)=>string;',
    'export type SettingsSearchItem={id:string;to:string;title:Key;section:Key;searchTerms?:Key[];secondary?:boolean};',
    'function normalizeSearchText(text:string){return text.normalize("NFD").replace(/\\p{M}/gu,"").trim().toLowerCase().replace(/\\s+/g," ");}',
    ranking,
    'export function searchKeys(query:string,results:readonly SettingsSearchItem[],activeResultIndex:number,',
    '  setActiveResultIndex:(index:number)=>void,clearSearch:()=>void,handleSearchResultClick:(row:SettingsSearchItem)=>void){',
    arrows,'}',
  ].join("\n"));
}
