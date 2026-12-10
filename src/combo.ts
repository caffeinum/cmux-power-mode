// The combo rides in the low bits of the cursor colour (cmux takes "#rrggbb" only), and
// shaders/power_mode.glsl decodes it from iCurrentCursorColor:
// r low 3 bits = combo bits 7..5, g low 3 bits = bits 4..2, b low 2 bits = bits 1..0,
// b bit 2 = the opposite of the base's bit 2, so the shader can tell our colours from the bare theme's.
export const BASE_CURSOR = "#654735" // Gruvbox Material Light's cursor-color
export const MAX_COMBO = 255

const [BASE_R, BASE_G, BASE_B] = [1, 3, 5].map((i) => parseInt(BASE_CURSOR.slice(i, i + 2), 16))
const WRITTEN_FLAG = ((BASE_B >> 2) & 1) ^ 1

export function encodeCombo(combo: number): string {
  if (!Number.isInteger(combo) || combo < 0 || combo > MAX_COMBO) throw new Error(`combo must be an integer in 0..${MAX_COMBO}, got ${combo}`)
  const channels = [(BASE_R & ~7) | (combo >> 5), (BASE_G & ~7) | ((combo >> 2) & 7), (BASE_B & ~7) | (WRITTEN_FLAG << 2) | (combo & 3)]
  return `#${channels.map((v) => v.toString(16).padStart(2, "0")).join("")}`
}
