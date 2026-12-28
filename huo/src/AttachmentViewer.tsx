import {useEffect,useState} from "react";
import {ChevronLeft,ChevronRight,FileText,Maximize2,Minimize2} from "lucide-react";
import {Dialog,DialogPopup,DialogTitle} from "./source/dialog";
import {Button} from "./source/button";
import {blobKey} from "./source/attachmentPreview";
import {useLabels} from "./controlsContext";
import {previewKind,previewText} from "./attachmentData.ts";

type Props={files:readonly File[];index:number;onClose:()=>void};
export function AttachmentViewer({files,index,onClose}:Props) {
  const t=useLabels();
  const [selected,select]=useState(index);
  const file=files[selected];
  if (!file) return null;
  const step=(delta:number)=>select(i=>(i+delta+files.length)%files.length);
  return <Dialog open onOpenChange={open=>{if (!open) onClose();}}>
    <DialogPopup className="attachment-viewer" bottomStickOnMobile={false}
      onKeyDown={event=>{
        if (files.length<2 || event.defaultPrevented || event.nativeEvent.isComposing || event.shiftKey ||
            event.ctrlKey || event.metaKey || event.altKey || (event.key!=="ArrowLeft" && event.key!=="ArrowRight")) return;
        // Keep horizontal scrolling available at native resolution.
        if (event.target instanceof Element && event.target.closest("[data-actual=true]")) return;
        event.preventDefault();
        if (event.target instanceof Element && event.target.closest("pre,.attachment-zoom")) event.currentTarget.focus();
        step(event.key==="ArrowLeft" ? -1 : 1);
      }}>
      <div className="attachment-heading" aria-live="polite" aria-atomic="true">
        <DialogTitle title={file.name}><bdi>{file.name || t.preview}</bdi></DialogTitle>
        <div>{files.length>1 && <span>{selected+1} / {files.length} · </span>}
          {file.size.toLocaleString(document.documentElement.lang || undefined)} B
          {file.type && <bdi> · {file.type}</bdi>}</div>
      </div>
      {files.length>1 && <div className="attachment-arrows">
        <Button type="button" size="icon" variant="ghost" title={t.attachmentPrevious}
          aria-label={t.attachmentPrevious} aria-keyshortcuts="ArrowLeft" onClick={()=>step(-1)}><ChevronLeft/></Button>
        <Button type="button" size="icon" variant="ghost" title={t.attachmentNext}
          aria-label={t.attachmentNext} aria-keyshortcuts="ArrowRight" onClick={()=>step(1)}><ChevronRight/></Button>
      </div>}
      <Preview key={blobKey(file)} file={file}/>
    </DialogPopup>
  </Dialog>;
}

type Content={text:string;truncated:boolean}|{src:string}|"error"|null;
function Preview({file}:{file:File}) {
  const t=useLabels();
  const kind=previewKind(file);
  const [content,show]=useState<Content>();
  const [actual,zoom]=useState(false);
  useEffect(()=>{
    if (kind==="metadata") return;
    if (kind==="image") {
      // The offline sample accepts only data: images. No object URL or fetch.
      const reader=new FileReader();
      reader.onload=()=>show(typeof reader.result==="string" ? {src:reader.result} : "error");
      reader.onerror=()=>show("error");
      reader.readAsDataURL(file);
      return ()=>{reader.onload=reader.onerror=null;reader.abort();};
    }
    let active=true;
    previewText(file).then(value=>{if (active) show(value);},()=>{if (active) show("error");});
    return ()=>{active=false;};
  },[file,kind]);
  if (kind==="metadata" || content===null) return <p role="status"><FileText/>{t.attachmentUnsupported}</p>;
  if (!content || content==="error") return <p role="status">{content ? t.previewError : t.loading}</p>;
  if ("text" in content) return <>
    {content.truncated && <p role="status">{t.attachmentPartial}</p>}
    <pre tabIndex={0} dir="auto">{content.text}</pre>
  </>;
  const label=actual ? t.attachmentFit : t.attachmentZoom;
  return <>
    <Button className="attachment-zoom" type="button" size="icon" variant="ghost" title={label}
      aria-label={label} onClick={()=>zoom(!actual)}>{actual ? <Minimize2/> : <Maximize2/>}</Button>
    <div className="attachment-raster" data-actual={actual} tabIndex={actual ? 0 : undefined}>
      <img src={content.src} alt={file.name} onError={()=>show("error")}/>
    </div>
  </>;
}
