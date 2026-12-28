import assert from "node:assert/strict";

// Keep T3's per-Blob identity and bounded Unicode decoding. No asset transport,
// document renderer or fallback encoding detector enters the offline client.
export function prepareViewer(source,save) {
  function between(file,start,end) {
    const input=source.get(file);
    const from=input.indexOf(start),to=input.indexOf(end,from+start.length);
    assert(from!==-1 && to>from,"Missing attachment preview code: "+start);
    return input.slice(from,to);
  }
  const identity=between("AttachmentFilePreview.tsx","const blobKeys =","function renderedToggleLabel(")
    .replace("function blobKey(","export function blobKey(");
  const unicode=between("filePreview.ts","export const FILE_TEXT_SAMPLE_BYTES","    if (encoding !==")
    .replace("function decodeBoundedText(","export function decodeBoundedText(");
  save("attachmentPreview.ts",identity+unicode+"    return null;\n  }\n}");
}
