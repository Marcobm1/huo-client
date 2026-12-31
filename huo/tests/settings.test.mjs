import test from "node:test";
import assert from "node:assert/strict";
import {bindingMap,chord,ariaShortcut,shortcutDefaults} from "../src/shortcutMap.ts";
import {searchSettings} from "../src/source/settingsSearch.ts";

test("stored keys admit only a complete one-to-one navigation map",()=>{
  assert.deepEqual(bindingMap(shortcutDefaults),shortcutDefaults);
  const updated={...shortcutDefaults,sidebar:"Alt+M"};
  const result=bindingMap(updated);
  updated.sidebar="Ctrl+B";
  assert.equal(result.sidebar,"Alt+M");
  for(const entry of [null,{},[],{...shortcutDefaults,exec:"Alt+T"},
      {...shortcutDefaults,quick:"Alt+P"},{...shortcutDefaults,sidebar:"Ctrl+S"},
      {...shortcutDefaults,inbox:["Alt+X"]},{...shortcutDefaults,chat:"c"}]){
    assert.throws(()=>bindingMap(entry));
  }
});

test("capture skips composition, repeat and mixed modifiers",()=>{
  const base={altKey:false,metaKey:false,shiftKey:false,ctrlKey:true,key:"k",code:"KeyK"};
  assert.equal(chord(base),"Ctrl+K");
  assert.equal(chord({...base,metaKey:true,ctrlKey:false}),"Ctrl+K");
  assert.equal(chord({...base,altKey:true,ctrlKey:false,key:"ł",code:"KeyL"}),"Alt+L");
  for(const patch of [{isComposing:true},{repeat:true},{shiftKey:true},{metaKey:true},{altKey:true},{ctrlKey:false},{key:"w"}]){
    assert.equal(chord({...base,...patch}),undefined);
  }
  assert.equal(ariaShortcut("Ctrl+K"),"Control+K Meta+K");
  assert.equal(ariaShortcut("Alt+I"),"Alt+I");
});

test("settings search ranks exact translated names and requires every term",()=>{
  const en={access:"Access",pair:"Pair device",roles:"Access levels",read:"Read only"};
  const es={access:"Acceso",pair:"Vinculación",roles:"Niveles",read:"Solo lectura"};
  const items=[{title:"roles",section:"access",searchTerms:["read"]},
    {title:"pair",section:"access"},{title:"access",section:"access"}];
  const search=query=>searchSettings(query,items,k=>en[k],k=>es[k]).map(item=>item.title);
  assert.deepEqual(search(" ACCESO "),["access","roles","pair"]);
  assert.deepEqual(search("Vinculacion"),["pair"]);
  assert.deepEqual(search("device acceso"),["pair"]);
  assert.deepEqual(search("solo niveles"),["roles"]);
  assert.deepEqual(search("solo device"),[]);
  assert.deepEqual(search("  "),[]);
});
