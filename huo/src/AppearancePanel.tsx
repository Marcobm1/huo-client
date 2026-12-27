import {useRef, useSyncExternalStore} from "react";
import {Check, Monitor, Moon, Settings2, Sun, X} from "lucide-react";
import {Button} from "./source/button";
import {palettes, sizes, type Preferences} from "./preferences";
import type catalogue from "./catalogue.json";

const store = window.huoAppearance;
export function AppearancePanel({t}: {t:typeof catalogue.en}) {
  const panel = useRef<HTMLDialogElement>(null);
  const {prefs, failed} = useSyncExternalStore(store.subscribe, store.value);
  const labels = {s:t.small, "":t.regular, l:t.large, xl:t.xl};
  const modes = [["auto", t.system, Monitor], ["light", t.day, Sun], ["dark", t.night, Moon]] as const;
  const switches = [["font","own",t.systemFont], ["contrast","more",t.contrast],
    ["solid","yes",t.solid]] as const;

  function select(key: keyof Preferences, name:string, options: readonly string[], label:(value:string)=>string) {
    return <label className="setting"><span>{name}</span>
      <select value={prefs[key]} onChange={e => store.change({[key]:e.currentTarget.value})}>
        {options.map(value => <option value={value} key={value}>{label(value)}</option>)}
      </select>
    </label>;
  }
  return <>
    <Button title={t.appearance} aria-label={t.appearance} aria-haspopup="dialog" size="icon" variant="ghost"
      onClick={() => panel.current?.showModal()}><Settings2/></Button>
    {/* React propagates the native cancel event to the mobile drawer. Only close this dialog. */}
    <dialog className="appearance" ref={panel} aria-label={t.appearance} onCancel={e => e.stopPropagation()}>
      <div className="settings-title">
        <h2>{t.appearance}</h2>
        <Button size="icon" variant="ghost" aria-label={t.close} onClick={() => panel.current?.close()}><X/></Button>
      </div>
      <div className="options">
        <fieldset><legend>{t.theme}</legend>
          <div className="modes">
            {modes.map(([mode,name,Icon]) => <label key={mode}>
              <input type="radio" name="mode" checked={mode===prefs.mode} onChange={()=>store.change({mode})}/>
              <Icon size={15}/>{name}
            </label>)}
          </div>
        </fieldset>
        <fieldset><legend>{t.palette}</legend>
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
        {switches.map(([key,value,label]) => <label key={key} className="setting">
          <span>{label}</span>
          <input type="checkbox" checked={prefs[key]===value}
            onChange={e => store.change({[key]:e.currentTarget.checked ? value : ""})}/>
        </label>)}
        {failed && <p role="status">{t.unsaved}</p>}
        <Button className="reset" variant="ghost" onClick={store.reset}>{t.reset}</Button>
      </div>
    </dialog>
  </>;
}
