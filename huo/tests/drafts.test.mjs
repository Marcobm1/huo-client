import test from "node:test";
import assert from "node:assert/strict";
import {Draft} from "../src/drafts.ts";

function browser() {
  const entries = new Map();
  const storage = {
    getItem: key => entries.get(key) ?? null,
    setItem: (key, value) => entries.set(key, value),
    removeItem: key => entries.delete(key),
  };
  let time = 1000;
  return {
    entries, storage,
    open: (id = "atlas") => new Draft(id, () => storage, () => time),
    advance: ms => { time += ms; },
  };
}

test("only opted-in chats persist plain text across launches", () => {
  const {entries, open} = browser();
  entries.set("baton-draft:chat:codex:atlas", "legacy");
  const atlas = open(), other = open("other");
  assert.equal(atlas.enabled, false);
  assert.equal(atlas.text, "");
  atlas.save("temporary");
  assert.equal(entries.size, 1);
  const prompt = "  line 1\n\n二行目\n";
  assert.ok(atlas.setEnabled(true, prompt));
  assert.equal(atlas.save({text:prompt, files:["private"]}), false);
  assert.deepEqual(JSON.parse(entries.get("huo-client:draft:v1:atlas")), {at:1000, text:prompt});
  assert.equal(open().text, prompt);
  assert.equal(other.enabled, false);
  other.setEnabled(true, "separate");
  assert.ok(atlas.clear());
  assert.equal(open().text, "");
  assert.equal(open().enabled, true);
  assert.ok(atlas.save("next"));
  assert.equal(open().text, "next");
  assert.ok(atlas.setEnabled(false, "next"));
  assert.equal(entries.has(atlas.key), false);
  assert.equal(open("other").text, "separate");
  assert.equal(entries.get("baton-draft:chat:codex:atlas"), "legacy");
});

test("reopening and flushing unchanged text do not extend the seven-day lifetime", () => {
  const {open, advance, entries} = browser();
  const first = open();
  first.setEnabled(true, "old");
  advance(7 * 86400000 - 1);
  const restored = open();
  assert.equal(restored.text, "old");
  restored.save("old");
  open("other").setEnabled(true, "recent");
  advance(1);
  assert.equal(open().enabled, false);
  assert.equal(entries.has(first.key), false);
  assert.equal(open("other").text, "recent");
});

test("an edit before the storage event blocks writes and clears until explicitly resolved", () => {
  const {open} = browser();
  const first = open();
  first.setEnabled(true, "start");
  const second = open();
  second.save("foreign");
  assert.equal(first.save("mine"), false);
  assert.equal(first.conflict, true);
  assert.equal(first.clear(), false);
  assert.equal(first.setEnabled(false, ""), false);
  assert.equal(open().text, "foreign");
  assert.ok(first.resolve("theirs", "mine"));
  assert.equal(first.text, "foreign");
  assert.equal(first.conflict, false);
  second.save("another edit");
  assert.equal(first.check(), false);
  second.save("newer still");
  assert.equal(first.resolve("mine", "mine"), false);
  assert.equal(open().text, "newer still");
  assert.ok(first.resolve("mine", "mine"));
  assert.equal(open().text, "mine");
});

test("a foreign opt-in or deletion never silently replaces or resurrects a draft", () => {
  const {open, entries} = browser();
  const first = open(), second = open();
  second.setEnabled(true, "other");
  assert.equal(first.setEnabled(true, "local"), false);
  assert.equal(open().text, "other");
  assert.ok(first.resolve("theirs", "local"));
  second.setEnabled(false, "");
  assert.equal(first.check(), false);
  assert.equal(first.save("pending"), false);
  assert.equal(entries.size, 0);
  assert.ok(first.resolve("theirs", "pending"));
  assert.equal(first.enabled, false);
  assert.equal(first.text, "");
});

test("blocked storage, malformed entries and failed writes leave existing drafts safe", () => {
  const blocked = () => { throw new Error("blocked"); };
  const unavailable = new Draft("atlas", blocked);
  assert.equal(unavailable.error, true);
  assert.equal(unavailable.setEnabled(true, "local"), false);
  const {open, entries, storage} = browser();
  const draft = open();
  draft.setEnabled(true, "saved");
  const set = storage.setItem;
  storage.setItem = blocked;
  assert.equal(draft.save("changed"), false);
  assert.equal(draft.error, true);
  assert.equal(open().text, "saved");
  storage.setItem = set;
  assert.ok(draft.save("changed"));
  assert.equal(draft.error, false);
  storage.removeItem = blocked;
  assert.equal(draft.setEnabled(false, ""), false);
  assert.equal(draft.enabled, true);
  assert.equal(open().text, "changed");
  for (const raw of ["{", "null", '{"at":1000,"text":["file"]}']) {
    entries.set(draft.key, raw);
    const invalid = open();
    assert.equal(invalid.error, true);
    assert.equal(invalid.enabled, false);
    invalid.save("local");
    assert.equal(entries.get(draft.key), raw);
  }
});
