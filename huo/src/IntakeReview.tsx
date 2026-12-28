import {FileText} from "lucide-react";
import {Dialog,DialogPopup,DialogTitle} from "./source/dialog";
import {Button} from "./source/button";
import type {Intake} from "./intake";
import {useLabels} from "./controlsContext";

export function IntakeReview({value,thread,apply,close}:{value:Intake;thread:string;
  apply:(text:string,files:File[])=>void;close:()=>void}) {
  const t=useLabels();
  return <Dialog open onOpenChange={open=>{if(!open)close();}}>
    <DialogPopup className="intake-review" bottomStickOnMobile={false}>
      <DialogTitle>{value.shared?t.sharedReview:t.reviewPaste}</DialogTitle>
      <p>{thread}</p>
      {value.hidden && <p role="status">{t.pasteHidden}</p>}
      <div className="intake-preview">
        {value.text && <pre dir="auto">{value.text}</pre>}
        {value.files.map((file,i)=><div key={i}><FileText size={14}/><bdi>{file.name}</bdi></div>)}
      </div>
      <div className="intake-actions">
        <Button size="sm" variant="ghost" onClick={close}>{t.cancelMedia}</Button>
        {value.text.length>8000 && <Button size="sm-multiline" onClick={()=>apply("",[
          ...value.files,new File([value.text],"pasted.txt",{type:"text/plain"})])}>{t.pasteFile}</Button>}
        <Button size="sm-multiline" variant={value.text.length>8000?"outline":"default"}
          disabled={!value.text && !value.files.length} onClick={()=>apply(value.text,value.files)}>{t.turnInsert}</Button>
      </div>
    </DialogPopup>
  </Dialog>;
}
