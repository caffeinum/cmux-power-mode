# Power mode for cmux

[![Get it on cmux](https://cmux.com/extensions/badge.svg)](https://cmux.com/extensions/caffeinum/cmux-power-mode)

A sidebar combo counter for [cmux](https://cmux.com): it climbs as you type in the focused terminal,
throws sparks on every hit and shouts at 10, 25, 50 and 100. Inspired by
[vscode-power-mode](https://github.com/hoovercj/vscode-power-mode).

cmux gives extensions no keystroke event, so it reads the focused terminal's output: the echo of one
typed key is a small burst (up to 600 bytes, so a TUI repainting its prompt still counts) and counts as
a hit; bigger bursts are program output and don't. Keys that don't echo are missed, and fast streaming output can add the odd hit.
The combo resets after 2.5 s without typing.

Scopes: `workspace:read` (find the focused pane and tab), `terminal:read` (read its output).

## Sparks at the cursor (shader)

An extension can only draw in cmux's sidebar and panes, so the explosions at the cursor are a Ghostty
custom shader, `shaders/power_mode.glsl`: sparks burst from the cursor and the pane shakes for a
moment whenever the cursor moves about one cell along its row. Add to the Ghostty config cmux loads
(`cmux ghostty diagnostics` lists it; on NIGHTLY `~/.config/cmux-next/classic-ghostty/config.ghostty`):

```
custom-shader = /path/to/cmux-power-mode/shaders/power_mode.glsl
custom-shader-animation = true
```

then `cmux settings reload-configuration`.

## Install

```sh
cmux ext add caffeinum/cmux-power-mode
# on a NIGHTLY where its install step fails (FEEDBACK.md #1):
cmux action run app.install --app local/cmux-power-mode
```

## Work on it

```sh
cmux ext dev            # in this folder: validate, build, load, then reload on every save
```

Edit `src/main.ts` and save. Each save prints one line: `reloaded in N ms`, or the error with
its file and line (the last version that loaded stays on screen). The extension's log lines
print as they come. Ctrl-C stops; the extension stays installed (`--remove-on-exit` removes it).
While you work on it, cmux loads it as `local/cmux-power-mode`.

The first run asks you to install it (cmux shows a card; confirm it once). Until then cmux
loads it as a preview, so `cmux ext dev --once` still says whether it loads.

Place the section from the sidebar's edit mode.

## In an agent's loop

```sh
cmux ext dev --once --json   # one validate + build + reload; exit 0 ok, 1 load, 3 no cmux, 4 manifest, 5 build
```

## Share it

This folder is a git repository with everything cmux needs at its root. Commit `dist/main.js`
with the source, so the repository loads as it is.

```sh
cmux ext publish        # checks it is ready to list and prints the steps
cmux ext pack           # release/cmux-extension.tar.gz and release/cmux-app.v2.json, with the sha256
```

`cmux ext publish` checks the manifest, that the id starts with your GitHub account, the badge
above, the `repository` field and a picture (an `icon` or `screenshots`), then prints the steps:
push to GitHub; make a release whose tag is the manifest's `version` with the two files
`cmux ext pack` writes (cmux installs and updates from releases); and open a pull request to
manaflow-ai/cmux-extensions adding the entry it prints to `extensions.json`. `--write-badge` puts
the badge in this README.

## Files

- `cmux-app.json`: the manifest (id, what it adds to cmux, the scopes it asks for).
- `DESIGN.md`: how the view should look (the shape of a view, tones, fonts, symbols). Read it
  before you change `src/main.ts`; the template already follows it.
- `src/main.ts`: the code. It imports `cmux-extension-sdk`. `dist/main.js` is built from it
  (`bun` on PATH; without it, `dist/main.js` is loaded as it is).
- `sdk/`: `cmux-extension-sdk` as the cmux that made this folder ships it (SDK `API_VERSION`
  matches that cmux). `tsconfig.json` points the import here, so nothing is installed from a
  registry. `cmux ext new` in a newer cmux gives a newer copy.
- `cmux-app.d.ts`: the types of everything cmux gives the script; `cmux ext dev` keeps it
  matching the running cmux.
- `.gitignore`: what stays out of the repository.
