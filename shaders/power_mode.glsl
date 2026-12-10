// Power mode at the cursor, in one Ghostty custom shader (cmux renders terminals with Ghostty):
// sparks burst from the cursor, the pane shakes, and a combo number next to the cursor pops,
// jiggles and turns from green to red. Inspired by hoovercj/vscode-power-mode.
//
// A shader keeps nothing between frames, so the cmux extension (src/main.ts) counts the combo, the
// keys typed in a row (0..255, back to 0 after 2.5 s without a key), and passes it in the cursor
// colour: the high bits keep the theme's cursor colour (#654735), the low bits carry the combo.
//   red   low 3 bits = combo bits 7..5
//   green low 3 bits = combo bits 4..2
//   blue  low 2 bits = combo bits 1..0, blue bit 2 = the opposite of the base's bit 2
// That flag marks a colour the extension wrote: the bare theme colour decodes as 0, nothing drawn.

// ─── Inputs ──────────────────────────────────────────────────────────────────────────────────────
// Everything below reads only these; swap the right-hand side when cmux gives a shader real uniforms
// (manaflow-ai/cmux#63172).

// The keystroke count of the current combo, 0..255: decoded from the cursor colour while the
// extension writes it, else the cursor's column on its row (no extension, or cmux refusing its write).
#define COMBO_INPUT (fromExtension() ? cursorColorCombo() : lineCombo())
// When the last key was pressed. Today: when the cursor last moved (output moves it too).
#define LAST_KEY_TIME iTimeCursorChange
// Whether the last cursor move was the person typing: a combo is running (extension), or the cursor
// stepped about one cell along its row (line-length fallback).
#define WAS_TYPING (fromExtension() ? cursorColorCombo() > 0 : looksLikeTyping())

// cmux NIGHTLY's renderer hands the shader y-DOWN coordinates (fragCoord and the cursor alike; the
// cursor spans y − h … y): measured from where the number landed. Upstream Ghostty is y-up: set 0.
#define SCREEN_Y_DOWN 1
const float UP = SCREEN_Y_DOWN == 1 ? -1.0 : 1.0; // multiply a y offset by this to go up the screen

// ─── Tuning ──────────────────────────────────────────────────────────────────────────────────────
const float COMBO_TIMEOUT = 2.5;  // seconds without a move before the combo hides
const float SPARK_LIFE = 0.6;     // seconds a burst of sparks lives
const int MAX_SPARKS = 24;
const float SHAKE_MIN_PX = 3.0;   // peak shake at the start of a combo, in pixels
const float SHAKE_MAX_PX = 6.0;   // …growing to this by a 30× combo, and no further
const float NUMBER_CELLS = 1.6;   // digit height, in cell heights

// ─── Decoding ────────────────────────────────────────────────────────────────────────────────────

const int BASE_CURSOR_FLAG = (0x35 >> 2) & 1; // blue bit 2 of #654735

ivec3 cursorBytes() { return ivec3(round(iCurrentCursorColor.rgb * 255.0)); }

bool fromExtension() { return ((cursorBytes().b >> 2) & 1) != BASE_CURSOR_FLAG; }

int cursorColorCombo() {
    ivec3 c = cursorBytes();
    return ((c.r & 7) << 5) | ((c.g & 7) << 2) | (c.b & 3);
}

// ─── Line-length fallback ────────────────────────────────────────────────────────────────────────

// One cell's width: the block cursor's width, else a monospace guess from its height.
float cellWidth() {
    return iCurrentCursor.z > iCurrentCursor.w * 0.3 ? iCurrentCursor.z : iCurrentCursor.w * 0.5;
}

int lineCombo() {
    return min(255, int(floor(iCurrentCursor.x / max(cellWidth(), 1.0))));
}

bool looksLikeTyping() {
    float dx = iCurrentCursor.x - iPreviousCursor.x;
    bool sameRow = abs(iCurrentCursor.y - iPreviousCursor.y) < 1.0;
    return sameRow && abs(dx) > 0.25 * cellWidth() && abs(dx) < 2.5 * cellWidth();
}

