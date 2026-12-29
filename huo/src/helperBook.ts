import {HelperFailure,type HelperId,type HelperWorkspace,type HelperRequest,type HelperSnapshot} from "./helperWorkspace.ts";
import {RevisionBook} from "./revisionBook.ts";

type Fields<T>=T extends {revision:number} ? Omit<T,"helper"|"revision"> : never;
export type HelperChange=Fields<HelperRequest>;

// Each tab retains a distinct draft for every helper. No shared "current
// helper" pointer can redirect an outstanding write or a late response.
export function helperScope(source:HelperWorkspace,helper:HelperId){
  const draft={text:""};
  const book=new RevisionBook<HelperRequest,HelperSnapshot,"hpChanged"|"hpFailed">({
    source,read:{action:"read",helper},channel:"helpers:"+helper,
    failure:cause=>cause instanceof HelperFailure && cause.status===409 ? "hpChanged" : "hpFailed",
    reset:()=>{draft.text="";},
  });
  async function change(data:HelperSnapshot,input:HelperChange){
    if(data.helper!==helper || book.get().data!==data || book.get().error==="hpFailed") return;
    const saved=await book.write({...input,helper,revision:data.revision});
    if(saved && input.action==="note" && draft.text.trim()===input.text) draft.text="";
    return saved;
  }
  return {helper,change,draft,get:book.get,subscribe:book.subscribe,refresh:book.refresh,start:book.start,pending:book.pending};
}
export type Scope=ReturnType<typeof helperScope>;
export class HelperBook {
  reviewer:Scope;
  writer:Scope;
  constructor(source:HelperWorkspace){
    this.reviewer=helperScope(source,"reviewer");
    this.writer=helperScope(source,"writer");
  }
  pending=()=>this.reviewer.pending() || this.writer.pending();
  start=()=>{
    const cleanup=[this.reviewer.start(),this.writer.start()];
    return ()=>cleanup.forEach(stop=>stop());
  };
}
