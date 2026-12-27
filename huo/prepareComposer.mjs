import assert from "node:assert/strict";

// Keep the editor's schema, Markdown mapping and transaction behavior. No app
// stores, upload services, secret nodes, remote lookups or executable paste.
export function prepareComposer(source,save) {
  function between(file,begin,end) {
    const input=source.get(file);
    const start=input.indexOf(begin), stop=input.indexOf(end,start+begin.length);
    assert(start>=0 && stop>start, file+" "+begin);
    return input.slice(start,stop);
  }
  for (const file of ["richText.ts","codeFence.ts","markdownSource.ts","listContinuation.ts","codeBlock.ts","undoGrouping.ts"]) {
    save(file,source.get(file).replace('"./mentions.ts"','"../references.ts"'));
  }
  const doc = "richTextDoc.ts";
  const rich = source.get(doc)
    .replace(between(doc,'import {\n  collectComposerContextReferences','export type SkillMeta'),
      'import {collectComposerContextReferences, type ComposerContextReferenceOccurrence, composerMathRanges, markdownMathRanges} from "../references.ts";\n\n')
    .replace('"./mentions.ts"','"../references.ts"')
    .replace(between(doc,'  if (segment.type === "secret")','interface PendingItem'),"  return null;\n}\n\n")
    .replace(between(doc,"export interface SkillChipReplacement","// Run ends belong"),"");
  save(doc,rich);
  const component = "ComposerPromptEditorTiptap.tsx";
  const part=(begin,end)=>between(component,begin,end);
  const attrs=part("const editorAttributes = {",'    ...(ariaLabel').replace("className,","").replace("richText ?", "true ?");
  const extensions = [
    'import {Extension,Node,type JSONContent} from "@tiptap/core";',
    'import {AllSelection,TextSelection,Plugin,PluginKey,type EditorState} from "@tiptap/pm/state";',
    'import {Decoration,DecorationSet,type EditorView} from "@tiptap/pm/view";',
    'import {Paragraph} from "@tiptap/extension-paragraph";',
    'import StarterKit from "@tiptap/starter-kit";',
    'import {cn} from "./cn";',
    'import {ComposerMarkdownSourceExtension} from "./markdownSource";',
    'import {groupUndoByChangeKind,COMPOSER_UNDO_GROUP_DELAY,markAsCompositionReplace,type ComposerChangeKind} from "./undoGrouping";',
    'import {ComposerBlockExtensions,ComposerListExtensions,ComposerTaskItemExtension,ComposerTaskListExtension,ComposerCodeBlockExtension,ComposerCodeExtension,ComposerBoldExtension,ComposerItalicExtension,ComposerStrikeExtension,buildTiptapContent,type SkillMeta,type IsKnownModel} from "./richTextDoc";',
    'export '+attrs.replace('true ? "true" : "false"','"true"')+'};',
    part("const ComposerMentionExtension =", "  parseHTML()"),
    '  renderHTML({node}) {return ["span",{"data-composer-mention":"",contenteditable:"false"},String(node.attrs.source)];},\n});',
    part("function isComposingSelectAll", "type TiptapEditor =").replace("isMacPlatform(navigator.platform)",'/Mac/i.test(navigator.platform)'),
    part("const ComposerUndoGroupingExtension", "    ComposerTextDirectionExtension,"),
    "    ComposerMentionExtension,",
    part("    ComposerChipSelectionExtension,", "          ComposerCodeBlockExtension.extend({"),
    "          ComposerCodeBlockExtension.extend({addInputRules(){return [];}}),",
    "          ...ComposerBlockExtensions, ...ComposerListExtensions, ComposerTaskListExtension, ComposerTaskItemExtension,",
    "        ] : []),\n  ];\n}",
    'export const richExtensions = createComposerExtensions(true);',
    'import type {Editor} from "@tiptap/core";',
    'import {Fragment,Slice,type Node as ProseMirrorNode} from "@tiptap/pm/model";',
    'import {NodeSelection} from "@tiptap/pm/state";',
    'import {collapseShownMarkdownSource} from "./markdownSource";',
    'import {renumberFollowingItems} from "./richTextDoc";',
    'import {markAsClipboardEdit} from "./undoGrouping";',
    part("function insertMarkdownParagraphs(", "/** Placing the caret"),
    // Use the original open paragraph/list edges. There is no separate paste-as-new-line action.
    'export function pastePrompt(editorInstance:Editor,text:string) {',
    '  const $paste=editorInstance.state.selection.$from;',
    '  const nested=$paste.depth>1;',
    '  const skillLabelFor=()=>null, richText=true, literalText=false, literalLength=0, isKnownModel=()=>false;',
    part("      const options = { styling: richText, literalText, literalLength, isKnownModel };","      scrollTiptapCaretIntoView(editorInstance);")
      .replace("!onNewLine &&","")
      .replace(/if \(onNewLine\) \{[\s\S]*?\n              \}/,""),
    '}',
  ];
  save(component, extensions.join("\n"));
  save("ComposerAttachmentStrip.tsx",'import type {Ref} from "react";\n'+
    between("ComposerAttachmentStrip.tsx","export function ComposerAttachInput(","export function ComposerAttachButton("));
  save("editor.css",between("index.css","\n.composer-tiptap {","/* Chromium paints the caret"));
}
