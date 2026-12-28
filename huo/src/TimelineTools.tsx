import {useCallback,useEffect, useEffectEvent, useMemo, useRef, useState} from "react";
import {ArrowRight, Check, ChevronDown, ChevronUp, Copy, ListChecks, Square, SquareDashed, Volume2, X} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {Input} from "./source/input";
import {formatThreadFindCount, stepThreadFindIndex} from "./source/threadFind";
import {findRows, localVoice, messageRange, selectedText, speechChunks} from "./timelineSelection";
import type {Message} from "./adapter";

type Props = {
  messages:readonly Message[];
  total:number;
  loadAll:()=>Promise<readonly Message[]>;
  reveal:(id:number)=>void;
  close:()=>void;
  onMatch:(id:number|null,query:string)=>void;
};

let stopCurrent:(()=>void)|undefined;
export function useReading(selection:readonly Message[],
    setNotice:(key?:"readFailed"|"noLocalVoice")=>void,warm=false) {
  const [reading,setReading] = useState(false);
  const current = useRef<SpeechSynthesisUtterance|null>(null);

  const cancel=useCallback(function cancel() {
    if (!current.current) return;
    current.current = null;
    if(stopCurrent===cancel) stopCurrent=undefined;
    window.speechSynthesis.cancel();
    setReading(false);
  },[]);
  useEffect(()=>{
    if(!warm) return cancel;
    // Some browsers populate the voice list only after the first request.
    try {window.speechSynthesis?.getVoices();}
    catch {setNotice("readFailed");}
    return cancel;
  },[cancel,warm]);
  function speak() {
    setNotice(undefined);
    if (reading) {
      cancel();
      return;
    }
    const synth = window.speechSynthesis;
    let voices:SpeechSynthesisVoice[];
    try {voices = synth?.getVoices() ?? [];}
    catch {setNotice("readFailed");return;}
    const voice = localVoice(voices,navigator.language);
    if (!voice || !window.SpeechSynthesisUtterance) {setNotice("noLocalVoice");return;}
    stopCurrent?.();
    stopCurrent=cancel;
    const chunks = speechChunks(selection);
    function finish(failed:boolean) {
      if(stopCurrent===cancel) stopCurrent=undefined;
      current.current = null;
      setReading(false);
      if (failed) setNotice("readFailed");
    }
    function next() {
      const part = chunks.next();
      if (part.done) {finish(false);return;}
      try {
        const utterance = new SpeechSynthesisUtterance(part.value);
        utterance.voice = voice;
        utterance.lang = voice.lang;
        // A cancelled queue can still deliver a final callback after the next selection starts.
        utterance.onend = ()=>queueMicrotask(()=>{if (current.current === utterance) next();});
        utterance.onerror = ()=>{if (current.current === utterance) finish(true);};
        current.current = utterance;
        synth.speak(utterance);
      } catch {
        finish(true);
      }
    }
    setReading(true);
    next();
  }

  return {reading,speak,cancel};
}

function Selection({rows,initial,reveal}:{rows:readonly Message[];initial:number;reveal:Props["reveal"]}) {
  const t = useLabels();
  const [first,setFirst] = useState(String(initial));
  const [last,setLast] = useState(String(initial));
  const [notice,setNotice] = useState<"copied"|"copyFailed"|"noLocalVoice"|"readFailed">();
  const revision = useRef(0);
  const selection = useMemo(()=>messageRange(rows,first,last),[rows,first,last]);
  const {reading,speak,cancel}=useReading(selection,setNotice,true);
  useEffect(()=>()=>{revision.current++;},[]);
  function change(from:string,to:string) {
    revision.current++;
    cancel();
    setNotice(undefined);
    setFirst(from);
    setLast(to);
  }
  async function copy() {
    const version = ++revision.current;
    try {
      await navigator.clipboard.writeText(selectedText(selection));
      if (version === revision.current) setNotice("copied");
    } catch {
      if (version === revision.current) setNotice("copyFailed");
    }
  }
  const invalid = !selection.length;
  const action = reading ? t.stopReading : t.readSelection;
  function bound(isFirst:boolean) {
    const label = isFirst ? t.firstMessage : t.lastMessage;
    return <Input nativeInput type="number" inputMode="numeric" min={1} max={rows.length}
      size="sm" aria-label={label} title={label} aria-invalid={invalid} value={isFirst ? first : last}
      onChange={event=>isFirst ? change(event.currentTarget.value,last) : change(first,event.currentTarget.value)}
      onKeyDown={event=>{
        if (event.key === "Enter" && !event.nativeEvent.isComposing && !invalid) {
          event.preventDefault();
          reveal(selection[isFirst ? 0 : selection.length-1].id);
        }
      }}/>;
  }
  return <div data-message-selection="" role="group" aria-label={t.selectMessages}>
    <div className="range-controls">
      {bound(true)}<ArrowRight size={14} aria-hidden/>{bound(false)}
      <Button variant="ghost" size="icon-sm" aria-label={t.allMessages} title={t.allMessages}
        onClick={()=>change("1",String(rows.length))}><SquareDashed/></Button>
      <Button variant="ghost" size="icon-sm" aria-label={t.copySelection} title={t.copySelection}
        disabled={invalid} onClick={copy}>{notice === "copied" ? <Check/> : <Copy/>}</Button>
      <Button variant="ghost" size="icon-sm" aria-label={action} title={action} disabled={invalid}
        aria-pressed={reading} onClick={()=>{revision.current++;speak();}}>{reading ? <Square/> : <Volume2/>}</Button>
    </div>
    <div className="range-note" role="status">{invalid ? t.invalidRange.replace("{n}",String(rows.length)) :
      notice ? t[notice] : null}</div>
  </div>;
}

