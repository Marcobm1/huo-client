import test from "node:test";
import assert from "node:assert/strict";
import {debateIntent, unpackDebate} from "../src/debateIntent.ts";

const pair = [{provider:"codex", model:"Astra"}, {provider:"claude-code", model:"Sonnet"}];

test("only leading debate commands in the composer's draft can request an immediate start",()=>{
  for (const prefix of ["/debate", "Por favor, créame un debate", "Quiero que me organices un debate",
    "Pon a debatir a", "Haz que debatan", "Please start a model debate", "Set up a debate"]) {
    assert.deepEqual(debateIntent("  "+prefix+" Astra, Sonnet: SQLite  "), {words:"Astra, Sonnet: SQLite", review:false});
  }
  assert.deepEqual(debateIntent("/DEBATE"), {words:"", review:false});
  for (const text of ["", "¿Cómo puedo iniciar un debate?", "How do I start a debate?", "/debates",
    "Debate reports", "Don't start a debate", "Example\n/debate Astra, Sonnet: SQLite"]) {
    assert.equal(debateIntent(text), undefined, text);
  }
});

test("questions and preparations always ask for review, even with exact choices",()=>{
  for (const text of ["¿Puedes crear un debate entre Astra y Sonnet sobre SQLite?",
    "Me gustaría un debate con Astra y Sonnet sobre SQLite", "Prepara un debate con Astra y Sonnet sobre SQLite",
    "Debate between Astra and Sonnet about SQLite", "Could you run a debate with Astra and Sonnet about SQLite",
    "Open the debate Astra, Sonnet: SQLite", "Prepare a model debate Astra, Sonnet: SQLite"]) {
    const intent = debateIntent(text);
    assert.ok(intent.review, text);
    const plan = unpackDebate(intent.words);
    assert.equal(plan.topic, "SQLite");
    assert.ok(plan.complete);
  }
  assert.deepEqual(debateIntent("¿Puedes crear un debate?"), {words:"", review:true});
  assert.equal(debateIntent("¿Puedes crear un debate sobre ¿Qué ruta?").words, "sobre ¿Qué ruta?");
});

test("exact enabled names preserve order, infer no effort and accept explicit settings",()=>{
  for (const words of ["con @Astra y Claude Sonnet sobre SQLite", "with the models Codex Astra and Sonnet about SQLite",
    "Astra vs. Sonnet: SQLite", "Codex:Astra + Claude Code:Sonnet\nSQLite", ": ASTRA, sonnet: SQLite"]) {
    assert.deepEqual(unpackDebate(words), {topic:"SQLite", people:pair, slots:0, complete:true, settings:{},
      context_needed:false, timing:false, unmatched:false}, words);
  }
  const council = unpackDebate("de 2 rondas entre Astra y Sonnet, modera Sonnet sobre ¿Qué ruta?");
  assert.deepEqual(council.settings, {mode:"council", rounds:2, moderator:1});
  assert.equal(council.topic, "¿Qué ruta?");
  assert.ok(council.complete);
  const floor = unpackDebate("for 5 turns with Astra-mini, Opus, Neon, and Orbit about SQLite version 3.5");
  assert.deepEqual(floor.settings, {mode:"open_floor", turns:5});
  assert.deepEqual(floor.people.map(p=>p.model), ["Astra-mini", "Opus", "Neon", "opencode-go/orbit"]);
  assert.ok(floor.complete);
  assert.ok(unpackDebate("Ember 7B, Flash: SQLite").complete);
});

test("generic counts and provider hints leave the model choice open",()=>{
  for (const [words, topic, slots] of [["con tres modelos de IA sobre las rutas", "las rutas", 3],
    ["with four models: offline maps", "offline maps", 4], ["entre 2 modelos", "", 2],
    ["sobre modelos de datos", "modelos de datos", 0], ["sobre las diferencias entre Astra y Opus", "las diferencias entre Astra y Opus", 0]]) {
    const plan = unpackDebate(words);
    assert.equal(plan.topic, topic);
    assert.equal(plan.slots, slots);
    assert.deepEqual(plan.people, []);
    assert.ok(!plan.complete);
  }
  const hints = unpackDebate("entre Codex y Claude sobre el mapa");
  assert.deepEqual(hints.people, [{provider:"codex", model:""}, {provider:"claude-code", model:""}]);
  assert.ok(!hints.complete);
});

test("unknown, disabled, ambiguous, duplicate and metered choices cannot authorize a start",()=>{
  for (const words of ["", "sobre el mapa", "Astra y Sonnet", "Astra, Codex Astra: X", "Astra, Sonnet, mystery: X",
    "Astra-preview and Flash: X", "Local and Astra: X", "Astra, Sonnet, Neon, Flash, Orbit: X",
    "about the map with Astra and Sonnet", "for 31 turns with Astra and Flash about X",
    "de 8 rondas entre Astra y Opus sobre X", "Astra y Sonnet, modera Claude: SQLite",
    "Astra, Sonnet: SQLite, dos rondas", ",".repeat(11999), "Astra, Sonnet: "+"a".repeat(12000)]) {
    assert.ok(!unpackDebate(words).complete, words.slice(0, 60));
  }
  const unknown = "Astra, unknown: text to preserve";
  assert.ok(unpackDebate(unknown).unmatched);
  assert.equal(unpackDebate(unknown).topic, unknown);
  const metered = unpackDebate("Astra, ollama/local: SQLite");
  assert.deepEqual(metered.people[1], {provider:"opencode", model:"ollama/local"});
  assert.ok(!metered.complete);
});

test("time, chat context and requests for permission keep the proposal editable",()=>{
  for (const tail of ["a las 21:00", "esta tarde", "dentro de dos horas", "el martes", "en 15 minutos",
    "el 25 de enero", "2027-01-03", "el 03/01/2027", "a  las  nueve", "manana",
    "at 4pm", "at 7", "in two hours", "next week", "every Friday"]) {
    const plan = unpackDebate("Astra, Sonnet: SQLite "+tail);
    assert.ok(plan.timing && !plan.complete, tail);
  }
  for (const topic of ["este proyecto", "tu última respuesta", "última respuesta", "this chat", "the previous reply"]) {
    const plan = unpackDebate("Astra, Sonnet: "+topic);
    assert.ok(plan.context_needed && !plan.complete, topic);
  }
  for (const tail of ["pídeme permiso", "preguntame", "con mi aprobación", "hasta que diga algo",
    "ask me for permission", "on approval", "hold off", "once I confirm", "don't start yet"]) {
    assert.ok(!unpackDebate("Astra, Sonnet: SQLite, "+tail).complete, tail);
  }
});
