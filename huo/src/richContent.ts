import {Marked, type Token} from "marked";

// Lex only. Never pass the HTML produced by a Markdown renderer to the DOM.
const markdown = new Marked({gfm:true, extensions:[{
  name:"formula",level:"inline",
  start:source=>source.indexOf("$"),
  tokenizer(source) {
    const match=/^\$\$([^$]{1,2048})\$\$|^\$(?!\s)([^$\n]{1,2048})\$(?!\d)/.exec(source);
    if (match) return {type:"formula",raw:match[0],text:match[1]??match[2],display:!!match[1]};
  },
}]});

export function parseAnswer(source:string):Token[]|null {
  if (source.length>128_000) return null;
  try {
    return markdown.lexer(source);
  } catch {
    // Deep nesting and unfinished blocks can hit parser limits. The caller
    // displays the original text and a visible formatting notice.
    return null;
  }
}

// A fixed catalogue, never a path lookup. No URL decoding or host filesystem.
export function excerpt(target:string) {
  const match=/^(?:\.\/)?(docs\/guide\.md|src\/atlas\.ts|maps\/(\d{3})\.json)(?:(?:#L|:)([1-9]\d{0,4}))?$/.exec(target);
  if (!match) return;
  const [,path,id,line]=match;
  if (id && (Number(id)<3 || Number(id)>160)) return;
  const text=id ? JSON.stringify({map:Number(id),layer:Number(id)<=96?"Coast":"Hills"},null,2) :
    path==="docs/guide.md" ? "# Atlas field guide\nCheck every map before publishing.\nInclude both the coast and the hills." :
    'export const layers = ["Coast", "Hills"];\nexport const ready = (passed: number) => passed === 160;';
  return {path,text,line:Number(line)||0};
}

const inertTags=new Set("section article div span h1 h2 h3 h4 h5 h6 p strong em b i s small code pre ul ol li dl dt dd table thead tbody tr th td blockquote br hr".split(" "));
function escape(text:string) {
  return text.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
}
// Emit only bare formatting tags. Attributes, scripts, styles, forms, navigation,
// custom elements and malformed markup remain visible as plain text.
export function previewDocument(source:string, dark:boolean) {
  let html='<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; base-uri \'none\'; form-action \'none\'">';
  html+='<meta name="color-scheme" content="'+(dark?"dark":"light")+'"><body>';
  let cursor=0;
  for (const token of source.matchAll(/<(\/?)([a-z][a-z0-9]*)\s*>/gi)) {
    const tag=token[2].toLowerCase();
    if (!inertTags.has(tag)) continue;
    html+=escape(source.slice(cursor,token.index))+"<"+token[1]+tag+">";
    cursor=token.index+token[0].length;
  }
  return html+escape(source.slice(cursor));
}

export function codeLines(source:string,language:string) {
  const diff=language==="diff" || language==="patch";
  const highlight=/^(?:ts|tsx|js|jsx|typescript|javascript|python|py|json|sh|bash|css|sql|rust|go)$/.test(language);
  return source.split(/\r?\n/).map(line=>{
    const tokens:{content:string;offset:number;kind:string}[]=[];
    if (highlight && line.length<=8192) {
      let start=0;
      const pattern=/(\/\/.*|#.*)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\b\d+(?:\.\d+)?\b)|\b(?:if|for|while|of|else|return|const|let|def|from|class|type|async|await|function|import|export|true|false|null|None|in|new|number|string|boolean|interface|enum|fn|func|select|where)\b/gi;
      for (const token of line.matchAll(pattern)) {
        const offset=token.index;
        if (offset>start) tokens.push({content:line.slice(start,offset),offset:start,kind:""});
        tokens.push({content:token[0],offset,kind:token[1]?"comment":token[2]?"string":token[3]?"number":"keyword"});
        start=offset+token[0].length;
      }
      if (start<line.length) tokens.push({content:line.slice(start),offset:start,kind:""});
    } else {
      const kind=diff ? line.startsWith("+")?"add":line.startsWith("-")?"delete":line.startsWith("@@")?"hunk":"" : "";
      tokens.push({content:line,offset:0,kind});
    }
    return tokens;
  });
}
