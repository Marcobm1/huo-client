import {ScheduleFailure,type SchedulePlan,type ScheduleData,type ScheduleRequest,type ScheduleSource} from "./debateSchedules.ts";
import {RevisionBook} from "./revisionBook.ts";

export class ScheduleBook extends RevisionBook<ScheduleRequest,ScheduleData,"dhChanged"|"dhError"> {
  draft?:SchedulePlan;
  constructor(source:ScheduleSource){
    super({source,channel:"debate-schedules",read:{action:"read"},reset:()=>{this.draft=undefined;},
      failure:e=>e instanceof ScheduleFailure && e.status===409 ? "dhChanged" : "dhError"});
  }
}
