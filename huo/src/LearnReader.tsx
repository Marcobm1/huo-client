import {useRef,useState,useSyncExternalStore} from "react";
import {ArrowLeft,ArrowRight,Braces,Check,ChevronRight,Focus,Lightbulb,Minimize2,NotebookPen,Play} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {Radio,RadioGroup} from "./source/radio-group";
import {Textarea} from "./source/textarea";
import {ThreadDetailsSection as Section} from "./source/ThreadDetailsSection";
import {ThreadDetailsControl as Control} from "./source/ThreadDetailsControl";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {correctChoice,examplePasses,validText,type Lesson,type Reading} from "./learningWorkspace";
import {lesson,readingText,subjectOf,subjectTitle,units,type Page} from "./learningBook";

type Target={unit:Lesson;row?:never}|{unit?:never;row:Reading};

function Notes({page,unit,row}:{page:Page}&Target){
  const t=useLabels();
  const {book,data,blocked}=page;
  const id=row?row.id:unit;
  const saved=row?row.note:data.notes[unit];
  const [draft,setDraft]=useState(()=>book.notes.get(id));
  const [success,setSuccess]=useState(false);
  const conflict=draft && draft.base!==saved;
  const text=draft?.text??saved;
  const valid=validText(text,"note");
  function edit(next:string,base=draft?.base??saved){
    setSuccess(false);
    if(next===saved){
      book.notes.delete(id);
      setDraft(undefined);
    }else{
      const changed={base,text:next};
      book.notes.set(id,changed);
      setDraft(changed);
    }
  }
  async function save(){
    if(!draft || blocked || conflict || !valid)return;
    const revision=data.revision;
    const result=await book.write(row ? {action:"reading",id,revision,note:text,done:row.done} :
      {action:"note",lesson:unit,revision,note:text});
    if(result && book.notes.get(id)===draft){
      book.notes.delete(id);
      setDraft(undefined);
      setSuccess(true);
    }
  }
  return <Section headingId="ln-notes" title={t.lnNotes}>
    <div className="ln-note">
      <Textarea size="sm" aria-label={t.lnNotes} value={text} readOnly={book.pending() && !!draft}
        onChange={e=>edit(e.target.value)} aria-invalid={!valid}
        onKeyDown={e=>{if((e.ctrlKey || e.metaKey) && e.key==="Enter"){e.preventDefault();void save();}}}/>
      {!valid && <p role="alert">{t.lnNoteLimit}</p>}
      {conflict?<div role="alert"><p>{t.lnConflict}</p>
        <Button size="compact" variant="outline" onClick={()=>edit(saved)}>{t.lnReload}</Button>
        <Button size="compact" variant="ghost" onClick={()=>edit(text,saved)}>{t.lnKeep}</Button>
      </div>:<div className="ln-actions">
        <Button size="compact" variant="outline" disabled={!draft || !valid || blocked} onClick={save}>
          <NotebookPen/>{t.lnSave}</Button>
        <span role="status">{draft?t.lnDraft:success?t.lnSaved:""}</span>
      </div>}
    </div>
  </Section>;
}

// Only numeric examples and a fixed translated label enter this document. It
// has an opaque origin, no scripts, no navigation and no communication bridge.
function Positions(){
  const t=useLabels();
  const {dark}=useSyncExternalStore(window.huoAppearance.subscribe,window.huoAppearance.value);
  const scheme=dark?"dark":"light";
  const label=t.lnIndex.replaceAll("&","&amp;").replaceAll("<","&lt;");
  const body=[8,3,5].map((weight,i)=>'<details><summary>'+label+' '+i+'</summary><b>'+weight+' kg</b></details>').join("");
  const html='<!doctype html><meta charset="utf-8">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; base-uri \'none\'; form-action \'none\'">'+
    '<style>:root{color-scheme:'+scheme+'}body{display:flex;gap:6px;margin:3px;color:CanvasText;font:14px/1.5 system-ui}'+
    'details{flex:1;min-width:0;text-align:center;border-radius:8px;background:color-mix(in srgb,CanvasText 6%,Canvas);overflow-wrap:anywhere}'+
    'summary{list-style:none;padding:12px 0;cursor:pointer;border-radius:8px}summary::-webkit-details-marker{display:none}'+
    'summary:hover,details[open] summary{color:LinkText;text-decoration:underline}b{display:block;padding-bottom:8px}</style>'+body;
  return <figure className="ln-widget">
    <figcaption>{t.lnWidget}<span>{t.lnWidgetHint}</span></figcaption>
    <iframe style={{colorScheme:scheme}} title={t.lnWidget} sandbox="" referrerPolicy="no-referrer" srcDoc={html}/>
  </figure>;
}

