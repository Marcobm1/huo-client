import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

export type ReviewSource="task"|"turn";
export type ReviewFile={path:string;status:"modified"|"added"|"deleted"|"binary";added:number;removed:number};
export type ReviewLine={kind:"context"|"add"|"remove"|"hunk";old:number;new:number;text:string};
export type ReviewList={source:ReviewSource;revision:string;files:ReviewFile[]};
export type ReviewPatch={source:ReviewSource;revision:string;path:string;lines:ReviewLine[]};
export interface ReviewWorkspace {
  list(source:ReviewSource,signal:AbortSignal):Promise<ReviewList>;
  patch(source:ReviewSource,revision:string,path:string,signal:AbortSignal):Promise<ReviewPatch>;
}
export class ReviewFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Review read failed: "+status);
    this.status=status;
  }
}

const MAX_FILES=1000, MAX_LINES=10_000, MAX_TEXT=400_000, MAX_BYTES=2*1024*1024;
function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new ReviewFailure(status);
}
function record(value:unknown):asserts value is Record<string,unknown> {
  check(value && typeof value==="object" && !Array.isArray(value));
}
function relative(path:unknown):path is string {
  return typeof path==="string" && path.length<=1000 && !/[:\\\x00-\x1f\x7f\p{Surrogate}]/u.test(path) &&
    path.split("/").every(p=>p && p!=="." && p!==".." && p.toLowerCase()!==".git");
}
const hash=(value:unknown):value is string=>typeof value==="string" && /^[a-f0-9]{64}$/.test(value);
const count=(value:unknown):value is number=>typeof value==="number" && Number.isSafeInteger(value) && value>=0;

function listing(source:ReviewSource,{source:returned,revision,files}:Record<string,unknown>):ReviewList {
  check(returned===source && hash(revision) && Array.isArray(files) && files.length<=MAX_FILES);
  const seen=new Set<string>();
  return {source,revision,files:files.map((item:unknown):ReviewFile=>{
    record(item);
    const {path,status,added,removed}=item;
    check(relative(path) && !seen.has(path) && count(added) && count(removed) && added+removed<=MAX_LINES);
    check(status==="modified" || (status==="added" && !removed) || (status==="deleted" && !added) ||
      (status==="binary" && !added && !removed));
    seen.add(path);
    return {path,status,added,removed};
  })};
}

function patchBody(source:ReviewSource,revision:string,path:string,data:Record<string,unknown>):ReviewPatch {
  check(data.source===source && data.revision===revision && data.path===path);
  const {lines}=data;
  check(Array.isArray(lines) && lines.length<=MAX_LINES);
  let length=0;
  return {source,revision,path,lines:lines.map((item:unknown):ReviewLine=>{
    record(item);
    const {kind,old,new:next,text}=item;
    check(count(old) && count(next) && typeof text==="string" && text.length<=16_384 &&
      !/[\0\r\n\p{Surrogate}]/u.test(text));
    length+=text.length;
    check(length<=MAX_TEXT);
    check((kind==="hunk" && !old && !next && /^@@ .+ @@$/.test(text)) ||
      (kind==="context" && old && next) || (kind==="add" && !old && next) || (kind==="remove" && old && !next));
    return {kind,old,new:next,text};
  })};
}

// The pilot and the portable sample accept the same inputs. A patch is always
// addressed by its own source and revision, even for paths in both lists.
function scope(source:ReviewSource,signal:AbortSignal) {
  signal.throwIfAborted();
  check(source==="task" || source==="turn",400);
}
function target(source:ReviewSource,revision:string,path:string,signal:AbortSignal) {
  scope(source,signal);
  check(hash(revision) && relative(path),400);
}

export function createReviewWorkspace():ReviewWorkspace|undefined {
  if(!session || isStale() || document.querySelector<HTMLMetaElement>('meta[name="huo-review"]')?.content!=="1") return;
  const headers={Accept:"application/json","X-Huo-Pilot":session.digest};

  async function get(method:"list"|"patch",params:Record<string,string>,signal:AbortSignal) {
    check(!isStale(),0);
    try {
      const response=await fetch("/pilot/api/review/"+method+"?"+new URLSearchParams(params),{
        method:"GET",mode:"same-origin",credentials:"same-origin",cache:"no-store",redirect:"error",
        referrerPolicy:"no-referrer",headers,signal,
      });
      checkPilotResponse(response);
      signal.throwIfAborted();
      if(!response.ok) throw new ReviewFailure(response.status);
      check(response.status===200 && !response.redirected && response.body &&
        response.headers.get("content-type")?.split(";")[0]==="application/json");
      // Limit decoded bytes before parsing, including unrecognised fields.
      let bytes=0;
      const limited=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
        transform(chunk,controller) {
          bytes+=chunk.byteLength;
          check(bytes<=MAX_BYTES);
          controller.enqueue(chunk);
        },
      }),{signal});
      const data:unknown=await new Response(limited).json();
      signal.throwIfAborted();
      check(!isStale(),0);
      record(data);
      return data;
    } catch(error) {
      signal.throwIfAborted();
      if(error instanceof ReviewFailure) throw error;
      throw new ReviewFailure(error instanceof SyntaxError ? 502 : 0);
    }
  }

  return {
    async list(source,signal) {
      scope(source,signal);
      return listing(source,await get("list",{source},signal));
    },
    async patch(source,revision,path,signal) {
      target(source,revision,path,signal);
      return patchBody(source,revision,path,await get("patch",{source,revision,path},signal));
    },
  };
}

