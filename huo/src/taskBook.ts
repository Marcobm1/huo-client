import {TaskFailure,type TaskRequest,type TaskSnapshot,type TaskWorkspace} from "./taskWorkspace.ts";
import {RevisionBook} from "./revisionBook.ts";

export class TaskBook extends RevisionBook<TaskRequest,TaskSnapshot,"tkConflict"|"tkError"> {
  constructor(source:TaskWorkspace){
    super({source,read:{action:"read"},channel:"tasks",
      failure:cause=>cause instanceof TaskFailure && cause.status===409 ? "tkConflict" : "tkError"});
  }
}
