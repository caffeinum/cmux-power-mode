# Feedback for cmux

Notes from building this extension on cmux NIGHTLY (CLI `cmux 1.0.0 (0e07217)`, app `8a3db88`,
bundle `com.cmuxterm.app.nightly`), 2026-11-27. Each item: what happened, what I expected.

## Installing

1. **`cmux apps install local/<id>` fails with `cmux: unknown resource scope "apps"`.** So does the
   install step at the end of `cmux ext add OWNER/NAME` (it prints "asking you to install … in cmux",
   then the same error). The app does have the action: `cmux action run app.install --app local/<id>`
   works and shows the install card. `cmux ext dev`'s own hint ("next: cmux apps install …") points
   at the broken command.
2. **`cmux action run app.install --arg app=local/<id>` is accepted and runs**, showing an install
   card with no app. An unknown flag (`--arg`) should be refused, not ignored.
3. **`cmux ext shot` after `cmux ext add` from GitHub** answers with
   `local/<id> is being developed from ~/Library/Caches/cmux-next/extensions/github.com/<owner>/<repo>`.
   An extension added from GitHub reads as "being developed", and `ext shot`/`ext dev` from the
   source folder refuse until `cmux ext remove`. Expected: added ≠ in development, or one line
   saying how to switch between them.

## The APIs

4. **No input event for extensions.** The event table (`sdk/tables/events.json`) has
   workspace/screen/pane/tab/terminal/agent/chat/settings/github/theme `.changed`, nothing for
   typing; `terminal.input.*` only sends. `cmux docs search keystroke` finds nothing. An extension
   that reacts to typing (this one) has to poll `terminal.output_read` and guess from the size of
   each burst. Asking for: a `terminal.input` event (or a throttled "the person typed in terminal X"
   signal, no key contents needed) under its own scope.
5. **`terminal.attach` can't be read from an extension.** It is `stream_open` and its items
   (`TerminalAttachPatch` with `cursor`) would give exact cursor moves, but the extension runtime
   has no way to read a stream it opened.
6. **No layer over a terminal pane.** `Particles` exists, but only inside an extension's own view
   (sidebar, pane, widget). Power mode wants sparks at the cursor: a cursor-anchored overlay, or a
   uniform an extension can set on the Ghostty `custom-shader` (e.g. `iCombo`, `iTimeLastInput`).
7. **`terminal.output_read`'s `complete` is always `false` on a live terminal** and the docs don't
   say what it means; a read without `after` answers the tail. I first looped "until complete" and
   never caught up. A line in the op's doc ("complete = the terminal ended; a short page is the
   end") would have saved that.
8. **`cmux terminal <t> output read --json` prints invalid JSON**: raw control characters (ESC,
   etc.) inside the `text` string, so `jq` fails with "control characters from U+0000 through
   U+001F must be escaped". Python's `json.loads(..., strict=False)` reads it.
9a. **`terminal.output_read` with `max_bytes` above ~8 KiB fails** on some terminals with
   `operation.failed: could not read terminal output` (12000 fails, 8192 works, same terminal, same
   moment), while others take 65536. Expected: a clamp to the limit, or a limit in the docs and a
   `usage.invalid` naming it.
9b. **Where a read without `after` starts is inconsistent**: on one terminal it answered the tail,
   on another offset 0 (the whole history). The only way I found to get the end offset is a read
   with `after` far past the end (it answers `complete: true` at the end). An `after: "end"` (or
   the end offset in `terminal.get`) would be clearer.
9. **`ext shot` reloads the extension**, so it can't show live state (a counter mid-combo). A
   `--no-reload` shot of the running instance would make it a test tool.
6a. **No way to move or shake the window.** The Ghostty shader can shake one terminal's pixels, but
   the sidebar and title bar stay still; there's no `window.frame`/offset op (window actions are
   dock/stash/screenshot only). A host-run "nudge the whole window content by {x, y}" (or a `shake`
   loop effect at window level) would let power mode shake all of cmux.
