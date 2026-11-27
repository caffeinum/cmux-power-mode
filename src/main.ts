// Power mode for cmux: a combo counter that climbs as you type in the focused terminal, with
// sparks on every hit and a shout at each milestone. Inspired by hoovercj/vscode-power-mode.
//
// cmux gives an extension no keystroke event, so the focused terminal's output is polled: an
// echo of one typed key comes back as a tiny chunk (1 to 4 visible characters). Bigger chunks
// are program output and don't count.
import { cmux, computed, HStack, Panel, Particles, signal, Spacer, Text, VStack, section } from "cmux-extension-sdk"

const POLL_MS = 120
const COMBO_TIMEOUT_MS = 2500
const MAX_KEY_CHUNK = 4
const MILESTONES: Array<[number, string]> = [
  [100, "GODLIKE"],
  [50, "UNSTOPPABLE"],
  [25, "RAMPAGE"],
  [10, "ON FIRE"],
]

const [combo, setCombo] = signal(0)
const [best, setBest] = signal(0)
const [boom, setBoom] = signal("idle")
const [problem, setProblem] = signal<string | null>(null)
const shout = computed(() => MILESTONES.find(([n]) => combo() >= n)?.[1] ?? null)

let terminal: string | null = null
let offset: string | undefined
let lastHit = 0
let polling = false
let started = false

const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(\x07|\x1b\\)|\x1b[@-_]/g

export function keystrokesIn(chunk: string): number {
  const visible = chunk.replace(ANSI, "").replace(/[\r\n\x00-\x08\x0b-\x1f\x7f]/g, "")
  if (visible.length === 0) return chunk.includes("\b") || chunk.includes("\x7f") ? 1 : 0
  return visible.length <= MAX_KEY_CHUNK ? 1 : 0
}

async function focusedTerminal(): Promise<string | null> {
  const panes = await cmux.pane.list({})
  const pane = panes.find((p) => p.focused)
  if (!pane) return null
  const tabs = await cmux.tab.list({ pane: pane.id })
  const tab = tabs.find((t) => t.focused)
  if (!tab || tab.content_kind !== "terminal" || typeof tab.content_id !== "string") return null
  return tab.content_id
}

function hit(now: number) {
  const next = now - lastHit > COMBO_TIMEOUT_MS ? 1 : combo() + 1
  lastHit = now
  setCombo(next)
  if (next > best()) setBest(next)
  setBoom(`hit-${next}`)
}

async function poll() {
  if (polling) return
  polling = true
  try {
    const now = Date.now()
    const focused = await focusedTerminal()
    if (focused !== terminal) {
      terminal = focused
      offset = undefined
    }
    if (terminal) {
      const read = await cmux.terminal.output_read({ terminal, after: offset, max_bytes: 4096 })
      const first = offset === undefined
      offset = read.next_offset
      if (!first && keystrokesIn(read.text) > 0) hit(now)
    }
    if (combo() > 0 && now - lastHit > COMBO_TIMEOUT_MS) setCombo(0)
    setProblem(null)
  } catch (e) {
    setProblem((e as Error).message)
  } finally {
    polling = false
  }
}

function start() {
  if (started) return
  started = true
  cmux.timer.every(POLL_MS, () => void poll())
}

export const renderSection = section(() => {
  start()
  return Panel({ title: "Power mode" }, [
    VStack({ alignment: "leading", spacing: 4 }, [
      HStack([
        Text(() => (combo() > 0 ? `${combo()}× combo` : "Start typing")).font("headline"),
        Spacer(),
        Text(() => (best() > 0 ? `best ${best()}` : "")).font("caption").color("secondary"),
      ]),
      Text(() => problem() ?? shout() ?? "").font("caption").color(() => (problem() ? cmux.theme.danger : cmux.theme.warning)),
      Particles({ preset: "sparkles", burst: () => Math.min(16, 4 + Math.floor(combo() / 5)), rate: 0, trigger: boom, size: 1 }),
    ]),
  ])
})
