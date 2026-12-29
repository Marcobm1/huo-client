import {checkPilotResponse,isStale,session} from "./pilotSession.ts";

export type PullKind="pr"|"issue";
export type CheckState="passed"|"failed"|"pending";
export type Verdict="approve"|"changes"|"comment";
export type Summary={
  kind:PullKind;
  number:number;
  title:string;
  author:string;
  state:"open"|"closed"|"merged";
  labels:string[];
  checks:CheckState|null;
  conflict:boolean;
  commentCount:number;
  thread:"pilot-a"|"pilot-b"|null;
  watching:boolean;
};
export type Detail=Summary & {
  revision:string;
  sha:string;
  base:string;
  branch:string;
  body:string;
  added:number;
  removed:number;
  comments:{author:string;text:string}[];
  reviews:{author:string;text:string;event:Verdict;sha:string}[];
  jobs:{name:string;state:CheckState}[];
  canMerge:boolean;
  canReview:boolean;
  canComment:boolean;
  reason:""|"permission"|"conflicts"|"checks"|"running"|"changes"|"review"|"ended"|"draft";
};
export type PullAction=
  | {action:"comment";text:string}
  | {action:"review";event:Verdict;text:string}
  | {action:"merge"}
  | {action:"watch";watching:boolean}
  | {action:"link";thread:Summary["thread"]};
export interface PullWorkspace {
  list(kind:PullKind,signal:AbortSignal):Promise<Summary[]>;
  read(number:number,signal:AbortSignal):Promise<Detail>;
  act(detail:Detail,input:PullAction):Promise<Detail>;
}
export class PullFailure extends Error {
  status:number;
  constructor(status:number) {
    super("Pull operation failed: "+status);
    this.status=status;
  }
}

const MAX_BYTES=2*1024*1024;
const summaryKeys=["kind","number","title","author","state","labels","checks","conflict","commentCount","thread","watching"];
const detailKeys=[...summaryKeys,"revision","sha","base","branch","body","added","removed","comments",
  "reviews","jobs","canMerge","canReview","canComment","reason"];
function check(ok:unknown,status=502):asserts ok {
  if(!ok) throw new PullFailure(status);
}
function exact(value:unknown,keys:string[],status=502):asserts value is Record<string,unknown> {
  check(value && typeof value==="object" && !Array.isArray(value) &&
    Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key)),status);
}
function kindOf(number:unknown,status=400):PullKind {
  check(typeof number==="number" && Number.isSafeInteger(number),status);
  if(number>=42 && number<=48) return "pr";
  check(number>=51 && number<=53,status);
  return "issue";
}
function scope(kind:PullKind) {
  check(kind==="pr" || kind==="issue",400);
}
const thread=(value:unknown)=>value===null || value==="pilot-a" || value==="pilot-b";
const verdict=(value:unknown)=>value==="approve" || value==="changes" || value==="comment";
const checkState=(value:unknown)=>value==="passed" || value==="pending" || value==="failed";
const count=(value:unknown)=>typeof value==="number" && Number.isSafeInteger(value) && value>=0;
const line=(value:unknown)=>typeof value==="string" && value.length<=256 && !!value.trim() &&
  !/[\x00-\x1f\x7f\p{Surrogate}]/u.test(value);
function message(value:unknown,optional=false):value is string {
  return typeof value==="string" && value.length<=2000 && (optional || !!value.trim()) &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\p{Surrogate}]/u.test(value);
}

// Copy checked primitives only. The verb belongs in the path, never in the JSON body.
function request(input:PullAction):PullAction {
  check(input && typeof input==="object",400);
  const {action}=input;
  switch(action) {
    case "comment": {
      exact(input,["action","text"],400);
      const {text}=input;
      check(message(text),400);
      return {action,text:text.trim()};
    }
    case "review": {
      exact(input,["action","text","event"],400);
      const {text,event}=input;
      check(verdict(event) && message(text,event==="approve"),400);
      return {action,event,text:text.trim()};
    }
    case "merge":
      exact(input,["action"],400);
      return {action};
    case "watch": {
      exact(input,["action","watching"],400);
      const {watching}=input;
      check(typeof watching==="boolean",400);
      return {action,watching};
    }
    case "link": {
      exact(input,["action","thread"],400);
      const target=input.thread;
      check(thread(target),400);
      return {action,thread:target};
    }
    default: throw new PullFailure(400);
  }
}

