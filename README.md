# Huo client

An independent, unofficial web client for [Huo](https://github.com/Marcobm1/baton). This is a read-only pilot. The installed Huo application, its update feed and its backend stay in place.

## Try the offline sample

Use Node.js 24 and npm inside [huo/](huo/). Run only the commands below from the repository root. The inherited workspace and desktop app are outside this experiment.

```sh
cd huo
node prepare.mjs
npm ci --workspaces=false --ignore-scripts --no-audit --no-fund
npm test
npm run build
node sample.mjs
```

Open `huo/dist/Huo.html` in a browser. Type a draft, select part of it, scroll up, switch conversations and return. The draft, selection and reading position belong to that thread. Reload to clear the drafts and reading positions. The sample uses fictional conversations and blocks network access. No account or running server is required.

Use the magnifier in the header or press Ctrl+K (Cmd+K on macOS) outside a text field. Search by conversation, project, agent or model, then use the arrow keys and Enter. The sidebar can filter by message count. The model button shows details only. On a phone, open Appearance from history and press Escape once to return to history, then again to close it.

The Appearance control is in the sidebar footer. Switch between system, light and dark modes. Choose Neutral for the original web palette or Huo, Mono, Mist or Plum for a Huo look. The optional dark palette follows the active mode. Restore defaults returns to Neutral. The preview stores only validated appearance preferences under `huo-client:appearance:v1` after an explicit change. It remains usable if storage is blocked. The offline file never reads a deployed site’s preferences.

The other entry, `dist/index.html`, is for the isolated integration tests in [Baton](https://github.com/Marcobm1/baton/pull/598). It reads the saved conversation list and detail from a temporary server. It cannot send messages or run agents. The [pilot record](https://github.com/Marcobm1/baton/blob/f3976632/docs/huo-fork/pilot.md) covers the test matrix and limitations.

## How this fork works

The `huo` branch starts at [pingdotgg/t3code, d43d9ad1](https://github.com/pingdotgg/t3code/tree/d43d9ad183ea79ce10ec74cb86e14270cdf854f7). This fork preserves its Git history. It is independent of T3 Tools, Inc. and has no affiliation or endorsement. See [LICENSE](LICENSE) and [TRADEMARK.md](TRADEMARK.md). The [Huo licence](huo/LICENSE) covers the Huo additions.

- GitHub Actions is disabled in this fork. Review the inherited workflows before changing that setting. Only the dedicated job in Baton builds this pilot at an explicitly pinned commit.
- [prepare.mjs](huo/prepare.mjs) verifies [23 inputs](huo/upstream.json), isolates the class helper and adapts the composer surface, sidebar width and shared controls. [palette.mjs](huo/palette.mjs) takes semantic colours, type stacks, spacing and the glass and lane rules directly from the pinned web stylesheet. Revisit the import graph and notices before changing pins.
- [bundle.mjs](huo/bundle.mjs) checks the build graph and writes `dist/manifest.json` and `dist/NOTICES.txt`. The offline file embeds the notices. Use `npm ci --offline` with the same flags above after warming the locked package cache.
- Huo text, icon, palette and Inter snapshots come from Baton's `baton/i18n.py`, `baton/static/huo-icon.svg`, `baton/static/paper-night.css` and `baton/static/fonts`. The [Inter licence](huo/fonts/Inter-OFL.txt) is embedded with the other notices. Change them there and run `python tests/hf04_export.py PATH_TO_CLIENT/huo` in the Baton development environment. The integration job checks for drift.


## Shared controls (HF-06)

[Control bindings](huo/src/Controls.tsx) use the upstream button, tooltip, input, menu, popover and command components. The history and details drawers use its sheet. Appearance uses its dialog. A visibility-aware spinner marks pending reads. The browser has no native titlebar. Huo provides the translations and keeps the scroll-area style in the stylesheet so the loopback server can retain its content policy. No package or service was added.

The local build and six Node checks passed. The Baton integration suite in `tests/hf06_browser.py` checks keyboard and touch, long right-to-left titles, focus restoration, loading, reduced motion and responsive sizing. It records only synthetic data. Next, HF-07 covers the workspace layout. The controls alone cannot establish visual identity across complete screens.

## Visual acceptance

The goal is full fidelity for shared surfaces in the neutral appearance. Match the reference at the same viewport, scale, theme and state. Compare layout, typography, colours, controls and interaction states. Keep identity, additional Huo features and explicit accessibility choices separate from that comparison. Record open gaps even if the build passes. Private reference images and real conversations must stay out of version control.

On the HF-05 branch the neutral desktop has a 256px sidebar, 40px header, 46rem reading column and the original glass composer surface. A native scrollbar consumes its own width. The offline and loopback builds were checked at phone and desktop sizes, including keyboard handling, larger type and reduced transparency. The history rows, model selection, live editor, details and worker panels still need their own visual checks and ports. No production client switch is part of this milestone.
