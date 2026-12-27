import assert from "node:assert/strict";
import {writeFileSync} from "node:fs";

// Keep the upstream frame and language/title parsing. The pilot has no editor
// host or command execution and renders plain React children inside this frame.
export function prepareRich(source,save) {
  function between(name,first,last) {
    const input=source.get(name);
    const start=input.indexOf(first), end=input.indexOf(last,start);
    assert(start>=0 && end>start, "Review rich output boundary in "+name+": "+first);
    return input.slice(start,end);
  }
  save("MarkdownCodeBlock.logic.ts",between("MarkdownCodeBlock.logic.ts",
    "const CODE_FENCE_LANGUAGE_REGEX","// Markdown reads"));
  save("MarkdownCodeBlock.tsx",[
    'import type React from "react";',
    'import {cn} from "./cn";',
    between("MarkdownCodeBlock.tsx","export function MarkdownCodeBlockFrame","function MarkdownCodeBlockTitleContent"),
    'function MarkdownCodeBlockTitleContent({fenceTitle,language}:{fenceTitle:string|null;language:string;theme:string}) {',
    '  return <span className="truncate">{fenceTitle ?? language}</span>;',
    '}',
  ].join("\n"));
  save("syntaxTokens.ts",source.get("syntaxTokens.ts"));
  const file=source.get("MarkdownFileLink.tsx").match(/const MARKDOWN_FILE_LINK_CLASS_NAME = "[^"]+";/);
  const table=source.get("MarkdownTable.tsx").match(/className="(chat-markdown-table-container)"/);
  const diagram=source.get("MermaidDiagram.tsx");
  const frame=diagram.match(/className="(chat-markdown-mermaid [^"]+)"/);
  const expand=diagram.match(/className="(block w-full cursor-zoom-in [^"]+)"/);
  assert(file && table && frame && expand);
  save("markdownStyles.ts","export "+file[0]+'\nexport const tableContainer="'+table[1]+'";'+
    '\nexport const diagramFrame="'+frame[1]+'";\nexport const expandDiagram="'+expand[1]+'";');
  const css=(start,end)=>between("index.css","\n"+start,"\n"+end);
  const rules=[
    css(".chat-markdown > :first-child {","/* The composer shows the marker"),
    css(".chat-markdown li + li {","/* GitHub-style task lists"),
    css(".chat-markdown-file-link {","/* Firefox resolves a drag"),
    css(":is(.chat-markdown, .composer-tiptap) blockquote {",".composer-tiptap blockquote {"),
    css(".chat-markdown :not(pre) > code {",".chat-markdown.user-message-markdown :not(pre) > code {"),
    css(".chat-markdown table {",".chat-markdown [data-markdown-math] {"),
    css(".chat-markdown strong {","/* Plain-text fences override"),
  ].join("\n").replaceAll(":is(.chat-markdown, .composer-tiptap)",".chat-markdown")
    .replace(",\n.composer-tiptap ul,\n.composer-tiptap ol","").replace(/\/\*[^]*?\*\//g,"");
  assert(!rules.includes(".composer-tiptap"));
  writeFileSync("src/source/markdown.css",rules);
}
