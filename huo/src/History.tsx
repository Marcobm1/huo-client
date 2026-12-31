import {useCallback, useEffect, useMemo, useState} from "react";
import {AlarmClock, Archive, Check, ChevronDown, ChevronRight, Ellipsis, Folder, ListChecks,
  ListCollapse, ListFilter, RefreshCw, SquareCheck, X} from "lucide-react";
import {ConversationSearch, matches, type Filter} from "./Controls";
import {Actions, HistoryRow, Preview} from "./HistoryRow";
import {useLabels} from "./controlsContext";
import {useCompactRows,usePreviews} from "./workspacePreferences";
import {section,type HistoryModel,type Section} from "./historyState";
import type {Row} from "./adapter";
import {useSidebarMobile,useSidebarVisibility} from "./source/sidebar";
import {styles} from "./source/historyRow";
import {Menu,MenuItem,MenuPopup,MenuSeparator,MenuTrigger} from "./source/menu";
import {TooltipScrollDismissArea} from "./source/tooltip";
import {SharedTooltipProvider} from "./source/shared-tooltip";
import {Sheet, SheetPopup} from "./source/sheet";

const groups = ["ungroup","groupProject","groupSaved"] as const;
type Group = typeof groups[number];

function toggle<T>(set:Set<T>,id:T) {
  const next = new Set(set);
  if (!next.delete(id)) next.add(id);
  return next;
}