// Only the workspace's private snapshot grants permissions. A caller supplies the expected versions.
function authorize(current:Detail|undefined,expected:Detail,input:PullAction) {
  const action=request(input);
  exact(expected,detailKeys,400);
  const kind=kindOf(expected.number);
  check(expected.kind===kind && typeof expected.revision==="string" && /^[a-f0-9]{64}$/.test(expected.revision) &&
    typeof expected.sha==="string" && (kind==="pr" ? /^[a-f0-9]{40}$/.test(expected.sha) : expected.sha===""),400);
  check(current && current.number===expected.number && current.revision===expected.revision &&
    current.sha===expected.sha,409);
  switch(action.action) {
    case "comment": check(current.canComment,403); break;
    case "review": check(current.canReview,403); break;
    case "merge": check(current.canMerge,current.reason==="permission"?403:422); break;
    case "watch": check(kind==="pr" && current.state==="open" && current.thread,422); break;
  }
  return {current,action};
}

function validateSummary(item:Record<string,unknown>,kind:PullKind) {
  const {number,title,author,state,labels,checks,conflict,commentCount,watching}=item;
  check(item.kind===kind && kindOf(number,502)===kind);
  check(line(title) && line(author) && Array.isArray(labels) && labels.every(line) &&
    count(commentCount) && thread(item.thread) && typeof conflict==="boolean" && typeof watching==="boolean");
  check(state==="open" || state==="closed" || (kind==="pr" && state==="merged"));
  check(kind==="pr" ? checkState(checks) : checks===null && !conflict && !watching);
  check(!watching || (item.thread && state==="open"));
}
function listing(kind:PullKind,data:unknown):Summary[] {
  check(Array.isArray(data));
  const seen=new Set(),watched=new Set();
  for(const item of data) {
    exact(item,summaryKeys);
    validateSummary(item,kind);
    check(!seen.has(item.number));
    seen.add(item.number);
    if(item.watching) {
      check(!watched.has(item.thread));
      watched.add(item.thread);
    }
  }
  return data;
}

// Comments do not dismiss a review. Only a later decision by the same reviewer can do that.
function changesRequested(reviews:Detail["reviews"]) {
  const changes=new Set<string>();
  for(const review of reviews) {
    if(review.event==="changes") changes.add(review.author);
    if(review.event==="approve") changes.delete(review.author);
  }
  return changes.size>0;
}
function snapshot(number:number,data:unknown):Detail {
  exact(data,detailKeys);
  validateSummary(data,kindOf(number));
  const {state,revision,sha,base,branch,body,added,removed,comments,reviews,jobs,canMerge,canReview,canComment,reason}=data;
  check(data.number===number && typeof revision==="string" && /^[a-f0-9]{64}$/.test(revision) &&
    message(body) && count(added) && count(removed) && Array.isArray(comments) && comments.length===data.commentCount &&
    Array.isArray(reviews) && Array.isArray(jobs) && typeof canMerge==="boolean" && typeof canReview==="boolean" &&
    typeof canComment==="boolean" && (state==="open" || (!canMerge && !canReview && !canComment)));
  for(const comment of comments) {
    exact(comment,["author","text"]);
    check(line(comment.author) && message(comment.text));
  }
  if(data.kind==="issue") {
    check(sha==="" && base==="" && branch==="" && !added && !removed && !reviews.length && !jobs.length &&
      !canMerge && !canReview && reason==="");
  } else {
    check(typeof sha==="string" && /^[a-f0-9]{40}$/.test(sha) && line(base) && line(branch) && base!==branch);
    for(const review of reviews) {
      exact(review,["author","text","event","sha"]);
      check(line(review.author) && verdict(review.event) && typeof review.sha==="string" &&
      /^[0-9a-f]{40}$/.test(review.sha) && message(review.text,review.event==="approve"));
    }
    check(jobs.length>0);
    for(const job of jobs) {
      exact(job,["name","state"]);
      check(line(job.name) && checkState(job.state));
    }
    const checks=jobs.some(job=>job.state==="failed") ? "failed" :
      jobs.some(job=>job.state==="pending") ? "pending" : "passed";
    check(data.checks===checks && typeof reason==="string" &&
      ["","permission","conflicts","checks","running","changes","review","ended","draft"].includes(reason));
    check(canMerge===(reason==="") && (state==="open")===(reason!=="ended"));
    check(number!==48 || (!canReview && !canMerge));
    check(!canMerge || (checks==="passed" && !data.conflict && !changesRequested(reviews) &&
      reviews.some(review=>review.sha===sha && review.event==="approve")));
  }
  return data as Detail;
}

