import {useSyncExternalStore} from "react";
import {bindingMap,shortcutDefaults,type Bindings} from "./shortcutMap";

// Load on first use. Never write back a default just because the view mounted.
function preference<T>(key:string,initial:T,parse:(value:unknown)=>T){
  let current:{value:T;failed:boolean}|undefined;
  const listeners=new Set<()=>void>();
  function load(){
    try{
      const text=localStorage.getItem(key);
      return {value:text===null?initial:parse(JSON.parse(text)),failed:false};
    }catch{
      return {value:initial,failed:true};
    }
  }
  function notify(){listeners.forEach(listener=>listener());}
  function update(event:StorageEvent){
    if(event.key!==null && event.key!==key)return;
    current=load();
    notify();
  }
  function subscribe(listener:()=>void){
    if(!listeners.size)window.addEventListener("storage",update);
    listeners.add(listener);
    return ()=>{
      listeners.delete(listener);
      if(!listeners.size)window.removeEventListener("storage",update);
    };
  }
  function write(value:T){
    try{
      localStorage.setItem(key,JSON.stringify(value));
      current={value,failed:false};
    }catch{
      current={value,failed:true};
    }
    notify();
  }
  const get=()=>current??=load();
  return function usePreference(){
    return {...useSyncExternalStore(subscribe,get),write};
  };
}

function flag(value:unknown){
  if(typeof value!=="boolean")throw Error("Invalid preference");
  return value;
}
export const useCompactRows=preference("huo-client:compact-rows:v1",false,flag);
export const usePreviews=preference("huo-client:previews:v1",true,flag);
export const useBindings=preference<Bindings>("huo-client:shortcuts:v1",shortcutDefaults,bindingMap);
