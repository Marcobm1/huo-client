import type {useLabels} from "./controlsContext";
import {LearningFailure,type Data,type LearningRequest,type LearningSource,type Lesson,type Reading} from "./learningWorkspace";
import {RevisionBook} from "./revisionBook";

type Labels=ReturnType<typeof useLabels>;
type Issue="lnError"|"lnChanged"|"lnFull";
export type Page={book:LearningBook;data:Data;blocked:boolean;open:(id?:string)=>void};
export const units=["lists","copies","mean","median"] as const;
export const subjects=["python","statistics"] as const;
export type Subject=typeof subjects[number];
export function subjectOf(id:Lesson):Subject {
  return id==="lists" || id==="copies"?"python":"statistics";
}
export function subjectTitle(t:Labels,id:Subject) {
  return id==="python"?t.lnPython:t.lnStatistics;
}

export class LearningBook extends RevisionBook<LearningRequest,Data,Issue> {
  notes=new Map<string,{base:string;text:string}>();
  draft={title:"",text:""};
  code="";
  search="";
  constructor(source:LearningSource){
    super({source,channel:"learning",read:{action:"read"},reset:()=>{
      this.notes.clear();
      this.draft={title:"",text:""};
      this.code=this.search="";
    },failure:e=>e instanceof LearningFailure && e.status===409?"lnChanged":
      e instanceof LearningFailure && e.status===422?"lnFull":"lnError"});
  }
}

export function readingText(t:Labels,row:Reading){
  switch(row.id) {
    case "p1":return {title:t.lnSeedOne,text:t.lnSeedOneA+"\n\n"+t.lnSeedOneB,lesson:"copies" as const};
    case "p2":return {title:t.lnSeedTwo,text:t.lnSeedTwoA+"\n\n"+t.lnSeedTwoB,lesson:"median" as const};
    default:return {title:row.title,text:row.text,lesson:undefined};
  }
}

export function lesson(t:Labels,id:Lesson){
  const copy={
    lists:{title:t.lnLists,intro:t.lnListsIntro,text:t.lnListsText,question:t.lnListsAsk,
      why:t.lnListsWhy,hint:t.lnListsHint,example:t.lnListsMore,
      code:"weights = [8, 3, 5]\nweights[1]",options:["8","3","5"]},
    copies:{title:t.lnCopies,intro:t.lnCopiesIntro,text:t.lnCopiesText,question:t.lnCopiesAsk,
      why:t.lnCopiesWhy,hint:t.lnCopiesHint,example:t.lnCopiesMore,
      code:"weights = [8, 3, 5]\nvan = weights[:]\nvan.append(7)",options:["4","2","3"]},
    mean:{title:t.lnMean,intro:t.lnMeanIntro,text:t.lnMeanText,question:t.lnMeanAsk,
      why:t.lnMeanWhy,hint:t.lnMeanHint,example:t.lnMeanMore,
      code:"(2 + 4 + 12) / 3",options:["6","4","18"]},
    median:{title:t.lnMedian,intro:t.lnMedianIntro,text:t.lnMedianText,question:t.lnMedianAsk,
      why:t.lnMedianWhy,hint:t.lnMedianHint,example:t.lnMedianMore,
      code:"sorted([60, 2, 4])",options:["2","4","22"]},
  };
  return copy[id];
}
