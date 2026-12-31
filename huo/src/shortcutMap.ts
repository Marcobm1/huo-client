// Bind navigation only. Focus cycling, browser keys, editing and model digits
// stay with their existing owners. AltGr and input-method events are ignored.
export const shortcutDefaults={
  quick:"Ctrl+K",sidebar:"Ctrl+B",projects:"Alt+P",chat:"Alt+C",inbox:"Alt+I",helpers:"Alt+H",
  settings:"Alt+S",
} as const;
export type Command=keyof typeof shortcutDefaults;
export type Bindings=Record<Command,string>;
export const commands=Object.keys(shortcutDefaults) as Command[];
export const choices=["Ctrl+K","Ctrl+B",...Array.from("ABCGHIJKLMNOPQRSTUVWXY",letter=>"Alt+"+letter)];

export function bindingMap(input:unknown):Bindings {
  if(!input || typeof input!=="object" || Object.keys(input).length!==commands.length)throw Error("Invalid shortcuts");
  const result={...shortcutDefaults} as Bindings;
  const seen=new Set<string>();
  for(const key of commands){
    const value=(input as Record<string,unknown>)[key];
    if(typeof value!=="string" || !choices.includes(value) || seen.has(value))throw Error("Invalid shortcut");
    result[key]=value;
    seen.add(value);
  }
  return result;
}

export function chord(event:Pick<KeyboardEvent,"key"|"code"|"altKey"|"ctrlKey"|"metaKey"|"shiftKey"|"isComposing"|"repeat">) {
  if(event.shiftKey || event.isComposing || event.repeat || (event.ctrlKey && event.metaKey))return;
  const control=event.ctrlKey || event.metaKey;
  if(event.altKey===control)return;
  const letter=event.altKey && /^Key[A-Z]$/.test(event.code)?event.code.slice(3):event.key.toUpperCase();
  const value=(control?"Ctrl+":"Alt+")+letter;
  return choices.includes(value)?value:undefined;
}

export function ariaShortcut(value:string) {
  return value.startsWith("Ctrl+")?"Control+"+value.slice(-1)+" Meta+"+value.slice(-1):value;
}
