import type {Message} from "./adapter";

// Match once per message. Positions in this array are independent of virtual rows and sparse IDs.
export function findRows(messages:readonly Message[], query:string) {
  const needle = query.trim().toLowerCase();
  const matches:number[] = [];
  if (needle) messages.forEach((message,index)=>{
    if (message.text.toLowerCase().includes(needle)) matches.push(index);
  });
  return matches;
}

export function messageRange(messages:readonly Message[], first:string, last:string) {
  if (!/^\d+$/.test(first) || !/^\d+$/.test(last)) return [];
  const start = Number(first), end = Number(last);
  if (start < 1 || start > end || end > messages.length) return [];
  return messages.slice(start-1,end);
}

export function selectedText(messages:readonly Message[]) {
  return messages.map(message=>message.text).join("\n\n");
}

// Queue one short utterance at a time. Avoid splitting surrogate pairs and prefer a word boundary.
export function* speechChunks(messages:readonly Message[]) {
  for (const {text} of messages) {
    let start = 0;
    while (start < text.length) {
      let end = Math.min(start+220,text.length);
      if (end < text.length) {
        const space = start + text.slice(start,end).lastIndexOf(" ");
        if (space > start+100) end = space;
        else if (text.charCodeAt(end) >= 0xdc00 && text.charCodeAt(end) <= 0xdfff) end--;
      }
      const chunk = text.slice(start,end).trim();
      if (chunk) yield chunk;
      start = end;
    }
  }
}

export function localVoice(voices:SpeechSynthesisVoice[], language:string) {
  const local = voices.filter(voice=>voice.localService === true);
  const preferred = language.toLowerCase();
  return local.find(voice=>voice.lang.toLowerCase() === preferred)
    ?? local.find(voice=>voice.lang.toLowerCase().split("-")[0] === preferred.split("-")[0])
    ?? local.find(voice=>voice.default) ?? local[0];
}
