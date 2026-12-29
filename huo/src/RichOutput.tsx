import {createContext,use,createElement, Fragment, memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode} from "react";
import {Check, Code, Copy, Eye, FileText, WrapText, Workflow} from "lucide-react";
import {render} from "katex";
import type {Token, Tokens} from "marked";
import {useLabels} from "./controlsContext";
import {Tool} from "./Controls";
import {Dialog, DialogHeader, DialogPopup, DialogTitle} from "./source/dialog";
import {extractFenceTitle, highlighterLanguageOf} from "./source/MarkdownCodeBlock.logic";
import {MarkdownCodeBlockFrame} from "./source/MarkdownCodeBlock";
import {MARKDOWN_FILE_LINK_CLASS_NAME, tableContainer} from "./source/markdownStyles";
import {keyedLines} from "./source/syntaxTokens";
import {codeLines, excerpt, parseAnswer, previewDocument} from "./richContent";
import {sampleMap} from "./sampleMap";
import {Diagram} from "./Diagram";
import {WorkLog} from "./WorkLog";
import type {Message} from "./adapter";

export const OpenProjectFile=createContext<((path:string,line:number)=>void)|undefined>(undefined);

type Preview={type:"file";target:string}|{type:"image";title:string;src:string};
type Open=(preview:Preview)=>void;

function Inspector({preview,close,trigger}:{preview:Preview;close:()=>void;trigger:HTMLElement|null}) {
  const t=useLabels();
  const jump=use(OpenProjectFile);
  const file=preview.type==="file" ? excerpt(preview.target) : null;
  return <Dialog open onOpenChange={open=>{if (!open) close();}}>
    <DialogPopup className="output-preview" finalFocus={()=>trigger}>
      <DialogHeader>
        <DialogTitle>{preview.type==="image" ? preview.title : file?.path ?? preview.target}</DialogTitle>
      </DialogHeader>
      {preview.type==="image" ? <div className="media-scroll" tabIndex={0}><img src={preview.src} alt={preview.title}/></div> : file ?
        <pre tabIndex={0}><code>{file.text.split("\n").map((line,i)=>
          <span key={i} data-selected={file.line===i+1}><b aria-hidden>{i+1}</b>{line}{"\n"}</span>)}</code></pre> :
        <p>{t.fileMissing}</p>}
      {file && jump && !file.path.startsWith("maps/") && <button className="file-open" onClick={()=>{close();jump(file.path,file.line);}}>
        <FileText size={15}/>{t.fileOpen}
      </button>}
    </DialogPopup>
  </Dialog>;
}

function FileLink({href,label,open}:{href:string;label:ReactNode;open:Open}) {
  const t=useLabels();
  return excerpt(href) ?
    <button type="button" className={MARKDOWN_FILE_LINK_CLASS_NAME} data-file-target={href}
      title={href} onClick={()=>open({type:"file",target:href})}><FileText size={14}/>{label}</button> :
    <span title={t.blockedLink}>{label}</span>;
}

function Media({href,label,open}:{href:string;label:string;open:Open}) {
  const t=useLabels();
  const [failed,setFailed]=useState(false);
  // Only the bundled illustration and bounded raster data. Never load a remote
  // image, an arbitrary file URL, or user-supplied SVG in either entry point.
  const src=href==="atlas/coast.svg" ? sampleMap :
    href.length<=100000 && /^data:image\/(?:jpeg|png|webp|gif);base64,[a-z0-9+/]+=*$/i.test(href) ? href : "";
  if (!src || failed) return <span data-unavailable="">{label} ({t.noMedia})</span>;
  return <button type="button" className="answer-media" title={t.openMedia}
    onClick={()=>open({type:"image",src,title:label||t.openMedia})}>
    <img alt={label||t.openMedia} src={src} onError={()=>setFailed(true)}/>
  </button>;
}

function Formula({source,display}:{source:string;display:boolean}) {
  const target=useRef<HTMLSpanElement>(null);
  useLayoutEffect(()=>{
    const box=target.current!;
    try {
      if (source.length>2048) throw new Error("Overlong formula");
      render(source,box,{output:"mathml",trust:false,strict:"error",throwOnError:true,
        displayMode:display,maxExpand:200,maxSize:20});
    } catch {
      box.textContent=source;
      box.dataset.unformatted="";
    }
  },[source,display]);
  return <span className="formula" data-display={display} ref={target}/>;
}

function CodeText({language,source}:{language:string;source:string}) {
  const lines=useMemo(()=>keyedLines(source,codeLines(source,highlighterLanguageOf(language))),[source,language]);
  return <pre tabIndex={0}><code>{lines.map(line=><Fragment key={line.key}>
    {line.tokens.map(token=><span key={token.offset} data-token={token.kind}>{token.content}</span>)}
    {line.ending}
  </Fragment>)}</code></pre>;
}

