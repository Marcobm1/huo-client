import {providers} from "./models.ts";
import {sampleCatalogue} from "./sampleModels.ts";

export type Participant = {provider:string;model:string;effort?:string};
export type Proposal = {
  topic:string;
  people:Participant[];
  slots:number;
  complete:boolean;
  settings:{mode?:"council"|"open_floor";rounds?:number;turns?:number;moderator?:number};
  context_needed:boolean;
  timing:boolean;
  unmatched:boolean;
};

// HX-143 in Baton checks only the beginning of the owner's draft. Keep questions
// about debates and mentions in the middle of a message on the normal chat path.
const starts = [
  /^\/debate(?=$|\s|:)/iu,
  /^(?:haz(?:me)?|crea|créame|inicia|lanza|monta|organiza|quiero(?:\s+(?:hacer|crear|iniciar|lanzar|organizar))?)\s+(?:(?:un|el)\s+)?debate(?=$|\s|:)/iu,
  /^quiero que (?:me )?(?:inicies|hagas|crees|organices|lances)\s+(?:(?:un|el)\s+)?debate(?=$|\s|:)/iu,
  /^(?:pon a debatir a|haz que debatan|quiero que debatan)\s+/iu,
  /^(?:start|create|run|launch|set up)\s+(?:(?:a|the)\s+)?(?:model\s+)?debate(?=$|\s|:)/iu,
];
const drafts = [
  /^(?:prepara|prepárame|abre|quiero abrir|quiero preparar|quiero que (?:me )?(?:prepares|abras))\s+(?:(?:un|el)\s+)?debate(?=$|\s|:)/iu,
  /^(?:open|prepare)\s+(?:(?:a|the)\s+)?(?:model\s+)?debate(?=$|\s|:)/iu,
  /^debate(?=$|\s+(?:entre|con|between|with)\s)/iu,
  /^(?:¿?(?:me\s+)?(?:puedes|podr[ií]as)\s+(?:crear|hacer|abrir|iniciar|organizar)(?:me)?|me gustar[ií]a(?:\s+(?:hacer|crear|abrir|iniciar|organizar))?)\s+(?:(?:un|el)\s+)?debate(?=$|\s|:|\?)/iu,
  /^(?:can|could|would) you (?:start|create|run|open|prepare)\s+(?:(?:a|the)\s+)?(?:model\s+)?debate(?=$|\s|:|\?)/iu,
];

export function debateIntent(value:string):{words:string;review:boolean}|undefined {
  const text = value.trim().replace(/^(?:por favor|please),?\s+/iu, "");
  for (const pattern of [...starts, ...drafts]) {
    const prefix = text.match(pattern);
    if (!prefix) continue;
    let words = text.slice(prefix[0].length).trim();
    if (text.startsWith("¿") && !words.includes("¿")) words = words.replace(/\?$/, "").trim();
    return {words:words === "?" ? "" : words, review:drafts.includes(pattern)};
  }
}

const withPeople = /^(?:entre|con|between|with)\s+(?:(?:(?:los|the)\s+)?(?:modelos(?: de ia)?|(?:ai )?models)\s+)?/iu;
const count = /^(?:(?:entre|con|de|between|with)\s+)?(?:(?:los|the)\s+)?(?:(dos|tres|cuatro|two|three|four|[234])\s+)?(?:modelos(?: de ia)?|(?:ai )?models)(?=$|[:,]|\s+(?:sobre|para|acerca de|about|on|entre|with)\b)[:,]?\s*/iu;
const slots:Record<string,number> = {dos:2, two:2, 2:2, tres:3, three:3, 3:3, cuatro:4, four:4, 4:4};
const about = /^(?:sobre|acerca de|para|about|on)\s+/iu;
const divider = /(?<!\S)(?:sobre|acerca de|para|about|on)\s+|:\s+|\n/iu;
const trailingList = /(?<=\s)(?:con|with)\s+/giu;
const separator = /[,;+](?:\s+(?:y|e|and)(?=\s))?|(?<=\s)(?:y|e|and|vs\.?)(?=\s)/iu;
const format = /^(?:(?:de|en|con|for)\s+)?(\d{1,2})\s+(rondas?|rounds?|turnos?|turns?)\b[,:]?\s*/iu;
const moderator = /,?\s(?:moderad[oa] por|modera|moderated by|moderator)\s+(.+)$/iu;

function compact(value:string) {
  return value.trim().replace(/\s+/gu, " ");
}
function plain(value:string) {
  return compact(value.normalize("NFKC").toLowerCase().replaceAll("-", " ")).replace(/^@+/, "");
}

// Resolve names against the same enabled sample models as the picker. A provider
// with several options is only a hint. "Local" can mean two different things.
const families = providers.map(provider=>({
  provider,
  aliases:provider === "claude-code" ? ["claude", "claude code"] : [provider],
  models:sampleCatalogue(provider).filter(model=>!model.disabled),
}));

function choice(value:string):Participant|undefined {
  const name = plain(value);
  if (!name) return;
  const hits:Participant[] = [];
  for (const {provider, aliases, models} of families) {
    if (aliases.includes(name)) hits.push({provider, model:models.length === 1 ? models[0].id : ""});
    for (const {id, label} of models) {
      const match = [plain(id), plain(label)].some(model=>name === model ||
        aliases.some(alias=>name === alias + " " + model || name === alias + ":" + model));
      if (match) hits.push({provider, model:id});
    }
  }
  if (hits.length === 1) return hits[0];
}

