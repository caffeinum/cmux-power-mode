// Power mode for cmux: a combo counter that climbs with every key you type, sparks at the cursor
// and a shake of the whole window; the number pops and jiggles as in hoovercj/vscode-power-mode.
//
// cmux tells an extension when the person types (`terminal.input`, a count, never the keys) and
// plays sparks and shakes for it (`effect.sparks`, `effect.shake`).
import { cmux, onTerminalInput, Particles, signal, Text, ZStack, section } from "cmux-extension-sdk"

const COMBO_TIMEOUT_MS = 2500
// cmux plays at most 4 shakes a second for every app together.
const SHAKE_EVERY_MS = 300
const [combo, setCombo] = signal(0)
// Each hit pops the number (scale) and knocks it sideways (jiggle); a timer settles both, and the
// view's spring animates the way back.
const [pop, setPop] = signal(1)
const [jiggle, setJiggle] = signal({ x: 0, y: 0 })
// Particles fires one burst per increase of `burst`, so this only ever counts up.
const [hits, setHits] = signal(0)

let terminal: string | null = null
let lastHit = 0
let lastShake = 0
let started = false

// vscode-power-mode's colour: hsl(100 - 1.2 × combo) — green, through yellow, to red.
function comboColor(n: number): string {
  const h = Math.max(0, 100 - n * 1.2) / 360
  const f = (k: number) => {
    const t = (k + h * 12) % 12
    return Math.round(255 * (0.45 - 0.45 * Math.max(-1, Math.min(t - 3, 9 - t, 1))))
  }
  return `#${[f(0), f(8), f(4)].map((v) => v.toString(16).padStart(2, "0")).join("")}`
}

function report(what: string) {
  return (e: unknown) => cmux.log(`${what} failed: ${(e as Error).message}`)
}

// `count` keys typed into `term`: the combo climbs by each, a new terminal or a pause starts over.
function hit(term: string, count: number) {
  const now = Date.now()
  const fresh = term !== terminal || now - lastHit > COMBO_TIMEOUT_MS
  if (fresh) cmux.log(`combo starts in ${term}`)
  terminal = term
  lastHit = now
  const next = (fresh ? 0 : combo()) + count
  setCombo(next)
  setHits(hits() + 1)

  const kick = 2 + Math.min(10, next / 8)
  setPop(1.25 + Math.min(0.35, next / 200))
  setJiggle({ x: (Math.random() * 2 - 1) * kick, y: (Math.random() * 2 - 1) * kick })
  cmux.timer.after(70, () => {
    setPop(1)
    setJiggle({ x: 0, y: 0 })
  })

  const intensity = Math.min(1, 0.3 + next / 60)
  cmux.effect.sparks({ terminal: term, intensity, color: comboColor(next) }).catch(report("sparks"))
  if (now - lastShake >= SHAKE_EVERY_MS) {
    lastShake = now
    cmux.effect.shake({ intensity: Math.min(1, 0.2 + next / 100) }).catch(report("shake"))
  }
}

function start() {
  if (started) return
  started = true
  onTerminalInput(({ terminal, count }) => hit(terminal, count))
  cmux.timer.every(250, () => {
    if (combo() > 0 && Date.now() - lastHit > COMBO_TIMEOUT_MS) setCombo(0)
  })
  cmux.log("power mode: listening")
}

// Listen from load, not from the sidebar section: the effects play even when the section isn't placed.
start()

export const renderSection = section(() => {
  return ZStack([
    // First in the ZStack: drawn behind the number, filling the frame.
    Particles({ preset: "sparkles", burst: hits, colors: () => [comboColor(combo())] }),
    Text(() => String(combo()))
      .font(() => 44 + Math.min(combo(), 80) * 0.4)
      .weight("black")
      .fontDesign("monospaced")
      .contentTransition("numericText")
      .color(() => (combo() > 0 ? comboColor(combo()) : cmux.theme.text.tertiary))
      .glow(() => (combo() > 0 ? { color: comboColor(combo()), radius: 6 + Math.min(combo(), 60) / 6, opacity: 0.8 } : null))
      .scale(pop)
      .offset(jiggle)
      .animation({ spring: { response: 0.18, dampingFraction: 0.35 } })
      .help("Power mode combo"),
  ]).frame({ height: 96 })
})
