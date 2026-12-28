import {Editor, type JSONContent} from "@tiptap/core";
import {EditorState,TextSelection} from "@tiptap/pm/state";
import {editorAttributes, richExtensions, pastePrompt} from "./source/ComposerPromptEditorTiptap";
import {
  buildDocJson, flatToMarkdown, markdownToFlat, pmToFlat, flatToPm,
  serializeEditorDoc, serializeSelection,
} from "./source/richTextDoc";
import {markAsClipboardEdit} from "./source/undoGrouping";
import {convertCodeFenceOnEnter,exitCodeBlockOnClosingFence,exitCodeBlockOnTrailingBlankLines,
  indentedNewlineInCodeBlock} from "./source/codeBlock";

export type BufferState = {value:string;start:number;end:number};
const documentFor = (text:string)=>buildDocJson(text,()=>null) as JSONContent;

export function readSelection(editor:Editor,slot:BufferState) {
  const {doc,selection}=editor.state;
  const map=serializeEditorDoc(doc);
  slot.start=flatToMarkdown(map,pmToFlat(map,selection.from));
  slot.end=flatToMarkdown(map,pmToFlat(map,selection.to));
}

// A successful send or replacing a conflicted draft starts a fresh undo
// history. Keep the EditorView itself mounted through that transition.
export function replaceDocument(editor:Editor,text:string) {
  const {schema,plugins}=editor.state;
  const doc=schema.nodeFromJSON(documentFor(text));
  editor.view.updateState(EditorState.create({schema,plugins,doc,selection:TextSelection.atEnd(doc)}));
}

export function insertText(editor:Editor,value:string) {
  if (editor.state.selection.$from.parent.type.spec.code) {
    editor.view.dispatch(markAsClipboardEdit(editor.state.tr.insertText(value),"paste"));
    return;
  }
  pastePrompt(editor,value);
}

export function createEditor(element:HTMLElement,label:string,slot:BufferState,update:(value:string)=>void,
  trigger:(query:string|null)=>void) {
  const editor:Editor=new Editor({
    element, extensions:richExtensions, injectCSS:false, enablePasteRules:false,
    content:documentFor(slot.value),
    editorProps:{
      attributes:{...editorAttributes,"aria-label":label,"data-workspace-focus-default":"",
        dir:"auto",spellcheck:"false",autocapitalize:"sentences"},
      handleKeyDown(view,event) {
        if (event.key!=="Enter" || event.ctrlKey || event.metaKey || event.altKey ||
            event.isComposing || view.composing || event.keyCode===229) return false;
        const {state,dispatch}=view;
        return convertCodeFenceOnEnter(state,dispatch) || exitCodeBlockOnClosingFence(state,dispatch) ||
          exitCodeBlockOnTrailingBlankLines(view) || indentedNewlineInCodeBlock(state,dispatch) ||
          (event.shiftKey && editor.commands.splitBlock());
      },
      clipboardTextSerializer(_slice,view) {
        const {selection,doc}=view.state;
        return serializeSelection(doc,selection.from,selection.to);
      },
    },
    onSelectionUpdate({editor}) {
      const {empty,$from}=editor.state.selection;
      const prefix=empty && !$from.parent.type.spec.code
        ? $from.parent.textBetween(Math.max(0,$from.parentOffset-256),$from.parentOffset,"","\uFFFC") : "";
      trigger(editor.isFocused && !editor.view.composing ? /(?:^|\s)([@/][^\s"@]*)$/.exec(prefix)?.[1]??null : null);
    },
    onUpdate({editor,transaction}) {
      if (transaction.docChanged) update(serializeEditorDoc(editor.state.doc).value);
    },
  });
  const doc=editor.state.doc;
  const map=serializeEditorDoc(doc);
  const position=(offset:number)=>Math.min(doc.content.size,flatToPm(map,markdownToFlat(map,offset)));
  editor.commands.setTextSelection({from:position(slot.start),to:position(slot.end)});
  return editor;
}
