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
9. **`ext shot` reloads the extension**, so it can't show live state (a counter mid-combo). A
   `--no-reload` shot of the running instance would make it a test tool.

## Docs

10. `cmux ext --help` doesn't list `apps install`/`app.install`, and the published README of
    `manaflow-ai/cmux-extension-sample` says `cmux apps install github.com/…`, which fails as in 1.