6b. **The API's focused tab doesn't follow the window.** With the `manager` tab selected and typed
   into in the window, `tab.list` marks another tab (`paw chat @evals-intern`, the workspace's
   namesake) `focused: true`, and the screen layout's `active_tab_id` names that one too. An
   extension that follows "the focused terminal" watches the wrong one. (Also: the id Claude Code
   sees as its own terminal, `caller.terminal_id` in `cmux identify`, isn't in `terminal.list`.)
   From the source (8a3db88): by design the selected tab is the window's own (`TabSelectionMemory.swift`:
   "the daemon's `active_tab` is only a shared default"; `plans/cmux-next/focus.md`), and the daemon's
   `active_tab` only moves on daemon-side ops (a tab created with focus), so it sticks on the newest
   CLI-created tab. `cmux tab focused get` asks the app and is right; extensions have no such read and
   no event on a click. Asking for: the window's selection in `window_record` (the spec says it holds
   "selected tab per pane"; `WindowRecordMirror.swift` leaves it out) or an app-owned `focus.get` op
   for extensions, plus an event when it changes.

## Status on cmux 2.0.0 nightly (app bde8a03), 2026-12-10

Fixed:
- 1: `cmux apps install local/<id>` is a real command again (no more "unknown resource scope"). Right after launch it answered "app.install is disabled right now"; `ext dev` installed fine.
- 3: `ext dev`/`ext shot` take over an added extension and say how to go back.
- 4: `terminal.input` (scope `terminal_typing:read`), a per-terminal count, never the keys; `onTerminalInput` in the SDK. The extension counts with it.
- 5: `terminal.attach` is readable from an extension (an item callback, `render.cursor`).
- 6, 6a: `effect.sparks` at a terminal's cursor and `effect.shake` of the whole window (scope `effect:write`). The extension uses both.
- 6b: `window_record.changed`, with the window's own `selected_tabs` and `focused_pane`.
- 9: `cmux ext shot --no-reload`.
- 9b: `terminal.output_read` takes `after: "end"` and answers `end_offset`.
- 10: `cmux ext --help` lists `apps install`.

Better, not quite:
- 2: `--arg app=local/x` now reaches the app ("no such app") instead of an empty card, but an unknown flag still isn't refused.

Still open:
- 7: `complete` is still `false` on a live terminal and its doc still doesn't say what it means (`end_offset` makes it matter less).
- 6 (the rest): no uniform an extension can set on the Ghostty shader, so the shader's number is the line length, not the key count.

11. **`effect:write` and `terminal_typing:read` don't work after approval (2.0.0 nightly, app bde8a03).**
    The manifest asks for both; the install card was approved (apps.json records the install with a
    `scopes_digest`), yet every `cmux.effect.shake`/`cmux.effect.sparks` call fails with "this app
    cannot call effect.shake" / "… effect.sparks", and `onTerminalInput` (and a raw
    `cmux.events.on("terminal.input")`) never fires while typing in a cmux terminal. Same after a
    version bump, `ext remove` + fresh install, an app restart, and with `ext dev` stopped. Expected:
    the approved scopes take effect, or the card/refusal says what's missing.
    Same for `session:write` (an older scope): after approving 0.3.0, `cmux.session.terminal_defaults.update`
    answers "this app cannot call session.terminal_defaults.update", while the CLI's
    `cmux session current terminal defaults set --cursor` works.
12. **An extension with no `implements` entry never runs.** A runtime-only manifest validates (`ext dev --once`
    ok true) and installs, but its module is never started, so no log and no listeners. Expected: either it
    runs, or validation says an extension needs a place to show up.

Not rechecked: 8 (raw control characters in `--json`) and 9a (`max_bytes` over 8 KiB). Right after the
app restarted, `output_read` answered empty text on every terminal, so neither could be reproduced.

## Docs

10. `cmux ext --help` doesn't list `apps install`/`app.install`, and the published README of
    `manaflow-ai/cmux-extension-sample` says `cmux apps install github.com/…`, which fails as in 1.
