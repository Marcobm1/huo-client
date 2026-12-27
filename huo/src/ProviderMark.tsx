import {Bot, Monitor} from "lucide-react";
import {ClaudeAI, Gemini, OpenAI, OpenCode} from "./source/providerGlyphs";

// Agent identifiers are data. Only local components may supply an icon.
// The row or preview supplies the accessible provider name.
function mark(agent:string) {
  switch (agent) {
    case "codex": return OpenAI;
    case "claude":
    case "claude-code": return ClaudeAI;
    case "gemini": return Gemini;
    case "opencode": return OpenCode;
    case "local":
    case "local-ai": return Monitor;
    default: return Bot;
  }
}

export function ProviderMark({agent, size = 14, className}: {
  agent:string; size?:number; className?:string;
}) {
  const Icon = mark(agent);
  return <Icon data-provider-mark={agent} aria-hidden="true" focusable="false"
    width={size} height={size} className={className}/>;
}
