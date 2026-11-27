// Power mode for cmux: a combo counter that climbs as you type in the focused terminal, with
// sparks on every hit; the number pops and jiggles as in hoovercj/vscode-power-mode.
//
// cmux gives an extension no keystroke event, so the focused terminal's output is polled: an
// echo of one typed key comes back as a small burst of bytes. Bigger bursts are program output
// and don't count.
import { cmux, on, Particles, signal, Text, ZStack, section } from "cmux-extension-sdk"

// Fast enough that one keystroke shows within a frame or two. Each poll is a single output_read:
// the focused terminal is looked up only when focus changes (pane/tab/screen events).
const POLL_MS = 30
const COMBO_TIMEOUT_MS = 2500
// One typed key's echo: a few bytes in a shell, a few hundred when a TUI (claude, paw chat) repaints
// its prompt line and footer; fast typing lands several in one poll. A poll with more than this is
// program output, and an estimate of keys per poll is capped so a repaint can't jump the combo.
const MAX_TYPING_BYTES = 8192
const MAX_KEYS_PER_POLL = 6
const [combo, setCombo] = signal(0)
// Each hit pops the number (scale) and knocks it sideways (jiggle); a timer settles both, and the
// view's spring animates the way back. As in vscode-power-mode's combo meter.
const [pop, setPop] = signal(1)
const [jiggle, setJiggle] = signal({ x: 0, y: 0 })
// Particles fires one burst per increase of `burst`, so this only ever counts up.
const [hits, setHits] = signal(0)
const [problem, setProblem] = signal<string | null>(null)

let terminal: string | null = null
let offset = "0"
let lastHit = 0
let polling = false
let started = false

let lastWhy = ""
function debugNull(why: string): null {
  if (why !== lastWhy) cmux.log(why)
  lastWhy = why
  return null
}

async function focusedTerminal(): Promise<string | null> {
  const panes = await cmux.pane.list({})
  const pane = panes.find((p) => p.focused)
  if (!pane) return debugNull(`no focused pane among ${panes.length}`)
  const tabs = await cmux.tab.list({ pane: pane.id })
  const tab = tabs.find((t) => t.focused)
  if (!tab || tab.content_kind !== "terminal" || typeof tab.content_id !== "string")
    return debugNull(`pane ${pane.id}: tab ${JSON.stringify(tab ?? null).slice(0, 200)}`)
  return tab.content_id
}

// The size of one key's echo in this terminal: the lower quartile of recent typing bursts. Most
// polls hold one key, so this lands on one key's size, and a stray tiny burst (a cursor blink, a
// bell) can't shrink it the way a running minimum did.
const recent: number[] = []
function keysIn(bytes: number): number {
  recent.push(bytes)
  if (recent.length > 32) recent.shift()
  const sorted = [...recent].sort((a, b) => a - b)
  const keySize = sorted[Math.floor(sorted.length / 4)]
  const keys = Math.max(1, Math.min(MAX_KEYS_PER_POLL, Math.round(bytes / keySize)))
  return keys
}

// One keystroke: +1, a pop, a jiggle, a burst of sparks.
function bump() {
  const now = Date.now()
  const next = (now - lastHit > COMBO_TIMEOUT_MS ? 0 : combo()) + 1
  lastHit = now
  setCombo(next)
  setHits(hits() + 1)
  const kick = 2 + Math.min(10, next / 8)
  setPop(1.25 + Math.min(0.35, next / 200))
  setJiggle({ x: (Math.random() * 2 - 1) * kick, y: (Math.random() * 2 - 1) * kick })
  cmux.timer.after(70, () => {
    setPop(1)
    setJiggle({ x: 0, y: 0 })
  })
}

// Several keys in one poll still count one at a time, spread across the poll.
function hit(keys: number) {
  bump()
  for (let i = 1; i < keys; i++) cmux.timer.after((i * POLL_MS) / keys, bump)
}

