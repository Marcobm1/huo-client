import {useLayoutEffect, useRef, type KeyboardEvent} from "react";
import {Bot, ChevronLeft, ChevronRight, FileDiff, GitPullRequest, Maximize2, Minimize2, PanelRightClose, Plus} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Hint} from "./Controls";
import {Button} from "./source/button";
import {cn} from "./source/cn";
import {PanelTabCloseButton} from "./source/panel-tab-close-button";
import {ScrollArea} from "./source/scroll-area";
import {SharedTooltipTrigger} from "./source/shared-tooltip";
import {preventTabMiddleButtonDefault, tabStyles, usePanelTabStrip} from "./source/RightPanelTabs";

type Props = {
  tabs:ReadonlyArray<{id:string;title:string}>;
  active:string;
  onSelect:(id:string)=>void;
  onAdd?:()=>void;
  onClose:(id:string)=>void;
  maximized:boolean;
  onMaximize:()=>void;
  onCollapse:()=>void;
  sheet:boolean;
};

export function PanelTabs({tabs,active,onAdd,onSelect,onClose,maximized,onMaximize,onCollapse,sheet}:Props) {
  const t = useLabels();
  const {attachTabStrip,tabScrollState,scrollTabs} = usePanelTabStrip(active);
  const list = useRef<HTMLDivElement>(null);
  const returnToTab = useRef(false);
  const expand = maximized ? t.restorePanel : t.maximizePanel;
  const add=onAdd && <Hint label={t.lineAdd}><Button size="icon-xs" variant="ghost" aria-label={t.lineAdd}
    className="lineage-add" onClick={onAdd}><Plus/></Button></Hint>;

  function close(id:string) {
    returnToTab.current = true;
    onClose(id);
  }
  useLayoutEffect(()=>{
    // Let the parent choose the successor. It also owns focus after the last close.
    if (!returnToTab.current) return;
    returnToTab.current = false;
    list.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus();
  },[tabs,active]);

  function key(event:KeyboardEvent<HTMLButtonElement>,index:number) {
    if (event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.shiftKey ||
        event.ctrlKey || event.metaKey) return;
    if (event.key === "Delete") {
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) close(tabs[index].id);
      return;
    }
    const next = event.key === "Home" ? 0 : event.key === "End" ? tabs.length-1 :
      event.key === "ArrowRight" ? (index+1)%tabs.length :
      event.key === "ArrowLeft" ? (index+tabs.length-1)%tabs.length : -1;
    if (next < 0) return;
    event.preventDefault();
    event.stopPropagation();
    list.current?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus({preventScroll:true});
    onSelect(tabs[next].id);
  }

  return <div data-right-panel-tabbar="" className={cn(tabStyles.bar,"pr-3 text-muted-foreground pointer-coarse:min-h-11")}>
    <div ref={attachTabStrip} className={tabStyles.strip}>
      <ScrollArea radius="none" hideScrollbars scrollFade scrollFadePadding={!sheet} className="min-w-0 flex-1"
        data-right-panel-tab-list="" viewportTabIndex={-1}>
        <div className={tabStyles.list}>
          <div ref={list} role="tablist" aria-label={t.panelTabs} className="flex items-center gap-1">
          {tabs.map(({id,title},index)=>{
            const selected = id === active;
            const Icon = id === "changes" || id === "review" ? FileDiff : id.startsWith("pr-") ? GitPullRequest : Bot;
            const label = t.closeTab+" "+title;
            return <div key={id} role="presentation" data-active-tab={selected}
              onMouseDown={preventTabMiddleButtonDefault} onMouseUp={preventTabMiddleButtonDefault}
              onAuxClick={e=>{if (e.button === 1) {e.preventDefault();close(id);}}}
              className={cn(tabStyles.tab,"max-sm:h-11 pointer-coarse:h-11",
                selected ? [tabStyles.selected,tabStyles.contrast] : tabStyles.idle)}>
              <PanelTabCloseButton label={label} onClick={()=>close(id)}>
                <Icon className="size-3 shrink-0" aria-hidden="true"/>
              </PanelTabCloseButton>
              {/* The active title is already in the header. A focus tooltip would cover Back. */}
              <SharedTooltipTrigger disabled={selected} className="pointer-events-none" side="bottom" label={<bdi>{title}</bdi>} render={
                <button type="button" role="tab" id={"huo-tab-"+id} aria-controls="huo-panel-content"
                  aria-selected={selected} tabIndex={selected ? 0 : -1} aria-keyshortcuts="Delete"
                  data-workspace-focus-default={selected ? "" : undefined}
                  className={cn(tabStyles.trigger,"h-full max-sm:min-w-11 pointer-coarse:min-w-11")}
                  onKeyDown={event=>key(event,index)} onClick={()=>onSelect(id)}>
                  <bdi className="truncate">{title}</bdi>
                </button>
              }/>
            </div>;
          })}
          </div>
          {!sheet && add}
        </div>
      </ScrollArea>
      {tabScrollState.hasOverflow && <div role="group" aria-label={t.panelTabs} className={tabStyles.arrows}>
        <Button size="icon-xs" variant="ghost" aria-label={t.scrollTabsLeft}
          disabled={!tabScrollState.canScrollLeft} onClick={()=>scrollTabs(-1)}><ChevronLeft/></Button>
        <Button size="icon-xs" variant="ghost" aria-label={t.scrollTabsRight}
          disabled={!tabScrollState.canScrollRight} onClick={()=>scrollTabs(1)}><ChevronRight/></Button>
      </div>}
    </div>
    {sheet && add}
    {!sheet && <Hint label={expand}>
      <Button size="icon-sm" variant="ghost" aria-label={expand} onClick={onMaximize}>
        {maximized ? <Minimize2/> : <Maximize2/>}
      </Button>
    </Hint>}
    <Hint label={t.collapsePanel}>
      <Button size="icon-sm" variant="ghost" aria-label={t.collapsePanel} onClick={onCollapse}>
        <PanelRightClose/>
      </Button>
    </Hint>
  </div>;
}
