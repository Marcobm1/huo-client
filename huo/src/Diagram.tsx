import {useEffect, useRef, useState} from "react";
import {diagramFrame,expandDiagram} from "./source/markdownStyles";
import {session} from "./pilotSession";
import {useLabels} from "./controlsContext";

declare const __DIAGRAM_HTML__:string|null;

function palette() {
  const style=getComputedStyle(document.documentElement);
  const canvas=document.createElement("canvas");
  canvas.width=canvas.height=1;
  const brush=canvas.getContext("2d",{willReadFrequently:true})!;
  function colour(name:string,background?:string) {
    if (background) {
      brush.fillStyle=background;
      brush.fillRect(0,0,1,1);
    }
    brush.fillStyle=style.getPropertyValue(name).trim();
    brush.fillRect(0,0,1,1);
    return "#"+Array.from(brush.getImageData(0,0,1,1).data.slice(0,3),v=>v.toString(16).padStart(2,"0")).join("");
  }
  const ground=colour("--background");
  return {dark:document.documentElement.classList.contains("dark"),ground,box:colour("--secondary",ground),
    soft:colour("--sidebar-row-active",ground),ink:colour("--foreground",ground),
    line:colour("--muted-foreground",ground),edge:colour("--muted-foreground",ground)};
}

// Only the pinned Huo drawing engine runs in the opaque frame. The source travels
// as data, and the reply is an inert image, never SVG markup inside the app.
async function draw(text:string,signal:AbortSignal,finish:(src:string|null)=>void) {
  if (text.length>12000) {finish(null);return;}
  let offline:string|undefined;
  if (__DIAGRAM_HTML__) {
    const bytes=Uint8Array.from(atob(__DIAGRAM_HTML__),ch=>ch.charCodeAt(0));
    const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
    offline=await new Response(stream).text();
    if (signal.aborted) return;
  }
  const frame=document.createElement("iframe");
  frame.setAttribute("sandbox","allow-scripts");
  frame.tabIndex=-1;
  frame.setAttribute("aria-hidden","true");
  frame.className="drawing-engine";
  const close=()=>{
    clearTimeout(deadline);
    window.removeEventListener("message",receive);
    signal.removeEventListener("abort",close);
    frame.remove();
  };
  function complete(src:string|null) {
    close();
    if (!signal.aborted) finish(src);
  }
  const deadline=window.setTimeout(()=>complete(null),15000);
  function receive(event:MessageEvent) {
    if (event.source!==frame.contentWindow || event.origin!=="null" || !event.data) return;
    if (event.data.ready===true) {
      frame.contentWindow!.postMessage({id:1,text,look:palette()},"*");
      return;
    }
    const {id,svg,width,height}=event.data;
    if (id!==1 || typeof svg!=="string" || !svg.startsWith("<svg") || svg.length>2_000_000 ||
        !(width>0 && height>0 && width*height<=16_000_000)) {complete(null);return;}
    complete("data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg));
  }
  window.addEventListener("message",receive);
  signal.addEventListener("abort",close);
  if (offline) frame.srcdoc=offline;
  else frame.src=(session?"/pilot/"+session.digest:"")+"/assets/diagram.html";
  document.body.append(frame);
}

export function Diagram({source,onOpen}:{source:string;onOpen:(src:string)=>void}) {
  const t=useLabels();
  const box=useRef<HTMLDivElement>(null);
  const [image,setImage]=useState<string|null>();
  useEffect(()=>{
    let controller:AbortController|undefined;
    const schedule=()=>{
      controller?.abort();
      observer.disconnect();
      observer.observe(box.current!);
    };
    const observer=new IntersectionObserver(entries=>{
      if (!entries.some(entry=>entry.isIntersecting)) return;
      observer.disconnect();
      controller=new AbortController();
      const {signal}=controller;
      void draw(source,signal,setImage).catch(()=>{if (!signal.aborted) setImage(null);});
    });
    const theme=new MutationObserver(schedule);
    theme.observe(document.documentElement,{attributeFilter:["class","data-look"]});
    schedule();
    return ()=>{theme.disconnect();observer.disconnect();controller?.abort();};
  },[source]);
  return <div ref={box} className={diagramFrame} data-diagram="" data-markdown-mermaid="">
    {image===undefined ? <span role="status">{t.loading}</span> : image===null ?
      <><span role="status">{t.badDiagram}</span><pre>{source}</pre></> :
      <button type="button" className={expandDiagram} onClick={()=>onOpen(image)} aria-label={t.expandDiagram}>
        <img src={image} alt={t.showDiagram} onError={()=>setImage(null)}/>
      </button>}
  </div>;
}
