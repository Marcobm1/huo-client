import {useEffect,useRef,useState} from "react";
import {Check,KeyRound,Plus,RefreshCw,RotateCcw,Settings2,Trash2} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {SettingsSection} from "./source/settingsLayout";
import {ProjectFailure,type ProjectDefaults,type ProjectRepo,type ProjectRequest,type ProjectWorkspace,
  type ProjectKeyName,type ProjectSnapshot} from "./projectWorkspace";

const models={codex:"Astra","claude-code":"Opus",gemini:"Neon","":""} as const;
const names:ProjectKeyName[]=["DEMO_MAP","DEMO_BUILD","DEMO_REPORTS"];
type Prompt={name:ProjectKeyName;action:"remove"|"rotate"};
type Props={repo:ProjectRepo;source:ProjectWorkspace;remember:(repo:ProjectRepo,defaults:ProjectDefaults)=>void};

export function ProjectSettings({repo,source,remember}:Props) {
  const t=useLabels();
  const [snapshot,publish]=useState<ProjectSnapshot>();
  const [form,setForm]=useState<ProjectDefaults>();
  const [busy,working]=useState(true);
  const [notice,report]=useState<"pjStale"|"pjError"|"pjUpdated">();
  const [prompt,ask]=useState<Prompt>();
  const [choice,choose]=useState<ProjectKeyName>();
  const request=useRef<AbortController|null>(null);
  const pending=notice==="pjStale" || notice==="pjError";
  const changed=form && snapshot && (Object.keys(form) as (keyof ProjectDefaults)[])
    .some(field=>form[field]!==snapshot.defaults[field]);
  async function send(input:ProjectRequest) {
    request.current?.abort();
    const controller=new AbortController();
    request.current=controller;
    working(true);report(undefined);ask(undefined);
    try {
      const result=await source.request(input,controller.signal);
      if(controller.signal.aborted) return;
      publish(result);
      if(input.action==="read" || input.action==="defaults") setForm(result.defaults);
      remember(repo,result.defaults);
      if(input.action!=="read") report("pjUpdated");
    } catch(error) {
      if(!controller.signal.aborted) report(error instanceof ProjectFailure && error.status===409?"pjStale":"pjError");
    } finally {
      if(!controller.signal.aborted) working(false);
    }
  }
  useEffect(()=>{
    void send({repo,action:"read"});
    return ()=>request.current?.abort();
  },[repo,source]);
  const free=names.filter(name=>!snapshot?.keys.some(key=>key.name===name));
  const name=choice && free.includes(choice)?choice:free[0];
  const empty:ProjectDefaults={agent:"",model:"",effort:"",place:""};
  return <div className="pj-settings" data-repository={repo} aria-busy={busy}>
    {pending ? <div role="alert">{t[notice]}
      <Button variant="secondary" size="sm" onClick={()=>send({repo,action:"read"})}><RefreshCw/>{t.pjReload}</Button>
    </div> : busy ? <span role="status">{t.loading}</span> : null}
    {snapshot && form && !pending && <fieldset disabled={busy}>
      <SettingsSection title={t.pjDefaults} icon={<Settings2 size={16}/>} description={t.pjDefaultsHint}>
        <label>{t.model}
          <select value={form.agent} onChange={event=>{
            const agent=event.target.value as ProjectDefaults["agent"];
            setForm({...form,agent,model:models[agent],effort:""});report(undefined);
          }}>
            <option value="">{t.pjGlobal}</option>
            <option value="codex">Codex · Astra</option>
            <option value="claude-code">Claude Code · Opus</option>
            <option value="gemini">Gemini · Neon</option>
          </select>
        </label>
        <label>{t.pjEffort}
          <select disabled={!form.agent} value={form.effort} onChange={event=>{
            setForm({...form,effort:event.target.value as ProjectDefaults["effort"]});report(undefined);
          }}>
            <option value="">{t.pjGlobal}</option><option value="low">{t.pjLow}</option>
            <option value="medium">{t.pjMedium}</option><option value="high">{t.pjHigh}</option>
          </select>
        </label>
        <label>{t.pjLocation}
          <select value={form.place} onChange={event=>{
            setForm({...form,place:event.target.value as ProjectDefaults["place"]});report(undefined);
          }}>
            <option value="">{t.pjGlobal}</option><option value="folder">{t.pjFolder}</option>
            <option value="copy">{t.pjCheckout}</option>
          </select>
        </label>
        <div className="pj-actions">
          <Button size="sm" variant="ghost" onClick={()=>{setForm(empty);report(undefined);}}><RotateCcw/>{t.pjReset}</Button>
          <Button size="sm" disabled={!changed} onClick={()=>send({repo,revision:snapshot.revision,action:"defaults",defaults:form})}>
            <Check/>{t.pjSave}</Button>
        </div>
      </SettingsSection>
      <SettingsSection title={t.pjKeys} icon={<KeyRound size={16}/>} description={t.pjKeysHint}>
        {!snapshot.keys.length && <div className="pj-key muted">{t.pjNone}</div>}
        {snapshot.keys.map(key=><div key={key.name} className="pj-key" data-key-name={key.name}>
          <code>{key.name} <span>v{key.version}</span></code>
          {prompt?.name===key.name ? <div className="pj-actions">
            <span>{prompt.action==="remove"?t.pjRemove:t.pjRotate}</span>
            <Button size="sm" variant="ghost" onClick={()=>ask(undefined)}>{t.pjCancel}</Button>
            <Button size="sm" onClick={()=>send({repo,revision:snapshot.revision,...prompt})}>{t.pjConfirm}</Button>
          </div> : <div className="pj-actions">
            {(["rotate","remove"] as const).map(action=>{
              const label=action==="remove"?t.pjRemove:t.pjRotate;
              return <Button key={action} size="icon-sm" variant="ghost" title={label} aria-label={label+" "+key.name}
                onClick={()=>{ask({name:key.name,action});report(undefined);}}>
                {action==="remove"?<Trash2/>:<RefreshCw/>}</Button>;
            })}
          </div>}
        </div>)}
        {name && <div className="pj-key">
          <select aria-label={t.pjKeyName} value={name} onChange={e=>choose(e.target.value as ProjectKeyName)}>
            {free.map(item=><option key={item}>{item}</option>)}
          </select>
          <Button size="sm" variant="secondary" onClick={()=>send({repo,action:"create",revision:snapshot.revision,name})}>
            <Plus/>{t.pjGenerate}</Button>
        </div>}
      </SettingsSection>
      {notice==="pjUpdated" && <div role="status"><Check size={14}/>{t.pjUpdated}</div>}
    </fieldset>}
  </div>;
}
