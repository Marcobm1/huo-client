import {validBrowserRequest,BrowserFailure,type BrowserRequest,type BrowserSelection,type BrowserWorkspace} from "./browserWorkspace.ts";
import {overview} from "./previewBook.ts";

// Fixed regions mirror the inert Atlas sample. No access to the child DOM,
// cross-frame messaging, HTML from the address field or reads from the host.
function pick({point,width,height,url}:BrowserRequest):BrowserSelection|null{
  if(!point) return null;
  const home=url===overview;
  const rows=home?["Direct","Search","Referrals"]:["Design","Development","Research"];
  const areas:[string,string,number,number][]=[
    ["menu","Atlas",0,52],
    ["summary",home?"Project overview":"Reports",72,32],
    ["period","June 1 – 30, 2026",104,22],
    ["trend",home?"Active users":"Completed tasks",146,232],
    ["breakdown",home?"Top sources":"By team",402,30],
  ];
  rows.forEach((text,i)=>areas.push(["row-"+i,text,432+i*46,46]));
  for(const [id,text,y,h] of areas){
    const pad=id==="menu"?0:20;
    if(point.y>=y && point.y<y+h && point.x>=pad && point.x<width-pad)
      return {selector:"#"+id,text,box:[pad,y,width-2*pad,Math.min(h,height-y)]};
  }
  return null;
}
export const sampleBrowser:BrowserWorkspace={
  async render(request,signal){
    signal.throwIfAborted();
    if(!validBrowserRequest(request)) throw new BrowserFailure(400);
    return {...request,frame:null,title:"Atlas",selection:pick(request),lines:[
      {level:"log",text:"Atlas ready"},{level:"warn",text:"Sample dataset"},
    ]};
  },
};
