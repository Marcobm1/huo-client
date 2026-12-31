// Read only the pinned inputs. No upstream config, scripts, entry points or runtime.
import {createHash} from "node:crypto";
import {readFileSync, mkdirSync, writeFileSync} from "node:fs";
import assert from "node:assert/strict";
import {prepareMarks} from "./providerMarks.mjs";
import {prepareHistory} from "./history.mjs";
import {prepareCommands} from "./commands.mjs";
import {prepareFocus} from "./focus.mjs";
import {prepareRich} from "./rich.mjs";
import {prepareWorkLog} from "./workLog.mjs";
import {prepareTimeline} from "./timeline.mjs";
import {prepareTabs} from "./tabs.mjs";
import {prepareDetails} from "./details.mjs";
import {prepareFrame} from "./frame.mjs";
import {defaultPalette} from "./palette.mjs";

const manifest = JSON.parse(readFileSync("upstream.json", "utf8"));
const source = new Map();
for (const [file, digest] of Object.entries(manifest.sha256)) {
  const text = readFileSync("../" + file, "utf8").replaceAll("\r\n", "\n").trimEnd();
  assert.equal(createHash("sha256").update(text).digest("hex"), digest, "Review upstream change in " + file);
  source.set(file.split("/").at(-1), text);
}
mkdirSync("src/source", {recursive: true});
mkdirSync("dist/assets", {recursive: true});
function save(file, text) {
  assert(!/composerDraftStore|@t3tools|t3-chat|from "~\/|\bdesktopBridge\b|\bfetch\(/.test(text), file);
  const credit="Derived from MIT-licensed source. See upstream.json and ../LICENSE.";
  const banner=file.endsWith(".css") ? "/* "+credit+" */" : "// "+credit;
  writeFileSync("src/source/" + file, banner+"\n"+text+"\n");
}
for (const file of ["ComposerSurface.tsx", "button.tsx", "textarea.tsx", "radio-group.tsx", "threadSidebarWidth.ts"]) {
  // Neutral palette only. Omit the named theme variants and route cn to the isolated helper.
  const text = source.get(file).split("\n").filter(line => !line.includes("data-theme-id")).join("\n");
  save(file, text.replace('"~/lib/utils"', '"./cn"')
    .replace('"chat_thread_sidebar_width"', '"huo-client:sidebar-width:v1"'));
}
import {prepareMachines} from "./prepareMachines.mjs";
prepareMachines(source,save);
import {prepareUsage} from "./prepareUsage.mjs";
prepareUsage(source,save);
import {prepareSettings} from "./prepareSettings.mjs";
prepareSettings(source,save);
import {prepareFiles} from "./prepareFiles.mjs";
prepareFiles(source,save);
import {prepareReview} from "./prepareReview.mjs";
prepareReview(source,save);
import {prepareGit} from "./prepareGit.mjs";
prepareGit(source,save);
import {preparePulls} from "./preparePulls.mjs";
preparePulls(source,save);
import {prepareTerminal} from "./prepareTerminal.mjs";
prepareTerminal(source,save);
import {prepareProjects} from "./prepareProjects.mjs";
prepareProjects(source,save);
import {prepareInbox} from "./prepareInbox.mjs";
prepareInbox(source,save);
import {prepareTasks} from "./prepareTasks.mjs";
prepareTasks(source,save);
import {prepareHelpers} from "./prepareHelpers.mjs";
prepareHelpers(source,save);
import {prepareDebateHall} from "./prepareDebateHall.mjs";
prepareDebateHall(source,save);
import {prepareBrowser} from "./prepareBrowser.mjs";
prepareBrowser(source,save);
import {prepareComposer} from "./prepareComposer.mjs";
prepareComposer(source,save);
import {prepareModels} from "./prepareModels.mjs";
prepareModels(source,save);
import {prepareAccounts} from "./prepareAccounts.mjs";
prepareAccounts(source,save);
import {prepareDecisions} from "./prepareDecisions.mjs";
prepareDecisions(source,save);
import {prepareTurns} from "./prepareTurns.mjs";
prepareTurns(source,save);
import {prepareVoice} from "./prepareVoice.mjs";
import {prepareViewer} from "./prepareViewer.mjs";
prepareVoice(source,save);
prepareViewer(source,save);
save("ConnectionStatusDot.tsx", source.get("ConnectionStatusDot.tsx")
  .replace(/^import type .*client-runtime\/connection";/,'type EnvironmentConnectionPhase = "connected" | "connecting" | "reconnecting" | "error" | "idle";')
  .replace('"~/lib/utils"', '"./cn"').replace('"~/components/ui/shared-tooltip"', '"./shared-tooltip"'));
const helpers = source.get("utils.ts");
const imports = helpers.split("\n").filter(line => /^import .* from "(?:class-variance-authority|tailwind-merge)";$/.test(line));
assert.equal(imports.length, 2);
const fn = helpers.match(/const twMerge = extendTailwindMerge\([\s\S]*?\nexport function cn\([\s\S]*?\n\}/);
assert(fn, "Class helper changed");
save("cn.ts", [...imports, "", fn[0]].join("\n"));
writeFileSync("src/source/default.css", defaultPalette(source.get("index.css")));

// Preserve each primitive's markup, focus and portal lifecycle. Only adapt the
// application-only imports at this boundary. No translation or host runtime.
for (const [file, text] of source) {
  if (["combobox.tsx","button.tsx","sidebar.tsx","sidebarState.ts","panel-tab-close-button.tsx"].includes(file) || !/\.(ts|tsx)$/.test(file)) continue;
  if (!Object.hasOwn(manifest.sha256, "apps/web/src/components/ui/" + file)
      && file !== "visibleAnimation.ts") continue;
  const local = text
    // A cold start must not count as a reopen in the first 400 ms.
    .replace("performance.now() - lastClosedAt.current < REOPEN_WINDOW_MS",
      "lastClosedAt.current > 0 && performance.now() - lastClosedAt.current < REOPEN_WINDOW_MS")
    .replace("  const activeAnchor = state?.open ? state.anchor : null;", `
  // A pending popup has no open Base UI root to receive Escape yet.
  useEffect(() => {
    const cancel = () => {
      const anchor = pending.current?.anchor ?? current.current?.anchor;
      if (anchor) api.dismiss(anchor);
    };
    const escape = (event: KeyboardEvent) => {if (event.key === "Escape" && pending.current) cancel();};
    window.addEventListener("keydown",escape);
    window.addEventListener("blur",cancel);
    return () => {
      window.removeEventListener("keydown",escape);
      window.removeEventListener("blur",cancel);
    };
  },[api]);
  const activeAnchor = state?.open ? state.anchor : null;`)
    .replaceAll('"~/lib/safePolygon"', '"./safePolygon"')
    .replaceAll('"~/lib/utils"', '"./cn"')
    .replaceAll('"~/components/ui/', '"./')
    .replaceAll('"~/lib/visibleAnimation"', '"./visibleAnimation"')
    .replaceAll('"~/lib/windowControlsOverlay"', '"../controlsContext"')
    .replace('import { useGT } from "gt-react";','import { useLabels } from "../controlsContext";')
    .replace('const gt = useGT();','const labels = useLabels();')
    .replace(/gt\(\{ context: "button, closes the (dialog|panel)" \}\)`Close`/, "labels.close")
    .replace('gt`Loading`', "labels.loading")
    // Only the Android Back guard is needed. Never load the client metadata collector.
    .replace('import { browserClientOs } from "~/connection/clientMetadata";', "")
    .replace('browserClientOs(navigator) !== "Android"', '!/android/i.test(navigator.userAgent)');
  assert(!/gt-react|useGT|from "~\/|\bfetch\(|\blocalStorage\b/.test(local), file);
  save(file, local);
}

prepareFrame(source,save);
prepareCommands(source,save);
prepareFocus(source,save);
prepareMarks(source,save);
prepareHistory(source,save);
prepareDetails(source,save);
prepareTabs(source,save);
prepareTimeline(source,save);
prepareRich(source,save);
prepareWorkLog(source,save);
