import {useCallback, useLayoutEffect, useRef, useState} from "react";
import {navigateHistory} from "./source/navigationHistory";
import {address,href, parsePlace, type Place} from "./routes";
import {session} from "./pilotSession";

// Native history handles browser buttons and swipe gestures. Only enable our
// own arrows within the contiguous set of entries created by this workspace.
export function useNavigation() {
  const [place,setPlace] = useState(()=>parsePlace(new URL(location.href)));
  const [position,setPosition] = useState(0);
  const trail = useRef({key:crypto.randomUUID(),last:0});
  useLayoutEffect(()=>{
    const initial = () => {
      trail.current = {key:crypto.randomUUID(),last:0};
      history.replaceState({key:trail.current.key,index:0},"");
      setPosition(0);
    };
    initial();
    const update = () => {
      const current = history.state;
      if (current?.key === trail.current.key) setPosition(current.index);
      else initial();
      setPlace(parsePlace(new URL(location.href)));
    };
    window.addEventListener("popstate",update);
    window.addEventListener("hashchange",update);
    return ()=>{
      window.removeEventListener("popstate",update);
      window.removeEventListener("hashchange",update);
    };
  },[]);
  const go = useCallback((next:Place)=>{
    if (href(next) === href(parsePlace(new URL(location.href)))) return;
    const index = history.state?.key === trail.current.key ? history.state.index+1 : 0;
    const state={key:trail.current.key,index};
    if(history.state?.huoLayer)history.replaceState(state,"",address(next,!!session));
    else history.pushState(state,"",address(next,!!session));
    trail.current.last = index;
    setPosition(index);
    setPlace(next);
  },[]);
  return {place,go,back:position > 0 ? ()=>navigateHistory("back") : undefined,
    forward:position < trail.current.last ? ()=>navigateHistory("forward") : undefined};
}
