// Power mode at the cursor: sparks burst from it and the pane shakes for a moment each time you type.
// A Ghostty custom shader (cmux renders terminals with Ghostty). Uses Ghostty's cursor uniforms:
// iCurrentCursor / iPreviousCursor (x, y = top-left in pixels, y up; z, w = size) and
// iTimeCursorChange. A shader keeps no state, so "typing" is a guess: the cursor moved about one
// cell along the same row. Program output that moves the cursor the same way sparks too.

const float DURATION = 0.6;   // seconds a burst lives
const int SPARKS = 20;
const float SHAKE_PX = 3.0;   // peak shake, in pixels

float hash(float n) { return fract(sin(n) * 43758.5453123); }

void mainImage(out vec4 fragColor, in vec2 fragCoord) {
    vec4 cur = iCurrentCursor;
    vec4 prev = iPreviousCursor;
    float age = iTime - iTimeCursorChange;

    float dx = cur.x - prev.x;
    bool sameRow = abs(cur.y - prev.y) < 1.0;
    bool typing = sameRow && abs(dx) > 0.25 * cur.z && abs(dx) < 2.5 * cur.z;
    float on = (typing && age >= 0.0 && age < DURATION) ? 1.0 : 0.0;
    on *= float(iFocus);

    float kick = on * exp(-age * 18.0);
    float seed = iTimeCursorChange * 17.13;
    vec2 shake = kick * SHAKE_PX * vec2(sin(iTime * 97.0 + seed), cos(iTime * 83.0 + seed * 0.7));
    vec4 color = texture(iChannel0, (fragCoord - shake) / iResolution.xy);

    if (on > 0.0) {
        vec2 center = vec2(cur.x + cur.z * 0.5, cur.y - cur.w * 0.5) + shake;
        float life = 1.0 - age / DURATION;
        float scale = cur.w / 32.0; // cell height sets the size, so retina and font size both work
        vec3 light = vec3(0.0);
        for (int i = 0; i < SPARKS; i++) {
            float fi = float(i);
            float angle = hash(seed + fi) * 6.2831853;
            float speed = mix(80.0, 320.0, hash(seed + fi * 1.7)) * scale;
            vec2 vel = vec2(cos(angle), sin(angle) * 0.7 + 0.55) * speed;
            vec2 p = center + vel * age - vec2(0.0, 520.0 * scale) * age * age;
            float r = mix(1.5, 3.5, hash(seed + fi * 3.1)) * scale * life;
            float d = length(fragCoord - p);
            float spark = smoothstep(r + 1.0, r * 0.3, d) + 0.4 * exp(-d * d / (r * r * 8.0 + 1.0));
            vec3 hue = 0.55 + 0.45 * cos(6.2831853 * (hash(seed + fi * 5.3) * 0.35 + vec3(0.0, 0.12, 0.25)));
            light += hue * spark * life;
        }
        float fd = length(fragCoord - center);
        light += vec3(1.0, 0.75, 0.35) * exp(-fd * fd / (cur.w * cur.w * 0.6)) * exp(-age * 12.0) * 0.7;
        color.rgb += light;
    }
    fragColor = color;
}
