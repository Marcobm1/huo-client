import {sampleMachines} from "./machineWorkspace";
import {sampleUsage} from "./usageWorkspace";
import {sampleAccess} from "./accessWorkspace";
import {sampleLearning} from "./learningWorkspace";
import {sampleSchedules as automations} from "./scheduleWorkspace";
import {sampleSchedules} from "./debateSchedules";
import {sampleHelpers} from "./helperWorkspace";
import {sampleTasks} from "./taskWorkspace";
import {sampleInbox} from "./inboxWorkspace";
// Static sample entry. Never embed profile data or an API in the downloadable preview.
import {sampleProjects} from "./projectWorkspace";
import {createRoot} from "react-dom/client";
import {sampleBrowser} from "./sampleBrowser";
import browserDocs from "./atlasPreview.json";
import {sampleTerminalWorkspace} from "./terminalWorkspace";
import {samplePullWorkspace} from "./pullWorkspace";
import {sampleGitWorkspace} from "./gitWorkspace";
import {sampleReviewWorkspace} from "./reviewWorkspace";
import {sampleFileWorkspace} from "./fileWorkspace";
import {sampleDebates} from "./sampleDebates";
import {sampleDecisions} from "./sampleDecisions";
import {SampleTurns} from "./sampleTurns";
import {SampleReplay} from "./sampleLive";
import {sampleResources} from "./sampleResources";
import {sampleDetails} from "./sampleDetails";
import {earlierCount, findEarlier, samplePage} from "./sampleTimeline";
import {sampleWorkEvents} from "./workEvents";
import {sampleAccounts} from "./sampleAccounts";
import {ModelWorkspace} from "./ModelWorkspace";
import {sampleModels} from "./sampleModels";
import {App} from "./App";
import {rows,messages, type History,type Row} from "./adapter";

