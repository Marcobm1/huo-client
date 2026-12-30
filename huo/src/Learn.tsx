import {useEffect,useLayoutEffect,useRef,useState,useSyncExternalStore} from "react";
import {ArrowRight,BookMarked,Braces,ChartColumn,Check,ChevronRight,GraduationCap,
  House,LibraryBig,ListChecks,Plus,RotateCcw,Search,X} from "lucide-react";
import {useLabels} from "./controlsContext";
import type {Place} from "./routes";
import {workspaceAreaProps} from "./source/workspaceFocus";
import {Button} from "./source/button";
import {Input} from "./source/input";
import {Textarea} from "./source/textarea";
import {StepMark} from "./source/StepMark";
import {ThreadDetailsSection as Section} from "./source/ThreadDetailsSection";
import {validText,type Lesson,type Reading} from "./learningWorkspace";
import {LearningBook,lesson,readingText,subjects,subjectOf,subjectTitle,units,type Page,type Subject} from "./learningBook";
import {Practice,Reader,ReviewQueue} from "./LearnReader";

export {LearningBook};

function Progress({page,subject}:{page:Page;subject?:Subject}){
  const t=useLabels(), {data}=page;
  const ids=units.filter(id=>!subject || subjectOf(id)===subject);
  const read=ids.filter(id=>data.seen.includes(id)).length;
  const passed=ids.filter(id=>data.passed.includes(id)).length;
  return <div className="ln-progress">
    {([[t.lnSeen,read],[t.lnProved,passed]] as const).map(([label,count])=>
      <div key={label}><span>{label}</span><b>{count} / {ids.length}</b>
        <progress value={count} max={ids.length} aria-label={label}/></div>)}
  </div>;
}

function LessonLink({page,id}:{page:Page;id:Lesson}){
  const t=useLabels(), {data,open}=page;
  const passed=data.passed.includes(id),read=data.seen.includes(id);
  return <Button className="ln-row" variant="ghost" data-lesson={id} onClick={()=>open(id)}>
    <StepMark tone={passed?"done":read?"quiet":"ended"} pulse={false} draw={false}/>
    <span>{lesson(t,id).title}</span>
    {read && <small>{t.lnRead}</small>}{passed && <small className="ln-ok">{t.lnSolved}</small>}
    <ChevronRight/>
  </Button>;
}

function Subjects({page,subject}:{page:Page;subject?:Subject}){
  const t=useLabels();
  return <div className="ln-subjects">{subjects.filter(key=>!subject || key===subject).map(key=>{
    const Icon=key==="python"?Braces:ChartColumn;
    return <section key={key} className="ln-group">
      <Button variant="ghost" className="ln-row ln-name" onClick={()=>page.open(subject?"subjects":key)}>
        <Icon/><span>{subjectTitle(t,key)}</span><ChevronRight/></Button>
      <p>{key==="python"?t.lnPythonDesc:t.lnStatisticsDesc}</p>
      <Progress page={page} subject={key}/>
      {units.filter(id=>subjectOf(id)===key).map(id=><LessonLink key={id} page={page} id={id}/>)}
      {key==="python" && <Button variant="ghost" className="ln-row" onClick={()=>page.open("practice")}>
        <Braces/><span>{t.lnPractice}</span>{page.data.python==="passed" && <small className="ln-ok">{t.lnSolved}</small>}<ChevronRight/>
      </Button>}
    </section>;
  })}</div>;
}

function ReadingRow({page,row}:{page:Page;row:Reading}){
  const t=useLabels();
  return <Button className="ln-row" variant="ghost" data-reading={row.id} onClick={()=>page.open(row.id)}>
    <small>#{row.id.slice(1)}</small><span dir="auto">{readingText(t,row).title}</span>
    {row.done?<Check/>:<ChevronRight/>}
  </Button>;
}

