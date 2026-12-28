import type {Feed,Frame} from "./live.ts";

// Baton emits one complete event per blank line. Split after decoding so
// neither UTF-8 nor CRLF boundaries depend on the transport's chunk size.
export const networkFeed:Feed=async (cursor,signal,receive)=>{
  signal.throwIfAborted();
  const origin=globalThis.location;
  if (!origin || !["http:","https:"].includes(origin.protocol) ||
      !["127.0.0.1","localhost","[::1]"].includes(origin.hostname)) throw new Error("Expected loopback");
  const headers:Record<string,string>={Accept:"text/event-stream"};
  let url="/api/workspace/events";
  if (cursor) {
    if (!/^[\w-]{1,128}$/.test(cursor.id) || !Number.isSafeInteger(cursor.next) || cursor.next<0) {
      throw new Error("Invalid cursor");
    }
    url="/api/agents/"+cursor.id+"/events?after="+cursor.next;
    if (cursor.next>0) headers["Last-Event-ID"]=String(cursor.next-1);
  }
  const response=await fetch(url,{headers,signal,mode:"same-origin",redirect:"error",cache:"no-store",
    credentials:"omit",referrerPolicy:"no-referrer"});
  if (response.status!==200 || response.redirected || !response.body ||
      response.headers.get("content-type")?.split(";")[0].trim()!=="text/event-stream") {
    throw new Error("Stream unavailable");
  }
  signal.throwIfAborted();
  if (cursor) receive({event:"ping",data:""});
  const reader=response.body.pipeThrough(new TextDecoderStream("utf-8",{fatal:true})).getReader();
  let buffer="";
  try {
    while (!signal.aborted) {
      const {value,done}=await reader.read();
      if (done || signal.aborted) return;
      buffer+=value;
      let boundary;
      while ((boundary=/\r?\n\r?\n/.exec(buffer))) {
        if (boundary.index>1_048_576) throw new Error("Oversized stream event");
        const block=buffer.slice(0,boundary.index);
        buffer=buffer.slice(boundary.index+boundary[0].length);
        const frame:Frame={event:"message",data:""};
        const parts:string[]=[];
        for (const line of block.split(/\r?\n/)) {
          const colon=line.indexOf(":");
          if (colon<1) continue;
          const field=line.slice(0,colon),content=line.slice(colon+1).replace(/^ /,"");
          if (field==="event") frame.event=content;
          if (field==="id") frame.id=content;
          if (field==="data") parts.push(content);
        }
        if (parts.length) receive({...frame,data:parts.join("\n")});
        if (signal.aborted) return;
      }
      if (buffer.length>1_048_576) throw new Error("Oversized stream event");
    }
  } finally {
    await reader.cancel().catch(()=>{if (!signal.aborted) console.warn("Could not close the live reader");});
    reader.releaseLock();
  }
};
