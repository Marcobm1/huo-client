import {useEffect, useRef, useState, type ReactElement, type ReactNode} from "react";
import {ArrowDown, ArrowUp, Check, ChevronDown, CornerDownLeft, ListFilter,
  LockKeyhole, MessageSquare, Search, X} from "lucide-react";
import {Button} from "./source/button";
import {Tooltip, TooltipPopup, TooltipTrigger} from "./source/tooltip";
import {Command, CommandDialog, CommandDialogPopup, CommandDialogTrigger, CommandFooter,
  CommandInput, CommandItem, CommandList, CommandPanel} from "./source/command";
import {AutocompleteEmpty} from "./source/autocomplete";
import {Input} from "./source/input";
import {Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuRadioItemIndicator, MenuTrigger} from "./source/menu";
import {Popover, PopoverPopup, PopoverTitle, PopoverTrigger} from "./source/popover";
import {useLabels} from "./controlsContext";
import type {Row} from "./adapter";

export function Hint({label, children}: {label:string; children:ReactElement}) {
  return <Tooltip onOpenChange={(open, details) => {
    // A sheet moves focus on entry and on return from a nested dialog. A tip
    // opened by that transfer would consume Escape before the sheet can close.
    if (open && details.reason === "trigger-focus" &&
        (details.trigger?.closest("[data-slot=sheet-popup],[data-sidebar=sidebar][data-mobile]") || matchMedia("(hover:none)").matches)) {
      details.cancel();
    }
  }}>
    <TooltipTrigger render={children} aria-label={label}/>
    <TooltipPopup describesTrigger={false}>{label}</TooltipPopup>
  </Tooltip>;
}

export function Tool({label, children, onClick, active, disabled}: {
  label:string; children:ReactNode; onClick:()=>void; active?:boolean; disabled?:boolean;
}) {
  const button = <Button variant="ghost" size="icon" aria-label={label} aria-pressed={active}
    disabled={disabled} onClick={onClick}>{children}</Button>;
  return disabled ? button : <Hint label={label}>{button}</Hint>;
}

const filters = ["allThreads", "withMessages", "emptyThreads"] as const;
export type Filter = typeof filters[number];
export function matches(row: Row, query: string, filter: Filter = "allThreads") {
  if (filter !== "allThreads" && (row.count > 0) !== (filter === "withMessages")) return false;
  return [row.title,row.project,row.model,row.agent].join(" ").toLowerCase().includes(query.trim().toLowerCase());
}

export function ConversationSearch({query, setQuery, filter, setFilter, children}: {
  children:ReactNode;
  query:string; setQuery:(value:string)=>void; filter:Filter; setFilter:(value:Filter)=>void;
}) {
  const t = useLabels();
  const field = useRef<HTMLInputElement>(null);
  return <div className="search-bar">
    <div className="search">
      <Search size={16} aria-hidden="true"/>
      <Input unstyled nativeInput dir="auto" ref={field} aria-label={t.search} type="search" maxLength={200} value={query}
        placeholder={t.searchShort} onChange={event=>setQuery(event.currentTarget.value)}/>
      {query && <Tool label={t.clearSearch} onClick={()=>{setQuery("");field.current?.focus();}}><X/></Tool>}
    </div>
    <Menu>
      <Hint label={t.filter}>
        <MenuTrigger aria-label={t.filter} data-filtered={filter!=="allThreads" || undefined}
          render={<Button variant="ghost" size="icon"/>}><ListFilter/></MenuTrigger>
      </Hint>
      <MenuPopup align="end" aria-label={t.filter}>
        <MenuRadioGroup value={filter} onValueChange={setFilter}>
          {filters.map(key => <MenuRadioItem closeOnClick key={key} value={key}>
            <span className="filter-option">{t[key]}<MenuRadioItemIndicator/></span>
          </MenuRadioItem>)}
        </MenuRadioGroup>
        {children}
      </MenuPopup>
    </Menu>
  </div>;
}

export function ModelDetails({model, provider}: {model:string; provider:string}) {
  const t = useLabels();
  return <Popover>
    <PopoverTrigger aria-label={t.modelDetails} className="model"
      render={<Button size="sm" variant="ghost"/>}>
      <bdi>{model || provider}</bdi><ChevronDown/>
    </PopoverTrigger>
    <PopoverPopup side="top" align="end" width="sm" padding="compact" aria-label={t.modelDetails}>
      <div className="model-info">
        <PopoverTitle>{t.modelDetails}</PopoverTitle>
        <dl>
          <div><dt>{t.provider}</dt><dd dir="auto">{provider || t.unknown}</dd></div>
          <div><dt>{t.model}</dt><dd dir="auto">{model || t.unknown}</dd></div>
        </dl>
        <span><LockKeyhole size={13}/>{t.readOnly}</span>
      </div>
    </PopoverPopup>
  </Popover>;
}

// Narrow use of the original command UI. Only loaded conversations are available.
export function QuickSwitch({rows, selected, onSelect}: {
  rows:Row[]; selected?:string; onSelect:(id:string)=>void;
}) {
  const t = useLabels();
  const [open,setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    function key(event:KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey ||
          event.key.toLowerCase() !== "k" || event.defaultPrevented || event.isComposing || event.repeat) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable ||
          target.closest("input,textarea,select,[role=textbox],[role=dialog]"))) return;
      if (!rows.length || open) return;
      event.preventDefault();
      setOpen(true);
    }
    document.addEventListener("keydown",key);
    return ()=>document.removeEventListener("keydown",key);
  },[rows.length,open]);
  return <CommandDialog open={open} onOpenChange={setOpen}>
    <Hint label={t.quick}>
      <CommandDialogTrigger aria-label={t.quick} aria-keyshortcuts="Control+k Meta+k" ref={trigger}
        disabled={!rows.length} render={<Button variant="ghost" size="icon"/>}><Search/></CommandDialogTrigger>
    </Hint>
    <CommandDialogPopup aria-label={t.quick} finalFocus={trigger}>
      <Command items={rows} filter={(row,query)=>matches(row as Row,query)}
        itemToStringValue={item=>(item as Row).title}>
        <CommandInput aria-label={t.search} placeholder={t.search}/>
        <CommandPanel>
          <AutocompleteEmpty>{t.none}</AutocompleteEmpty>
          <CommandList aria-label={t.conversations}>
            {(row: Row) => <CommandItem key={row.id} value={row}
              onClick={()=>{onSelect(row.id);setOpen(false);}}>
              <MessageSquare size={15}/>
              <bdi className="switch-title">{row.title || t.empty}</bdi>
              <bdi className="switch-project">{row.project}</bdi>
              {selected === row.id && <Check size={15}/>}
            </CommandItem>}
          </CommandList>
        </CommandPanel>
        <CommandFooter>
          <span><ArrowUp/><ArrowDown/>{t.navigate}</span>
          <span><CornerDownLeft/>{t.choose}</span>
        </CommandFooter>
      </Command>
    </CommandDialogPopup>
  </CommandDialog>;
}
