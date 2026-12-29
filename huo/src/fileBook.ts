import {FileFailure,type FileBody,type FileWorkspace} from "./fileWorkspace.ts";

export type Entry = {
  id:string; path:string; body?:FileBody; text:string;
  saving?:boolean; loading?:boolean; saved?:boolean; failure?:"changed"|"long"|"save"|"read";
  selection:[number,number]; top:number; left:number; previewTop:number; line?:number;
  mode:"source"|"preview";
};
export const dirty=(entry:Entry)=>!!entry.body && entry.text!==entry.body.text;

// A tab lives across navigation, including an outstanding save. Only its
// opaque handle goes into browser history. No paths or file bodies in storage.
export class FileBook {
  readonly source:FileWorkspace;
  readonly tabs:Entry[]=[];
  readonly expanded=new Set<string>();
  readonly folders=new Map<string,Awaited<ReturnType<FileWorkspace["tree"]>>>();
  // The only stable IDs are the two existing command-palette bookmarks.
  readonly handles=new Map([["pilot-guide","docs/navigation.md"],["pilot-keys","src/shortcuts.ts"]]);
  private listeners=new Set<()=>void>();
  private version=0;
  private requests=new Map<Entry,AbortController>();
  contentVersion=0;
  query="";
  treeTop=0;
  active?:string;
  constructor(source:FileWorkspace) {this.source=source;}
  subscribe=(notify:()=>void)=>{this.listeners.add(notify);return ()=>{this.listeners.delete(notify);};};
  snapshot=()=>this.version;
  update=()=>{this.version++;for(const notify of this.listeners) notify();};
  pending=()=>this.tabs.some(tab=>dirty(tab)||tab.saving);
  handle(path:string) {
    for(const [id,value] of this.handles) if(value===path) return id;
    const id=crypto.randomUUID();
    this.handles.set(id,path);
    return id;
  }
  open(id:string,line?:number) {
    const path=this.handles.get(id);
    if(!path) return;
    this.active=id;
    let entry=this.tabs.find(tab=>tab.path===path);
    if(!entry) {
      entry={id,path,text:"",mode:"source",selection:[0,0],top:0,left:0,previewTop:0};
      this.tabs.push(entry);
      void this.read(entry);
    }
    if(line) {entry.line=line; entry.mode="source";}
    this.update();
    return entry;
  }
  close(entry:Entry) {
    const index=this.tabs.indexOf(entry);
    if(index<0 || entry.saving) return;
    this.requests.get(entry)?.abort();
    this.requests.delete(entry);
    this.tabs.splice(index,1);
    if(entry.id===this.active) this.active=(this.tabs[index]??this.tabs.at(-1))?.id;
    this.update();
  }
  async read(entry:Entry) {
    if(entry.saving || entry.loading) return;
    const controller=new AbortController();
    this.requests.set(entry,controller);
    entry.loading=true;
    this.update();
    try {
      const body=await this.source.read(entry.path,controller.signal);
      if(controller.signal.aborted) return;
      if(entry.body && entry.body.mark!==body.mark) this.contentVersion++;
      entry.body=body;
      entry.text=body.text;
      entry.failure=undefined;
      entry.saved=false;
    } catch {
      if(!controller.signal.aborted) entry.failure="read";
    } finally {
      this.requests.delete(entry);
      entry.loading=false;
      this.update();
    }
  }
  async save(entry:Entry) {
    const {body,text,path}=entry;
    if(!body?.mark || body.cut || body.kind!=="text" || !dirty(entry) || entry.saving ||
        entry.loading || entry.failure==="read" || entry.failure==="changed" || !this.tabs.includes(entry)) return;
    entry.saving=true;
    entry.failure=undefined;
    this.update();
    try {
      const {mark}=await this.source.save(path,text,body.mark);
      // A newer edit made while the server was writing is still unsaved.
      entry.body={...body,text,mark,size:new TextEncoder().encode(text).length};
      this.contentVersion++;
      entry.saved=true;
    } catch(error) {
      const status=error instanceof FileFailure ? error.status : 0;
      entry.failure=status===409?"changed":status===413?"long":"save";
    } finally {
      entry.saving=false;
      this.update();
    }
  }
}
