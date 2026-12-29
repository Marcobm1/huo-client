import {usePulls} from "./Pulls";
import {useGit} from "./Git";
import {useReview} from "./Review";
import {session} from "./pilotSession";
import {useLayoutEffect, useMemo, useRef} from "react";
import {
  ArrowLeft, Bot, CalendarClock, ChartNoAxesColumn, Check, ChevronDown, ChevronRight,
  CircleDot, GitBranch, FileDiff, FileText, GitPullRequest, GraduationCap, Inbox, LayoutGrid, ListChecks, MessagesSquare,
  MessageSquare, Monitor, Settings, Trophy, Users,
} from "lucide-react";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {ProjectMark} from "./Frame";
import type {Row} from "./adapter";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {Menu, MenuGroup, MenuGroupLabel, MenuItem, MenuItemLabel, MenuPopup, MenuSeparator,
  MenuShortcut, MenuTrigger} from "./source/menu";

const available = [
  ["projects", LayoutGrid, "Alt+P"],
  ["chat", MessageSquare, "Alt+C"],
  ["tasks", ListChecks, undefined], ["files", FileText, undefined], ["changes", FileDiff, undefined], ["git", GitBranch, undefined],
  ["pulls", GitPullRequest, undefined], ["issues", CircleDot, undefined],
  ["townhall", Users, undefined], ["recurring", CalendarClock, undefined], ["settings", Settings, undefined],
] as const;
type View = typeof available[number][0];

// Keep the other Huo destinations discoverable without leaving the isolated preview.
const unavailable = [
  ["inbox", Inbox], ["helpers", Bot], ["pulls", GitPullRequest],
  ["learn", GraduationCap], ["quotas", ChartNoAxesColumn],
  ["machines", Monitor], ["ranking", Trophy],
] as const;

export function Places({view, onNavigate}: {view:View|"missing"; onNavigate:(view:View)=>void}) {
  const t = useLabels();
  const review=useReview(),git=useGit(),pulls=usePulls();
  return <Menu>
    <MenuTrigger aria-label={t.places} className="places-trigger"
      render={<Button variant="ghost" size="sm"/>}>
      <img alt="" src={location.protocol === "file:" ? "./assets/huo.svg" : (session?"/pilot/"+session.digest:"")+"/assets/huo.svg"} width="18" height="18"/>
      Huo<ChevronDown aria-hidden="true"/>
    </MenuTrigger>
    <MenuPopup align="start" aria-label={t.places} className="places-menu">
      {available.filter(([key])=>key==="pulls" || key==="issues"?pulls:key==="git"?git:key!=="changes" || review).map(([name, Icon, shortcut]) =>
        <MenuItem key={name} aria-keyshortcuts={shortcut} aria-current={view === name ? "page" : undefined}
          onClick={() => onNavigate(name)}>
          <Icon aria-hidden="true"/>
          <MenuItemLabel>{t[name]}</MenuItemLabel>
          {view === name && <Check aria-hidden="true"/>}
          {shortcut && <MenuShortcut aria-hidden="true">{shortcut}</MenuShortcut>}
        </MenuItem>)}
      <MenuSeparator/>
      <MenuGroup>
        <MenuGroupLabel>{t.unavailablePlaces}</MenuGroupLabel>
        {unavailable.filter(([key])=>key!=="pulls" || !pulls).map(([name, Icon]) =>
          <MenuItem key={name} disabled>
            <Icon aria-hidden="true"/>
            <MenuItemLabel>{t[name]}</MenuItemLabel>
          </MenuItem>)}
      </MenuGroup>
    </MenuPopup>
  </Menu>;
}

function groupByProject(rows: Row[]) {
  const groups = new Map<string, {threads:Row[]; messages:number}>();
  for (const row of rows) {
    let group = groups.get(row.project);
    if (!group) {
      group = {threads:[], messages:0};
      groups.set(row.project, group);
    }
    group.threads.push(row);
    group.messages += row.count;
  }
  return groups;
}

export function Projects({rows, project, onProject, onSelect}: {
  rows:Row[]; project?:string; onProject:(name?:string)=>void; onSelect:(id:string)=>void;
}) {
  const t = useLabels();
  const groups = useMemo(() => groupByProject(rows), [rows]);
  // An empty folder label is a real group. Only undefined means the project list.
  const home = project === undefined;
  const threads = home ? [] : groups.get(project)?.threads ?? [];
  const pane = useRef<HTMLDivElement>(null);
  const previous = useRef(project);
  useLayoutEffect(() => {
    const from = previous.current;
    previous.current = project;
    if (!pane.current || from === project) return;
    if (home) {
      const buttons = pane.current.querySelectorAll<HTMLButtonElement>("[data-project-row]");
      Array.from(buttons).find(button => button.dataset.projectRow === from)?.focus();
    } else {
      pane.current.scrollTop = 0;
      pane.current.querySelector<HTMLButtonElement>("[data-project-back]")?.focus();
    }
  }, [home, project]);

  return <div {...workspaceAreaProps("projects",10,t.projects)} data-project-list="" className="projects-pane" ref={pane} onKeyDown={event => {
    if (!home && event.key === "Escape" && !event.defaultPrevented && !event.nativeEvent.isComposing) {
      event.preventDefault();
      onProject();
    }
  }}>
    <div className="project-columns">
      {home ? <span>{t.project}</span> :
        <Button data-project-back="" variant="ghost" size="sm" onClick={() => onProject()}>
          <ArrowLeft aria-hidden="true"/>{t.projects}
        </Button>}
      <span>{home ? t.conversations : t.model}</span>
      <span>{t.messages}</span>
    </div>
    {home && (groups.size ?
      <ul aria-label={t.projects}>
        {Array.from(groups, ([name, group]) => <li key={name}>
          <button type="button" className="project-entry" data-project-row={name}
            aria-label={name || t.unknown}
            aria-description={`${t.conversations} ${group.threads.length}, ${t.messages} ${group.messages}`}
            onClick={() => onProject(name)}>
            <span className="project-name"><ProjectMark name={name}/><bdi>{name || t.unknown}</bdi></span>
            <span><MessagesSquare size={14}/><bdi>{group.threads.length}</bdi></span>
            <span><MessageSquare size={14}/><bdi>{group.messages}</bdi></span>
            <ChevronRight size={14}/>
          </button>
        </li>)}
      </ul> : <p role="status">{t.noProjects}</p>)}
    {!home && (threads.length ?
      <ul aria-label={t.conversations}>
        {threads.map(row => <li key={row.id}>
          <button type="button" className="project-entry" data-project-thread={row.id}
            aria-label={row.title || t.empty}
            aria-description={`${row.model || row.agent || t.unknown}, ${t.messages} ${row.count}`}
            onClick={() => onSelect(row.id)}>
            <span className="project-name"><MessageSquare size={16}/><bdi>{row.title || t.empty}</bdi></span>
            <span><bdi>{row.model || row.agent || t.unknown}</bdi></span>
            <span><MessageSquare size={14}/><bdi>{row.count}</bdi></span>
            <ChevronRight size={14}/>
          </button>
        </li>)}
      </ul> : <p role="status">{t.noThreads}</p>)}
  </div>;
}
