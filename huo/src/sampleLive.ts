import type {Feed,Snapshot} from "./live";
import type {Message} from "./adapter";

// This one-turn example is opt-in, tab-local and has no transport. Only the
// live reader knows where to resume after the first connection ends early.
export class SampleReplay {
  private parts:string[]=[];
  private answer?:Message;
  private key=0;
  private shown="";
  stop() {
    if (!this.shown) {this.parts=[];return;}
    this.answer={id:this.key,role:"assistant",at:Math.floor(Date.now()/1000),text:this.shown};
  }
  get available() {return !this.parts.length;}
  get added() {return this.answer ? 1:0;}
  start(first:string,last:string) {
    if (this.available) this.parts=[first,last];
  }
  page(messages:Message[],total:number):Snapshot {
    this.key=(messages.at(-1)?.id??0)+1;
    if (this.answer) return {messages:[...messages,this.answer],total:total+1};
    if (this.available) return {messages,total};
    return {messages,total,session:{id:"offline-example",after:0}};
  }
  feed:Feed=async (cursor,signal,receive)=>{
    if (!cursor || cursor.id!=="offline-example") throw new Error("Invalid sample cursor");
    const wait=()=>new Promise<void>(resolve=>{
      const timer=setTimeout(resolve,1500);
      signal.addEventListener("abort",()=>{clearTimeout(timer);resolve();},{once:true});
    });
    const text=(seq:number)=>{
      this.shown=this.parts.slice(0,seq+1).join("");
      receive({event:"message",id:String(seq),
      data:JSON.stringify({seq,type:"text",text:this.parts[seq]})});
    };
    if (cursor.next===0) {
      text(0);
      await wait();
      return;
    }
    if (cursor.next===1) text(1);
    await wait();
    if (signal.aborted || this.answer) return;
    this.answer={id:this.key,role:"assistant",at:Math.floor(Date.now()/1000),text:this.parts.join("")};
    receive({event:"idle",data:"{}"});
  };
}
