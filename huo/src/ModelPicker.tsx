import {useEffect,useLayoutEffect,useRef,useState,type KeyboardEvent} from "react";
import {ArrowRight,ChevronDown,SearchX,Zap} from "lucide-react";
import {useLabels} from "./controlsContext";
import {ProviderMark} from "./ProviderMark";
import {useModels} from "./ModelWorkspace";
import {candidate,canPick,resolveChoice,sameChoice,type Choice} from "./modelSelection";
import {providers,type Model,type Provider} from "./models";
import {Button} from "./source/button";
import {Popover,PopoverPopup,PopoverTrigger} from "./source/popover";
import {ComboboxSearchInput} from "./source/combobox";
import {modelPickerModelKey as keyOf} from "./source/modelPickerKeys";
import {ModelListRow} from "./source/ModelListRow";
import {ModelPickerSidebar} from "./source/ModelPickerSidebar";
import {adjacentModelPickerProvider,ModelPickerContent} from "./source/ModelPickerContent";
import {ProviderModelPicker,lockBackgroundScroll} from "./source/ProviderModelPicker";
import {ColumnRow,ComposerEffortColumn,ComposerPickerFooter,SpeedSegment} from "./source/ComposerModelEffort";

type Rail=Provider|"favorites";
type Item={key:string;provider:Provider;model:Model;favorite:boolean};
type Props={debate?:boolean;placeholder?:string;value:Choice;onChange:(choice:Choice)=>void;session?:boolean;label?:string;compact?:boolean;disabled?:boolean};

function useNames() {
  const t=useLabels();
  const names={codex:"Codex","claude-code":"Claude Code",gemini:"Gemini",opencode:"OpenCode",local:t.localModels};
  const levels:Record<string,string>={"":t.levelDefault,none:t.levelNone,low:t.levelLow,medium:t.levelMedium,
    high:t.levelHigh,xhigh:t.levelExtra,max:t.levelMax};
  return {providerName:(p:Provider)=>names[p],effortName:(value:string)=>levels[value]??value};
}
const fold=(text:string)=>text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().trim();

export function ChoiceLabel({choice}:{choice:Choice}) {
  const {providerName,effortName}=useNames();
  const t=useLabels();
  return <><ProviderMark agent={choice.provider} size={16}/>
    <bdi>{choice.label || providerName(choice.provider)}{choice.effort && <span> {effortName(choice.effort)}</span>}</bdi>
    {choice.fast && <Zap aria-label={t.fast} size={13} className="fill-current"/>}</>;
}

