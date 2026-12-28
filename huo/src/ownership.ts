type Notify = (name:string)=>void;
type Start = (publish:Notify)=>()=>void;

const changes = new Set(["ready","tasks","marks","approvals","chats","pulse","down","refresh","idle"]);

// Each visible interval owns a separate request. A grant, channel message or
// stream callback left over from an earlier interval cannot reach the new one.
function join(view:typeof window, key:string, signal:AbortSignal, start:Start, receive:Notify) {
  let channel:BroadcastChannel | undefined;
  const active = ()=>!signal.aborted && !view.document.hidden;
  function publish(name:string) {
    if (!active() || !changes.has(name)) return;
    channel?.postMessage(name);
    receive(name);
  }
  let entered = false;
  function lead() {
    if (!active()) return;
    entered = true;
    const stop = start(publish);
    // start can publish synchronously, and the receiver can leave the page.
    if (signal.aborted) return stop();
    return new Promise<void>(release=>{
      signal.addEventListener("abort",()=>{
        try { stop(); } finally { release(); }
      },{once:true});
    });
  }
  function closeChannel() {
    channel?.close();
    channel = undefined;
  }
  function fallback(error:unknown) {
    if (entered) throw error; // A transport failure must never start a second stream.
    if (!active()) return;
    closeChannel();
    console.warn("Stream sharing unavailable. Using a visible-tab connection.");
    lead();
  }
  try {
    const locks = view.navigator.locks;
    if (locks && view.BroadcastChannel && view.location?.protocol!=="file:") {
      channel = new view.BroadcastChannel(key);
      signal.addEventListener("abort",closeChannel,{once:true});
      channel.onmessage = ({data})=>{
        if (active() && changes.has(data)) receive(data);
      };
      void locks.request(key,{signal},lead).catch(fallback);
      return;
    }
  } catch (error) {
    // Some profiles expose both APIs but deny access to storage or locks.
    fallback(error);
    return;
  }
  lead();
}

// One visible tab opens the stream for this resource. Only invalidation names
// cross tabs. Each tab reads its own data using its own current permissions.
export function ownStream(name:string, start:Start, receive:Notify, onVisibility?:(visible:boolean)=>void) {
  const view = window;
  const key = "huo-pilot-v1:" + name;
  let suspended = false;
  let visible:boolean | undefined;
  let current:AbortController | undefined;
  function update() {
    const next = !suspended && !view.document.hidden;
    if (visible === next) return;
    visible = next;
    const previous = current;
    const interval = current = next ? new AbortController() : undefined;
    previous?.abort();
    if (current !== interval) return;
    onVisibility?.(next);
    if (interval && !interval.signal.aborted) join(view,key,interval.signal,start,receive);
  }
  const hide = ()=>{suspended = true; update();};
  const show = ()=>{suspended = false; update();};
  view.document.addEventListener("visibilitychange",update);
  view.addEventListener("pagehide",hide);
  view.addEventListener("pageshow",show);
  update();
  return ()=>{
    view.document.removeEventListener("visibilitychange",update);
    view.removeEventListener("pagehide",hide);
    view.removeEventListener("pageshow",show);
    current?.abort();
    current = undefined;
  };
}
