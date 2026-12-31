import type {Data,Operation} from "./machineWorkspace";
export type ProcessRow={pid:number;depth:number;childPids:number[];name:string;command:string;cpu:number;ram:number};
export function processes(worker:boolean):ProcessRow[] {
  return [
    {pid:410,depth:0,childPids:worker?[512,614]:[512],name:"Huo",command:"huo serve",cpu:4,ram:186},
    {pid:512,depth:1,childPids:[],name:"Web",command:"huo web",cpu:2,ram:94},
    ...worker?[{pid:614,depth:1,childPids:[],name:"Indexer",command:"huo index Atlas",cpu:12,ram:232}]:[],
  ];
}
export const actions={
  stop:["mcStop","mcStopInfo"],clean:["mcClean","mcClearInfo"],
  enableTool:["mcEnableTool","mcSearchInfo"],disableTool:["mcDisableTool","mcSearchInfo"],
  enableMcp:["mcEnableMcp","mcMcpInfo"],disableMcp:["mcDisableMcp","mcMcpInfo"],
} as const satisfies Record<Operation,readonly [string,string]>;

export type PanelProps={data:Data;busy:boolean;prepare:(operation:Operation)=>void};
export type Bucket={startedAt:string;avgCpuPercent:number;maxCpuPercent:number;ioReadBytes:number;ioWriteBytes:number};

// One deterministic hour ending at noon. Roll the same minute samples into
// five-minute buckets so the two ranges agree on totals and peaks.
export function history(minutes:15|60):Bucket[]{
  const rows:Bucket[]=[];
  const step=minutes===15?1:5;
  for(let i=60-minutes;i<60;i+=step){
    const cpu=Array.from({length:step},(_,j)=>6+((i+j)*7%17));
    const read=cpu.reduce((n,x)=>n+x%7+1,0);
    const write=cpu.reduce((n,x)=>n+x%4+1,0);
    rows.push({startedAt:"11:"+String(i).padStart(2,"0"),
      avgCpuPercent:Math.round(cpu.reduce((n,x)=>n+x,0)/step),maxCpuPercent:Math.max(...cpu)+4,
      ioReadBytes:read*1048576,ioWriteBytes:write*1048576});
  }
  return rows;
}

export function usage(cache:boolean){
  const previews=cache?128:0,projects=640,sessions=128;
  const used=projects+sessions+previews;
  return {previews,projects,sessions,used,free:1024-used};
}
