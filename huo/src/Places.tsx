import {usePulls} from "./Pulls";
import {useGit} from "./Git";
import {useReview} from "./Review";
import {session} from "./pilotSession";
import {
  AlarmClock, Workflow, Bot, CalendarClock, ChartNoAxesColumn, Check, ChevronDown,
  CircleDot, GitBranch, FileDiff, FileText, GitPullRequest, GraduationCap, Inbox, LayoutGrid, ListChecks,
  MessageSquare, Monitor, Settings, Trophy, Users,
} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {Menu, MenuGroup, MenuGroupLabel, MenuItem, MenuItemLabel, MenuPopup, MenuSeparator,
  MenuShortcut, MenuTrigger} from "./source/menu";

const available = [
  ["projects", LayoutGrid, "Alt+P"],
  ["chat", MessageSquare, "Alt+C"], ["inbox", Inbox, "Alt+I"],
  ["tasks", ListChecks, undefined], ["helpers", Bot, "Alt+H"], ["files", FileText, undefined], ["changes", FileDiff, undefined], ["git", GitBranch, undefined],
  ["pulls", GitPullRequest, undefined], ["issues", CircleDot, undefined],
  ["townhall", Users, undefined], ["recurring", CalendarClock, undefined],
  ["reminders", AlarmClock, undefined], ["workflows", Workflow, undefined],
  ["learn", GraduationCap, undefined], ["settings", Settings, undefined],
] as const;
type View = typeof available[number][0];

// Keep the other Huo destinations discoverable without leaving the isolated preview.
const unavailable = [
  ["helpers", Bot], ["pulls", GitPullRequest],
  ["learn", GraduationCap], ["quotas", ChartNoAxesColumn],
  ["machines", Monitor], ["ranking", Trophy],
] as const;

export function Places({view, onNavigate,inbox,helpers,automations,learning}: {learning:boolean;automations:boolean;helpers:boolean;inbox:boolean;view:View|"missing"; onNavigate:(view:View)=>void}) {
  const t = useLabels();
  const review=useReview(),git=useGit(),pulls=usePulls();
  return <Menu>
    <MenuTrigger aria-label={t.places} className="places-trigger"
      render={<Button variant="ghost" size="sm"/>}>
      <img alt="" src={location.protocol === "file:" ? "./assets/huo.svg" : (session?"/pilot/"+session.digest:"")+"/assets/huo.svg"} width="18" height="18"/>
      Huo<ChevronDown aria-hidden="true"/>
    </MenuTrigger>
    <MenuPopup align="start" aria-label={t.places} className="places-menu">
      {available.filter(([key])=>key==="learn"?learning:key==="workflows" || key==="reminders"?automations:key==="helpers"?helpers:key==="inbox"?inbox:key==="pulls" || key==="issues"?pulls:key==="git"?git:key!=="changes" || review).map(([name, Icon, shortcut]) =>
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
        {!inbox && <MenuItem disabled><Inbox aria-hidden="true"/><MenuItemLabel>{t.inbox}</MenuItemLabel></MenuItem>}
        {unavailable.filter(([key])=>key==="learn"?!learning:key==="helpers"?!helpers:key!=="pulls" || !pulls).map(([name, Icon]) =>
          <MenuItem key={name} disabled>
            <Icon aria-hidden="true"/>
            <MenuItemLabel>{t[name]}</MenuItemLabel>
          </MenuItem>)}
      </MenuGroup>
    </MenuPopup>
  </Menu>;
}