function Tutor({unit}:{unit:Lesson}){
  const t=useLabels();
  const [help,setHelp]=useState<"hint"|"example">();
  return <Section headingId="ln-helper" title={t.lnTutor}>
    <div className="ln-tutor">
      <Control variant="ghost" aria-pressed={help==="hint"} onClick={()=>setHelp(help==="hint"?undefined:"hint")}>
        <Lightbulb/>{t.lnHint}</Control>
      <Control variant="ghost" aria-pressed={help==="example"} onClick={()=>setHelp(help==="example"?undefined:"example")}>
        <Braces/>{t.lnMore}</Control>
      <div role="status">{help?<p>{lesson(t,unit)[help]}</p>:<small>{t.lnGuided}</small>}</div>
    </div>
  </Section>;
}

function Quiz({page,unit,advance}:{page:Page;unit:Lesson;advance?:()=>void}){
  const {data,book,blocked}=page;
  const t=useLabels(), content=lesson(t,unit);
  const [answer,setAnswer]=useState("");
  const [result,setResult]=useState<boolean>();
  const root=useRef<HTMLDivElement>(null);
  async function submit(){
    if(blocked || !answer || result!==undefined)return;
    const choice=Number(answer) as 0|1|2;
    if(await book.write({action:"answer",revision:data.revision,lesson:unit,choice})){
      setResult(choice===correctChoice[unit]);
      root.current?.focus({preventScroll:true});
    }
  }
  const last=!data.review.some(id=>id!==unit);
  return <div className="ln-quiz" ref={root} tabIndex={-1} data-question={unit}>
    <h3>{t.lnQuiz}</h3>
    <p id="ln-question">{content.question}</p>
    <RadioGroup aria-labelledby="ln-question" value={answer} disabled={blocked || result!==undefined}
      onValueChange={value=>setAnswer(String(value))} onKeyDown={event=>{
        if(event.key==="Enter"){event.preventDefault();void submit();}
      }}>
      {content.options.map((value,i)=><label key={i} data-chosen={answer===String(i)}>
        <Radio value={String(i)}/><span>{value}</span>
      </label>)}
    </RadioGroup>
    {result===undefined?<Button size="sm" variant="outline" disabled={blocked || !answer} onClick={submit}>{t.lnCheck}</Button>:
      <div className="ln-answer" role="status" data-correct={result}>
        <strong>{result?t.lnCorrect:t.lnIncorrect}</strong>
        <p>{content.why}</p>
        {!result?<Button size="sm" variant="outline" onClick={()=>{setResult(undefined);setAnswer("");}}>{t.lnTry}</Button>:
          advance && <Button size="sm" onClick={advance}>{last?t.lnFinish:t.lnNextCard}<ArrowRight/></Button>}
      </div>}
  </div>;
}

export function ReviewQueue({page}:{page:Page}){
  const t=useLabels();
  const {data,open}=page;
  const [current,select]=useState<Lesson>();
  const unit=current??data.review[0];
  const heading=useRef<HTMLHeadingElement>(null);
  return <article className="ln-reader">
    <h2 tabIndex={-1} ref={heading}>{t.lnReview}<span>{data.review.length}</span></h2>
    {!unit?<p>{t.lnNoReview}</p>:<>
      <Button variant="link" size="compact" onClick={()=>open(unit)}>{lesson(t,unit).title}<ChevronRight/></Button>
      <div onFocus={()=>select(unit)}>
        <Quiz key={unit} page={page} unit={unit} advance={()=>{
          const next=data.review.find(id=>id!==unit);
          if(next){select(next);heading.current?.focus();}else open();
        }}/>
      </div>
    </>}
  </article>;
}

