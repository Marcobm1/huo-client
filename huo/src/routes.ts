export type Destination = "machines"|"helpers"|"inbox"|"projects"|"chat"|"tasks"|"pulls"|"issues"|"git"|"changes"|"files"|"settings"|"townhall"|"recurring"|"workflows"|"reminders"|"learn"|"quotas"|"models"|"ranking";
export type Place = {view:Destination|"missing"; id?:string; project?:string};
const missing:Place = {view:"missing"};

const projectTabs = ["map","next","done","notes","status","repository"];
function projectPage(project:string,params:URLSearchParams):Place {
  const tab=params.get("tab");
  return tab && projectTabs.includes(tab) ? {view:"projects",project,id:tab} : {view:"projects",project};
}

// Use fragment routes for the portable file as well as loopback. A link contains
// just its destination, never the draft, search query, transcript or a host path.
export function href({view,id,project}:Place) {
  if (view === "projects" && project !== undefined) return "#projects?project="+encodeURIComponent(project)+(id && projectTabs.includes(id) ? "&tab="+id : "");
  return "#"+view+(id ? "/"+encodeURIComponent(id) : "");
}

export function address(next:Place,pilot:boolean) {
  // Fragments stay local, but a reload or rollback also needs the current ID.
  return (pilot ? "/pilot/"+(next.view==="chat" && next.id ? "?thread="+encodeURIComponent(next.id) : "") : "")+href(next);
}

export function parsePlace(url:URL):Place {
  const hash = url.hash.slice(1).replace(/^\//,"");
  const local = url.protocol === "file:" || url.pathname === "/index.html";
  // A login form submission drops the fragment. Signed-out preview links
  // use the ordinary thread query until the first client navigation.
  const path = url.pathname === "/pilot/" ? "chat" : local ? "" : url.pathname.slice(1).replace(/\/$/,"");
  const route = /^(helpers|inbox|projects|tasks|pulls|issues|git|changes|townhall|recurring|reminders|workflows|learn|machines|tools|usage|quotas|ranking|models|files|chat|settings|workbench|agents|p|missing)([/?]|$)/.test(hash);
  if (!route && hash && !path) return missing;
  const [name,query] = route ? hash.split("?") : [path,url.search];
  const parts = name.split("/");
  const [head,raw,repo] = parts;
  const params = new URLSearchParams(query);
  if (parts.length > 3 || (repo !== undefined && head !== "p")) return missing;
  if (head === "projects" || head === "p") {
    if (repo !== undefined) return raw === "sample" && (repo==="atlas" || repo==="beacon") ?
      projectPage(repo==="atlas"?"Atlas":"Beacon",params) : missing;
    if (raw !== undefined) {
      try { return projectPage(decodeURIComponent(raw),params); }
      catch { return missing; }
    }
    if (head === "p") return missing;
    return params.has("project") ? projectPage(params.get("project")!,params) : {view:"projects"};
  }
  if (!head || head === "workbench") return raw === undefined ? {view:"projects"} : missing;
  if (head==="townhall") {
    if(query!==undefined) return missing;
    if(raw===undefined) return {view:"townhall"};
    return /^(team|schedules|navigation|offline|inspector|keyboard|guide|run-[1-9][0-9]{0,15})$/.test(raw)
      ? {view:"townhall",id:raw} : missing;
  }
  if (head==="machines" || head==="tools") {
    if(query || (route && hash.includes("?")))return missing;
    if(head==="tools")return raw===undefined ? {view:"machines",id:"tools"} : missing;
    if(raw===undefined)return {view:"machines"};
    return ["processes","logs","tools","mcp","storage","updates"].includes(raw) ? {view:"machines",id:raw} : missing;
  }
  if (head==="usage" || head==="quotas" || head==="models" || head==="ranking") {
    if(query || raw!==undefined || (route && hash.includes("?")))return missing;
    return {view:head==="usage"?"quotas":head};
  }
  if (head==="learn") {
    if(query!==undefined) return missing;
    if(raw===undefined) return {view:head};
    return /^(subjects|python|statistics|lists|copies|mean|median|practice|review|library|readings|p(?:[1-9]|1[0-9]|20))$/.test(raw)
      ? {view:head,id:raw}:missing;
  }
  if (head === "recurring" || head === "workflows" || head === "reminders") return raw === undefined && query===undefined ? {view:head} : missing;
  if (head==="helpers") {
    if (query!==undefined) return missing;
    if (raw===undefined) return {view:"helpers"};
    return /^(reviewer|writer)(-(memory|skills|shift))?$/.test(raw) ? {view:"helpers",id:raw} : missing;
  }
  if (head==="inbox") {
    if (query || hash.includes("?")) return missing;
    if (raw===undefined) return {view:"inbox"};
    return /^(permission|question|proposal|task|reply|debate|arrival)$/.test(raw) ? {view:"inbox",id:raw} : missing;
  }
  if (head==="pulls" || head==="issues") {
    const valid=head==="pulls"?/^4[2-8]$/:/^5[1-3]$/;
    return query===undefined && (raw===undefined || valid.test(raw)) ? {view:head,id:raw} : missing;
  }
  if (head === "git") return raw===undefined || raw==="atlas" || raw==="beacon" || raw==="folder" ? {view:"git",id:raw} : missing;
  if (head === "changes") return raw===undefined || raw==="task" || raw==="turn" ? {view:"changes",id:raw} : missing;
  if (head === "settings") {
    if (query || route && hash.includes("?") || !route && raw && hash) return missing;
    const section=raw ?? (!route && hash || "appearance");
    switch(section) {
      case "models":case "accounts":case "window":case "access":return {view:"settings",id:section};
      case "general":case "s-general":return {view:"settings",id:"window"};
      case "devices":case "s-devices":case "s-access":return {view:"settings",id:"access"};
      case "appearance":case "s-appearance":case "s-look":return {view:"settings"};
      case "shortcuts":case "s-shortcuts":case "s-keys":case "keybindings":return {view:"settings",id:"shortcuts"};
      default:return missing;
    }
  }
  const view = head === "agents" ? "chat" : head;
  if (view !== "tasks" && view !== "files" && view !== "chat") return missing;
  const id = raw ?? params.get(view === "chat" ? "thread" : "id");
  if (id === null) return {view};
  return /^[\w-]{1,128}$/.test(id) ? {view,id} : missing;
}
