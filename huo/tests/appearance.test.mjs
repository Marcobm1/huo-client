import test from "node:test";
import assert from "node:assert/strict";
import {appearanceKey, defaults, load, palettes, resolve, validated} from "../src/preferences.ts";

const read = values => key => values[key] ?? null;

test("fresh devices use the neutral palette and follow the system", () => {
  const prefs = load(read({}),true);
  assert.deepEqual(prefs,defaults);
  assert.deepEqual(resolve(prefs,true),{dark:true,look:"neutral"});
  assert.deepEqual(resolve(prefs,false),{dark:false,look:"neutral"});
});

test("recognize existing Huo choices, including the empty Paper value", () => {
  for (const palette of palettes.slice(1)) {
    const old = {"baton-look":palette === "huo" ? "" : palette, "baton-look-dark":"huo",
      "baton-type":JSON.stringify({chat:"xl",ui:"l",wide:"xl",font:"own",still:"yes",recall:"off"})};
    const prefs = load(read(old),true);
    assert.deepEqual(resolve(prefs,false),{look:palette,dark:false});
    assert.deepEqual(resolve(prefs,true),{look:"huo",dark:true});
    assert.deepEqual(prefs,{...defaults,palette,night:"huo",chat:"xl",ui:"l",wide:"xl",font:"own",still:"yes"});
  }
  assert.equal(load(read({"baton-theme":"auto"}),true).palette,"huo");
  assert.equal(load(read({"baton-look":"plum"}),false).palette,"neutral");
});

test("read only the new entry after a choice and discard all unexpected fields", () => {
  const prefs = load(key => {
    assert.equal(key,appearanceKey);
    return JSON.stringify({mode:"light",palette:"mist",night:"plum",ui:"100vw",still:true,unknown:"unused"});
  },true);
  assert.deepEqual(prefs,{...defaults,mode:"light",palette:"mist",night:"plum"});
  assert.deepEqual(resolve(prefs,true),{dark:false,look:"mist"});
  assert.deepEqual(resolve({...prefs,mode:"dark"},false),{dark:true,look:"plum"});
  assert.deepEqual(validated(null),defaults);
  assert.deepEqual(validated({mode:"bad",palette:"url()",contrast:"bold"}),defaults);
});