export function Practice({page}:{page:Page}){
  const {book,data,blocked,open}=page;
  const t=useLabels();
  const [code,setCode]=useState(book.code);
  const [result,setResult]=useState<boolean>();
  const valid=validText(code,"code") && !/[\r\n]/.test(code.replace(/^[\r\n]+|[\r\n]+$/g,""));
  async function check(){
    if(blocked || !valid || !code.trim())return;
    if(await book.write({action:"check",code,revision:data.revision}))setResult(examplePasses(code));
  }
  return <div className="ln-split">
    <article className="ln-reader">
      <Button size="compact" variant="ghost" onClick={()=>open("python")}><ArrowLeft/>{t.lnPython}</Button>
      <small>{t.lnPractice}</small>
      <h2 tabIndex={-1}>{t.lnPracticeName}</h2><p>{t.lnPracticeDesc}</p>
      <div className="ln-code" dir="ltr"><code>def with_item(items, item):</code>
        <Textarea aria-label={t.lnBody} value={code} readOnly={blocked} placeholder="return …" spellCheck={false}
          onChange={e=>{book.code=e.target.value;setCode(book.code);setResult(undefined);}}
          onKeyDown={e=>{if((e.ctrlKey || e.metaKey) && e.key==="Enter"){e.preventDefault();void check();}}}/>
      </div>
      <div className="ln-actions"><Button size="sm" disabled={blocked || !valid || !code.trim()} onClick={check}>
        <Play/>{t.lnCheckCode}</Button>{data.python==="passed" && <span className="ln-ok"><Check size={14}/>{t.lnSolved}</span>}
      </div>
      <small>{t.lnMock}</small>
      {!valid && code && <p role="alert">{t.lnLimits}</p>}
      {result!==undefined && <div role="status" className="ln-answer" data-correct={result}>{result?t.lnPass:t.lnFail}</div>}
      <h3>{t.lnExample}</h3>
      <pre><code>with_item([8, 3], 5)  →  [8, 3, 5]</code></pre>
    </article>
    <aside className="ln-side"><Tutor unit="copies"/><Notes page={page} unit="copies"/></aside>
  </div>;
}

export function Reader({page,focus,toggle,unit,row}:{page:Page;focus:boolean;toggle:()=>void}&Target){
  const t=useLabels(), {open,data,book,blocked}=page;
  const content=unit?lesson(t,unit):undefined;
  const reading=row?readingText(t,row):undefined;
  const subject=unit?subjectOf(unit):undefined;
  const index=unit?units.indexOf(unit):-1;
  const seen=unit?data.seen.includes(unit):row?.done;
  const related=unit??reading?.lesson;
  async function mark(){
    if(blocked)return;
    if(row)await book.write({action:"reading",revision:data.revision,id:row.id,note:row.note,done:!row.done});
    else if(unit)await book.write({action:"mark",revision:data.revision,lesson:unit});
  }
  return <div className="ln-split" data-focus={focus}>
    <article className="ln-reader">
      <div className="ln-actions">
        <Button size="compact" variant="ghost" onClick={()=>open(subject??"readings")}>
          <ArrowLeft/>{subject?subjectTitle(t,subject):t.lnReadings}</Button>
        <Button size="compact" variant="ghost" aria-pressed={focus} onClick={toggle}>
          {focus?<Minimize2/>:<Focus/>}{focus?t.lnExit:t.lnFocus}</Button>
      </div>
      <small>{row?"#"+row.id.slice(1):t.lnLesson+" "+(index+1)+" / "+units.length}</small>
      <h2 tabIndex={-1}>{content?.title??reading?.title}</h2>
      {content && unit?<><p>{content.intro}</p><pre dir="ltr"><code>{content.code}</code></pre><p>{content.text}</p>
        {unit==="lists" && <Positions/>}
        <Quiz page={page} unit={unit}/>
      </>:<p className="ln-prose" dir="auto">{reading?.text}</p>}
      <div className="ln-actions ln-stop">
        <Button size="sm" variant={seen?"outline":"default"} disabled={blocked || !!unit && seen} onClick={mark}>
          <Check/>{seen?row?t.lnLater:t.lnRead:t.lnMark}</Button>
        {unit && <Button size="sm" variant="outline" onClick={()=>open(units[index+1]??"practice")}>
          {units[index+1]?t.lnNext:t.lnPractice}<ArrowRight/></Button>}
      </div>
    </article>
    {!focus && <aside className="ln-side" {...workspaceAreaProps("lesson-tools",30,t.lnNotes)}>
      {subject && <Section headingId="ln-outline" title={t.lnOutline}>
        <div>{units.filter(key=>subjectOf(key)===subject).map(key=>
          <Control key={key} variant="ghost" aria-current={key===unit?"page":undefined} onClick={()=>open(key)}>
            {data.seen.includes(key)?<Check/>:<ChevronRight/>}{lesson(t,key).title}
          </Control>)}
          {subject==="python" && <Control variant="ghost" onClick={()=>open("practice")}><Braces/>{t.lnPractice}</Control>}
        </div>
      </Section>}
      {reading?.lesson && <Section headingId="ln-related" title={t.lnLesson}>
        <div><Control variant="ghost" onClick={()=>open(reading.lesson)}>{lesson(t,reading.lesson).title}<ChevronRight/></Control></div>
      </Section>}
      {related && <Tutor unit={related}/>}
      {row?<Notes row={row} page={page}/>:unit && <Notes unit={unit} page={page}/>}
    </aside>}
  </div>;
}
