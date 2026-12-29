# Huo client

An independent, unofficial web client for [Huo](https://github.com/Marcobm1/baton). The pilot reads synthetic history and rehearses decisions and chat turns in memory. The installed Huo application, its update feed and its backend stay in place.

## Try the offline sample

Use Node.js 24 and npm inside [huo/](huo/). The inherited workspace and desktop app are outside this experiment. HF-12 reuses Huo's existing Mermaid distribution, licence and drawing bridge. Stage the reviewed assets first in the paired [Baton](https://github.com/Marcobm1/baton) development checkout with its Python environment active. Use the Baton revision whose pilot workflow pins this client.

```sh
python tests/hf04_export.py /path/to/huo-client/huo
```

This refreshes the existing snapshots and stages the renderer in the ignored `huo/diagram.local/` directory. From this client's root run

```sh
cd huo
node prepare.mjs
npm ci --workspaces=false --ignore-scripts --no-audit --no-fund
npm test
npm run build
node sample.mjs
```

Open `huo/dist/Huo.html` in a browser. Choose Atlas in Projects, then open a conversation. Type a draft, select part of it, scroll up, switch conversations and return. The draft, selection and reading position belong to that thread. Reload to clear the tab, including any sample turns and attachments. A chat can remember draft text if you opt in. The sample uses fictional conversations and blocks network access. No account or running server is required.

Use the magnifier in the header or press Ctrl+K (Cmd+K on macOS) outside a text field. Search conversations, projects, tasks, files and settings, then use the arrow keys and Enter. The sidebar can filter by message count. The model button opens the shared picker. Changes stay in this tab. On a phone, open Appearance from history and press Escape once to return to history, then again to close it.

The Appearance control is in the sidebar footer. Switch between system, light and dark modes. Choose Neutral for the original web palette or Huo, Mono, Mist or Plum for a Huo look. The optional dark palette follows the active mode. Restore defaults returns to Neutral. Appearance preferences use `huo-client:appearance:v1`. The frame stores its width and visibility under separate keys only after a change. It remains usable if storage is blocked. The offline file never reads a deployed site’s preferences.

The other entry, `dist/index.html`, is for the isolated integration tests in [Baton](https://github.com/Marcobm1/baton/pull/598). It reads saved history, message matches, preview cards, details, synthetic sessions and navigation data from a temporary loopback server. An optional test profile also accepts simulated decisions. It cannot deliver messages or run agents. The [pilot record](https://github.com/Marcobm1/baton/blob/f3976632/docs/huo-fork/pilot.md) covers the test matrix and limitations.

## How this fork works

The `huo` branch starts at [pingdotgg/t3code, d43d9ad1](https://github.com/pingdotgg/t3code/tree/d43d9ad183ea79ce10ec74cb86e14270cdf854f7). This fork preserves its Git history. It is independent of T3 Tools, Inc. and has no affiliation or endorsement. See [LICENSE](LICENSE) and [TRADEMARK.md](TRADEMARK.md). The [Huo licence](huo/LICENSE) covers the Huo additions.

- GitHub Actions is disabled in this fork. Review the inherited workflows before changing that setting. Only the dedicated job in Baton builds this pilot at an explicitly pinned commit.
- [prepare.mjs](huo/prepare.mjs) verifies [122 inputs](huo/upstream.json), isolates the class helper and adapts the composer surface, sidebar width and shared controls. [palette.mjs](huo/palette.mjs) takes semantic colours, type stacks, spacing and the glass and lane rules directly from the pinned web stylesheet. Revisit the import graph and notices before changing pins.
- [bundle.mjs](huo/bundle.mjs) checks the build graph and writes `dist/manifest.json` and `dist/NOTICES.txt`. The offline file embeds the notices. Use `npm ci --offline` with the same flags above after warming the locked package cache.
- Huo text, icon, palette and Inter snapshots come from Baton's `baton/i18n.py`, `baton/static/huo-icon.svg`, `baton/static/paper-night.css` and `baton/static/fonts`. The [Inter licence](huo/fonts/Inter-OFL.txt) is embedded with the other notices. Change them there and run `python tests/hf04_export.py PATH_TO_CLIENT/huo` in the Baton development environment. The integration job checks for drift.


## Shared controls (HF-06)

[Control bindings](huo/src/Controls.tsx) use the upstream button, tooltip, input, menu, popover and command components. The history and details drawers use its sheet. Appearance uses its dialog. A visibility-aware spinner marks pending reads. The web build uses browser overlay geometry when available. Huo provides the translations and keeps the scroll-area style in the stylesheet so the loopback server can retain its content policy. No package or service was added.

The local build and six Node checks passed. The Baton integration suite in `tests/hf06_browser.py` checks keyboard and touch, long right-to-left titles, focus restoration, loading, reduced motion and responsive sizing. It records only synthetic data. The controls alone cannot establish visual identity across complete screens.

## One window layout (HF-07)

[The frame adapter](huo/frame.mjs) extracts the upstream layout, sidebar state, pointer handling, breadcrumb, project monogram and chat geometry. [Huo bindings](huo/src/Frame.tsx) connect the controls to the tab, local preferences and the browser title bar. Monograms come from the project label and require no network request. A wide sidebar can make Details open as a sheet even on a large screen.

- Open the Huo menu to switch between Projects and Chat. Alt+P and Alt+C work outside text fields and dialogs. Back and Forward follow the last 100 places visited in this tab. The `#chat` entry starts in Chat.
- Drag the divider or focus it and use the arrow keys. Shift increases the step. Home and End select the width limits. Double-click or press Enter to reset. Ctrl+B or Cmd+B toggles the sidebar. Dragging from the middle of the left edge also restores it.
- `huo-client:sidebar-width:v1` and `huo-client:sidebar-open:v1` store desktop choices. Mobile history opens over the page and leaves those choices intact. A failed write displays a notice.
- Projects groups saved conversations by their display label. Equal labels share a group. Projects without history and other Huo destinations need later adapters. The switcher marks unavailable destinations.

The local TypeScript build and six Node checks passed. Baton's `tests/hf07_browser.py` exercises the frame in both themes at 390, 1440 and 1920px. It simulates native caption bounds, resizing and fullscreen changes in Chromium. Physical desktop hit testing and full visual acceptance remain open. The history work follows below.

## HF-08 | History and previews

Hover over a row or Tab to it. On a phone, choose Preview in the row menu. The card includes project, computer, branch where available, model, last turn and pull request summaries. Escape dismisses it. Search also finds words in saved messages. Try “shortcuts” in the sample to find an archived conversation.

The filter menu controls message count, grouping, compact mode and multi-select. Rows are 78px or 36px tall at the default scale. Only the compact preference persists under `huo-client:compact-rows:v1`. Pinning, settling, snoozing, archiving and restoring simulate edits in the current tab. The last edit can be undone. Reloading clears all edits.

[History preparation](huo/history.mjs) extracts the upstream layout helpers, classes, shared tooltip, hover card and intent hook. The [provider marks](huo/providerMarks.mjs) use local vector paths, including Huo’s Gemini glyph with the [LobeHub licence](huo/src/lobe-icons-LICENSE.txt). [The adapter](huo/src/adapter.ts) uses only same-origin history reads on loopback. A resting pointer starts a card read after 150 ms. The popup has its own 600 ms cold delay. Mouse down can start a single detail read that the click claims. Leaving, scrolling or switching invalidates obsolete work.

The TypeScript and bundle checks and ten Node tests passed locally. Baton's `tests/hf08_browser.py` checks keyboard, touch, search, one-row refreshes and reversible actions in both themes. Under a simulated clock, 40 rapid passes produced no requests. The same 180 ms response was ready 100 ms after an 80 ms mouse press. Real network and device performance remain unmeasured. HF-09 covers commands and routes.

## HF-09 | Commands and routes

Type `release` in the palette to see a conversation and a task side by side in the result list. Type `>` for available commands, choose Files, then select `docs/navigation.md`. The back arrow, Escape or Backspace on an empty field returns to the previous query. F6 and Shift+F6 cycle through visible areas. Ctrl/Cmd+F6 also works if the browser reserves F6. Escape dismisses the palette and returns to the opener.

Open `Huo.html#tasks/pilot-review`, `#files/pilot-guide` or `#settings/shortcuts`. Back and Forward use browser history. The arrows in the sidebar stay within entries opened in this workspace since it loaded. The demo exposes two synthetic tasks and two text excerpts. Search results can only navigate or move focus. The sample never executes a task or resolves a file path.

[Command preparation](huo/commands.mjs) uses the upstream content, view stack, local search ranker, picker rows and browser history calls. [Focus preparation](huo/focus.mjs) keeps the original single-window controller. Huo supplies the destination list and local adapters. The TypeScript build and 17 Node checks passed locally. Baton's `tests/hf09_browser.py` covers the five destinations, keyboard and touch, IME handling, missing links, failed reads, restricted commands and offline navigation. HF-10 adds the panel described below.

## HF-10 | Details and child views

Open Atlas → Layout and keyboard navigation → Details. Expand the pull requests and open #45. Use the back arrow to return to the agents. Open Align the workspace and then Review visual snapshots. The first has a completed pull request. The second shows an unanswered question. It has no pull request and cannot approve anything. Open Changes for the totals per worker.

The [details adapter](huo/details.mjs) retains the upstream measurements, density rules, sections, sheet and child header. The [tab adapter](huo/tabs.mjs) keeps the tab strip, scrolling and close control. Huo maps the selected conversation to [validated worker data](huo/src/details.ts). The pilot reads these details on demand, independently of the three pulls in the sidebar preview.

Use arrows, Home and End inside the tabs. Delete closes a tab. Maximise on desktop and press Escape to restore the panel. Collapsing keeps the tabs for this conversation and returns to the draft. Changing conversations clears the panel's tabs. On small screens the same content opens in a sheet.

The TypeScript and bundle checks and 23 Node tests passed locally. Baton's `tests/hf10_browser.py` covers the fourth pull request, keyboard and touch, resizing, XL text, offline operation, failed and superseded reads, draft selection and reading position. Fixtures use invented tasks. Live workers, approvals, filesystem actions and a full diff viewer are outside this pilot. HF-11 adds the timeline below.

## HF-11 | Conversation timeline

Open Atlas → Layout and keyboard navigation. The offline sample starts at the last 16 of 1,216 messages. Scroll to the top and choose **Load earlier messages**. Each request adds up to 100 messages above the current reading position. The jump control returns to the latest message.

Choose **Find in conversation** in the header or press Ctrl+F (Cmd+F on macOS) with the conversation focused. Search for `amber lighthouse` to reach the oldest message. Try `the coast remains clear` and press Enter or Shift+Enter to cycle through matching messages. Use **Select messages** to enter a range or choose **All messages**. Enter in a number field jumps to that end of the range. Copy or read the selection aloud even when the corresponding rows are offscreen. Speech requires a local browser voice. Escape closes the controls and stops playback.

[Timeline preparation](huo/timeline.mjs) retains the original positioning helpers, selection pins, message styles, find navigation and jump button. The build applies the [pinned LegendList 3.9.0 web patch](huo/webList.mjs) in memory and checks both Git blob IDs. [Huo's timeline](huo/src/Timeline.tsx) keys rows by saved message ID. The list follows the exact bottom to avoid recapturing a short conversation on the first upward wheel. The jump control uses the upstream 40 px tolerance. Search and range actions request all remaining pages once and keep them in this tab.

The TypeScript and bundle checks and 33 Node tests passed locally. Baton's `tests/hf11_browser.py` covers the offline sample and a 1,248-message loopback fixture, delayed images, resize, prepends, cancelled reads, keyboard, touch and simulated local speech. HF-12 adds work logs and rich content below.

## HF-12 | Work log and rich output

Open **Atlas → Layout and keyboard navigation**. The latest answer has a compact log. Expand the 160 reads and open a file to see its sample excerpt. Home and End move through the list. Open the command and use the circular arrow to replay the sequence. Replay uses local frames to simulate a stream and never executes a command. The sample exercises the pre-save stream. The installed history still stores up to 80 tools per answer.

Open **Release notes** and scroll up. Follow a file link with a line number, copy or wrap code, inspect a diff and switch between a diagram and its source. Click a drawing or image to enlarge it. The HTML eye button opens a scriptless preview with basic formatting. Raw HTML in Markdown stays text. Only bundled file excerpts and local images are available.

[Work log preparation](huo/workLog.mjs) adapts the original row primitives, virtual group layout, labels and output follow behaviour. [Rich output preparation](huo/rich.mjs) keeps the code frame, parser for fence titles, table and file styles, diagram controls and line keys. Huo renders a restricted set of Markdown tokens with React and uses KaTeX for MathML. The [drawing build](huo/diagram.mjs) checks the source digests. The loopback sample serves the isolated renderer on demand. The offline sample embeds a compressed copy and verifies scripts through its content security policy.

The TypeScript and bundle checks and 42 Node tests passed locally. Baton's `tests/hf12_browser.py` and `tests/hf12_output_browser.py` exercise keyboard, touch, lazy expansion, row identity during replay, local links, isolated HTML and offline rendering. Syntax colouring is a lightweight subset. Live tool calls, real file access and full visual approval remain outside this pilot. HF-13 adds the composer below.

## HF-13 | Composer and drafts

Open Atlas → New conversation. Paste a few Markdown lines, type `@` and choose a project file with the arrows and Enter. Drop a file on the composer or use the paperclip. Enter adds a line. The arrow or Ctrl/Cmd+Enter adds a turn **only to the offline sample in this tab**. The first turn gives the reserved conversation its title without replacing the editor. The loopback client remains read-only. Neither entry starts an agent or uploads files.

Draft options offers the plain text editor, the last message as a quote and seven-day text recovery per chat. Text stays in memory by default. If enabled, plain Markdown is stored unencrypted in the browser profile. Leave recovery off on shared devices. Browser support for storage in local HTML files varies. Files, quotes and sample turns remain in memory. An observed edit from another tab pauses saving until you pick a version.

[The editor adapter](huo/prepareComposer.mjs) reads the pinned Tiptap extensions, Markdown document mapping, paste commands, undo, IME handling, editor styles and file input from the inherited source. Local React bindings provide Huo paths, text drafts and synthetic turns. The build checks the source digests, retained code, dependency notices and offline policy. The 50 Node checks cover prompt serialization, storage conflicts and prior client contracts. The paired Baton suite includes keyboard, touch, Chromium composition, failed reads, recovery and promotion. HF-14 adds the picker below. Live sends and final visual approval remain separate.

## HF-14 | Models and reasoning

Open Atlas → New conversation and start a draft. Open the model button, choose a provider or search across providers, then pick a model. Each row has its own favourite control when available. Choose a supported reasoning level and speed, then Apply. In a conversation with messages, review the change before confirming it. Escape discards the proposed selection. The draft, attachments and editor remain in place. The sample records the choice with the next local turn.

From the search field, use Alt+Up/Down to switch providers, Up/Down and Enter to stage a row, or Ctrl/Cmd+1 through 9 for numbered rows. With an empty search, Left moves to providers and Right moves to reasoning when available. Type an initial to focus a level. Use Space to select it.

Open `#settings/models` to choose defaults for new chats, tasks, schedules, the two debate participants and the moderator. The corresponding fields in `#tasks`, `#recurring` and `#townhall` share that state. An existing draft keeps its own choice. Reloading drops choices and favourites. The task, schedule and debate fields only demonstrate model selection.

[The picker adapter](huo/prepareModels.mjs) draws on seven pinned upstream files for the docked layout, rail, model keys, search, list rows, reasoning and speed. [Huo bindings](huo/src/ModelPicker.tsx) use a synthetic catalogue and per-provider reads. The offline file has no network transport. On loopback, the paired fixture serves fixed data, without consulting signed-in tools. The picker has no account actions, permission switches or write requests.

TypeScript, 106 source checks, 53 package notices and 56 Node tests passed locally. Baton's `tests/hf14_browser.py` and `tests/hf14_workspace_browser.py` exercise touch, keyboard, stale responses, retry, disabled rows, local models, independent defaults and confirmation. HF-15 adds account readiness below.

## HF-15 | Account readiness

Choose **Connect accounts** in Projects or use the plug in a conversation. One click checks both the computer and the container for Codex, Claude Code and Gemini. Select Claude Code to compare its 5% PC quota with the signed-out container. The copy button copies a fixed setup command for manual use. **Back to chat** restores the draft, attached files and selected model. On narrow screens **Clear draft** moves into **Draft options** to keep the send button reachable.

Settings → Accounts, command search and a direct visit to `#settings/accounts` open the panel without running a check. Use **Check accounts** for all six results or the refresh button next to one provider to check that pair. Leaving cancels pending reads. Completed results last for the tab.

[The settings adapter](huo/prepareAccounts.mjs) extracts the provider panel, rows, details, group layout, progress and quota controls from eight pinned sources. [The panel](huo/src/AccountPanel.tsx) keeps Confirm in the container. [The controller](huo/src/accountScan.ts) handles independent results, timeouts and late replies. The offline sample uses memory only. Loopback tests use a disposable server with fixed responses. Neither version checks real subscriptions, handles credentials, launches commands or changes permissions.

TypeScript, 114 source checks, 53 package notices and 63 Node tests passed locally. Baton's `tests/hf15_browser.py` adds 18 Chromium cases covering explicit checks, navigation, retry, keyboard, touch and larger type. HF-16 adds live reads and recovery below.

## HF-16 | Live reads and recovery

Open Atlas → Layout and keyboard navigation. Leave a draft in the editor and choose **Replay a disconnection** above it. The sample pauses mid-answer and resumes from the next part. The reply moves into the saved timeline once. Switch conversations and return to check the draft. Reload resets the example. This rehearsal runs in memory, without a network connection. It is available before adding a local turn to this conversation.

The paired loopback replay opts in on the initial thread list. [Workspace and chat readers](huo/src/useLive.ts) share one [visible owner](huo/src/ownership.ts) per stream using Web Locks and BroadcastChannel. Other tabs receive only invalidation names and read their own saved snapshots. Only the owner sees partial text. Where sharing is unavailable, each visible tab manages its own connection. Hiding or leaving a page releases its subscriptions. The ordinary pilot server keeps the saved-history path.

[The event reader](huo/src/networkFeed.ts) validates the same-origin loopback boundary, rejects redirects and resumes with the previous event ID. The [turn cursor](huo/src/live.ts) ignores duplicates and replays gaps. Failed reads leave the previous transcript and editor in place. Idle closes the stream and reconciles with saved history. [Recovery](huo/src/recovery.ts) retains overlapping pages and bridges gaps of up to 1,000 missing messages. Larger gaps use ordinary history paging. The original connection dot uses the active theme's status colours.

This remains a read-only pilot. The synthetic server cannot deliver a prompt or contact an agent. The installed app's notification behaviour and permissions stay in place. Verify with the paired `tests/hf16_browser.py` and `tests/test_hf04_contract.py`. The client build checks TypeScript, 115 upstream inputs and 53 package notices. The Node suite covers framing, aborts, sequence gaps, watchdog recovery, tab ownership and history overlap. Decisions and stop controls follow in HF-17.

## HF-17 | Review requests before sending

Open **Atlas → Release notes → Review sample requests**. Leave a draft, inspect the command and use the arrows to switch between requests. Select more than one layout, ask for a different plan or choose a worker. Sharing its result is off by default. Try the goal control and the permissions menu. Stop ends the simulated reply. Reload to reset the exercise. In **Layout and keyboard navigation**, Stop also keeps the visible part of a replayed answer.

[The adapter](huo/prepareDecisions.mjs) retains the original attached surface, approval buttons, question options, plan frame, badge, checkbox and Stop button. [Huo's controls](huo/src/DecisionTray.tsx) share a [review session](huo/src/reviewSession.ts) between the composer and a covering worker panel. A second click cannot resubmit a pending answer. Stop remains independent. Lost confirmations trigger a state read. The offline exercise has no network transport.

The loopback test profile requires both live updates and a separate decision capability. Its [transport](huo/src/decisionApi.ts) confines commands to a same-origin fixture with a request token. The fixture checks device access, offer, turn, revision and payload again. The installed application's permissions are unchanged. The TypeScript build checks 122 upstream inputs and 53 package notices. The 81 Node tests include malformed offers, cancellation, late replies and failed refreshes. Run Baton's `tests/test_hf17_contract.py` and `tests/hf17_browser.py` for the integrated checks. HF-18 adds a separate turn rehearsal.

## HF-18 | Send, queue and resume

In **Beacon → Flight board**, choose **Try sending and queuing**. Send a message, then type another while the answer is running. Finish the sample reply to advance the queue. Stop holds queued messages even after Resume. Use Send now to release one. Try removing a message and inserting it into a draft, steering the running reply, starting or stopping a helper and choosing a local model. Under Original, fork after the last reply, rewind before the last prompt or review a handoff note for the other agent. Switch back to see the original draft and history.

The [source adapter](huo/prepareTurns.mjs) extracts the upstream primary action and pending message rows. The [composer panel](huo/src/TurnPanel.tsx) shares a [per-thread session](huo/src/turns.ts) with the parent Stop control. A lost acknowledgement triggers a receipt lookup. An explicit retry reuses the same request and cannot clear newer edits. The [offline exercise](huo/src/sampleTurns.ts) has no transport to a provider. Reloading resets it. Opt-in draft storage is separate.

The [loopback adapter](huo/src/turnApi.ts) requires the paired test profile. Its initial text exercise checks revisions and separates local model requests. No agent runs and no production writes are enabled. Verify the 123 source inputs, 53 package notices and 89 Node tests with the build above. Run Baton's `tests/test_hf18_contract.py` and `tests/hf18_browser.py` for access, queue ordering, duplicate sends, recovery and branch isolation. HF-19 extends the send and queue actions with files. The installed client and visual acceptance remain separate.

## HF-19 | Files, voice and sharing

In **Atlas → New conversation**, type `/` or `@` to insert a command or project path. Nothing executes when selected. Open **Draft options → Try receiving a share** to inspect invented text and a file. Cancel to leave the draft alone, or insert them, open the chip and press Escape to return. Review long pastes and text with hidden formatting before insertion. Some likely secrets are blocked. Only use invented data.

The [viewer](huo/src/AttachmentViewer.tsx) reuses the upstream file identity and bounded text decoder. Images have fit and actual size controls. HTML stays plain text. The [voice controls](huo/src/VoiceTools.tsx) adapt the original recording pill. Dictation needs installed, on-device browser recognition. Screen capture asks for one frame without sound and releases the tracks. Neither installs a model. Use the speaker on an answer for local playback. The system share button, where available, shares only message text after a click.

On **Beacon → Flight board**, try sending and queuing with an attachment. The portable entry keeps files in this tab. The paired loopback test accepts up to 4 MiB per turn on explicit send or queue, keeps only names and digests for retries and has no provider. A restored draft never restores files. Verify with the 106 Node tests and Baton's `tests/test_hf19_media.py` and `tests/hf19_browser.py`. Real devices, live integration and matched visual review remain open.

## HF-20 | Model debates in chat

Open **New conversation** in the portable file. Type `/debate Astra, Sonnet: Which map format should we use?` and press Ctrl+Enter or Cmd+Enter. A complete, unambiguous request starts the simulation. The chat card shows progress and the conclusion. Open **View debate** for the transcript. Closing it leaves the card where it was. Return from **Town Hall** to a conversation visited in this tab.

Try `Prepara un debate entre Astra y Claude sobre mapas` to choose just the missing Claude model. The composer menu also opens a proposal from a draft. **Use my models** can fill compatible empty seats from this tab's preferences. Review the moderator, format and limits before starting. A mention of timing asks for explicit confirmation to start now. Only the question is debated. Quotes and files stay with the chat.

The [room](huo/src/debates.ts) guards against duplicate starts, changed drafts and stale replies. The [portable simulation](huo/src/sampleDebates.ts) has scripted replies and resets on reload. The [loopback adapter](huo/src/debateApi.ts) requires explicit capability, ownership and write checks from Baton's disposable test server. It can rehearse interrupted synthesis and a lost start response without contacting a model. Run the 119 Node tests plus Baton's `tests/test_hf20_contract.py` and `tests/hf20_browser.py`. The current stack remains a pilot.

## HF-21 | Related agents and conversation versions

Open **Atlas** → **Layout and keyboard navigation** → **Details**. In **Lineage**, use the panel button to search by task, model or provider. The menu filters pending decisions or sorts the compact list by title. Open **Review visual snapshots**. Its report is available while its approval is still pending. The example question is read-only. Use **+** in a child tab to pick another agent, then return to the original tab with the arrow keys. Collapsing the panel restores the draft and selection.

In **Beacon** → **Flight board**, enable **Try sending and queuing**. Choose **Helpers**, enter a short request and send it. Open that helper from the composer and stop it independently. The offline exercise has no provider or model for helpers. It retains up to 60 helpers per version, with two active at once. The paired test server can also simulate a failed or completed helper with or without a report.

Create a handoff with **Conversation actions**. Only the selected version shows its own recent messages. Return to the original, find the handoff in **Details** and use **Open this version** to restore its draft. The panel reuses the existing details controls, tab strip, child header, composer surface and mobile sheet. The active application and visual approval remain separate.

## HF-22 | First signed-in rehearsal

The paired Baton test harness can serve this web build under `/pilot/` on loopback. It uses the application login, synthetic saved history and a private, versioned asset directory. Only that entry carries the contract, release digest and server build. The portable file and the standalone test adapter keep their original transports. A server-side switch for the installed app is outside this rehearsal.

Start from the classic chat menu in the disposable profile or open `/pilot/?thread=pilot-a`. Change conversations, open **Details**, choose **Classic chat** and use browser Back. The address retains the current thread ID for another login or fallback. A draft, quote or attachment in any open editor keeps the tab alive when opening the other client. A changed build prompts for an explicit reopen. The preview never sends an agent command.

The matching [Baton workflow](https://github.com/Marcobm1/baton/blob/main/.github/workflows/hf04.yml) builds from the full source revision and lockfile, checks the output manifest and packages the six web assets with provenance and licences. Serve the verified bytes with Python. No Node process or network download is part of serving. Verification covers the TypeScript build, 130 Node tests, the real login form, keyboard navigation, rollback and a tab holding local files. Visual sign-off, real device tests and production deployment remain open.

## HF-23 | Files and project search

In **Huo → Files**, open **Atlas**, expand **docs**, then open **guide.md** and choose **Preview**. Search for **Waypoint 180** and open the result to select its line. Try **Ctrl+S** and switch files using the tabs, their arrow keys, Home, End or browser Back. Delete closes a focused tab. The explorer is resizable on desktop and takes the available pane on a phone. An Atlas chat excerpt can also open its file at the referenced line.

The file browser takes the original search field, header, explorer pane, resize behaviour, tab styles and breadcrumbs from pinned source. A bounded Huo tree and file adapter replace host path access and the upstream environment runtime. No new dependency. The portable sample saves only in memory until reload. Baton's explicitly enabled rehearsal writes to a private, temporary Atlas folder through Huo's existing file checks. Ordinary read-only profiles retain their excerpts. No real project is mounted.

Run the build and sample checks above. The build verifies 133 pinned sources and 53 package notices. The 141 Node tests include concurrent saves, malformed data, cancellation and closed tabs. The paired [Baton checks](https://github.com/Marcobm1/baton/blob/main/tests/hf23_browser.py) cover keyboard, mobile, draft retention, navigation, stale writes and rollback. Full visual sign-off and access to live folders remain open.

## HF-24 | Changes and review

Open **Huo → Changes** or use **Review changes** in the Atlas chat or the completed task. Switch between the 100-file task and the three files from the last turn. The chat action opens a side tab. A wide workspace supports stacked and split layouts, with a separate resizable tree. On narrow screens the tree and patch share the same space. Grouped changes and counts stay separate from the existing list of helpers.

Select a line number to write a private note. Ctrl+Enter or Cmd+Enter saves it in this tab, and Escape cancels. Use Alt+Down or Alt+Up to move between changes and the horizontal arrows in the toolbar to change files. The whitespace toggle suppresses spacing-only replacements unless annotated. An updated revision detaches earlier comments and drafts so they remain readable without pointing at different code. Reloading clears all notes. The pilot never posts review text or edits a real checkout.

The client takes the tree header and ordering, lazy query index, view controls, load status, comment UI and keyboard gesture from seven additional pinned sources. Huo supplies bounded line records and the accessible tree and patch rows. No new dependency. Run the build and sample checks above (140 pinned sources, 53 package notices and 156 Node tests). See [Baton's signed-in and portable checks](https://github.com/Marcobm1/baton/blob/main/tests/hf24_browser.py). Real Git data, physical devices and full visual acceptance remain open.

## HF-25 | Git and worktrees

In the portable example open **Huo → Git** or click the branch under an Atlas chat. Atlas starts with two changes. Commit just the guide or create a worktree from a committed base without changing the local edits. Setup waits for confirmation, fails once in Atlas and succeeds on retry. Try a clean branch switch in Beacon, then open the work folder without Git. Removing a clean worktree keeps the branch. Project checks and setup are simulations throughout.

Nine more pinned files supply the toolbar and checkout labels, branch search and badges, setup row, script label and commit controls. The client can send only typed actions to an opted-in rehearsal. The [Baton fixture](https://github.com/Marcobm1/baton/blob/main/tests/hf25_fixture.py) owns Git, temporary repositories, revision checks and cleanup. No host paths, provider credentials, shell commands or repository scripts cross that boundary. The portable sample keeps all Git state in memory.

The build checks 149 sources and 53 package notices. All 174 Node tests passed. The [browser checks](https://github.com/Marcobm1/baton/blob/main/tests/hf25_browser.py) cover both themes, keyboard and touch, partial commits and stale state. Production adoption, real project permissions and visual sign-off are still pending.

## HF-26 | Pull requests and issues

Open Pull requests or Issues in the workspace menu or the command palette. The upstream list rows, status icons, detail header, tab group, check rows, activity cards, comment action and review choices use a Huo adapter. The browser only accepts fixed sample items. Comments, verdicts, chat links, watches and confirmations stay in the tab in the portable file. The signed-in [Baton rehearsal](https://github.com/Marcobm1/baton/blob/main/tests/hf26_fixture.py) runs Huo's policy with a fake GitHub transport. Nothing reaches an account.

The build checks 162 sources and 53 package notices. All 194 Node tests passed. The [browser checks](https://github.com/Marcobm1/baton/blob/main/tests/hf26_browser.py) cover keyboard and touch, draft recovery, checks, permission denial, conflicting changes and a head move during confirmation. Live repositories, persistent watches and matched device comparisons remain open.

## HF-27 | Terminal drawer

Open the Atlas chat and use the header terminal button, the command palette or Ctrl + backtick. Opening the drawer only reads sessions. Choose New terminal, try `pwd`, `ls` or `git status`, then split the pane or add a tab. Use Alt + Page Up / Page Down to cycle, Up / Down for history, Ctrl + Shift + C to copy and Escape to hide. Closing a session requires confirmation.

Four more pinned files supply the original controls, split layout, group transitions, height limits, cycling and focus routing. The offline sample keeps the transcript and drafts in memory. The signed-in [Baton rehearsal](https://github.com/Marcobm1/baton/blob/main/tests/hf27_fixture.py) uses Huo's terminal with a simulated device. Both display plain text. Neither starts a process or loads a terminal emulator.

The build checks 166 sources and 53 package notices. All 216 Node tests passed. The [browser checks](https://github.com/Marcobm1/baton/blob/main/tests/hf27_browser.py) cover desktop, phone, keyboard, touch and lost acknowledgements. Streaming, renderer selection for interactive programs and matched physical device comparisons remain open.

## HF-28 | Browser and previews

Open an Atlas conversation and use the globe or the command palette. The preview has history, stop and reload, a device toolbar, rotation, linked dimensions, a console and element selection. Select with a pointer or use the arrow keys and Enter. Escape clears a selection and closing the panel restores focus. Preview addresses are limited to `http://localhost:4173/` and its `/reports` page. These are sample names. Nothing connects to a service at that port.

The [signed-in rehearsal](https://github.com/Marcobm1/baton/blob/main/tests/hf28_fixture.py) uses Huo's existing WebViews to capture a fixed local document. The parent receives an image and bounded text. The offline sample draws script-free copies in a sandbox without same-origin access. No page can send commands to a shell or the chat.

The build checks 173 sources and 53 package notices. All 234 Node tests and [21 paired checks](https://github.com/Marcobm1/baton/blob/main/tests/hf28_browser.py) passed locally. Arbitrary destinations, streaming browser sessions, device testing and matched visual approval remain outside this rehearsal.

## Visual acceptance

The goal is full fidelity for shared surfaces in the neutral appearance. Match the reference at the same viewport, scale, theme and state. Compare layout, typography, colours, controls and interaction states. Keep identity, additional Huo features and explicit accessibility choices separate from that comparison. Record open gaps even if the build passes. Private reference images and real conversations must stay out of version control.

On the HF-05 branch the neutral desktop has a 256px sidebar, 40px header, 46rem reading column and the original glass composer surface. A native scrollbar consumes its own width. The offline and loopback builds were checked at phone and desktop sizes, including keyboard handling, larger type and reduced transparency. History, commands, details, worker panels, the timeline and rich output still need matched visual approval. Model selection and the live editor have separate ports and checks. No production client switch is part of this milestone.
