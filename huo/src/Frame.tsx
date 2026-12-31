import {useBindings} from "./workspacePreferences";
import {ariaShortcut,chord} from "./shortcutMap";
import {memo, useEffect, useLayoutEffect, useState, type CSSProperties} from "react";
import {LayoutGrid} from "lucide-react";
import type {Destination} from "./routes";
import {ProjectMonogram} from "./source/ProjectMonogram";
import {deriveProjectIdentity} from "./source/projectIdentity";
import {useLabels} from "./controlsContext";
import {writeLayout} from "./frameSettings";
import {SidebarRail, SidebarTrigger, useSidebar, useSidebarMobile, useSidebarVisibility} from "./source/sidebar";
import {getWindowControlsOverlay, onWindowControlsOverlayGeometryChange} from "./source/windowControlsOverlay";
import {clampThreadSidebarWidth, THREAD_SIDEBAR_WIDTH_STORAGE_KEY} from "./source/threadSidebarWidth";
import {WorkspaceBreadcrumb, WorkspaceBreadcrumbItem, WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText} from "./source/WorkspaceBreadcrumb";
import {Tooltip, TooltipPopup, TooltipTrigger} from "./source/tooltip";

// Use browser geometry only. Do not query an Electron bridge from the web entry.
export function useWindowGeometry() {
  const [geometry, setGeometry] = useState<{style:CSSProperties;left:number}>({style:{},left:0});
  useLayoutEffect(() => {
    const update = () => {
      const overlay = getWindowControlsOverlay();
      const bounds = overlay?.visible && !document.fullscreenElement ? overlay.getTitlebarAreaRect() : null;
      document.documentElement.toggleAttribute("data-window-fullscreen", !!document.fullscreenElement);
      const left = Math.max(0,bounds?.x ?? 0);
      setGeometry({left,style:bounds ? {
        "--workspace-topbar-height": Math.max(40,bounds.height) + "px",
        "--workspace-controls-top": Math.max(0,bounds.y) + "px",
        "--workspace-controls-left": "calc(" + left + "px + var(--workspace-controls-left-inset))",
        "--workspace-native-controls-inset": Math.max(0,innerWidth-bounds.right) + "px",
      } as CSSProperties : {}});
    };
    update();
    const unsubscribe = onWindowControlsOverlayGeometryChange(update);
    document.addEventListener("fullscreenchange", update);
    window.addEventListener("resize", update);
    return () => {
      unsubscribe();
      document.removeEventListener("fullscreenchange", update);
      window.removeEventListener("resize", update);
    };
  },[]);
  return geometry;
}

export function ResizeRail({min,max,value,onResize,reset}: {
  min:number; max:number; value:number; onResize:(width:number)=>void; reset:()=>void;
}) {
  const t = useLabels();
  const {isMobile} = useSidebarMobile();
  if (isMobile) return null;
  return <SidebarRail role="separator" aria-orientation="vertical" aria-label={t.resize}
    aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} title={t.resizeHint}
    tabIndex={0} onDoubleClick={reset} onKeyDown={event=>{
      if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return;
      const step = event.shiftKey ? 32 : 8;
      if (event.key === "Enter") { event.preventDefault(); reset(); return; }
      const next = event.key === "Home" ? min : event.key === "End" ? max :
        event.key === "ArrowLeft" ? value-step : event.key === "ArrowRight" ? value+step : null;
      if (next === null) return;
      event.preventDefault();
      const width = clampThreadSidebarWidth(next,min,max);
      writeLayout(THREAD_SIDEBAR_WIDTH_STORAGE_KEY,width);
      onResize(width);
    }}/>
}

export function SidebarControl() {
  const t = useLabels();
  const {value:keys}=useBindings();
  const visible = useSidebarVisibility();
  const {isMobile,openMobile,mobileSheetMounted} = useSidebar();
  const [unsaved,setUnsaved] = useState(false);
  useEffect(()=>{
    const failed = () => setUnsaved(true);
    window.addEventListener("huo:layout-unsaved",failed);
    return () => window.removeEventListener("huo:layout-unsaved",failed);
  },[]);
  const label = visible ? t.hide : t.open;
  return <>
    <div data-sidebar-control="" className="sidebar-control" hidden={isMobile && (openMobile || mobileSheetMounted)}>
      <Tooltip>
        <TooltipTrigger render={<SidebarTrigger aria-label={label} aria-keyshortcuts={ariaShortcut(keys.sidebar)}/>}/>
        <TooltipPopup side="bottom" describesTrigger={false}>{label} ({keys.sidebar})</TooltipPopup>
      </Tooltip>
    </div>
    {unsaved && <div className="layout-warning" role="status">{t.sidebarStorage}</div>}
  </>;
}

export function FrameKeys({onNavigate,inbox,helpers}: {helpers:boolean;inbox:boolean;onNavigate:(view:Destination)=>void}) {
  const {value:keys}=useBindings();
  const {toggleSidebar,setOpenMobile} = useSidebar();
  useEffect(() => {
    function key(event:KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.shiftKey ||
          !(event.target instanceof HTMLElement) ||
          event.target.closest("input,textarea,select,[contenteditable=true],[role=textbox],[role=menu]") ||
          document.querySelector('[role=dialog][data-open]:not([data-mobile]),[role=menu][data-open]')) return;
      const value=chord(event);
      if(!value)return;
      if(value===keys.sidebar){
        event.preventDefault();
        toggleSidebar();
        return;
      }
      const target = (["projects","chat","helpers","inbox","settings"] as const)
        .find(action=>keys[action]===value);
      if(!target || target==="helpers" && !helpers || target==="inbox" && !inbox)return;
      event.preventDefault();
      setOpenMobile(false);
      onNavigate(target);
    }
    window.addEventListener("keydown",key);
    return () => window.removeEventListener("keydown",key);
  },[toggleSidebar,setOpenMobile,onNavigate,inbox,helpers,keys]);
  return null;
}

export const ProjectMark = memo(function ProjectMark({name, small = false}: {name:string;small?:boolean}) {
  const {color,monogram} = deriveProjectIdentity(name);
  return <ProjectMonogram text={monogram} color={color} className={small ? "size-3.5" : undefined}/>;
});

export function Crumbs({title,parent,chat,onParent}: {title:string;parent?:string;chat:boolean;onParent:()=>void}) {
  const t = useLabels();
  return <WorkspaceBreadcrumb ariaLabel={t.breadcrumb} className="crumbs">
    {parent && <>
      <WorkspaceBreadcrumbItem className="crumb">
        <button type="button" onClick={onParent} title={parent}>
          {chat ? <ProjectMark name={parent} small/> : <LayoutGrid size={14}/>}
          <WorkspaceBreadcrumbText dir="auto">{parent}</WorkspaceBreadcrumbText>
        </button>
      </WorkspaceBreadcrumbItem>
      <WorkspaceBreadcrumbSeparator className="slash"/>
    </>}
    <WorkspaceBreadcrumbItem current className="flex-1">
      <h1 dir="auto"><WorkspaceBreadcrumbText>{title}</WorkspaceBreadcrumbText></h1>
    </WorkspaceBreadcrumbItem>
  </WorkspaceBreadcrumb>;
}
