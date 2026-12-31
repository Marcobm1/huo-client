import {MobileContext,MobileSettings} from "./Mobile";
import {WindowsContext,WindowsSettings} from "./Windows";
import {use,useLayoutEffect,useRef,useState,useSyncExternalStore} from "react";
import {Cpu,Keyboard,Monitor,Palette,Plug,Search,Smartphone,X} from "lucide-react";
import {useLabels} from "./controlsContext";
import catalogue from "./catalogue.json";
import {Accounts} from "./AccountPanel";
import {ModelFields} from "./ModelFields";
import {AppearanceOptions} from "./AppearancePanel";
import {SettingsAccess,type AccessBook} from "./SettingsAccess";
import {SettingsKeys,commandNames} from "./SettingsKeys";
import {commands} from "./shortcutMap";
import {useCompactRows,usePreviews} from "./workspacePreferences";
import {Button} from "./source/button";
import {Input} from "./source/input";
import {Switch} from "./source/switch";
import {useSidebar} from "./source/sidebar";
import {handleSettingsSectionKeyDown} from "./source/settingsSectionNavigation";
import {SettingsSection} from "./source/settingsLayout";
import {searchSettings,searchKeys,type SettingsSearchItem} from "./source/settingsSearch";
import {workspaceAreaProps} from "./source/workspaceFocus";
import type {Place} from "./routes";

export type SettingsProps={
  inbox:boolean;helpers:boolean;access?:AccessBook;place:Place;go:(place:Place)=>void;
};

function WindowOptions(){
  const t=useLabels();
  const {open,setOpen,isMobile}=useSidebar();
  const {value:compact,write:density,failed}=useCompactRows();
  const previews=usePreviews();
  const store=window.huoAppearance;
  const appearance=useSyncExternalStore(store.subscribe,store.value);
  function toggle(id:string,label:string,value:boolean,write:(value:boolean)=>void,hint?:string){
    return <label className="st-toggle" data-pref={id} data-slot="settings-row">
      <span>{label}{hint && <small>{hint}</small>}</span>
      <Switch aria-label={label} checked={value} onCheckedChange={write}/>
    </label>;
  }
  return <SettingsSection title={t.stLayout} description={t.stLocal}>
    {!isMobile && toggle("side",t.stSide,open,setOpen)}
    {toggle("compact",t.compactRows,compact,density)}
    {!isMobile && toggle("peek",t.stPeek,previews.value,previews.write,t.stPeekHint)}
    {toggle("reduce",t.stReduce,!!appearance.prefs.still,value=>store.change({still:value?"yes":""}))}
    {(failed || previews.failed || appearance.failed) && <p className="st-pad" role="status">{t.stNoSave}</p>}
  </SettingsSection>;
}

const sections=[
  ["appearance","appearance","appearance",Palette],
  ["window","stWindow","stWindow",Monitor],
  ["shortcuts","shortcuts","shortKeys",Keyboard],
  ["models","modelDefaults","models",Cpu],
  ["accounts","accounts","accounts",Plug],
  ["access","stAccess","stDevice",Smartphone],
] as const;
type Key=keyof typeof catalogue.en;
type Section=(typeof sections)[number][0];

function indexFor({inbox,helpers,access}:SettingsProps,mobile:boolean,windows:boolean,phone:boolean){
  const items:SettingsSearchItem[]=[];
  function entry(to:Section,id:string,title:Key,...searchTerms:Key[]){
    const section=sections.find(([key])=>key===to)![1];
    items.push({id,title,to,section,searchTerms});
  }
  if(phone)entry("window","mobile","mobTitle","mobAccess","mobOptions","mobNative","mobWeb");
  if(windows)entry("window","windows","winMenu","winManage","winOptions","winUpdate","winVersion","winDesktop");
  entry("appearance","mode","theme","system","day","night");
  entry("appearance","palette","palette","huo","neutral","mist","plum","mono");
  entry("appearance","night","nightPalette");
  entry("appearance","ui","scale","small","xl");
  entry("appearance","chat","chatSize");
  entry("appearance","wide","width");
  entry("appearance","font","systemFont");
  entry("appearance","contrast","contrast");
  entry("appearance","solid","solid");
  if(!mobile){
    entry("window","side","stSide");
    entry("window","peek","stPeek");
  }
  entry("window","compact","compactRows");
  entry("window","reduce","stReduce");
  for(const key of commands){
    if(key==="inbox" && !inbox || key==="helpers" && !helpers)continue;
    entry("shortcuts","key-"+key,commandNames[key],"stNav");
  }
  entry("shortcuts","fixed","stFixed","focusNext","focusPrev");
  entry("models","newChat","newChatModel","reasoning","speed");
  entry("models","tasks","taskModel");
  entry("models","recurring","scheduleModel");
  entry("models","first","speakerOne","debateModels");
  entry("models","second","speakerTwo","debateModels");
  entry("models","moderator","moderator","debateModels");
  entry("accounts","accounts","accountsTitle","checkAccounts","providers","quotas");
  if(access){
    entry("access","devices","stConnected","stRevoke","stPhone");
    entry("access","pair","stPair","readOnly","stFull","stRole");
  }
  return items;
}

