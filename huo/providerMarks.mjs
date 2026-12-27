// Only feed the pilot the two bundled provider SVGs and the OpenCode icon
// descriptor. The upstream registry, driver code and remote icons stay out.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

export function prepareMarks(source, save) {
  const icons = source.get("Icons.tsx");
  const paths = source.get("logoPaths.ts");
  const client = source.get("client.ts");
  assert(icons && paths && client, "Missing provider mark input");
  const start = icons.indexOf("export const OpenAI: Icon =");
  const end = icons.indexOf("// Brand marks from Simple Icons", start);
  assert(start >= 0 && end > start, "Review the upstream OpenAI and Claude icons");
  const bundled = icons.slice(start, end).replace("fill-[#d97757]", "fill-[var(--claude,#d97757)]");
  assert(bundled.includes("export const ClaudeAI: Icon =") && bundled.includes("--claude,"));
  save("logoPaths.ts", paths);

  // The provider package describes two paths with separate light/dark fills.
  // Read only literal geometry and colours, without importing a driver.
  const box = client.match(/viewBox: "([0-9 ]+)"/);
  const fills = [...client.matchAll(/fill: \{ light: "(#[\da-f]{6})", dark: "(#[\da-f]{6})" \}/gi)];
  const shapes = [...client.matchAll(/\{ d: "([Mm][MmZzLlHhVvCcSsQqTtAa\d., -]+)"/g)];
  assert(client.includes('ProviderDriverKind.make("opencode")') && box && fills.length === 2 &&
    shapes.length === 2, "Review the OpenCode provider icon");
  const fill = ([, light, dark]) => `fill-[${light}] dark:fill-[${dark}]`;

  // Huo's Gemini mark (LobeHub MIT, see src/lobe-icons-LICENSE.txt).
  // Do not inline arbitrary SVG attributes or external references.
  const gemini = readFileSync("src/gemini.svg", "utf8");
  const star = gemini.match(/<path d="([Mm][MmZzLlHhVvCcSsQqTtAa\d., -]+)"/);
  assert(star && gemini.includes('viewBox="0 0 24 24"') && gemini.match(/<path\b/g)?.length === 1,
    "Review the Gemini provider icon");

  save("providerGlyphs.tsx", `import type {FC, SVGProps} from "react";
import {cn} from "./cn";
import {CLAUDE_LOGO_PATH, OPENAI_LOGO_PATH} from "./logoPaths";

type Icon = FC<SVGProps<SVGSVGElement>>;
${bundled}
export const OpenCode: Icon = ({className, ...props}) => (
  <svg {...props} viewBox="${box[1]}" className={cn("${fill(fills[0])}", className)}>
    <path d="${shapes[0][1]}" className="${fill(fills[1])}"/>
    <path d="${shapes[1][1]}"/>
  </svg>
);

// Gemini artwork © 2023 LobeHub. See src/lobe-icons-LICENSE.txt.
export const Gemini: Icon = ({className, ...props}) => (
  <svg {...props} viewBox="0 0 24 24" className={cn("fill-(--gemini)", className)}>
    <path fillRule="evenodd" d="${star[1]}"/>
  </svg>
);
`);
}
