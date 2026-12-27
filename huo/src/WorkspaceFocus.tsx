import {useLayoutEffect} from "react";
import {moveWorkspaceFocus, startWorkspaceFocusIn} from "./source/workspaceFocus";

// Adapt AppSidebarLayout's capture-phase commands to the pilot's single window.
// The browser may reserve plain F6, so Ctrl/Cmd+F6 works as well.
export function WorkspaceFocus() {
  useLayoutEffect(()=>{
    const stop = startWorkspaceFocusIn(document);
    function cycle(event:KeyboardEvent) {
      if (event.key !== "F6" || event.defaultPrevented || event.isComposing || event.altKey ||
          (event.ctrlKey && event.metaKey) ||
          (event.target instanceof Element && event.target.closest("[data-keybinding-capture]"))) return;
      // Even if a popup refuses the move, keep focus inside the current window.
      event.preventDefault();
      event.stopPropagation();
      if (!event.repeat) moveWorkspaceFocus(event.shiftKey ? -1 : 1);
    }
    document.addEventListener("keydown",cycle,true);
    return ()=>{
      document.removeEventListener("keydown",cycle,true);
      stop();
    };
  },[]);
  return null;
}
