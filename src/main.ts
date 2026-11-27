// Power mode for cmux: a combo counter that climbs as you type in the focused terminal, with
// sparks on every hit and a shout at each milestone. Inspired by hoovercj/vscode-power-mode.
//
// cmux gives an extension no keystroke event, so the focused terminal's output is polled: an
// echo of one typed key comes back as a small burst of bytes. Bigger bursts are program output
// and don't count.
import { cmux, computed, HStack, Panel, Particles, signal, Spacer, Text, VStack, ZStack, section } from "cmux-extension-sdk"

const POLL_MS = 120
const COMBO_TIMEOUT_MS = 2500
// One typed key's echo: a few bytes in a shell, a few hundred when a TUI (claude, paw chat) repaints
// its prompt line and footer; fast typing lands several in one poll. A poll with more than this is
// program output, and an estimate of keys per poll is capped so a repaint can't jump the combo.
const MAX_TYPING_BYTES = 8192
const MAX_KEYS_PER_POLL = 6
const MILESTONES: Array<[number, string]> = [
  [100, "GODLIKE"],
  [50, "UNSTOPPABLE"],
  [25, "RAMPAGE"],
  [10, "ON FIRE"],
]

const [combo, setCombo] = signal(0)
const [best, setBest] = signal(0)
// Particles fires one burst per increase of `burst`, so this only ever counts up.
const [hits, setHits] = signal(0)
const [problem, setProblem] = signal<string | null>(null)
const shout = computed(() => MILESTONES.find(([n]) => combo() >= n)?.[1] ?? null)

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

// The size of one key's echo in this terminal: the smallest recent burst (a lone key).
let keySize = 0
function keysIn(bytes: number): number {
  if (keySize === 0 || bytes < keySize) keySize = bytes
  return Math.max(1, Math.min(MAX_KEYS_PER_POLL, Math.round(bytes / keySize)))
}

function hit(now: number, keys: number) {
  const next = (now - lastHit > COMBO_TIMEOUT_MS ? 0 : combo()) + keys
  lastHit = now
  setCombo(next)
  if (next > best()) setBest(next)
  setHits(hits() + 1)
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

async function poll() {
  if (polling) return
  polling = true
  try {
    const now = Date.now()
    const focused = await focusedTerminal()
    if (focused !== terminal) {
      cmux.log(`focused terminal: ${focused}`)
      terminal = focused
      keySize = 0
      if (terminal) offset = await tail(terminal)
    } else if (terminal) {
      const bytes = await drain(terminal)
      if (bytes > 0 && bytes <= MAX_TYPING_BYTES) hit(now, keysIn(bytes))
    }
    if (combo() > 0 && now - lastHit > COMBO_TIMEOUT_MS) setCombo(0)
    setProblem(null)
  } catch (e) {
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
}

export const renderSection = section(() => {
  start()
  return Panel({ title: "Power mode" }, [
    ZStack([
      // First in the ZStack: drawn behind the counter, filling its frame.
      Particles({ preset: "sparkles", burst: hits, colors: () => (combo() >= 25 ? ["#ff3b30", "#ff9500", "#ffcc00"] : null) }).frame({ height: 64 }),
      VStack({ alignment: "leading", spacing: 4 }, [
        HStack([
          Text(() => (combo() > 0 ? `${combo()}× combo` : "Start typing")).font(() => (combo() >= 10 ? "title2" : "headline")),
          Spacer(),
          Text(() => (best() > 0 ? `best ${best()}` : "")).font("caption").color("secondary"),
        ]),
        Text(() => problem() ?? shout() ?? "").font("caption").color(() => (problem() ? cmux.theme.danger : cmux.theme.warning)),
      ]),
    ]),
  ])
})