const texts = [
  ["How should we check the conversation list?", "Resize the sidebar without moving the active conversation."],
  ["Can we put a project name next to the conversation?", "Keep the project label and shorten only the conversation title."],
  ["What if another answer arrives while I am reading?", "Keep the current paragraph in view. Offer a shortcut to the latest message."],
  ["What should happen to my draft?", "Switch conversations and check that the unsent text stays with its author."],
  ["How do I check the focus ring?", "Use Tab to reach Details. Open with Enter and return to the conversation."],
  ["What do we need on a small screen?", "Show details as a sheet, leaving more room for the conversation. Escape should close the sheet."],
  ["Which colours work best here?", "Start with a neutral surface. Use a stronger colour for keyboard focus, and make the Huo palette optional."],
  ["Check all 160 maps and explain the fallback for an unavailable thread.", "**All 160 maps passed.** The [release check](src/atlas.ts#L2) covers both layers.\n\nKeep the project open and offer a retry when a saved conversation is missing."],
];
const atlas = [
  {id:"pilot-a",title:"Layout and keyboard navigation",agent:"codex",model:"Astra",text:texts.flat()},
  {id:"pilot-b",title:"Release notes",agent:"claude-code",model:"Opus",text:[
    "What should the release notes highlight?",
    "Readers can switch conversations without losing their place or an unsent draft. **All 160 maps passed** the checks in [guide.md](docs/guide.md#L2).\n\n## Atlas release\n\n| Layer | Maps | Status |\n| --- | ---: | --- |\n| Coast | 96 | Ready |\n| Hills | 64 | Ready |\n\nThe coverage ratio is $\\frac{96+64}{160}=1$.\n\n```ts file=\"src/atlas.ts\"\nexport const layers = [\"Coast\", \"Hills\"];\nexport const ready = (passed: number) => passed === 160;\n```\n\n```diff title=\"src/atlas.ts\"\n@@ -1 +1 @@\n-const maps = 159;\n+const maps = 160;\n```\n\n```mermaid\nflowchart LR\n  A[Atlas] --> B[Check maps]\n  B --> C[Publish]\n```\n\n```html\n<section>\n  <h2>Atlas field guide</h2>\n  <p><strong>160 maps</strong> ready to explore.</p>\n</section>\n```\n\n![Coast and headlands](atlas/coast.svg)\n\nThe [release check](src/atlas.ts#L2) now covers both layers.",
  ]},
  {id:"pilot-empty",title:"New conversation",agent:"gemini",model:"Neon",text:[]},
];
const samples = [
  ...atlas.map(row => ({...row,folder_label:"Atlas"})),
  {id:"beacon",folder_label:"Beacon",title:"Flight board",agent:"codex",model:"Astra",text:[
    "How should we group arrivals?", "Sort by local time, then by gate within each hour.",
  ]},
  {id:"orchard",folder_label:"Orchard",title:"Spring planting calendar",agent:"gemini",model:"Neon",text:[
    "What can I plant in March?", "Check your last frost date and mark the first outdoor sowing window.",
  ]},
  {id:"northwind",folder_label:"Northwind",title:"Stock report",agent:"claude-code",model:"Opus",text:[
    "Which columns do we need?", "Start with item, quantity on hand and next delivery.",
  ]},
  {id:"studio",folder_label:"Studio",title:"Review the portfolio",agent:"opencode",model:"Local",text:[
    "How should I order the work?", "Lead with the most relevant project and show its design process.",
  ]},
  {id:"relay",folder_label:"Relay",title:"Update shortcuts",agent:"gemini",model:"Neon",text:[
    "Where can we list shortcuts?", "Place each shortcut next to its command in the menu.",
  ]},
  {id:"guide",folder_label:"Beacon",title:"Accessibility guide for station displays",agent:"gemini",model:"Neon",text:[
    "How do we show a delay?", "Keep both times visible. Pair the revised time with a short explanation.",
  ]},
  {id:"museum",folder_label:"Museum",title:"Exhibition notes",agent:"claude-code",model:"Opus",text:[
    "How can visitors find the audio guide?", "Place the language selector beside the first exhibit.",
  ]},
  {id:"trail",folder_label:"Field notes",title:"Offline maps and walking routes",agent:"codex",model:"Astra",text:[
    "What should a saved map include?", "Include the route, distance, elevation and the date of the last update.",
  ]},
  {id:"journal",folder_label:"Studio",title:"Editorial calendar",agent:"opencode",model:"Local",text:[
    "Which stories are ready?", "The interviews are ready for a final review. The travel story still needs a cover.",
  ]},
];
const now = Math.floor(Date.now()/1000);
const data = rows({threads:samples.map((thread,index)=>({
  ...thread,msg_count:earlierCount(thread.id)+thread.text.length,branch:({
    "pilot-a":"layout",beacon:"arrivals",orchard:"garden",studio:"portfolio",guide:"accessibility",trail:"maps",
  } as Record<string,string>)[thread.id] ?? "main",
  machine:"STUDIO",group:index < 3 ? "Atlas" : "Ideas",pinned:!index,
  state:index === 0 ? "running" : index === 3 ? "done" : "",
  since:now-2160,updated_at:now-[2160,3900,4900,6840,7500,21600,86400,172800,172800,259200,345600,432000][index],
  pull:!index ? {number:42,state:"merged"} : null,
  done:thread.id === "northwind",archived:thread.id === "relay",
  snoozed_until:thread.id === "orchard" ? now+3600 : 0,
}))});
function readPage(id:string,signal:AbortSignal,before?:number) {
  signal.throwIfAborted();
  const index = samples.findIndex(sample=>sample.id === id);
  if (index < 0) throw new Error("Missing sample");
  const page=messages(id,{id,messages:samplePage(id,samples[index].text,data[index].updated,before)});
  if (before===undefined && (id==="pilot-a" || id==="pilot-b")) {
    page[page.length-1]={...page[page.length-1],work:sampleWorkEvents()};
  }
  return page;
}
const replay=new SampleReplay();
const turns=new SampleTurns(()=>readPage("beacon",new AbortController().signal));
function currentRow(row:Row):Row {
  if(row.id!=="beacon" || !turns.page) return row;
  const {data:state,messages}=turns.page;
  const updated=messages.at(-1)?.at??row.updated;
  const model=state.agent==="local" ? "Local" : state.agent==="claude-code" ? "Opus":row.model;
  return {...row,agent:state.agent,model,count:messages.length,updated,since:updated,
    state:state.busy?"running":state.canResume || state.queue.length || state.helpers.length?"waiting":"done"};
}
const demo: History = {
  async list(signal,archived,includeDone,onCounts) {
    signal.throwIfAborted();
    onCounts?.({doneCount:1,archivedCount:1});
    return data.filter(r=>archived ? r.archived : !r.archived && (!r.done || includeDone))
      .map(row=>row.id==="pilot-a" && replay.added ? {...row,count:row.count+1,state:""} : currentRow(row));
  },
  async search(query,signal) {
    signal.throwIfAborted();
    const needle = query.toLowerCase();
    return data.map(currentRow).flatMap((row,i)=>{
      const texts=row.id==="beacon" && turns.page ? turns.page.messages.map(m=>m.text):samples[i].text;
      const found = texts.find(text=>text.toLowerCase().includes(needle)) ?? findEarlier(row.id,needle);
      const label = [row.project,row.title,row.model,row.group,row.branch].join(" ").toLowerCase();
      return found || label.includes(needle) ? [{...row,found:found ?? ""}] : [];
    });
  },
  async card(id,signal) {
    signal.throwIfAborted();
    if(id==="beacon" && turns.page){
      const last=turns.page.messages.at(-1);
      return {said:last ? {role:last.role,text:last.text}:null,pulls:[]};
    }
    const text = samples.find(item=>item.id === id)?.text.at(-1);
    return {said:text ? {role:"assistant",text} : null,
      pulls:(await sampleDetails.read(id,signal)).pulls.slice(0,3)};
  },
  async read(id,signal) {
    if(id==="beacon" && turns.page) return {messages:turns.page.messages,branch:turns.page.data.branch};
    const items=readPage(id,signal);
    return id==="pilot-a" ? replay.page(items,earlierCount(id)+items.length) : {messages:items};
  },
  async older(id,before,signal) {
    if(id==="beacon" && turns.page) return [];
    return readPage(id,signal,before);
  },
};
createRoot(document.getElementById("root")!).render(<ModelWorkspace source={sampleModels}><App machineSource={sampleMachines()} usageSource={sampleUsage()} accessSource={sampleAccess()} learningSource={sampleLearning()} automationSource={automations()} scheduleSource={sampleSchedules()} helperSource={sampleHelpers()} taskSource={sampleTasks()} inboxSource={sampleInbox()} projectSource={sampleProjects()} browserSource={sampleBrowser} browserDocs={browserDocs} terminalSource={sampleTerminalWorkspace()} pullSource={samplePullWorkspace()} gitSource={sampleGitWorkspace()} reviewSource={sampleReviewWorkspace()} fileSource={sampleFileWorkspace()} debateSource={sampleDebates()} turnSource={turns} decisions={sampleDecisions} replay={replay} accounts={sampleAccounts} details={sampleDetails} resources={sampleResources} history={demo} sample/></ModelWorkspace>);