function result(current:Detail,action:PullAction,updated:Detail) {
  check(updated.revision!==current.revision && updated.state===(action.action==="merge"?"merged":current.state));
  // These actions cannot change the underlying patch or rewrite the existing conversation.
  for(const key of ["sha","title","author","body","base","branch","added","removed","checks","conflict"] as const)
    check(updated[key]===current[key]);
  check(current.comments.every(({author,text},i)=>updated.comments[i]?.author===author && updated.comments[i].text===text));
  check(current.reviews.every(({author,text,event,sha},i)=>updated.reviews[i]?.author===author && updated.reviews[i].sha===sha &&
    updated.reviews[i].text===text && updated.reviews[i].event===event));
  if(action.action!=="merge") check(updated.canReview===current.canReview && updated.canComment===current.canComment);
  if(action.action!=="merge" && action.action!=="review") check(updated.reason===current.reason);
  const linked=action.action==="link" ? action.thread : current.thread;
  check(updated.thread===linked && updated.watching===(action.action==="watch" ? action.watching :
    current.watching && action.action!=="merge" && linked===current.thread));
  check(updated.commentCount===current.commentCount+Number(action.action==="comment") &&
    updated.reviews.length===current.reviews.length+Number(action.action==="review"));
  if(action.action==="comment") check(updated.comments.at(-1)?.text===action.text);
  if(action.action==="review") {
    const review=updated.reviews.at(-1);
    check(review?.event===action.event && review.text===action.text && review.sha===current.sha);
  }
  return updated;
}

export function createPullWorkspace():PullWorkspace|undefined {
  if(!session || isStale()) return;
  const csrf=document.querySelector<HTMLMetaElement>('meta[name="huo-pulls"]')?.content;
  if(!csrf || !/^[\w.-]{1,256}$/.test(csrf)) return;
  const headers={Accept:"application/json","X-Huo-Pilot":session.digest,"X-Huo-Build":session.server};
  const writeHeaders={...headers,"Content-Type":"application/json","X-Baton-CSRF":csrf};
  const policy={mode:"same-origin",credentials:"same-origin",cache:"no-store",redirect:"error",
    referrerPolicy:"no-referrer"} as const;
  const known=new Map<number,Detail>();
  const writing=new Set<number>();

  async function send(path:string,signal?:AbortSignal,body?:string) {
    check(!isStale(),0);
    try {
      const url="/pilot/api/pulls/"+path;
      const response=body===undefined ? await fetch(url,{...policy,method:"GET",headers,signal}) :
        await fetch(url,{...policy,method:"POST",headers:writeHeaders,body});
      checkPilotResponse(response);
      signal?.throwIfAborted();
      if(!response.ok) throw new PullFailure(response.status);
      check(response.status===200 && !response.redirected && response.body &&
        response.headers.get("content-type")?.split(";")[0]==="application/json");
      let bytes=0;
      const limited=response.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
        transform(chunk,controller) {
          bytes+=chunk.byteLength;
          check(bytes<=MAX_BYTES);
          controller.enqueue(chunk);
        },
      }),{signal});
      const data:unknown=await new Response(limited).json();
      signal?.throwIfAborted();
      check(!isStale(),0);
      return data;
    } catch(error) {
      signal?.throwIfAborted();
      if(error instanceof PullFailure) throw error;
      throw new PullFailure(error instanceof SyntaxError ? 502 : 0);
    }
  }
  function remember(detail:Detail) {
    known.set(detail.number,detail);
    return structuredClone(detail);
  }
  return {
    async list(kind,signal) {
      signal.throwIfAborted();
      scope(kind);
      return listing(kind,await send("list?kind="+kind,signal));
    },
    async read(number,signal) {
      signal.throwIfAborted();
      kindOf(number);
      const before=known.get(number);
      const data=await send(String(number),signal);
      // A late GET cannot restore permissions from before a completed write.
      check(!writing.has(number) && before===known.get(number),409);
      return remember(snapshot(number,data));
    },
    async act(detail,input) {
      check(!isStale(),0);
      const {current,action}=authorize(known.get(detail?.number),detail,input);
      const {number,revision,sha}=current;
      const {action:verb,...fields}=action;
      check(!writing.has(number),409);
      writing.add(number);
      try {
        const data=await send(number+"/do/"+verb,undefined,JSON.stringify({revision,sha,...fields}));
        return remember(result(current,action,snapshot(number,data)));
      } finally {
        writing.delete(number);
      }
    },
  };
}

