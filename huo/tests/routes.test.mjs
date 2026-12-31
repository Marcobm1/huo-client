import assert from "node:assert/strict";
import test from "node:test";
import {href,parsePlace} from "../src/routes.ts";
import {createCommandPaletteSearchState,reduceCommandPaletteSearchState} from "../src/source/CommandPalette.logic.ts";
import {rankSearchGroups,scoreSearchTerms,foldSearchQuery} from "../src/source/paletteSearch.ts";

const parse = path=>parsePlace(new URL(path,"http://127.0.0.1/"));

test("portable deep links survive arbitrary project labels and a nested address",()=>{
  for (const place of [{view:"chat",id:"pilot-a"},{view:"projects"},{view:"settings",id:"shortcuts"},
      {view:"settings",id:"accounts"},{view:"settings",id:"access"},{view:"settings",id:"window"},{view:"settings",id:"models"},{view:"recurring"},{view:"townhall"},
      ...["team","schedules","navigation","offline","inspector","keyboard","guide","run-42"].map(id=>({view:"townhall",id})),
      {view:"learn"},...["subjects","python","statistics","lists","copies","mean","median","review","practice",
        "library","readings","p1","p20"].map(id=>({view:"learn",id})),
      {view:"helpers"},{view:"helpers",id:"writer-memory"},{view:"helpers",id:"reviewer-shift"},
      {view:"inbox"},{view:"inbox",id:"question"},{view:"tasks",id:"pilot-review"},{view:"files",id:"pilot-guide"},
      ...["Atlas","","Café & té / ?# %","النص"].map(project=>({view:"projects",project}))]) {
    const link = href({...place,draft:"unsent",access:"private"});
    assert.doesNotMatch(link,/unsent|private/);
    assert.deepEqual(parse("/chat?agent=codex&thread=pilot-b"+link),place);
    assert.deepEqual(parse("file:///example/Huo.html"+link),place);
  }
});

test("classic aliases map only to fixed workspace paths",()=>{
  assert.deepEqual(parse("/agents"),{view:"chat"});
  assert.deepEqual(parse("/chat?thread=pilot-a#find=hello"),{view:"chat",id:"pilot-a"});
  assert.deepEqual(parse("/p/sample/atlas"),{view:"projects",project:"Atlas"});
  assert.deepEqual(parse("/workbench"),{view:"projects"});
  assert.deepEqual(parse("/tasks/pilot-review"),{view:"tasks",id:"pilot-review"});
  assert.deepEqual(parse("/settings#appearance"),{view:"settings"});
  assert.deepEqual(parse("/settings/keybindings"),{view:"settings",id:"shortcuts"});
  assert.deepEqual(parse("/files?id=pilot-guide"),{view:"files",id:"pilot-guide"});
  for (const path of ["/p/unknown/atlas","/settings/permissions","#settings/access?revoke=d2","/settings/devices/pair","/settings/access#d3","/tasks/a/delete","#//example.invalid",
      "#learn?run=1","#learn/lists?answer=1","#learn/p0","#learn/p21","#learn/p01","#learn/readings/create",
      "#learn/unknown","#learn/%2Foutside","#helpers/reviewer?keep=1","#helpers/writer-global","#helpers/reviewer/notes","#helpers/unknown","#chat?thread=","#files/%2Foutside","#projects/%","/chat?thread=../archive","/admin","#inbox/permission?allow=1","#inbox/claim","#inbox/task/deny","/recurring/run","/townhall/start","#townhall/run-0","#townhall/run-1/delete","#townhall/schedules?run=1","#townhall?start=1","/settings/accounts/check"]) {
    assert.deepEqual(parse(path),{view:"missing"},path);
  }
});

test("back restores the parent query and reset drops the local stack",()=>{
  const start = createCommandPaletteSearchState("> archiv");
  const pushed = reduceCommandPaletteSearchState(start,{type:"push",view:{section:"files"}});
  const result = reduceCommandPaletteSearchState(pushed,{type:"query",query:"clave"});
  assert.deepEqual(reduceCommandPaletteSearchState(result,{type:"back"}),start);
  assert.deepEqual(reduceCommandPaletteSearchState(result,{type:"reset"}),createCommandPaletteSearchState());
});

test("the original ranker folds accents and prioritises titles over aliases",()=>{
  const groups = [{group:"chat",items:[["Test","Apariencia"]]},
    {group:"settings",items:[["Apariencia"],["Atajos de teclado"]]}];
  const query = foldSearchQuery("APARIÉNCIA");
  const results = rankSearchGroups(groups,(item,options)=>scoreSearchTerms(query,item,options));
  assert.deepEqual(results.map(r=>r.group),["settings","chat"]);
  assert.deepEqual(results[0].ranked[0].match.ranges,[{start:0,end:10}]);
});

test("settings links keep classic anchors and accept only section names",()=>{
  for(const [path,id] of [["/settings#s-keys","shortcuts"],["/settings#s-look",undefined],
    ["/settings#s-access","access"],["/settings/devices","access"],["#settings/general","window"]]){
    const target=parse(path);
    assert.equal(target.view,"settings");
    assert.equal(target.id,id);
  }
});
