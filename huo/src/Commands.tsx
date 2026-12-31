import {useBindings} from "./workspacePreferences";
import {ariaShortcut,chord} from "./shortcutMap";
import {useEffect, useMemo, useReducer, useRef, type ReactNode} from "react";
import type {TerminalBook} from "./terminalBook";
import {ChartNoAxesColumn,Trophy,Monitor,Smartphone,GraduationCap,BookOpen,AlarmClock,Workflow,Bot,Globe,Inbox,SquareTerminal} from "lucide-react";
import {usePulls} from "./Pulls";
import {useGit} from "./Git";
import {useReview} from "./Review";
import {GitPullRequest,CircleDot,GitBranch, FileDiff, ArrowDownToLine, ArrowLeft, ArrowUpToLine, Check, CalendarClock, Cpu, Plug, Users, ChevronRight, FileText, Keyboard, LayoutGrid,
  ListChecks, MessageSquare, Palette, Search, Settings} from "lucide-react";
import {Button} from "./source/button";
import {AutocompleteEmpty} from "./source/autocomplete";
import {CommandCollection, CommandDialog, CommandDialogPopup, CommandDialogTrigger, CommandGroup,
  CommandGroupLabel, CommandItem, CommandList, CommandShortcut} from "./source/command";
import {CommandPaletteContent} from "./source/CommandPaletteContent";
import {PickerRowContent} from "./source/picker-row-content";
import {createCommandPaletteSearchState, reduceCommandPaletteSearchState} from "./source/CommandPalette.logic";
import {foldSearchQuery, rankSearchGroups, scoreSearchTerms, type SearchRange} from "./source/paletteSearch";
import {queueWorkspaceFocusFromPalette, restoreWorkspaceFocusFromPalette,
  requestWorkspaceFocus} from "./source/workspaceFocus";
import {Hint} from "./Controls";
import {ProjectMark} from "./Frame";
import {useLabels} from "./controlsContext";
import type {Row} from "./adapter";
import type {Place, Destination} from "./routes";
import type {ResourceState} from "./WorkspacePages";

type Section=Exclude<Destination,"machines"|"quotas"|"models"|"ranking"|"helpers"|"inbox"|"townhall"|"learn"|"recurring"|"reminders"|"workflows"|"changes"|"git"|"pulls"|"issues">;
type Action = {browser:true}|{terminal:true}|{place:Place}|{browse:Section}|{move:1|-1};
type Item = {value:string; title:string; icon:ReactNode; keywords?:string[]; note?:string;
  action:Action; ranges?:ReadonlyArray<SearchRange>};
type Group = {value:Section|"commands";items:Item[]};
const sections = {chat:MessageSquare,projects:LayoutGrid,tasks:ListChecks,files:FileText,settings:Settings};
const stringify = (item:unknown) => (item as Item).title;

function matchTitle({title,ranges}:Item) {
  if (!ranges?.length) return title;
  const text:ReactNode[] = [];
  let i = 0;
  for (const {start,end} of ranges) {
    text.push(title.slice(i,start),<strong key={start}>{title.slice(start,end)}</strong>);
    i = end;
  }
  return [...text,title.slice(i)];
}

function results(all:Group[], query:string, section?:Destination):Group[] {
  const commands = !section && query.trimStart().startsWith(">");
  const term = foldSearchQuery((commands ? query.trimStart().slice(1) : query).trim());
  const groups = all.filter(group=>section ? group.value === section : !commands || group.value === "commands");
  if (!term) {
    if (section) return groups;
    return groups.filter(group=>group.value === "commands" || group.value === "chat")
      .map(group=>({...group,items:group.items.slice(0,12)})).filter(group=>group.items.length);
  }
  return rankSearchGroups(groups.map(({value,items})=>({group:value,items,limit:20})),
    (item,options)=>scoreSearchTerms(term,[item.title,...(item.keywords ?? [])],options))
    .map(({group,ranked})=>({value:group,items:ranked.map(({item,match})=>({...item,ranges:match.ranges}))}));
}