export function HistoryPane({model,selected,onSelect,query,setQuery,filter,setFilter}:{
  model:HistoryModel;selected?:string;onSelect:(id:string)=>void;query:string;setQuery:(q:string)=>void;
  filter:Filter;setFilter:(filter:Filter)=>void;
}) {
  const {rows,hits,totals,now,act,ahead,remember} = model;
  const t = useLabels();
  const {setOpenMobile,isMobile} = useSidebarMobile();
  const open = useSidebarVisibility();
  const {value:compact,write:setCompact,failed}=useCompactRows();
  const {value:previews}=usePreviews();
  const [group,setGroup] = useState<Group>("ungroup");
  const [folded,setFolded] = useState(new Set<string>());
  const [area,setArea] = useState<Section>("active");
  const [checked,setChecked] = useState<Set<string>>();
  const [preview,setPreview] = useState<Row>();
  const searching = !!query.trim();
  const multi = !!checked;
  const choose = useCallback((row:Row)=>{
    if (multi) {setChecked(ids=>toggle(ids ?? new Set<string>(),row.id));return;}
    remember(row);
    onSelect(row.id);
    setOpenMobile(false);
  },[multi,remember,onSelect,setOpenMobile]);
  useEffect(()=>{
    if (!open) {ahead.stop();setPreview(undefined);}
    const dismiss = (e:KeyboardEvent)=>{if (e.key === "Escape") ahead.stop();};
    window.addEventListener("keydown",dismiss);
    window.addEventListener("blur",ahead.stop);
    return ()=>{
      window.removeEventListener("keydown",dismiss);
      window.removeEventListener("blur",ahead.stop);
    };
  },[open,ahead]);
  useEffect(()=>{
    if (!model.changed) return;
    const timer = setTimeout(()=>model.dispatch("dismiss"),6500);
    return ()=>clearTimeout(timer);
  },[model.changed,model.dispatch,rows]);
  const buckets = useMemo(()=>{
    const map = new Map<string,Row[]>();
    const needle = query.trim().toLowerCase();
    const filtered = rows.filter(row=>{
      if (!matches(row,"",filter)) return false;
      if (!needle) return section(row,now) === area;
      return hits.has(row.id) || matches(row,needle) ||
        [row.group,row.machine,row.branch].some(value=>value.toLowerCase().includes(needle));
    });
    filtered.sort((a,b)=>Number(b.pinned)-Number(a.pinned));
    for (const row of filtered) {
      const key = group === "groupProject" ? row.project : group === "groupSaved" ? row.group : "";
      if (!map.has(key)) map.set(key,[]);
      map.get(key)!.push(row);
    }
    return [...map.entries()];
  },[rows,query,filter,area,now,hits,group]);
  const visible = buckets.flatMap(([key,items])=>folded.has(key) ? [] : items);
  const chosen = checked ? visible.filter(row=>checked.has(row.id)) : [];
  function switchTo(key:Section) {
    setQuery("");
    setChecked(undefined);
    setFolded(new Set());
    setArea(key);
    model.loadSection(key);
  }
  function sectionButton(key:Section) {
    const Icon = key === "snoozed" ? AlarmClock : key === "archived" ? Archive : null;
    return <button key={key} className={styles.section} data-section={key} aria-label={t[key]}
      aria-pressed={!searching && area === key} onClick={()=>switchTo(!searching && area === key ? "active" : key)}>
      {Icon && <Icon size={14}/>}<span>{t[key]}</span><span>{totals[key]}</span><ChevronRight size={13}/>
    </button>;
  }
  return <>
    <ConversationSearch query={query} setQuery={setQuery} filter={filter} setFilter={setFilter}>
      <MenuSeparator/>
      {groups.map(key=><MenuItem className="max-sm:min-h-11" key={key} onClick={()=>{setGroup(key);setFolded(new Set());}}>
        {key === "ungroup" ? <ListFilter/> : <Folder/>}{t[key]}{group === key && <Check className="ms-auto"/>}
      </MenuItem>)}
      <MenuSeparator/>
      <MenuItem className="max-sm:min-h-11" onClick={()=>{setCompact(!compact);}}>
        <ListCollapse/>{compact ? t.fullRows : t.compactRows}{failed && <span role="status">{t.unsaved}</span>}
      </MenuItem>
      <MenuItem className="max-sm:min-h-11" onClick={()=>setChecked(new Set())}><ListChecks/>{t.multi}</MenuItem>
      <MenuItem className="max-sm:min-h-11" onClick={model.retry}><RefreshCw/>{t.refreshRows}</MenuItem>
    </ConversationSearch>
    {checked && <div className="triage">
      <button aria-label={t.selectAll} onClick={()=>setChecked(new Set(visible.map(r=>r.id)))}><SquareCheck size={16}/></button>
      <span>{chosen.length} / {visible.length}</span>
      <Menu>
        <MenuTrigger aria-label={t.rowOptions} disabled={!chosen.length}><Ellipsis size={16}/></MenuTrigger>
        <MenuPopup align="end" aria-label={t.rowOptions}>
          <Actions section={searching ? "mixed" : area} pinned={chosen.every(row=>row.pinned)}
            run={change=>{act(change,chosen);setChecked(undefined);}}/>
        </MenuPopup>
      </Menu>
      <button aria-label={t.cancelSelect} onClick={()=>setChecked(undefined)}><X size={15}/></button>
    </div>}
    {!searching && area !== "active" && <div className="sections back-section">{sectionButton("active")}</div>}
    {(model.stale || model.searchError) && model.state === "ready" && <button className="local-hint" onClick={model.retry}>
      {model.searchError ? t.searchError : t.error} {t.retry}
    </button>}
    <SharedTooltipProvider>
      <TooltipScrollDismissArea className="rows" onScrollCapture={ahead.stop}>
        {buckets.map(([key,items])=><div key={key} className="history-group">
          {group !== "ungroup" && <button className={styles.group} data-row-group={key}
            aria-expanded={!folded.has(key)} onClick={()=>setFolded(old=>toggle(old,key))}>
            {folded.has(key) ? <ChevronRight size={14}/> : <ChevronDown size={14}/>}
            <bdi>{key || t.ungrouped}</bdi><span>{items.length}</span>
          </button>}
          {!folded.has(key) && items.map(row=><HistoryRow key={row.id} row={row}
            found={hits.get(row.id)?.found} selected={selected === row.id} enabled={open && !isMobile && previews}
            compact={compact} section={section(row,now)} checked={checked?.has(row.id)} now={now}
            ahead={ahead} onSelect={choose} act={act} onPreview={setPreview}/>)}
        </div>)}
        {!buckets.length && model.state === "ready" && <p role="status">{t.none}</p>}
      </TooltipScrollDismissArea>
    </SharedTooltipProvider>
    {model.changed && <div className="local-hint undo" aria-live="polite">
      <span>{t.localOnly}</span><button onClick={()=>model.dispatch("undo")}>{t.undo}</button>
    </div>}
    <div className="sections">
      {(totals.snoozed > 0 || area === "snoozed") && sectionButton("snoozed")}
      {sectionButton("settled")}
      {(totals.archived > 0 || area === "archived") && sectionButton("archived")}
    </div>
    <Sheet open={!!preview} onOpenChange={value=>{if (!value) setPreview(undefined);}}>
      <SheetPopup side="bottom" className="preview-sheet" aria-label={t.preview}>
        {preview && <Preview key={preview.id} row={preview} ahead={ahead}/>}
      </SheetPopup>
    </Sheet>
  </>;
}