function ModelOptions({debate,value,onChange,session,close}:{close:()=>void}&Props) {
  const t=useLabels();
  const {results,load,favorites,star}=useModels();
  const {providerName,effortName}=useNames();
  const [rail,setRail]=useState<Rail>(value.provider);
  const [query,setQuery]=useState("");
  const [limit,setLimit]=useState(7);
  const [cursor,highlight]=useState<string>();
  const [proposed,propose]=useState<Choice>();
  const [confirming,confirm]=useState<Choice>();
  const scope=useRef<HTMLDivElement>(null);
  const search=useRef<HTMLInputElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const cancel=useRef<HTMLButtonElement>(null);
  const term=fold(query);
  const all=term!=="" || rail==="favorites";
  useEffect(()=>{
    if (all) providers.forEach(p=>load(p));
    else load(rail);
  },[rail,all,load]);
  useLayoutEffect(()=>lockBackgroundScroll(scope.current),[]);
  useLayoutEffect(()=>{
    if (confirming) cancel.current?.focus();
  },[confirming]);

  const items:Item[]=[];
  const failed:Provider[]=[];
  let loading=false;
  for (const p of providers) {
    if (!all && p!==rail) continue;
    const rows=results[p];
    if (rows==="error") {failed.push(p);continue;}
    if (!Array.isArray(rows)) {loading=true;continue;}
    for (const model of rows) {
      const key=keyOf(p,model.id);
      const favorite=favorites.get(key)??model.favorite;
      if (!term && rail==="favorites" && !favorite) continue;
      if (term && !fold(providerName(p)+" "+model.label+" "+model.id).includes(term)) continue;
      items.push({key,provider:p,model,favorite});
    }
  }
  // Old rows may have a display label. Resolve it once against the full
  // provider list so filtering cannot turn an ambiguous name into a match.
  const source=results[value.provider];
  const original=Array.isArray(source) ? resolveChoice(value,source) : value;
  const matches=(a:Item,b:Choice)=>a.provider===b.provider && a.model.id===b.id;
  const active=items.find(a=>matches(a,original));
  const selected=proposed && items.find(a=>matches(a,proposed));
  const current=selected??active??items.find(a=>!a.model.disabled);
  const model=current?.model;
  const preview=current && candidate(current.provider,current.model,selected ? proposed : original);
  const available=!!preview && canPick(preview,model);
  const visible=items.slice(0,limit);
  const enabled=visible.filter(a=>!a.model.disabled);
  const focused=enabled.find(item=>item.key===cursor)??(term ? enabled[0] : enabled.find(a=>a===current)??enabled[0]);
  useLayoutEffect(()=>{
    list.current?.querySelector("[data-highlighted]")?.scrollIntoView({block:"nearest"});
  },[focused?.key]);
  function browse(next:Rail) {
    setRail(next);
    setQuery("");
    setLimit(7);
    highlight(undefined);
    propose(undefined);
    if (list.current) list.current.scrollTop=0;
  }
  function select(row:Item) {
    if (row.model.disabled) return;
    highlight(row.key);
    propose(candidate(row.provider,row.model,selected===row ? proposed : original));
  }
  function apply() {
    if (!preview || !available) return;
    if (session && !sameChoice(original,preview)) confirm(preview);
    else onChange(preview);
  }
  function keydown(event:KeyboardEvent) {
    if (event.nativeEvent.isComposing || event.keyCode===229 || confirming) return;
    const key=event.key;
    if ((event.ctrlKey || event.metaKey) && !event.altKey && /^[1-9]$/.test(key)) {
      const target=visible[Number(key)-1];
      if (target) {event.preventDefault();event.stopPropagation();select(target);}
      return;
    }
    if (event.target!==search.current || event.ctrlKey || event.metaKey) return;
    if (event.altKey && (key==="ArrowUp" || key==="ArrowDown")) {
      browse(adjacentModelPickerProvider({entries:providers,selectedInstanceId:rail,direction:key==="ArrowUp"?-1:1}));
    } else if (event.altKey || event.shiftKey) return;
    else if (key==="Enter" && focused) select(focused);
    else if (key==="Escape") close();
    else if (key==="ArrowLeft" && !query) {
      scope.current?.querySelector<HTMLButtonElement>('[data-provider-id][aria-pressed=true]')?.focus();
    } else if (key==="ArrowRight" && !query) {
      scope.current?.querySelector<HTMLButtonElement>('[data-effort][tabindex="0"]')?.focus();
    } else if ((key==="ArrowUp" || key==="ArrowDown") && focused) {
      const index=enabled.indexOf(focused)+(key==="ArrowDown"?1:-1);
      const next=enabled[index]??(index===enabled.length ? items.slice(limit).find(item=>!item.model.disabled) : undefined);
      if (next) {
        if (index===enabled.length) setLimit(items.indexOf(next)+20);
        highlight(next.key);
      }
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }
  const emptyLabel=term ? t.noModelMatches : rail==="favorites" ? t.noFavorites : t.noModels;
  const picker=<ModelPickerContent sidebar={<ModelPickerSidebar selectedInstanceId={rail}
    instanceEntries={providers} name={providerName} onSelectInstance={browse} onFocusSearch={()=>search.current?.focus()}/>}>
    <ComboboxSearchInput ref={search} placeholder={t.searchModels} value={query} pending={loading}
      autoComplete="off" spellCheck={false} aria-controls="model-results"
      onChange={event=>{setQuery(event.currentTarget.value);highlight(undefined);setLimit(7);}}/>
    <div ref={list} id="model-results" className="model-results" aria-label={t.models} role="group">
      {visible.map(({provider,model,key,favorite},i)=><ModelListRow key={key}
        instanceId={provider} slug={model.id} name={model.label} providerDisplayName={providerName(provider)}
        highlighted={key===focused?.key} isFavorite={favorite} isSelected={preview?.id===model.id && preview.provider===provider}
        favoriteStarOnHover={rail==="favorites"} disabledReason={model.disabled?t.unavailableModel:undefined}
        onChoose={()=>select(visible[i])} onHighlight={()=>{if (!model.disabled) highlight(key);}}
        onToggleFavorite={()=>star(key,!favorite)} jumpLabel={i<9?"Ctrl+"+(i+1):undefined}/>)}
      {items.length>limit && <button className="model-more" onClick={()=>setLimit(n=>n+25)}>{t.pickerMore}</button>}
      {!items.length && !failed.length && <div role="status" className="model-message">
        {!loading && <SearchX size={16}/>}{loading ? t.loading : emptyLabel}
      </div>}
      {failed.map(p=><div key={p} role="alert" className="model-message">{t.modelError.replace("{provider}",providerName(p))}
        <Button size="sm" variant="secondary" onClick={()=>load(p,true)}>{t.retry}</Button></div>)}
    </div>
  </ModelPickerContent>;
  const effort=<ComposerEffortColumn name={model?.label??""} title={t.reasoning}>
    {preview && model?.efforts.length ? <div role="radiogroup" aria-label={t.reasoning} className="model-levels">
      {["",...model.efforts].map(level=><ColumnRow key={level} value={level} label={effortName(level)}
        selected={preview.effort===level} tabStop={preview.effort===level}
        onPick={()=>propose({...preview,effort:level})}/>)}
    </div> : <span className="model-automatic">{preview ? t.noEfforts : loading ? t.loading : t.chooseAvailable}</span>}
  </ComposerEffortColumn>;
  const footer=<ComposerPickerFooter>
    {!debate && model?.fast && preview && <div className="model-speed" role="radiogroup" aria-label={t.speed}
      onKeyDown={event=>{
        if (!["ArrowRight","ArrowLeft"].includes(event.key)) return;
        event.preventDefault();
        event.currentTarget.querySelector<HTMLButtonElement>('[aria-checked=false]')?.focus();
        propose({...preview,fast:!preview.fast});
      }}>
      <SpeedSegment speed={null} label={t.standard} checked={!preview.fast} onPick={()=>propose({...preview,fast:false})}/>
      <SpeedSegment speed="fast" label={t.fast} checked={preview.fast} onPick={()=>propose({...preview,fast:true})}/>
    </div>}
    <Button size="sm" className="model-apply" variant="secondary" disabled={!available} onClick={apply}>{t.applyModel}</Button>
  </ComposerPickerFooter>;
  return <div ref={scope} className="model-options" onKeyDown={keydown}>
    {confirming ? <div className="model-question" data-model-picker-option-menu="">
      <strong>{t.confirmModel}</strong>
      <div className="choice-comparison"><span><ChoiceLabel choice={value}/></span><ArrowRight size={14}/>
        <span><ChoiceLabel choice={confirming}/></span></div>
      <p>{t.modelSafe}</p>
      <div><Button ref={cancel} size="sm" variant="ghost" onClick={close}>{t.keepModel}</Button>
        <Button size="sm" onClick={()=>onChange(confirming)}>{t.switchModel}</Button></div>
    </div> : <ProviderModelPicker searchInputRef={search} picker={picker} effortColumn={effort} footer={footer}/>}
  </div>;
}

export function ModelPicker(props:Props) {
  const t=useLabels();
  const [open,setOpen]=useState(false);
  const popup=useRef<HTMLDivElement>(null);
  const close=()=>setOpen(false);
  const label=props.label??t.modelDetails;
  return <Popover open={open} onOpenChange={setOpen}>
    <PopoverTrigger aria-label={label} disabled={props.disabled} className={props.compact?"model":"model-field"}
      render={<Button size="sm" variant="ghost"/>}>
      {props.placeholder??<ChoiceLabel choice={props.value}/>}{!props.compact && <ChevronDown size={14}/>}
    </PopoverTrigger>
    <PopoverPopup side={props.compact?"top":"bottom"} align="end" padding="none" aria-label={label}
      ref={popup} className="model-popup before:hidden" touchBackdrop collisionAvoidance={{side:"shift",align:"shift"}}
      initialFocus={()=>matchMedia("(pointer:coarse)").matches ? popup.current : popup.current?.querySelector("input")??popup.current}>
      <ModelOptions {...props} onChange={choice=>{props.onChange(choice);close();}} close={close}/>
    </PopoverPopup>
  </Popover>;
}
