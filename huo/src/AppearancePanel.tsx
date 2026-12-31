import {useSyncExternalStore} from "react";
import {Check, Monitor, Moon, Settings2, Sun} from "lucide-react";
import {Hint} from "./Controls";
import {Dialog, DialogPopup, DialogTitle, DialogTrigger} from "./source/dialog";
import {Button} from "./source/button";
import {Switch} from "./source/switch";
import {palettes, sizes, type Preferences} from "./preferences";
import type catalogue from "./catalogue.json";

const store = window.huoAppearance;
export function AppearancePanel({t}: {t:typeof catalogue.en}) {
  return <Dialog>
    <Hint label={t.appearance}>
      <DialogTrigger aria-label={t.appearance} render={<Button size="icon" variant="ghost"/>}>
        <Settings2/>
      </DialogTrigger>
    </Hint>
    <DialogPopup className="appearance" aria-label={t.appearance}>
      <div className="settings-title"><DialogTitle>{t.appearance}</DialogTitle></div>
      <AppearanceOptions t={t}/>
    </DialogPopup>
  </Dialog>;
}

export function AppearanceOptions({t,page=false}: {t:typeof catalogue.en;page?:boolean}) {
  const {prefs, failed} = useSyncExternalStore(store.subscribe, store.value);
  const labels = {s:t.small, "":t.regular, l:t.large, xl:t.xl};
  const modes = [["auto", t.system, Monitor], ["light", t.day, Sun], ["dark", t.night, Moon]] as const;
  const switches = [["font","own",t.systemFont], ["contrast","more",t.contrast],
    ["solid","yes",t.solid]] as const;

  function select(key: keyof Preferences, name:string, options: readonly string[], label:(value:string)=>string) {
    return <label className="setting" data-pref={key}><span>{name}</span>
      <select value={prefs[key]} onChange={e => store.change({[key]:e.currentTarget.value})}>
        {options.map(value => <option value={value} key={value}>{label(value)}</option>)}
      </select>
    </label>;
  }
  return <form className="options" onSubmit={e=>e.preventDefault()}>
    <fieldset data-pref="mode"><legend>{t.theme}</legend>
      <div className="modes">
        {modes.map(([mode,name,Icon]) => <label key={mode}>
          <input type="radio" name="mode" checked={mode===prefs.mode} onChange={()=>store.change({mode})}/>
          <Icon size={15}/>{name}
        </label>)}
      </div>
    </fieldset>
    <fieldset data-pref="palette"><legend>{t.palette}</legend>
      <div className="swatches">
        {palettes.map(palette => <label key={palette}>
          <input type="radio" name="palette" checked={palette===prefs.palette}
            onChange={() => store.change({palette})}/>
          <span data-swatch={palette}>{palette===prefs.palette && <Check size={14}/>}</span>{t[palette]}
        </label>)}
      </div>
    </fieldset>
    {select("night", t.nightPalette, ["",...palettes], key => key ? t[key as typeof palettes[number]] : t.same)}
    <hr/>
    {select("ui", t.scale, sizes, key => labels[key as keyof typeof labels])}
    {select("chat", t.chatSize, sizes, key => labels[key as keyof typeof labels])}
    {select("wide", t.width, ["","l","xl"], key => key==="l" ? t.wide : key==="xl" ? t.full : t.regular)}
    <hr/>
    {switches.map(([key,value,label]) => <label key={key} data-pref={key} className="setting">
      <span>{label}</span>
      {page?<Switch checked={prefs[key]===value} aria-label={label}
        onCheckedChange={on=>store.change({[key]:on?value:""})}/>:
        <input type="checkbox" checked={prefs[key]===value}
          onChange={e => store.change({[key]:e.currentTarget.checked ? value : ""})}/>}
    </label>)}
    {failed && <p role="status">{t.unsaved}</p>}
    <Button className="reset" variant="ghost" onClick={store.reset}>{t.reset}</Button>
  </form>;
}
