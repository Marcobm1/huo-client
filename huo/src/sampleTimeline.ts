// Generate only the requested rows. Keep this archive aligned with the loopback fixture.
export function earlierCount(id:string) {
  return id === "pilot-a" ? 1200 : 0;
}

const reviews = [
  ["How does map {} look at half size?", "The coast remains clear. The smallest labels need more space."],
  ["Are the rivers on map {} easy to follow?", "Yes. The longest river now runs uninterrupted from the hills to the bay."],
  ["What changed on map {}?", "The key is closer to the border.\n\nThat leaves more room for the islands."],
  ["Which route should we highlight on map {}?", "Mark the footpath between the two headlands."],
];

function earlierText(id:number) {
  if (id === 1) return "Where did we put the amber lighthouse?";
  if (id === 2) return "The opening illustration is on the first page of the atlas.";
  const number = Math.ceil(id / 2);
  const [prompt, answer] = reviews[(number - 2) % reviews.length];
  return id % 2 ? prompt.replace("{}", String(number)) : answer;
}

export function findEarlier(id:string, needle:string) {
  for (let n = earlierCount(id); n > 0; n--) {
    const text = earlierText(n);
    if (text.toLowerCase().includes(needle)) return text;
  }
}

export function samplePage(id:string, recent:string[], updated:number, before?:number) {
  const count = earlierCount(id);
  const total = count + recent.length;
  if (before !== undefined && (!Number.isSafeInteger(before) || before <= 0 || before > total)) {
    throw new Error("Invalid sample cursor");
  }
  const first = before === undefined ? count + 1 : Math.max(1, before - 100);
  const last = before === undefined ? total : before - 1;
  return Array.from({length:last - first + 1}, (_,i)=>{
    const key = first + i;
    return {
      id:key, role:key % 2 ? "user" : "assistant",
      content:key <= count ? earlierText(key) : recent[key - count - 1],
      created_at:updated - (total - key) * 30,
    };
  });
}