export function Commands({machines,usage,access,learning,automations,helpers,inbox,browser,terminal,rows,selected,go,resources,open,setOpen,onSearch}: {
  machines:boolean; usage:boolean; access:boolean; learning:boolean; automations:boolean; helpers:boolean; inbox:boolean; browser?:()=>void; terminal?:TerminalBook; rows:Row[]; selected?:string; go:(place:Place)=>void; resources:ResourceState;
  onSearch:()=>void; open:boolean; setOpen:(open:boolean)=>void;
}) {
  const t = useLabels();
  const {value:keys}=useBindings();
  const review=useReview(),git=!!useGit(),pulls=!!usePulls();
  const [state,dispatch] = useReducer(reduceCommandPaletteSearchState,undefined,()=>createCommandPaletteSearchState());
  const section = state.views.at(-1)?.view.section;
  const trigger = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLElement|null>(null);
  const destination = useRef<string|null>(null);
  const composing = useRef(false);
  const committed = useRef(false);
  function change(show:boolean) {
    if (show) {
      dispatch({type:"reset"});
      destination.current = null;
      committed.current = composing.current = false;
      const active = document.activeElement;
      opener.current = active instanceof HTMLElement && active !== document.body ? active : trigger.current;
    }
    setOpen(show);
  }
  useEffect(()=>{
    function key(event:KeyboardEvent) {
      if (open || chord(event)!==keys.quick || event.defaultPrevented ||
          document.querySelector('[role=dialog][data-open],[role=menu][data-open]')) return;
      const target = event.target;
      if (target instanceof HTMLElement && (target.isContentEditable ||
          target.closest("input,textarea,select,[role=textbox],[role=dialog],[role=menu]"))) return;
      event.preventDefault();
      change(true);
    }
    document.addEventListener("keydown",key);
    return ()=>document.removeEventListener("keydown",key);
  },[open,setOpen,keys]);

  // A result is data. Only these local constructors can grant an action.
  const all = useMemo<Group[]>(()=>{
    if (!open) return [];
    const groups:Group[] = [
      {value:"chat",items:rows.map(row=>({value:"chat:"+row.id,title:row.title || t.empty,
        icon:<MessageSquare/>,note:row.project,keywords:[row.model,row.agent,row.project,row.branch],
        action:{place:{view:"chat",id:row.id}}}))},
      {value:"projects",items:[...new Set(rows.map(r=>r.project))].map(project=>({
        value:"project:"+project,title:project || t.unknown,icon:<ProjectMark name={project} small/>,
        action:{place:{view:"projects",project}}}))},
      {value:"tasks",items:(resources.data?.tasks ?? []).map(task=>({
        value:"task:"+task.id,title:task.title,icon:<ListChecks/>,note:task.project,keywords:[task.project,task.id],
        action:{place:{view:"tasks",id:task.id}}}))},
      {value:"files",items:(resources.data?.files ?? []).map(file=>({
        value:"file:"+file.id,title:file.path,icon:<FileText/>,note:file.project,keywords:[file.project],
        action:{place:{view:"files",id:file.id}}}))},
      {value:"settings",items:[
        {value:"appearance",title:t.appearance,icon:<Palette/>,keywords:[t.theme,t.palette,t.contrast],
          action:{place:{view:"settings"}}},
        {value:"window",title:t.stWindow,icon:<Monitor/>,keywords:[t.compactRows,t.stPeek,t.stReduce],
          action:{place:{view:"settings",id:"window"}}},
        ...(access?[{value:"access",title:t.stAccess,icon:<Smartphone/>,keywords:[t.stPair,t.stDevice,t.stRevoke],
          action:{place:{view:"settings" as const,id:"access"}}}]:[]),
        {value:"accounts",title:t.accounts,icon:<Plug/>,keywords:[t.connectAccounts,t.checkAccounts,t.quotas],
          action:{place:{view:"settings",id:"accounts"}}},
        {value:"models",title:t.modelDefaults,icon:<Cpu/>,keywords:[t.models,t.reasoning,t.speed],
          action:{place:{view:"settings",id:"models"}}},
        {value:"shortcuts",title:t.shortcuts,icon:<Keyboard/>,keywords:["F6",keys.quick],
          action:{place:{view:"settings",id:"shortcuts"}}},
      ]},
    ];
    const commands:Item[] = [];
    for (const group of groups) {
      if (group.value === "commands") continue;
      const view = group.value, Icon = sections[view];
      const label = view === "chat" ? t.conversations : t[view];
      commands.push({value:"browse:"+view,title:label,icon:<Icon/>,action:{browse:view}});
      if (section === view && view !== "chat") {
        group.items.unshift({value:"open:"+view,title:t.allResults+" · "+label,icon:<Icon/>,action:{place:{view}}});
      }
    }
    if(machines) for(const [id,title] of [
      ["processes",t.mcProcesses],["logs",t.mcLogs],["tools",t.mcTools],
      ["mcp","MCP"],["storage",t.mcStorage],["updates",t.mcUpdates],
    ]) commands.push({value:"machines:"+id,title:t.machines+" · "+title,icon:<Monitor/>,
      action:{place:{view:"machines",id}}});
    if(usage) commands.push(
      {value:"quotas",title:t.usUsage,icon:<ChartNoAxesColumn/>,keywords:[t.quotas,t.usTokens,t.usCost],action:{place:{view:"quotas"}}},
      {value:"inventory",title:t.usInventory,icon:<Cpu/>,keywords:[t.models,t.usPrices],action:{place:{view:"models"}}},
      {value:"ranking",title:t.ranking,icon:<Trophy/>,keywords:[t.usEvidence,t.usRate],action:{place:{view:"ranking"}}});
    if(learning) commands.push(
      {value:"learn",title:t.learn,icon:<GraduationCap/>,action:{place:{view:"learn"}}},
      {value:"readings",title:t.lnReadings,icon:<BookOpen/>,action:{place:{view:"learn",id:"readings"}}});
    if(automations) commands.push(
      {value:"reminders",title:t.reminders,icon:<AlarmClock/>,action:{place:{view:"reminders"}}},
      {value:"workflows",title:t.workflows,icon:<Workflow/>,action:{place:{view:"workflows"}}});
    if(helpers) commands.push({value:"helpers",title:t.helpers,icon:<Bot/>,note:keys.helpers,action:{place:{view:"helpers"}}});
    if(inbox) commands.push({value:"inbox",title:t.inbox,icon:<Inbox/>,note:keys.inbox,action:{place:{view:"inbox"}}});
    if(browser) commands.push({value:"browser",title:t.webToggle,icon:<Globe/>,action:{browser:true}});
    if(terminal) commands.push({value:"terminal",title:t.termToggle,icon:<SquareTerminal/>,note:"Ctrl+`",action:{terminal:true}});
    if(pulls) commands.push({value:"pulls",title:t.pulls,icon:<GitPullRequest/>,action:{place:{view:"pulls"}}},
      {value:"issues",title:t.issues,icon:<CircleDot/>,action:{place:{view:"issues"}}});
    if(git) commands.push({value:"git",title:t.gitSpace,icon:<GitBranch/>,action:{place:{view:"git"}}});
    if(review) commands.push({value:"changes",title:t.changes,icon:<FileDiff/>,action:{place:{view:"changes"}}});
    commands.push({value:"townhall",title:t.townhall,icon:<Users/>,action:{place:{view:"townhall"}}},
      {value:"recurring",title:t.recurring,icon:<CalendarClock/>,action:{place:{view:"recurring"}}},
      {value:"next",title:t.focusNext,icon:<ArrowDownToLine/>,note:"F6",action:{move:1}},
      {value:"prev",title:t.focusPrev,icon:<ArrowUpToLine/>,note:"Shift+F6",action:{move:-1}});
    return [...groups,{value:"commands",items:commands}];
  },[open,t,rows,resources.data,section,review,git,pulls,terminal,browser,inbox,helpers,automations,learning,machines,usage,access,keys]);
  const groups = useMemo(()=>results(all,state.query,section),[all,state.query,section]);
  const label = (name:Group["value"])=>name === "chat" ? t.conversations : t[name];
  function execute(action:Action) {
    if (!open || committed.current || composing.current) return;
    if ("browse" in action) {
      if (action.browse === "chat" || action.browse === "projects") onSearch();
      dispatch({type:"push",view:{section:action.browse}});
      return;
    }
    committed.current = true;
    if ("browser" in action) {
      destination.current=document.querySelector("[data-browser-panel]")?"composer":"panel";
      browser?.();
    }else if ("terminal" in action) {
      const shown=terminal?.get().layout.terminalOpen;
      destination.current=shown?"composer":"terminal";
      if(shown) terminal?.hide(); else terminal?.show();
    }else if ("move" in action) queueWorkspaceFocusFromPalette(action.move);
    else {
      destination.current = action.place.view === "chat" ? "composer" : action.place.view;
      go(action.place);
    }
    setOpen(false);
  }
  return <CommandDialog open={open} onOpenChange={change}>
    <Hint label={t.quick}>
      <CommandDialogTrigger aria-label={t.quick} aria-keyshortcuts={ariaShortcut(keys.quick)} ref={trigger}
        render={<Button variant="ghost" size="icon"/>}><Search/></CommandDialogTrigger>
    </Hint>
    <CommandDialogPopup aria-label={t.quick} data-command-palette=""
      finalFocus={()=>{
        if (restoreWorkspaceFocusFromPalette()) return false;
        if (destination.current) {
          requestWorkspaceFocus({area:destination.current,restore:false});
          return false;
        }
        return opener.current?.isConnected ? opener.current : trigger.current;
      }}
      onCompositionStart={()=>{composing.current = true;}} onCompositionEnd={()=>{composing.current = false;}}
      onKeyDownCapture={e=>{
        if (e.key !== "Enter" && e.key !== "Escape" && e.key !== "Backspace") return;
        if (composing.current || e.nativeEvent.isComposing || e.keyCode === 229) {e.stopPropagation();return;}
        if (e.repeat && (e.key !== "Backspace" || !state.query)) {e.preventDefault();e.stopPropagation();return;}
        if (section && (e.key === "Escape" || (e.key === "Backspace" && !state.query))) {
          e.preventDefault();
          e.stopPropagation();
          dispatch({type:"back"});
        }
      }}>
      <CommandPaletteContent items={groups} filter={null} value={state.query} itemToStringValue={stringify}
        onValueChange={query=>{
          if (query && !section && !query.trimStart().startsWith(">") &&
              (!state.query || state.query.trimStart().startsWith(">"))) onSearch();
          dispatch({type:"query",query});
        }}
        inputProps={{"aria-label":t.searchShort,placeholder:section ? label(section) : t.commandPrompt,maxLength:200,dir:"auto"}}
        inputAccessory={section && <Button className="command-back" aria-label={t.back} variant="ghost" size="icon"
          onMouseDown={e=>e.preventDefault()} onClick={()=>dispatch({type:"back"})}><ArrowLeft/></Button>}
        footerActionLabel={t.choose} showBackHint={!!section} escapeLabel={section ? t.back : t.close}>
        {resources.failed && <div role="alert" className="command-error">{t.resourceError}
          <Button size="sm" variant="ghost" onClick={resources.retry}>{t.retry}</Button></div>}
        <AutocompleteEmpty>{!resources.data && !resources.failed ? t.loading : t.noMatches}</AutocompleteEmpty>
        <CommandList aria-label={t.quick}>
          {groups.map(group=><CommandGroup key={group.value} items={group.items} data-results={group.value}>
            <CommandGroupLabel>{label(group.value)}</CommandGroupLabel>
            <CommandCollection>{(item:Item)=>
              <CommandItem key={item.value} value={item} onMouseDown={e=>e.preventDefault()}
                onClick={()=>execute(item.action)}>
                <PickerRowContent variant="palette" icon={item.icon}
                  title={<bdi className="switch-title">{matchTitle(item)}</bdi>}/>
                {"browse" in item.action && <ChevronRight/>}
                {"move" in item.action ? <CommandShortcut>{item.note}</CommandShortcut> :
                  item.note && <bdi className="switch-project">{item.note}</bdi>}
                {selected && item.value === "chat:"+selected && <Check/>}
              </CommandItem>
            }</CommandCollection>
          </CommandGroup>)}
        </CommandList>
      </CommandPaletteContent>
    </CommandDialogPopup>
  </CommandDialog>;
}