function Home({page}:{page:Page}){
  const t=useLabels(), {open,data}=page;
  const index=units.indexOf(data.current);
  const current=[...units.slice(index),...units.slice(0,index)].find(id=>!data.seen.includes(id))??data.current;
  const resource=lesson(t,current);
  const next=data.review[0];
  return <div className="ln-home ln-split">
    <article>
      <div className="ln-lead">
        <small><GraduationCap size={16}/>{t.lnContinue} · {subjectTitle(t,subjectOf(current))}</small>
        <h2 tabIndex={-1}>{resource.title}</h2><p>{resource.intro}</p>
        <Button size="sm" onClick={()=>open(current)}>{data.seen.length?t.lnResume:t.lnStart}<ArrowRight/></Button>
      </div>
      <h3>{t.lnSubjects}</h3>
      <Subjects page={page}/>
    </article>
    <aside className="ln-side">
      <Section headingId="ln-total" title={t.lnProgress}>
        <div><Progress page={page}/></div>
      </Section>
      <Section headingId="ln-today" title={t.lnDue} actions={<small>{data.review.length}</small>}>
        <div className="ln-today">{next?<><p>{lesson(t,next).title}</p>
          <Button size="compact" variant="outline" onClick={()=>open("review")}><RotateCcw/>{t.lnNow}</Button></>:t.lnNoReview}</div>
      </Section>
      <Section headingId="ln-log" title={t.lnReadings} actions={<Button variant="ghost" size="compact" aria-label={t.lnLog} onClick={()=>open("readings")}><ChevronRight/></Button>}>
        <div>{data.readings.slice(-3).reverse().map(row=><ReadingRow page={page} row={row} key={row.id}/>)}</div>
      </Section>
    </aside>
  </div>;
}

function Library({page}:{page:Page}){
  const t=useLabels(),{data,book}=page;
  const [query,update]=useState(book.search);
  const normalize=(text:string)=>text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase();
  const matches=(value:string)=>normalize(value).includes(normalize(query.trim()));
  const lessons=units.filter(unit=>{
    const content=lesson(t,unit);
    return matches([subjectTitle(t,subjectOf(unit)),content.title,content.intro,content.text,data.notes[unit]].join(" "));
  });
  const readings=data.readings.filter(row=>{
    const item=readingText(t,row);
    return matches([item.title,item.text,row.note].join(" "));
  });
  const practice=matches([t.lnPractice,t.lnPracticeName,t.lnPracticeDesc].join(" "));
  return <article className="ln-library">
    <h2 tabIndex={-1}>{t.lnLibrary}</h2>
    <label className="ln-search"><Search size={16}/><Input type="search" value={query} aria-label={t.lnFind}
      placeholder={t.lnFind} onChange={event=>{book.search=event.target.value;update(book.search);}}/></label>
    {lessons.length>0 && <><h3>{t.lnPath}</h3>
      {lessons.map(id=><LessonLink key={id} page={page} id={id}/>)}</>}
    {practice && <><h3>{t.lnPractice}</h3>
      <Button variant="ghost" className="ln-row" onClick={()=>page.open("practice")}><Braces/><span>{t.lnPracticeName}</span><ChevronRight/></Button></>}
    {readings.length>0 && <><h3>{t.lnReadings}</h3>
      {readings.map(row=><ReadingRow page={page} row={row} key={row.id}/>)}</>}
    {!lessons.length && !practice && !readings.length && <p role="status">{t.lnNone}</p>}
  </article>;
}

function AddReading({page,close}:{page:Page;close:()=>void}){
  const t=useLabels(),{book,data,blocked,open}=page;
  const [draft,setDraft]=useState(book.draft);
  const field=useRef<HTMLInputElement>(null);
  useEffect(()=>field.current?.focus(),[]);
  const title=draft.title.trim(),text=draft.text.trim();
  const valid=validText(title,"title") && validText(text,"text");
  function edit(value:typeof draft){book.draft=value;setDraft(value);}
  async function add(){
    if(!valid || blocked)return;
    const saved=await book.write({action:"add",revision:data.revision,title,text});
    if(saved){
      book.draft={title:"",text:""};
      if(field.current?.isConnected)open(saved.readings.at(-1)?.id);
    }
  }
  return <form className="ln-add" onSubmit={event=>{event.preventDefault();void add();}}>
    <small>{t.lnAddSample}</small>
    <label>{t.lnTitle}<Input ref={field} required value={draft.title} readOnly={blocked}
      onChange={e=>edit({...draft,title:e.target.value})}/></label>
    <label>{t.lnText}<Textarea required value={draft.text} readOnly={blocked}
      onChange={e=>edit({...draft,text:e.target.value})}/></label>
    {title && text && !valid && <p role="alert">{t.lnAddLimits}</p>}
    <div className="ln-actions">
      <Button type="submit" size="sm" disabled={!valid || blocked}>{t.lnNew}</Button>
      <Button variant="ghost" size="sm" onClick={close}><X/>{t.close}</Button>
    </div>
  </form>;
}

