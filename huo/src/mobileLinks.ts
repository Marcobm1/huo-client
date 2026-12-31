// A push can suggest a conversation. It cannot provide HTML, a command or a URL to open.
export function noticeTarget(data:unknown) {
  if(!data || typeof data!=="object" || !("type" in data) || data.type!=="huo-notice" ||
    !("notice" in data) || !data.notice || typeof data.notice!=="object")return;
  const {link,title,tag}=data.notice as Record<string,unknown>;
  if(typeof link!=="string")return;
  const chat=/^\/chat\?thread=(pilot-a|pilot-b|pilot-empty)$/.exec(link)?.[1];
  if(!chat)return;
  return {chat,title:typeof title==="string"?title.trim().slice(0,120):"",
    tag:typeof tag==="string"?tag.slice(0,120):""};
}