// Use Unicode word boundaries so a phrase starting with "última" also matches.
const context = [
  /(?<![\p{L}\d_])(?:esto|lo anterior|lo que hablamos|lo que acabamos de|(?:este|mi|el) (?:chat|proyecto|repo|código)|esta (?:conversación|carpeta))(?![\p{L}\d_])/iu,
  /(?<![\p{L}\d_])(?:(?:la |tu )?(?:[úu]ltima|anterior) respuesta|lo que (?:dijiste|has dicho))(?![\p{L}\d_])/iu,
  /\b(?:the above|our discussion|(?:last|previous) (?:message|answer|reply)|(?:this|my|our) (?:chat|project|repo|code|folder))\b|^this[.? !]*$/iu,
];
const timing = [
  /\b(?:\d{1,2}:\d{2}|\d{1,2}\s?(?:am|pm|h)|\d{1,4}[-/]\d{1,2}[-/]\d{1,4})\b/iu,
  /\b(?:a las? (?:\d{1,2}|una|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|once|doce)|dentro de|en (?:\d+|una?|dos|tres|media) (?:minutos?|horas?|d[ií]as?))\b/iu,
  /\b(?:m[aá]s tarde|esta (?:tarde|noche)|hoy|ma[ñn]ana|lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|cada (?:hora|d[ií]a|semana))\b/iu,
  /\b(?:(?:el|para el) \d{1,2} de|la semana que viene|el mes que viene|at \d{1,2}|in (?:\d+|an?|one|two|three) (?:minutes?|hours?|days?))\b/iu,
  /\b(?:later|tonight|today|tomorrow|this (?:morning|evening|afternoon)|monday|tuesday|wednesday|thursday|friday|saturday|sunday|next (?:week|month)|every (?:hour|day|week))\b/iu,
];
const review = [
  /\b(?:no|nunca|sin|antes|luego|despu[eé]s|cuando|espera|solo|sólo|si|pero|todav[ií]a|primero|permiso|confirmaci[oó]n|aprobaci[oó]n|preg[uú]ntame|conf[ií]rmame|p[ií]deme|hasta que|salvo que)\b/iu,
  /\b(?:don['’]t|not|never|unless|without|before|after|when|wait|only|if|but|yet|first|ask me|confirm(?:ation)?|permission|approval|until|once|provided|hold off|pause)\b/iu,
  /\b(?:rondas?|turnos?|modera(?:dor)?|rounds?|turns?|moderator|open floor|turno libre)\b/iu,
];

function splitTopic(text:string) {
  const subject = text.replace(about, "");
  const head = text.replace(withPeople, "");
  if (!about.test(text)) {
    const split = divider.exec(head);
    if (split) return {lineup:head.slice(0, split.index), topic:head.slice(split.index + split[0].length)};
    if (head !== text || choice(text)) return {lineup:head, topic:""};
  }
  // "Compare X with Y" can be the subject. A trailing list always needs review.
  const tail = [...subject.matchAll(trailingList)].at(-1);
  if (tail) return {lineup:subject.slice(tail.index + tail[0].length), topic:subject.slice(0, tail.index), trailing:true};
  if (!about.test(text) && separator.test(text)) return {lineup:text, topic:""};
  return {lineup:"", topic:subject};
}

// Mirrors baton/chat_debate.py. A complete proposal still requires an explicit
// start command and the caller's checks on linked prompts and chat permissions.
export function unpackDebate(words:string):Proposal {
  const original = words.trim().replace(/^:+/, "").trim();
  let text = original;
  const settings:Proposal["settings"] = {};
  const length = format.exec(text);
  if (length) {
    const n = Number(length[1]);
    if (/^r/i.test(length[2]) && n <= 3) {
      settings.mode = "council";
      settings.rounds = n;
    } else if (/^t/i.test(length[2]) && n >= 2 && n <= 30) {
      settings.mode = "open_floor";
      settings.turns = n;
    }
    if (settings.mode) text = text.slice(length[0].length).trim();
  }
  const generic = count.exec(text);
  const requested = generic?.[1] ? slots[generic[1].toLowerCase()] : 0;
  if (generic) text = text.slice(generic[0].length).trim();

  const split = splitTopic(text);
  let lineup = split.lineup.trim();
  const chair = moderator.exec(lineup);
  if (chair) lineup = lineup.slice(0, chair.index);
  // One extra entry detects overflow without allocating a row per separator.
  const names = lineup ? lineup.split(separator, 5) : [];
  const people = names.map(choice).filter(person=>person !== undefined);
  let uncertain = names.length > 4 || names.length !== people.length;
  if (chair) {
    const person = choice(chair[1]);
    const index = person ? people.findIndex(item=>item.provider === person.provider && item.model === person.model) : -1;
    if (index >= 0 && index < 4) settings.moderator = index;
    else uncertain = true;
  }
  let topic = uncertain ? original : split.topic.trim();
  if (split.trailing && people.length < 2 && !uncertain) topic = text.replace(about, "").trim();
  const subject = compact(topic);
  const intent = compact(original);
  const context_needed = context.some(pattern=>pattern.test(subject));
  const delayed = timing.some(pattern=>pattern.test(intent));
  const needsReview = compact(lineup + " " + topic);
  const exact = new Set(people.filter(p=>p.model && (p.provider !== "opencode" || p.model.startsWith("opencode-go/")))
    .map(p=>p.provider + ":" + p.model));
  const complete = !uncertain && !split.trailing && !context_needed && !delayed &&
    (!requested || requested === people.length) && !review.some(pattern=>pattern.test(needsReview)) &&
    people.length >= 2 && people.length === exact.size && topic.length > 0 && original.length <= 12000;
  return {topic, people:people.slice(0, 4), slots:requested, complete, settings, context_needed,
    timing:delayed, unmatched:uncertain && people.length > 0};
}