// ─── Drawing ─────────────────────────────────────────────────────────────────────────────────────

float hash(float n) { return fract(sin(n) * 43758.5453123); }

// vscode-power-mode's colour: hsl(100 − 1.2 × combo) at full saturation — green → yellow → red.
vec3 comboColor(int n) {
    float h = max(0.0, 100.0 - float(n) * 1.2) / 360.0;
    vec3 k = mod(vec3(0.0, 8.0, 4.0) + h * 12.0, 12.0);
    return 0.45 - 0.45 * clamp(min(k - 3.0, 9.0 - k), -1.0, 1.0); // lightness 45%, as the original
}

float segment(vec2 p, vec2 a, vec2 b) {
    vec2 pa = p - a, ba = b - a;
    return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)) - 0.2; // heavy, like font-weight 900
}

// A seven-segment digit in a 1 × 2 box (origin bottom-left); distance in box units.
float digit(vec2 p, int d) {
    int m = d == 0 ? 63 : d == 1 ? 6 : d == 2 ? 91 : d == 3 ? 79 : d == 4 ? 102 : d == 5 ? 109 : d == 6 ? 125 : d == 7 ? 7 : d == 8 ? 127 : 111;
    float r = 1e5;
    if ((m & 1) != 0) r = min(r, segment(p, vec2(0.1, 2.0), vec2(0.9, 2.0)));
    if ((m & 2) != 0) r = min(r, segment(p, vec2(1.0, 1.9), vec2(1.0, 1.1)));
    if ((m & 4) != 0) r = min(r, segment(p, vec2(1.0, 0.9), vec2(1.0, 0.1)));
    if ((m & 8) != 0) r = min(r, segment(p, vec2(0.1, 0.0), vec2(0.9, 0.0)));
    if ((m & 16) != 0) r = min(r, segment(p, vec2(0.0, 0.9), vec2(0.0, 0.1)));
    if ((m & 32) != 0) r = min(r, segment(p, vec2(0.0, 1.9), vec2(0.0, 1.1)));
    if ((m & 64) != 0) r = min(r, segment(p, vec2(0.1, 1.0), vec2(0.9, 1.0)));
    return r;
}

// "×", in a box 0.8 wide, sitting low like the original's `${count}×`.
float times(vec2 p) {
    return min(segment(p, vec2(0.1, 0.15), vec2(0.7, 0.85)), segment(p, vec2(0.1, 0.85), vec2(0.7, 0.15)));
}

