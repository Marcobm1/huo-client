// WebView already subtracts the IME. A PWA can instead keep the layout
// viewport unchanged and pan a smaller visual viewport over it.
function visibleFrame(win:Window) {
  const height=win.innerHeight;
  const view=win.visualViewport;
  // Do not reflow the app around a pinch zoom or a transient empty frame.
  if (!view || view.scale!==1 || !(view.height>0)) return {top:0,height};
  const visible=Math.min(height,view.height);
  return {top:Math.max(0,Math.min(view.offsetTop,height-visible)),height:visible};
}

// Only scroll the draft, never the document or the virtualized conversation.
function reveal(element:Element,rect:DOMRect,bottomInset=0) {
  const box=element.getBoundingClientRect();
  if (rect.bottom>box.bottom-bottomInset) element.scrollTop+=rect.bottom-box.bottom+bottomInset;
  else if (rect.top<box.top) element.scrollTop-=box.top-rect.top;
}

function revealCaret(doc:Document) {
  const editor=doc.activeElement;
  if (!editor?.matches(".dock .composer-tiptap")) return;
  const selection=doc.getSelection();
  if (!selection?.rangeCount || !selection.isCollapsed || !editor.contains(selection.focusNode)) return;
  const range=selection.getRangeAt(0);
  const caret=range.getBoundingClientRect();
  if (!caret.height) return;
  reveal(editor,caret);
  // In landscape the attachment strip and sticky tools can leave less
  // space than the editor's minimum height, even after it has scrolled.
  const host=editor.closest("[data-slot=composer-host]");
  if (host && host.scrollHeight>host.clientHeight) {
    const tools=host.querySelector<HTMLElement>(".tools");
    reveal(host,range.getBoundingClientRect(),tools?.offsetHeight ?? 0);
  }
}

export function installMobileViewport(win:Window=window) {
  const root=win.document.documentElement;
  const view=win.visualViewport;
  let frame:number|undefined;
  function update() {
    frame=undefined;
    const {top,height}=visibleFrame(win);
    root.style.setProperty("--huo-viewport-top",top+"px");
    root.style.setProperty("--huo-viewport-height",height+"px");
    if (view?.scale===1 || !view) revealCaret(win.document);
  }
  function schedule() {
    if (frame===undefined) frame=win.requestAnimationFrame(update);
  }
  root.setAttribute("data-huo-mobile","");
  update();
  win.addEventListener("resize",schedule);
  win.addEventListener("pageshow",schedule);
  view?.addEventListener("resize",schedule);
  view?.addEventListener("scroll",schedule);
  return ()=>{
    win.removeEventListener("resize",schedule);
    win.removeEventListener("pageshow",schedule);
    view?.removeEventListener("resize",schedule);
    view?.removeEventListener("scroll",schedule);
    if (frame!==undefined) win.cancelAnimationFrame(frame);
    root.removeAttribute("data-huo-mobile");
    root.style.removeProperty("--huo-viewport-top");
    root.style.removeProperty("--huo-viewport-height");
  };
}