function Fence({token,open}:{token:Tokens.Code;open:Open}) {
  const t=useLabels();
  const [language,...info]=(token.lang || "text").trim().split(/\s+/);
  const title=extractFenceTitle(info.join(" ").slice(0,512));
  const source=token.text;
  const [wrap,setWrap]=useState(true);
  const html=language==="html",diagram=language==="mermaid";
  const [preview,setPreview]=useState(diagram);
  const [status,setStatus]=useState<"codeCopy"|"copied"|"copyError">("codeCopy");
  const dark=document.documentElement.classList.contains("dark");
  async function copy() {
    try {
      await navigator.clipboard.writeText(source);
      setStatus("copied");
    } catch {setStatus("copyError");}
  }
  if (language==="math" || language==="latex") return <Formula source={source} display/>;
  const label=title && excerpt(title) ?
    <FileLink href={title} label={title} open={open}/> : undefined;
  const actions=<div className="fence-tools">
    {status!=="codeCopy" && <span role="status">{t[status]}</span>}
    {(html || diagram) && <Tool label={preview ? t.showSource : diagram ? t.showDiagram : t.showPreview}
      onClick={()=>setPreview(!preview)}>{preview ? <Code/> : diagram ? <Workflow/> : <Eye/>}</Tool>}
    {!preview && <Tool label={t.codeWrap} active={wrap} onClick={()=>setWrap(!wrap)}><WrapText/></Tool>}
    <Tool label={t.codeCopy} onClick={copy}>{status==="copied"? <Check/> : <Copy/>}</Tool>
  </div>;
  return <MarkdownCodeBlockFrame language={language} theme={dark?"dark":"light"} actions={actions}
    title={label} fenceTitle={title} wrapped={wrap}>
    {!preview ? <CodeText source={source} language={language}/> : diagram ?
      <Diagram source={source} onOpen={src=>open({type:"image",src,title:t.showDiagram})}/> :
      <div className="html-preview">
        <iframe title={t.previewTitle} sandbox="" referrerPolicy="no-referrer" srcDoc={previewDocument(source,dark)}/>
        <small>{t.htmlRestricted}</small>
      </div>}
  </MarkdownCodeBlockFrame>;
}

function children(tokens:Token[],open:Open,depth=0):ReactNode {
  if (depth>=24) return tokens.map(t=>t.raw).join("");
  const group=(list:Token[])=>children(list,open,depth+1);
  function node(t:Token):ReactNode {
    switch (t.type) {
      case "space": case "def": return null;
      case "br": return <br/>;
      case "hr": return <hr/>;
      case "strong": case "em": case "del": case "blockquote":
        return createElement(t.type,null,group(t.tokens!));
      case "paragraph": return <p>{group(t.tokens!)}</p>;
      case "heading": return createElement("h"+Math.min(6,Math.max(2,t.depth)),null,group(t.tokens!));
      case "codespan": return <code>{t.text}</code>;
      case "code": return <Fence token={t as Tokens.Code} open={open}/>;
      case "formula": return <Formula source={t.text} display={t.display}/>;
      case "text": return t.tokens ? group(t.tokens) : t.text;
      case "escape": return t.text;
      case "image": return <Media href={t.href} label={t.text} open={open}/>;
      case "link": return <FileLink href={t.href} label={t.text} open={open}/>;
      case "checkbox": return <input type="checkbox" checked={t.checked} disabled/>;
      case "list": {
        const list=t as Tokens.List;
        const items=list.items.map((entry,i)=><li key={i}>{group(entry.tokens)}</li>);
        return list.ordered ? <ol start={Number(list.start)}>{items}</ol> : <ul>{items}</ul>;
      }
      case "table": {
        const table=t as Tokens.Table;
        const row=(cells:Tokens.TableCell[],kind:"td"|"th")=>cells.map((cell,i)=>
          createElement(kind,{key:i,"data-align":cell.align},group(cell.tokens)));
        return <div className={tableContainer} tabIndex={0}><table>
          <thead><tr>{row(table.header,"th")}</tr></thead>
          <tbody>{table.rows.map((cells,i)=><tr key={i}>{row(cells,"td")}</tr>)}</tbody>
        </table></div>;
      }
      // This also keeps inline HTML and unknown syntax inert.
      default: return t.raw;
    }
  }
  return tokens.map((token,i)=><Fragment key={i}>{node(token)}</Fragment>);
}

export const RichOutput=memo(function RichOutput({message,match}:{message:Message;match?:ReactNode}) {
  const t=useLabels();
  const [preview,show]=useState<Preview>();
  const trigger=useRef<HTMLElement|null>(null);
  const open:Open=value=>{
    trigger.current=document.activeElement instanceof HTMLElement ? document.activeElement : null;
    show(value);
  };
  const tokens=useMemo(()=>match ? null : parseAnswer(message.text),[message.text,!!match]);
  return <>
    {message.work?.length ? <WorkLog events={message.work} onFile={target=>open({type:"file",target})}/> : null}
    {match ?? (tokens ? <div className="chat-markdown">{children(tokens,open)}</div> :
      <><span role="status">{t.plainFallback}</span>{"\n"}{message.text}</>)}
    {preview && <Inspector preview={preview} close={()=>show(undefined)} trigger={trigger.current}/>}
  </>;
});
