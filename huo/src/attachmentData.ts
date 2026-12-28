import {accepts,image} from "./prompt.ts";
import {decodeBoundedText} from "./source/attachmentPreview.ts";

const limit=64*1024;

// Use the composer's raster allowlist. Text is always inert source, including
// HTML or Markdown. Never guess a viewer from the contents of a binary file.
export function previewKind(file:File) {
  if (image(file)) return accepts([file]) ? "image" : "metadata";
  const mime=file.type.split(";",1)[0].trim();
  if (mime.startsWith("text/") || /^application\/(?:[\w.+-]+\+)?(?:json|xml|javascript)$/.test(mime) ||
    ((!mime || mime==="application/octet-stream") &&
      /\.(?:txt|md|markdown|csv|tsv|json|jsonl|xml|log|html?|css|[jt]sx?|py|ya?ml|toml|ini|sh|sql)$/i.test(file.name)))
    return "text";
  return "metadata";
}

export async function previewText(file:File) {
  const truncated=file.size>limit;
  const bytes=new Uint8Array(await file.slice(0,limit).arrayBuffer());
  const text=decodeBoundedText(bytes,truncated);
  if (text===null || text.includes("\0")) return null;
  return {text,truncated};
}
