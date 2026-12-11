// Power mode for cmux: this extension only keeps the combo (keys typed in a row, 0..255) and hands
// it to shaders/power_mode.glsl through the cursor colour, which a Ghostty shader can read
// (iCurrentCursorColor; layout in ./combo). The shader draws the sparks, the shake and the number.
import { cmux, onTerminalInput, section, Text } from "cmux-extension-sdk"
import { encodeCombo, MAX_COMBO } from "./combo"

const COMBO_TIMEOUT_MS = 2500
const WRITE_EVERY_MS = 50

let combo = 0
let terminal: string | null = null
let lastInput = 0
let written: number | null = null
let lastWrite = 0
let writePending = false
let lastError = ""

function write() {
  writePending = false
  if (combo === written) return
  const value = combo
  written = value
  lastWrite = Date.now()
  cmux.session.terminal_defaults.update({ cursor: encodeCombo(value) }).then(() => (lastError = ""), (e: unknown) => {
    written = null
    const message = (e as Error).message
    if (message !== lastError) cmux.log(`cursor colour for combo ${value} failed: ${message}`)
    lastError = message
  })
}

function scheduleWrite() {
  if (writePending) return
  const wait = WRITE_EVERY_MS - (Date.now() - lastWrite)
  if (wait <= 0) return write()
  writePending = true
  cmux.timer.after(wait, write)
}

function setCombo(next: number) {
  combo = Math.min(MAX_COMBO, next)
  scheduleWrite()
}

function input(term: string, count: number) {
  const now = Date.now()
  const fresh = term !== terminal || now - lastInput > COMBO_TIMEOUT_MS
  terminal = term
  lastInput = now
  setCombo((fresh ? 0 : combo) + count)
}

onTerminalInput(({ terminal, count }) => input(terminal, count))
cmux.timer.every(250, () => {
  if (combo > 0 && Date.now() - lastInput > COMBO_TIMEOUT_MS) setCombo(0)
  else if (combo !== written) scheduleWrite()
})
setCombo(0)
cmux.log("power mode: counting keys")

// cmux starts an extension only where it shows up, so it keeps a one-line section; the combo itself
// is drawn by the shader at the cursor.
export const renderSection = section(() => Text("Power mode is on: the shader draws the combo at your cursor."))