// Invented snapshots for task pilot-review and the last turn of pilot-a.
// Only the requested file gets line objects and unified range headers.
function hunk(old:number,next:number,rows:string[]):ReviewLine[] {
  const start=old,after=next;
  const lines=rows.map((row):ReviewLine=>{
    const text=row.slice(1);
    if(row[0]==="+") return {kind:"add",old:0,new:next++,text};
    if(row[0]==="-") return {kind:"remove",old:old++,new:0,text};
    return {kind:"context",old:old++,new:next++,text};
  });
  const text=`@@ -${start},${old-start} +${after},${next-after} @@`;
  return [{kind:"hunk",old:0,new:0,text},...lines];
}

function atlas(turn:boolean) {
  const complete="  const complete = items.filter(layer => layer.checked === layer.maps);";
  const passed="  const passed = complete.reduce((sum, layer) => sum + layer.maps, 0);";
  const names="    layers: complete.map(layer => layer.name),";
  return [
    ...hunk(1,1,[
      ' export const layers = ["Coast", "Hills"];',
      turn ? "-export const expectedMaps = 160;" : "-export const ready = (passed: number) => passed === 160;",
      "+export const expectedMaps = 96 + 64;",
      " ",
      " type Layer = {",
      "   name: string;",
      "-  maps:  number;",
      "+  maps: number;",
      "   checked: number;",
      " };",
    ]),
    ...hunk(16,16,[
      " export function release(items: Layer[]) {",
      ...turn ? [" "+complete," "+passed] : [
        "-  const passed = items.reduce((sum, layer) => sum + layer.checked, 0);",
        "+"+complete,"+"+passed,
      ],
      " ",
      "   return {",
      "     passed,",
      turn ? "-    ready: passed === expectedMaps," : "-    ready: ready(passed),",
      ...turn ? [] : ["-    layers: items.map(layer => layer.name),"],
      "+    ready: passed === expectedMaps && complete.length === items.length,",
      (turn ? " " : "+")+names,
      "   };",
      " }",
    ]),
  ];
}

const regions=["north-bay","cape","harbour","lagoon","ridge","summit","valley","foothills"];
async function sampleList(source:ReviewSource,signal:AbortSignal):Promise<ReviewList> {
  scope(source,signal);
  await Promise.resolve();
  signal.throwIfAborted();
  const turn=source==="turn";
  const files:ReviewFile[]=[
    {path:"src/atlas.ts",status:"modified",added:turn ? 3 : 6,removed:turn ? 3 : 5},
    {path:"docs/guide.md",status:"modified",added:1,removed:1},
    {path:"src/shortcuts.ts",status:"modified",added:1,removed:turn ? 1 : 0},
  ];
  if(!turn) {
    files.push({path:"data/sample.bin",status:"binary",added:0,removed:0});
    for(const region of regions) {
      for(let tile=1;tile<=12;tile++) {
        const path=`data/tiles/${region}/sheet-${String(tile).padStart(2,"0")}.json`;
        const status=tile===1 ? "deleted" : tile===12 ? "added" : "modified";
        files.push({path,status,added:status==="deleted" ? 0 : 1,removed:status==="added" ? 0 : 1});
      }
    }
  }
  return {source,revision:(turn ? "b2" : "a1").repeat(32),files};
}

function sampleLines(source:ReviewSource,{path,status}:ReviewFile) {
  const turn=source==="turn";
  if(path==="src/atlas.ts") return atlas(turn);
  if(path==="docs/guide.md") return hunk(5,5,[
    " ## Release checklist"," ",
    turn ? "-- Confirm the total map count." : "-- Check the first map.",
    "+- Confirm the map count for each layer.",
    " - Open the project report and check the totals.",
    " - Keep the previous export until the review is complete.",
  ]);
  if(path==="src/shortcuts.ts") return hunk(1,1,[
    " export const shortcuts = {",'   search: "Ctrl+K",',
    ...turn ? ['-  focus: "Tab",'] : [],
    '+  focus: "F6",'," } as const;",
  ]);
  if(status==="binary") return [];
  const sheet=path.slice("data/tiles/".length,-".json".length);
  const before="-"+JSON.stringify({sheet,checked:false});
  const after="+"+JSON.stringify({sheet,checked:true});
  if(status==="added") return hunk(0,1,[after]);
  if(status==="deleted") return hunk(1,0,[before]);
  return hunk(1,1,[before,after]);
}

export function sampleReviewWorkspace():ReviewWorkspace {
  return {
    list:sampleList,
    async patch(source,revision,path,signal) {
      target(source,revision,path,signal);
      const list=await sampleList(source,signal);
      signal.throwIfAborted();
      check(revision===list.revision,409);
      const file=list.files.find(file=>file.path===path);
      check(file,404);
      return {source,revision,path,lines:sampleLines(source,file)};
    },
  };
}