export function SettingsPage(props:SettingsProps){
  const {place,go,access,inbox,helpers}=props;
  const t=useLabels();
  const {isMobile}=useSidebar();
  const [query,update]=useState("");
  const [active,select]=useState(0);
  const [jump,setJump]=useState<SettingsSearchItem>();
  const input=useRef<HTMLInputElement>(null);
  const content=useRef<HTMLDivElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const id=place.id??"appearance";
  const available=sections.filter(([key])=>key!=="access" || access);
  const section=available.find(([key])=>key===id);
  const searching=!!query.trim();
  const {bridge}=use(WindowsContext);
  const phone=use(MobileContext);
  const matches=searching?searchSettings(query,indexFor(props,isMobile,!!bridge,phone.active),key=>catalogue.en[key],key=>t[key]):[];
  const index=Math.min(active,Math.max(0,matches.length-1));
  function search(text:string){update(text);select(0);}
  function clear(){search("");input.current?.focus();}
  function open(to:string){
    search("");
    go({view:"settings",id:to==="appearance"?undefined:to});
  }
  function choose(row:SettingsSearchItem){setJump(row);open(row.to);}
  useLayoutEffect(()=>{
    list.current?.querySelector('[aria-selected=true]')?.scrollIntoView({block:"nearest"});
  },[index,query]);
  useLayoutEffect(()=>{
    if(!jump || !content.current)return;
    if(id!==jump.to){setJump(undefined);return;}
    const root=content.current, pref=jump.id;
    // Access rows appear after an authenticated read. Never activate a result.
    function reveal(){
      const target=root.querySelector<HTMLElement>('[data-pref="'+pref+'"]') ??
        root.querySelector<HTMLElement>('[role="alert"]');
      if(!target)return false;
      const field=pref==="devices" || pref==="accounts"?null:
        target.querySelector<HTMLElement>('input:checked,select,[role=switch],button:not(:disabled),input[type=checkbox]');
      const focus=field??target;
      if(!field)focus.tabIndex=-1;
      focus.focus({preventScroll:true});
      target.scrollIntoView({block:"nearest"});
      setJump(undefined);
      return true;
    }
    if(reveal())return;
    const observer=new MutationObserver(()=>{if(reveal())observer.disconnect();});
    observer.observe(root,{childList:true,subtree:true});
    return ()=>observer.disconnect();
  },[jump,id]);
  return <div className="st-container"><div className="settings-page" data-settings-view={id} onKeyDown={event=>{
    if(event.key==="Escape" && searching && !event.nativeEvent.isComposing){event.preventDefault();clear();}
  }}>
    <nav className="st-nav" {...workspaceAreaProps("settings",10)} aria-label={t.settings}>
      <div className="st-find">
        <Search/><Input ref={input} value={query} role="combobox" aria-controls="st-results" aria-expanded={searching}
          aria-label={t.stSearch} placeholder={t.stSearch} autoComplete="off" maxLength={100}
          aria-activedescendant={matches[index]?"st-result-"+index:undefined}
          onChange={event=>search(event.target.value)} onKeyDown={searchKeys(query,matches,index,select,clear,choose)}/>
        {query && <Button variant="ghost" size="icon" aria-label={t.stClear} onClick={clear}><X/></Button>}
      </div>
      {searching && !matches.length && <p className="st-empty" role="status">{t.stNothing}</p>}
      <div id="st-results" role="listbox" aria-label={t.stSearch} ref={list} hidden={!searching}>
        {matches.map((row,i)=><Button variant="ghost" key={row.id} role="option" aria-selected={index===i}
          id={"st-result-"+i} tabIndex={-1} onClick={()=>choose(row)}>
          <span>{t[row.title]}<small>{t[row.section]}</small></span></Button>)}
      </div>
      {!searching && <div className="st-sections" onKeyDown={handleSettingsSectionKeyDown}>
        {available.map(([key,label,short,Icon])=>
          <Button data-settings-section={key} variant="ghost" key={key} aria-current={id===key?"page":undefined}
            aria-label={t[label]} onClick={()=>{setJump(undefined);open(key);}}>
            <Icon/><span className="full-tab">{t[label]}</span><span className="short-tab">{t[short]}</span>
          </Button>)}
      </div>}
    </nav>
    <div key={id} ref={content} {...workspaceAreaProps("preferences",20,section?t[section[1]]:t.settings)}>
      <div className="st-body">
        {id==="accounts"?<div data-pref="accounts"><Accounts/></div>:
          id==="models"?<SettingsSection title={t.modelDefaults}><ModelFields view="settings"/></SettingsSection>:
          id==="shortcuts"?<SettingsKeys helpers={helpers} inbox={inbox}/>:
          id==="window"?<><WindowsSettings/><MobileSettings/><WindowOptions/></>:
          id==="access"?access?<SettingsAccess book={access}/>:<p role="status">{t.notFound}</p>:
          <SettingsSection title={t.appearance}><AppearanceOptions t={t} page/></SettingsSection>}
      </div>
    </div>
  </div></div>;
}
