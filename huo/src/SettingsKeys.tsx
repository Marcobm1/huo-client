import {useRef,useState} from "react";
import {Pencil,RotateCcw} from "lucide-react";
import {useLabels} from "./controlsContext";
import {Button} from "./source/button";
import {Kbd} from "./source/kbd";
import {SettingsSection} from "./source/settingsLayout";
import {useBindings} from "./workspacePreferences";
import {choices,chord,commands,shortcutDefaults,type Command} from "./shortcutMap";

export const commandNames={
  projects:"projects",chat:"chat",helpers:"helpers",inbox:"inbox",
  sidebar:"stSide",quick:"quick",settings:"settings",
} as const;

export function SettingsKeys({inbox,helpers}:{inbox:boolean;helpers:boolean}){
  const t=useLabels();
  const {value:keys,failed,write}=useBindings();
  const [editing,setEditing]=useState<Command>();
  const [choice,choose]=useState("");
  const [invalid,warn]=useState(false);
  const trigger=useRef<HTMLButtonElement>(null);
  const conflict=commands.find(key=>key!==editing && keys[key]===choice);
  function close(){
    setEditing(undefined);
    trigger.current?.focus();
  }
  function save(){
    if(!editing || invalid || conflict)return;
    write({...keys,[editing]:choice});
    close();
  }
  const visible=commands.filter(key=>key==="inbox"?inbox:key!=="helpers" || helpers);
  return <div className="keys">
    <SettingsSection title={t.stNav} headerAction={
      <Button size="compact" variant="ghost" onClick={()=>{write(shortcutDefaults);setEditing(undefined);}}>
        <RotateCcw/>{t.stRevert}</Button>}>
      {visible.map(key=>{
        const title=t[commandNames[key]];
        return <div data-slot="settings-row" className="st-key" key={key} data-pref={"key-"+key}>
          <div className="st-line"><span>{title}</span>
            <Button size="sm" variant="ghost" aria-expanded={editing===key} aria-label={t.stPickKey+" · "+title}
              onClick={e=>{
                if(editing===key){close();return;}
                trigger.current=e.currentTarget;
                choose(keys[key]);warn(false);setEditing(key);
              }}><Kbd>{keys[key]}</Kbd><Pencil/></Button>
          </div>
          {editing===key && <div className="st-edit" data-keybinding-capture=""
            onKeyDown={e=>{
              if(e.nativeEvent.isComposing || e.repeat)return;
              if(e.key==="Escape"){e.preventDefault();close();return;}
              if(!e.altKey && !e.ctrlKey && !e.metaKey || ["Alt","Control","Meta","Shift"].includes(e.key))return;
              e.preventDefault();
              e.stopPropagation();
              const value=chord(e.nativeEvent);
              warn(!value);
              if(value)choose(value);
            }}>
            <p>{t.stRecord}</p>
            <div className="st-actions">
              <select aria-label={t.stKeyName} value={choice} autoFocus onChange={e=>{choose(e.target.value);warn(false);}}>
                {choices.map(label=><option key={label} value={label}>{label}</option>)}
              </select>
              <Button size="sm" disabled={invalid || !!conflict || choice===keys[key]} onClick={save}>{t.stSave}</Button>
              <Button size="sm" variant="ghost" onClick={close}>{t.stCancelEdit}</Button>
            </div>
            {invalid?<p role="alert">{t.stUnsupported}</p>:conflict &&
              <p role="alert">{t.stConflict+" · "+t[commandNames[conflict]]}</p>}
          </div>}
        </div>;
      })}
    </SettingsSection>
    {failed && <p role="status">{t.stNoSave}</p>}
    <SettingsSection title={t.stFixed} data-pref="fixed">
      {[[t.commands,">"],[t.focusNext,"F6"],[t.focusPrev,"Shift+F6"]].map(([label,key])=>
        <div className="st-key st-line" data-slot="settings-row" key={key}><span>{label}</span><Kbd>{key}</Kbd></div>)}
    </SettingsSection>
  </div>;
}
