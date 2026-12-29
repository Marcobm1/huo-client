import {useLayoutEffect, useRef, useState, type RefObject} from "react";
import {useInterfaceSize} from "./frameSettings";
import {resolveThreadDetailsCardLayout} from "./source/threadDetailsCardLayout";
import {panelWidth, RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY} from "./source/rightPanelLayout";
import {useMediaQuery} from "./source/useMediaQuery";
import {requestWorkspaceFocus} from "./source/workspaceFocus";

type State = {parent?:string; browser?:boolean; details:boolean; tabs:string[]; active?:string; visible:boolean; maximized:boolean};
function initial(parent?:string,details=false):State {
  return {parent,details,tabs:[],visible:false,maximized:false};
}

export function useInspector(main:RefObject<HTMLElement|null>, parent?:string) {
  const size = useInterfaceSize();
  const narrow = useMediaQuery(RIGHT_PANEL_INLINE_LAYOUT_MEDIA_QUERY);
  const probe = useRef<HTMLDivElement>(null);
  const [box,setBox] = useState({width:0,height:0,top:0,card:0,viewport:0});
  const [state,setState] = useState(()=>initial(parent));
  // Clear the previous parent's tabs before even the first paint of the new thread.
  if (state.parent !== parent) setState(initial(parent,!!parent && state.details));
  useLayoutEffect(()=>{
    const root = main.current!, card = probe.current!, header = root.querySelector("header")!;
    function measure() {
      const top = header.offsetHeight;
      const next = {width:root.clientWidth,height:root.clientHeight-top,top,card:card.offsetWidth,viewport:innerWidth};
      setBox(old=>old.width === next.width && old.height === next.height && old.top === top &&
        old.card === next.card && old.viewport === next.viewport ? old : next);
    }
    const observer = new ResizeObserver(measure);
    for (const element of [root,header,card]) observer.observe(element);
    measure();
    return ()=>observer.disconnect();
  },[main]);
  const sheet = narrow || box.width <= 980;
  const browser=!!state.browser;
  const maximized = !sheet && (state.visible || browser) && state.maximized;
  const inset = !sheet && (state.visible || browser) ? panelWidth(box.viewport,box.width) : 0;
  const place = (width:number)=>sheet ? null : resolveThreadDetailsCardLayout({
    container:{width,height:box.height},
    width:box.card, lane:{padding:3*size,minChatWidth:40*size}, frame:null,
  });
  const placement = maximized ? null : place(box.width-inset);
  // A child can fit inline while the card alone would need a modal (e.g. at 984px).
  // Collapsing must leave the parent usable, never open a new sheet over it.
  const restoreCard = state.details && !!place(box.width);
  const card = state.details && (!state.visible || !!placement);
  const child = state.visible && !!state.active;
  const inline = card && !!placement;
  const focus = (area:string)=>requestWorkspaceFocus({area,restore:false});
  function open(id:string) {
    setState(old=>({...old,browser:false,visible:true,active:id,tabs:old.tabs.includes(id) ? old.tabs : [...old.tabs,id]}));
    focus("panel");
  }
  function collapse() {
    setState(old=>({...old,visible:false,maximized:false,details:restoreCard}));
    focus("composer");
  }
  function close(id:string) {
    const tabs = state.tabs.filter(key=>key !== id);
    const active = state.active === id ? tabs[Math.min(state.tabs.indexOf(id),tabs.length-1)] : state.active;
    setState({...state,tabs,active,visible:!!active,maximized:!!active && state.maximized,
      details:active ? state.details : restoreCard});
    if (!active) focus("composer");
  }
  function toggleDetails() {
    // When the card no longer fits beside the child, return to its list.
    setState(old=>({...old,browser:false,details:!card,visible:old.visible && !!placement,maximized:false}));
  }
  function backToDetails() {
    setState(old=>({...old,details:true,visible:false,maximized:false}));
    focus("details");
  }
  function dismiss() {
    if (child) collapse();
    else {
      setState(old=>({...old,details:false}));
      focus("composer");
    }
  }
  function toggleBrowser(){
    setState(old=>({...old,browser:!old.browser,details:false,visible:false,maximized:false}));
  }
  return {state,probe,box,placement,card,inline,child,sheet,inset,maximized,open,collapse,close,browser,toggleBrowser,
    toggleDetails,backToDetails,dismiss,
    togglePanel:()=>child ? collapse() : state.active && open(state.active),
    toggleMaximize:()=>setState(old=>({...old,maximized:!old.maximized}))};
}
export type InspectorState = ReturnType<typeof useInspector>;