// Up to three digits (the combo stops at 255) then "×", left to right, 1.55 box widths apart.
float number(vec2 p, int n) {
    n = clamp(n, 0, 255);
    int count = n >= 100 ? 3 : n >= 10 ? 2 : 1;
    float r = 1e5;
    int div = count == 3 ? 100 : count == 2 ? 10 : 1;
    for (int i = 0; i < 3; i++) {
        if (i >= count) break;
        r = min(r, digit(p - vec2(float(i) * 1.55, 0.0), (n / div) % 10));
        div /= 10;
    }
    return min(r, times(p - vec2(float(count) * 1.55, 0.0)));
}

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec4 cur = iCurrentCursor;
    float age = iTime - LAST_KEY_TIME;
    // A combo belongs to one visit to this tab: a key pressed before it last gained focus doesn't count.
    bool typing = WAS_TYPING && iFocus != 0 && LAST_KEY_TIME > iTimeFocus;
    int combo = COMBO_INPUT;
    float seed = LAST_KEY_TIME * 17.13;
    float px = cur.w / 32.0; // scale everything with the cell, so retina and font size both work

    // Shake: a kick on every keystroke, decaying fast; 3 px growing to 6 px by a 30× combo.
    float amp = mix(SHAKE_MIN_PX, SHAKE_MAX_PX, min(float(combo), 30.0) / 30.0);
    float kick = (typing && age >= 0.0) ? exp(-age * 18.0) : 0.0;
    vec2 shake = kick * amp * vec2(sin(iTime * 97.0 + seed), cos(iTime * 83.0 + seed * 0.7));
    vec4 color = texture(iChannel0, (fragCoord - shake) / iResolution.xy);
    vec2 center = vec2(cur.x + cur.z * 0.5, cur.y - cur.w * 0.5) + shake; // y − h/2 is the middle either way
    vec3 tint = comboColor(combo);

    // Sparks: more of them as the combo grows.
    if (typing && age >= 0.0 && age < SPARK_LIFE) {
        float life = 1.0 - age / SPARK_LIFE;
        int sparks = min(MAX_SPARKS, 6 + combo / 2);
        vec3 light = vec3(0.0);
        for (int i = 0; i < MAX_SPARKS; i++) {
            if (i >= sparks) break;
            float fi = float(i);
            float angle = hash(seed + fi) * 6.2831853;
            float speed = mix(80.0, 320.0, hash(seed + fi * 1.7)) * px;
            vec2 vel = vec2(cos(angle), (sin(angle) * 0.7 + 0.55) * UP) * speed;
            vec2 p = center + vel * age - vec2(0.0, 520.0 * px * UP) * age * age;
            float r = mix(1.5, 3.5, hash(seed + fi * 3.1)) * px * life;
            float d = length(fragCoord - p);
            float spark = smoothstep(r + 1.0, r * 0.3, d) + 0.4 * exp(-d * d / (r * r * 8.0 + 1.0));
            light += mix(vec3(1.0, 0.8, 0.4), tint, 0.6) * spark * life;
        }
        float fd = length(fragCoord - center);
        light += vec3(1.0, 0.75, 0.35) * exp(-fd * fd / (cur.w * cur.w * 0.6)) * exp(-age * 12.0) * 0.7;
        color.rgb += light;
        color.a = max(color.a, clamp(max(light.r, max(light.g, light.b)), 0.0, 1.0));
    }

    // The combo number: up and to the right of the cursor; pops and jiggles on each key, fades out
    // in the last half second before the timeout.
    if (typing && combo > 0 && age >= 0.0 && age < COMBO_TIMEOUT) {
        // As the original: it jumps big on each key and eases back (½ every ~0.12 s), and the resting
        // size grows with the combo.
        float pop = 1.0 + 0.6 * exp2(-age / 0.12);
        float grow = 1.0 + min(float(combo), 100.0) / 200.0;
        float unit = cur.w * NUMBER_CELLS * 0.5 * pop * grow; // a digit is 2 units tall
        vec2 jiggle = (vec2(hash(seed + 7.0), hash(seed + 11.0)) * 2.0 - 1.0) * amp * exp(-age * 16.0);
        // The digits' baseline sits a little above the cursor's top edge, to its right.
        float top = SCREEN_Y_DOWN == 1 ? cur.y - cur.w : cur.y;
        vec2 anchor = vec2(cur.x + cur.z + cur.w * 0.4, top + cur.w * 0.15 * UP) + jiggle + shake;
        vec2 q = fragCoord - anchor;
        q.y *= UP; // the digit boxes are drawn y-up
        float d = number(q / unit, combo) * unit;
        float fade = smoothstep(COMBO_TIMEOUT, COMBO_TIMEOUT - 0.5, age);
        // The original's look: white text, a 2 px stroke and a 15 px glow in the combo colour.
        float edge = 2.0 * px;
        float body = smoothstep(1.0, -1.0, d);
        float outline = smoothstep(edge + 1.0, edge - 1.0, d) * (1.0 - body);
        float glow = exp(-max(d - edge, 0.0) / (15.0 * px * 0.5)) * 0.7 * (1.0 - body - outline);
        // cmux's window is translucent: the pane's background pixels have alpha < 1, so everything
        // drawn here raises alpha too (premultiplied "over"), or it shows only on top of text.
        color.rgb += tint * glow * fade;
        color.a = max(color.a, glow * fade);
        color = mix(color, vec4(tint, 1.0), outline * fade);
        color = mix(color, vec4(1.0), body * fade);
    }

    fragColor = color;
}