// The portable workspace owns its records and revision counter for the lifetime of one tab.
export function samplePullWorkspace():PullWorkspace {
  let version=0;
  const revision=()=>(++version).toString(16).padStart(64,"0");
  const items=new Map<number,Detail>();
  function seed(number:number,title:string,author:string,body:string,label:string,thread:Summary["thread"],
    pr?:{branch:string;added:number;removed:number;job:string;reason:Detail["reason"]},comment?:string) {
    const sha=pr ? number.toString(16).repeat(20) : "";
    const reason=pr?.reason??"";
    const state=reason==="ended" ? "merged" : number===53 ? "closed" : "open";
    const checks=!pr ? null : reason==="checks" ? "failed" : reason==="running" ? "pending" : "passed";
    const comments=comment ? [{author:"Tess",text:comment}] : [];
    items.set(number,{
      kind:pr?"pr":"issue",number,title,author,state,labels:[label],checks,conflict:reason==="conflicts",
      commentCount:comments.length,thread,watching:number===44,revision:revision(),sha,base:pr?"main":"",
      branch:pr?.branch??"",body,added:pr?.added??0,removed:pr?.removed??0,comments,
      reviews:pr && (!reason || reason==="ended") ?
        [{author:"Ari",text:"The layout looks good at both sizes.",event:"approve",sha}] : [],
      jobs:pr && checks ? [{name:pr.job,state:checks}] : [],
      canMerge:!!pr && !reason,canReview:!!pr && state==="open" && reason!=="permission",
      canComment:state==="open",reason,
    });
  }
  seed(46,"Keep map labels readable","Noor","Give street names more contrast on shaded terrain.","Map","pilot-b",
    {branch:"map/labels",added:18,removed:6,job:"Label contrast",reason:""},"The hill names are much clearer now.");
  seed(44,"Keep related tabs open","Sora","Keep both tabs open when switching workers.","Workspace","pilot-a",
    {branch:"tabs",added:23,removed:11,job:"Keyboard navigation",reason:"checks"});
  seed(45,"Fit the mobile sheet","Noor","Keep the panel within the mobile viewport.","Mobile","pilot-a",
    {branch:"mobile/sheet",added:17,removed:4,job:"Mobile snapshots",reason:"running"});
  seed(47,"Resolve map legend overlap","Tess","Move the legend away from the zoom buttons.","Map",null,
    {branch:"map/legend",added:12,removed:5,job:"Legend layout",reason:"conflicts"});
  seed(48,"Protect the release branch","You","Require a maintainer to sign off on releases.","Release",null,
    {branch:"release/rules",added:7,removed:1,job:"Release policy",reason:"permission"});
  seed(42,"Align the workspace","Sora","Align the draft area with the project header.","Workspace","pilot-a",
    {branch:"layout",added:86,removed:24,job:"Desktop snapshots",reason:"ended"});
  seed(43,"Restore keyboard focus","Noor","Return focus to the conversation after search.","Keyboard","pilot-a",
    {branch:"focus",added:32,removed:9,job:"Keyboard navigation",reason:"ended"});
  seed(51,"Keyboard focus on mobile","Sora","Focus leaves the sheet when the keyboard closes.","Mobile","pilot-a",
    undefined,"I can reproduce the <b>focus</b> jump in landscape.");
  seed(52,"Show the map scale","Ari","Show the distance scale at every zoom level.","Map",null);
  seed(53,"Update shortcut hints","Tess","Include the shortcut for closing search.","Keyboard",null);

  function apply(current:Detail,action:PullAction) {
    switch(action.action) {
      case "comment":
        current.comments.push({author:"You",text:action.text});
        current.commentCount++;
        break;
      case "review":
        current.reviews.push({author:"You",event:action.event,text:action.text,sha:current.sha});
        if(current.reason==="" || current.reason==="changes") {
          current.reason=changesRequested(current.reviews) ? "changes" : "";
          current.canMerge=current.reason==="";
        }
        break;
      case "link":
        if(current.thread!==action.thread) current.watching=false;
        current.thread=action.thread;
        break;
      case "watch":
        if(action.watching) for(const other of items.values())
          check(other===current || other.thread!==current.thread || !other.watching,422);
        current.watching=action.watching;
        break;
      case "merge":
        current.state="merged";
        current.reason="ended";
        current.canMerge=current.canReview=current.canComment=current.watching=false;
        break;
    }
    current.revision=revision();
    return structuredClone(current);
  }
  return {
    async list(kind,signal) {
      signal.throwIfAborted();
      scope(kind);
      await Promise.resolve();
      signal.throwIfAborted();
      const summaries:Summary[]=[];
      for(const item of items.values()) {
        if(item.kind!==kind) continue;
        const {number,title,author,state,labels,checks,conflict,commentCount,thread,watching}=item;
        summaries.push({kind,number,title,author,state,labels:[...labels],checks,conflict,commentCount,thread,watching});
      }
      return summaries;
    },
    async read(number,signal) {
      signal.throwIfAborted();
      kindOf(number);
      await Promise.resolve();
      signal.throwIfAborted();
      const item=items.get(number);
      check(item,404);
      return structuredClone(item);
    },
    async act(detail,input) {
      // No yield between comparing the expected head and publishing a new revision.
      const {current,action}=authorize(items.get(detail?.number),detail,input);
      return apply(current,action);
    },
  };
}