// Follow ThreadFindBar's popover, count, keyboard and navigation conventions.
// Keep selection outside the virtual list so it survives a row being recycled.
export function TimelineTools({messages,total,loadAll,reveal,close,onMatch}:Props) {
  const t = useLabels();
  const [query,setQuery] = useState("");
  const [index,setIndex] = useState(0);
  const [expanded,setExpanded] = useState(false);
  const [retry,setRetry] = useState(0);
  const [failed,setFailed] = useState(false);
  const [loaded,setLoaded] = useState<readonly Message[]>();
  const input = useRef<HTMLInputElement>(null);
  const text = query.trim();
  const rows = messages.length === total ? messages : loaded;
  const needed = !rows && (!!text || expanded);

  useEffect(()=>{input.current?.focus({preventScroll:true});},[]);
  const read = useEffectEvent(async()=>loadAll());
  useEffect(()=>{
    if (!needed) return;
    let active = true;
    setFailed(false);
    read().then(data=>{
      if (!active) return;
      if (data.length !== total) {setFailed(true);return;}
      setLoaded(data);
    },()=>{if (active) setFailed(true);});
    return ()=>{active=false;};
  },[needed,total,retry]);

  const matches = useMemo(()=>rows ? findRows(rows,text) : [],[rows,text]);
  const position = matches[index];
  const id = rows?.[position]?.id ?? null;
  const showMatch = useEffectEvent(()=>{
    onMatch(id,text);
    if (id !== null) reveal(id);
  });
  useEffect(()=>{showMatch();},[id,text]);
  function step(delta:1|-1) {
    if (!matches.length) return;
    const next = stepThreadFindIndex(index,matches.length,delta);
    if (next === index && id !== null) reveal(id);
    setIndex(next);
  }
  const count = text && rows ? formatThreadFindCount(index,matches.length) : "";
  return <div data-thread-find-bar="" data-timeline-tools="" className="dropdown-glass"
    onKeyDown={event=>{
      if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) close();
      } else if (event.key === "Enter" && event.target === input.current) {
        event.preventDefault();
        event.stopPropagation();
        step(event.shiftKey ? -1 : 1);
      }
    }}>
    <div role="search" aria-label={t.findMessage} aria-busy={needed && !failed}>
      <Input nativeInput unstyled type="search" ref={input} dir="auto" size="sm"
        aria-label={t.findMessage} placeholder={t.findMessage} spellCheck={false} autoComplete="off"
        maxLength={200} value={query} onChange={event=>{setQuery(event.currentTarget.value);setIndex(0);}}/>
      <span className="find-count" aria-live="polite" data-empty={!!count && !matches.length}>{count}</span>
      <Button variant="ghost" size="icon-xs" aria-label={t.previousMatch} title={t.previousMatch}
        onClick={()=>step(-1)} disabled={!matches.length}><ChevronUp/></Button>
      <Button variant="ghost" size="icon-xs" aria-label={t.nextMatch} title={t.nextMatch}
        onClick={()=>step(1)} disabled={!matches.length}><ChevronDown/></Button>
      <Button variant="ghost" size="icon-xs" aria-label={t.selectMessages} title={t.selectMessages}
        aria-expanded={expanded} disabled={!total} onClick={()=>setExpanded(!expanded)}><ListChecks/></Button>
      <Button variant="ghost" size="icon-xs" aria-label={t.close} title={t.close} onClick={close}><X/></Button>
    </div>
    {needed && <div role="status" className="range-note">
      {failed ? <>{t.searchError}<Button variant="secondary" size="xs" onClick={()=>setRetry(n=>n+1)}>{t.retry}</Button></> :
        t.loading}
    </div>}
    {expanded && rows?.length ? <Selection rows={rows} key={id ?? "range"} initial={id === null ? rows.length : position+1}
      reveal={reveal}/> : null}
  </div>;
}
