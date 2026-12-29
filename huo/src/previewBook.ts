import {browserAddress,BrowserFailure,type BrowserRequest,type BrowserSnapshot,type BrowserWorkspace} from "./browserWorkspace.ts";

export const overview="http://localhost:4173/",reports="http://localhost:4173/reports";
type Url=BrowserRequest["url"];
type Size=Pick<BrowserRequest,"width"|"height"|"dark">;
type State={
  history:Url[]; index:number; snapshot?:BrowserSnapshot; busy:boolean;
  error?:"webBlocked"|"webDenied"|"webError"|"webMiss";
};
export const viewportSize=(value:number)=>Math.max(320,Math.min(1440,Math.round(value)));
export function previewPoint(box:{left:number;top:number;width:number;height:number},size:Size,x:number,y:number){
  const axis=(value:number,extent:number,total:number)=>Math.max(0,Math.min(total-1,Math.floor(value*total/extent)));
  return {x:axis(x-box.left,box.width,size.width),y:axis(y-box.top,box.height,size.height)};
}

// Only accepted renders enter the history. A late reply cannot mutate a new
// chat, resurrect a dismissed view or overwrite a more recent navigation.
export class PreviewBook {
  private view:State={history:[overview],index:0,busy:false};
  private size?:Size;
  private source:BrowserWorkspace;
  private thread:BrowserRequest["thread"];
  private job?:AbortController;
  private listeners=new Set<()=>void>();
  constructor(thread:BrowserRequest["thread"],source:BrowserWorkspace){
    this.source=source;
    this.thread=thread;
  }
  subscribe=(notify:()=>void)=>{
    this.listeners.add(notify);
    return ()=>{this.listeners.delete(notify);};
  };
  get=()=>this.view;
  private update(patch:Partial<State>){
    this.view={...this.view,...patch};
    this.listeners.forEach(fn=>fn());
  }
  private cancel(){
    this.job?.abort();
    this.job=undefined;
  }
  stop=()=>{
    this.cancel();
    this.update({busy:false});
  };
  detach=()=>{
    this.size=undefined;
    this.stop();
  };
  resize=(size:Size)=>{
    this.size=size;
    return this.refresh();
  };
  refresh=()=>this.load(this.view.history[this.view.index],this.view.index);
  move=(delta:1|-1)=>{
    const at=this.view.index+delta;
    if(this.view.history[at]) return this.load(this.view.history[at],at);
  };
  go=(address:string)=>{
    const url=browserAddress(address);
    if(url) return this.load(url);
    this.cancel();
    this.update({busy:false,error:"webBlocked"});
  };
  pick=(point:NonNullable<BrowserRequest["point"]>)=>{
    const current=this.view.snapshot;
    if(!current || this.view.busy) return;
    return this.load(current.url,this.view.index,point);
  };
  clear=()=>{
    const snapshot=this.view.snapshot;
    this.update({error:undefined,snapshot:snapshot?{...snapshot,selection:null}:undefined});
  };
  clearConsole=()=>{
    if(this.view.snapshot) this.update({snapshot:{...this.view.snapshot,lines:[]}});
  };
  private async load(url:Url,position?:number,point:BrowserRequest["point"]=null){
    const size=point?this.view.snapshot:this.size;
    if(!size || !this.size) return;
    const {width,height,dark}=size;
    this.cancel();
    const controller=this.job=new AbortController();
    const {signal}=controller;
    this.update({busy:true,error:undefined});
    try{
      const data=await this.source.render({thread:this.thread,url,width,height,dark,point},signal);
      if(signal.aborted) return;
      let {history,index}=this.view;
      if(position!==undefined) index=position;
      else if(url!==history[index]){
        history=[...history.slice(0,index+1),url].slice(-32);
        index=history.length-1;
      }
      const snapshot=point && this.view.snapshot ? {...this.view.snapshot,selection:data.selection} : data;
      this.update({busy:false,snapshot,history,index,error:point && !data.selection?"webMiss":undefined});
    }catch(error){
      if(signal.aborted) return;
      const denied=error instanceof BrowserFailure && [401,403,409].includes(error.status);
      this.update({busy:false,error:denied?"webDenied":"webError",snapshot:denied?undefined:this.view.snapshot});
    }finally{
      if(this.job===controller) this.job=undefined;
    }
  }
}
