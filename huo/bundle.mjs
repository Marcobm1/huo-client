import {auditClient} from "./parity.mjs";
import {diagramNotice,writeDiagram} from "./diagram.mjs";
import {webListPlugin} from "./webList.mjs";
import {build} from "esbuild";
import {createHash} from "node:crypto";
import {readFileSync, copyFileSync, writeFileSync, readdirSync} from "node:fs";
import assert from "node:assert/strict";

writeDiagram();
const startup = await build({
  entryPoints:["src/appearance.ts"], outfile:"dist/assets/appearance.js", bundle:true,
  minify:true, target:"es2022", platform:"browser", metafile:true,
});
assert.deepEqual(Object.keys(startup.metafile.inputs).sort(), ["src/appearance.ts","src/preferences.ts"]);
const inter = readFileSync("fonts/inter-latin.woff2").toString("base64");
const css = readFileSync("dist/assets/client.css", "utf8");
const font = '@font-face{font-family:"Inter Variable";font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,'+inter+') format("woff2")}';
writeFileSync("dist/assets/client.css", font + css);
const result = await build({
  plugins:[webListPlugin], entryPoints: ["src/main.tsx"], outfile: "dist/assets/client.js", bundle: true,
  minify: true, legalComments: "inline", target: "es2022", platform: "browser",
  jsx: "automatic", define: {__DIAGRAM_HTML__:"null","process.env.NODE_ENV": '"production"'}, metafile: true,
  tsconfig: "tsconfig.json",
});
const inputs = Object.keys(result.metafile.inputs);
const packages = new Set();
const notices = [diagramNotice,readFileSync("../LICENSE","utf8"), readFileSync("LICENSE","utf8"), readFileSync("fonts/Inter-OFL.txt","utf8"),
  readFileSync("src/lobe-icons-LICENSE.txt","utf8")];
for (const file of inputs) {
  assert(!/composerDraftStore|@t3tools|appInit|telemetryFleet|clientErrorReporting|clerk/i.test(file), file);
  if (file.startsWith("src/")) continue;
  const match = file.match(/^node_modules\/((?:@[^/]+\/)?[^/]+)\//);
  assert(match, "Input outside the pilot: " + file);
  const pkg = match[1];
  if (packages.has(pkg)) continue;
  packages.add(pkg);
  const root = "node_modules/" + pkg + "/";
  const info = JSON.parse(readFileSync(root+"package.json","utf8"));
  const license = readdirSync(root).find(name => /^licen[cs]e(\.(md|txt))?$/i.test(name));
  assert(license, "Missing license for " + pkg);
  notices.push(pkg + " " + info.version + "\n" + readFileSync(root + license,"utf8"));
}
const retained = result.metafile.outputs["dist/assets/client.js"].inputs;
auditClient(retained, readFileSync("dist/assets/client.js","utf8"), false);
assert(retained["node_modules/@legendapp/list/react.mjs"]?.bytesInOutput > 0);
for (const file of ["FileBrowserPanel.tsx","FileBreadcrumbs.tsx","filePath.ts","FileExplorerPane.tsx","useResizableWidth.ts","RightPanelResizeHandle.tsx","useStableCallback.ts",
  "attachmentPreview.ts","VoiceInputPill.tsx","TurnActions.tsx","ComposerPendingApprovalActions.tsx","ComposerPendingUserInputPanel.tsx","ProposedPlanCard.tsx","ComposerPrimaryActions.tsx","ComposerBanner.tsx","badge.tsx","checkbox.tsx",
  "ProviderInstanceRow.tsx","ProviderAuthenticationSection.tsx","ProviderSetupSection.tsx","settingsLayout.tsx","MachineDiagnostics.tsx","MachineControls.tsx","UsageLimits.tsx","UsageProviderChart.tsx","UsageShareBar.tsx","table.tsx","ConnectionStatusDot.tsx","ProviderSettingsPanel.tsx","SettingsGroup.tsx","ProviderInstanceDetail.tsx",
  "ComposerModelEffort.tsx","ModelListRow.tsx","ModelPickerContent.tsx","ModelPickerSidebar.tsx","ProviderModelPicker.tsx","modelPickerKeys.ts","combobox.tsx",
  "ComposerPromptEditorTiptap.tsx","ComposerAttachmentStrip.tsx","richTextDoc.ts","markdownSource.ts","richText.ts","undoGrouping.ts","codeBlock.ts",
  "WorkLog.tsx","workLogLayout.ts","MarkdownCodeBlock.tsx","MarkdownCodeBlock.logic.ts","syntaxTokens.ts","markdownStyles.ts",
  "MessagesTimeline.tsx","MessagesTimeline.logic.ts","TimelineOverlays.tsx","scrollAnchor.ts",
  "threadFind.ts","useTimelinePositionRestore.ts","timelineScrollAnchoring.ts","ComposerSurface.tsx","button.tsx","threadSidebarWidth.ts","cn.ts",
  "RightPanelTabs.tsx","panel-tab-close-button.tsx","observeResize.ts","ThreadDetailsControl.tsx",
  "ThreadDetailsSection.tsx","threadDetailsPanelStyles.ts","ThreadDetailsCard.tsx","threadDetailsCardLayout.ts",
  "rightPanelLayout.ts","RightPanelSheet.tsx","SideThreadPane.tsx",
  "CommandPaletteContent.tsx","CommandPalette.logic.ts","paletteSearch.ts","navigationHistory.ts",
  "workspaceFocus.ts","ownerWindow.ts","picker-row-content.tsx","command.tsx","autocomplete.tsx","dialog.tsx","menu.tsx","input.tsx","popover.tsx",
  "sheet.tsx","tooltip.tsx","spinner.tsx","visibleAnimation.ts",
  "sidebar.tsx","sidebarState.ts","useMediaQuery.ts","pressPointer.ts","useResizeDrag.ts",
  "projectLetters.ts","projectIconColors.ts","projectIdentity.ts","ProjectMonogram.tsx",
  "providerGlyphs.tsx","logoPaths.ts","historyRow.ts","ThreadHoverCard.tsx","shared-tooltip.tsx",
  "safePolygon.ts","useThreadIntentPrefetch.ts","AppSidebarLayout.tsx","WorkspaceBreadcrumb.tsx","windowControlsOverlay.ts","chatCanvasLayout.ts","workspaceTitlebar.ts"]) {
  assert(retained["src/source/" + file]?.bytesInOutput > 0, "Missing component in bundle: " + file);
}
for (const output of Object.values(result.metafile.outputs)) assert.equal(output.imports.length,0);
copyFileSync("src/huo.svg","dist/assets/huo.svg");
copyFileSync("index.html","dist/index.html");
writeFileSync("dist/NOTICES.txt", notices.join("\n\n"));
const digest = {};
for (const name of ["assets/appearance.js","assets/client.js","assets/client.css","assets/huo.svg","assets/diagram.html","index.html","NOTICES.txt"]) {
  const content = readFileSync("dist/" + name);
  if (name !== "NOTICES.txt") assert(!/t3-chat|t3\.codes|T3 Code|composerDraftStore/i.test(content.toString()), name);
  digest[name] = createHash("sha256").update(content).digest("hex");
}
writeFileSync("dist/manifest.json", JSON.stringify({
  source:JSON.parse(readFileSync("upstream.json","utf8")),
  sha256:digest, packages:[...packages].sort(), startup:startup.metafile, graph:result.metafile,
},null,2)+"\n");
console.log(inputs.length,"inputs inspected,",packages.size,"packages with notices.");