// Bytes the terminal printed since the last poll. Pages stay at 8 KiB: a bigger max_bytes fails with
// "could not read terminal output" on some terminals. `complete` stays false on a live terminal, so a
// page shorter than the limit is the end.
const PAGE = 8192
async function drain(term: string): Promise<number> {
  let bytes = 0
  for (let page = 0; page < 16; page++) {
    const read = await cmux.terminal.output_read({ terminal: term, after: offset, max_bytes: PAGE })
    const got = Number(read.next_offset) - Number(offset)
    bytes += got
    offset = read.next_offset
    if (got < PAGE) break
  }
  return bytes
}

// A read past the end answers the end offset: start there, so old output never counts.
const PAST_END = "999999999999"
async function tail(term: string): Promise<string> {
  return (await cmux.terminal.output_read({ terminal: term, after: PAST_END, max_bytes: 1 })).next_offset
}

let focusDirty = true
let pollStarted = 0
// A call cmux never answers would leave `polling` set and stop the counter for good; give up on a
// poll after a second and start fresh.
const POLL_TIMEOUT_MS = 1000

async function poll() {
  if (polling && Date.now() - pollStarted < POLL_TIMEOUT_MS) return
  if (polling) cmux.log("poll stuck; starting over")
  polling = true
  pollStarted = Date.now()
  try {
    if (focusDirty) {
      focusDirty = false
      const focused = await focusedTerminal()
      if (focused !== terminal) {
        cmux.log(`focused terminal: ${focused}`)
        terminal = focused
        recent.length = 0
        if (terminal) offset = await tail(terminal)
        return
      }
    }
    if (terminal) {
      const bytes = await drain(terminal)
      if (bytes > 0 && bytes <= MAX_TYPING_BYTES) hit(keysIn(bytes))
    }
    if (combo() > 0 && Date.now() - lastHit > COMBO_TIMEOUT_MS) setCombo(0)
    setProblem(null)
  } catch (e) {
    focusDirty = true
    const message = (e as Error).message
    if (message !== problem()) cmux.log(`poll failed: ${message}`)
    setProblem(message)
  } finally {
    polling = false
  }
}

function start() {
  if (started) return
  started = true
  cmux.log("power mode: polling")
  cmux.timer.every(POLL_MS, () => void poll())
  cmux.timer.every(2000, () => (focusDirty = true)) // a missed focus event costs at most 2 s
  for (const stream of ["pane.changed", "tab.changed", "screen.changed", "workspace.changed"] as const) {
    try {
      on(stream, () => (focusDirty = true))
    } catch (e) {
      cmux.log(`can't hear ${stream}: ${(e as Error).message}`)
    }
  }
}

// vscode-power-mode's colour: hsl(100 - 1.2 × combo) — green, through yellow, to red.
function comboColor(n: number): string {
  const h = Math.max(0, 100 - n * 1.2) / 360
  const f = (k: number) => {
    const t = (k + h * 12) % 12
    return Math.round(255 * (0.45 - 0.45 * Math.max(-1, Math.min(t - 3, 9 - t, 1))))
  }
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, "0")).join("")}`
}

export const renderSection = section(() => {
  start()
  return ZStack([
    // First in the ZStack: drawn behind the number, filling the frame.
    Particles({ preset: "sparkles", burst: hits, colors: () => [comboColor(combo())] }),
    Text(() => (problem() ? "!" : String(combo())))
      .font(() => 44 + Math.min(combo(), 80) * 0.4)
      .weight("black")
      .fontDesign("monospaced")
      .contentTransition("numericText")
      .color(() => (problem() ? cmux.theme.danger : combo() > 0 ? comboColor(combo()) : cmux.theme.text.tertiary))
      .glow(() => (combo() > 0 ? { color: comboColor(combo()), radius: 6 + Math.min(combo(), 60) / 6, opacity: 0.8 } : null))
      .scale(pop)
      .offset(jiggle)
      .animation({ spring: { response: 0.18, dampingFraction: 0.35 } })
      .help(() => problem() ?? "Power mode combo"),
  ]).frame({ height: 96 })
})
