import {useRef, type ReactElement, type ReactNode} from "react";
import {ChevronDown, ListFilter,
  LockKeyhole, Search, X} from "lucide-react";
import {ProviderMark} from "./ProviderMark";
import {Button} from "./source/button";
import {Tooltip, TooltipPopup, TooltipTrigger} from "./source/tooltip";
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

export function ModelDetails({model,provider,agent,effort}: {model:string; provider:string;agent:string;effort:string}) {
  const t = useLabels();
  return <Popover>
    <PopoverTrigger aria-label={t.modelDetails} className="model"
      render={<Button size="sm" variant="ghost"/>}>
      <ProviderMark agent={agent}/><bdi>{model || provider}{effort && <span> {effort}</span>}</bdi>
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
