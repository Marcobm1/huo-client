import {createContext,use,useCallback,useEffect,useRef,useState,type ReactNode} from "react";
import type {ModelSource,Model,Provider} from "./models";
import {defaultChoice,type Choice} from "./modelSelection";

type Results=Partial<Record<Provider,Model[]|"loading"|"error">>;
export type Purpose="newChat"|"tasks"|"recurring"|"first"|"second"|"moderator";
type Defaults=Record<Purpose,Choice>;
const initial:Defaults={
  newChat:{provider:"gemini",id:"Neon",label:"Neon",effort:"",fast:false},
  tasks:defaultChoice,recurring:defaultChoice,first:defaultChoice,
  second:{provider:"claude-code",id:"Opus",label:"Opus",effort:"",fast:false},
  moderator:defaultChoice,
};

function useWorkspace(source:ModelSource) {
  const [results,setResults]=useState<Results>({});
  const [defaults,setDefaults]=useState(initial);
  const [favorites,setFavorites]=useState(new Map<string,boolean>());
  // Each response can fill only its own provider slot. Navigating away does
  // not throw away reads that an adjacent picker can reuse.
  const reads=useRef(new Map<Provider,AbortController>());
  const load=useCallback((provider:Provider,retry=false)=>{
    if (!retry && reads.current.has(provider)) return;
    reads.current.get(provider)?.abort();
    const controller=new AbortController();
    reads.current.set(provider,controller);
    setResults(old=>({...old,[provider]:"loading"}));
    function publish(value:Model[]|"error") {
      if (!controller.signal.aborted && reads.current.get(provider)===controller) {
        setResults(old=>({...old,[provider]:value}));
      }
    }
    source.list(provider,controller.signal).then(publish,()=>publish("error"));
  },[source]);
  useEffect(()=>()=>{
    for (const controller of reads.current.values()) controller.abort();
    reads.current.clear();
  },[source]);
  function star(key:string,value:boolean) {
    setFavorites(old=>new Map(old).set(key,value));
  }
  function choose(purpose:Purpose,choice:Choice) {
    setDefaults(old=>({...old,[purpose]:choice}));
  }
  return {results,load,favorites,star,defaults,choose};
}

const Context=createContext<ReturnType<typeof useWorkspace>|null>(null);
export function useModels() {
  const workspace=use(Context);
  if (!workspace) throw new Error("Missing model workspace");
  return workspace;
}

export function ModelWorkspace({source,children}:{source:ModelSource;children:ReactNode}) {
  const workspace=useWorkspace(source);
  return <Context value={workspace}>{children}</Context>;
}