function Log({page}:{page:Page}){
  const t=useLabels(),[adding,setAdding]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  function close(){setAdding(false);trigger.current?.focus();}
  const rows=page.data.readings.slice().reverse();
  return <article className="ln-log" onKeyDown={e=>{if(adding && e.key==="Escape"){e.preventDefault();close();}}}>
    <div className="ln-actions"><h2 tabIndex={-1}>{t.lnLog}</h2>
      <Button ref={trigger} size="sm" variant="outline" aria-expanded={adding}
        onClick={()=>setAdding(!adding)}><Plus/>{t.lnNew}</Button>
    </div>
    {adding && <AddReading page={page} close={close}/>}
    <div className="ln-subjects">
      {[false,true].map(done=>{
        const list=rows.filter(row=>row.done===done);
        return <section key={String(done)}>
          <h3>{done?t.lnFinished:t.lnPending}<small>{list.length}</small></h3>
          {list.map(row=><ReadingRow row={row} key={row.id} page={page}/>)}
          {!list.length && <small>{t.lnEmpty}</small>}
        </section>;
      })}
    </div>
  </article>;
}

type Props={book:LearningBook;id?:string;go:(place:Place)=>void};
export function Learn({book,id,go}:Props){
  const t=useLabels();
  const state=useSyncExternalStore(book.subscribe,book.get);
  const {data,error}=state;
  const area=useRef<HTMLDivElement>(null);
  const [focus,setFocus]=useState(false);
  const tabs=[["home",House,t.lnHome],["subjects",GraduationCap,t.lnSubjects],["review",ListChecks,t.lnReview],
    ["library",LibraryBig,t.lnLibrary],["readings",BookMarked,t.lnReadings]] as const;
  const unit=units.find(key=>key===id),subject=subjects.find(key=>key===id);
  const row=data?.readings.find(item=>item.id===id);
  const current=unit || subject || id==="practice"?"subjects":row?"readings":id??"home";
  function open(next?:string){go({view:"learn",id:next==="home"?undefined:next});}
  useEffect(()=>book.refresh(),[book]);
  useLayoutEffect(()=>{
    setFocus(false);
    const heading=area.current?.querySelector<HTMLElement>("h2[tabindex]");
    (heading??area.current)?.focus({preventScroll:true});
  },[id,!!data]);
  useEffect(()=>{if(error && !state.busy)area.current?.querySelector<HTMLButtonElement>("[role=alert] button")?.focus();},[error,state.busy]);
  const page=data && {book,data,blocked:!!state.busy || !!error,open};
  const reader={focus,toggle:()=>setFocus(!focus)};
  return <div className="ln-root" data-learning={id??"home"} onKeyDown={event=>{
    if(event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey ||
      event.shiftKey || (event.target as HTMLElement).closest("input,textarea,select,[role=radiogroup],[contenteditable=true]"))return;
    if(event.key==="Escape" && focus){event.preventDefault();setFocus(false);return;}
    if(!unit || !["ArrowLeft","ArrowRight"].includes(event.key))return;
    const next=units[units.indexOf(unit)+(event.key==="ArrowLeft"?-1:1)];
    if(next){event.preventDefault();open(next);}
  }}>
    {!focus && <nav {...workspaceAreaProps("learn",10)} aria-label={t.learn}>
      {tabs.map(([key,Icon,label])=><Button variant="ghost" size="sm" key={key} aria-label={label} title={label}
        aria-current={current===key?"page":undefined} data-learn-tab={key} onClick={()=>open(key)}>
        <Icon/><span>{label}</span>{key==="review" && !!data?.review.length && <small>{data.review.length}</small>}
      </Button>)}
    </nav>}
    <div ref={area} key={id??"home"} className="ln-scroll" {...workspaceAreaProps("learning",20,t.learn)}>
      {error && <div role="alert" className="ln-alert">{t[error]}
        <Button size="compact" variant="outline" disabled={state.busy} onClick={book.refresh}>{t.retry}</Button></div>}
      {!page?<p role="status" className="notice">{!error && t.loading}</p>:
        !id?<Home page={page}/>:
        unit?<Reader {...reader} unit={unit} page={page}/>:
        row?<Reader {...reader} row={row} page={page}/>:
        id==="subjects" || subject?<div className="ln-subpage"><h2 tabIndex={-1}>{t.lnSubjects}</h2><Subjects page={page} subject={subject}/></div>:
        id==="library"?<Library page={page}/>:
        id==="review"?<ReviewQueue page={page}/>:
        id==="readings"?<Log page={page}/>:
        id==="practice"?<Practice page={page}/>:<p role="status">{t.notFound}</p>}
    </div>
  </div>;
}
