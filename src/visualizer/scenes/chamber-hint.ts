// Chamber's hint over another scene (Scene.hint, hints.ts): the west rose of Chartres, the scene's own round window, high at
// the right. Its panes light up from the middle outwards as the hint grows, every kick of its own track sends a wave of light
// out through them, and their colours fall from it into the picture. At the foot, by the edges, a few of the scene's candles
// rise. As it leaves the window goes out from its rim to its middle, and the candles are the last to go.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, landing, numbers, PARTS, quads, Travel } from './hint-parts';

const CANDLES = 12;

/** The palette's three colours as glass: its shares of them are what the picture of the window holds. */
const GLASS = /* glsl */ `
vec3 pane(vec3 share) { return (mix(hue(uHintA), vec3(0.36, 0.33, 0.28), 0.25) * share.r + hue(uHintB) * share.g + hue(uHintC) * share.b) * 2.6; }
`;
const ROSE_VS = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy * vec2(0.38, 0.35) - vec2(0.12, 0.11);
  vec2 at = vec2(0.5 * uHintRes.x / uHintRes.y - 0.215, 0.285) + vP;
  gl_Position = uHint > 0.0 ? vec4(at.x * 2.0 * uHintRes.y / uHintRes.x, at.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const ROSE_FS = PARTS + GLASS + /* glsl */ `
uniform sampler2D uRose;   // the window: its panes in shares of the three colours, black between them
uniform vec4 uWindow;      // how far it has turned; how far out its panes are lit; the kick's wave: how far out, how strong
varying vec2 vP;
const float R = 0.1445;
vec3 panes(vec2 q, float lod) { float c = cos(uWindow.x), s = sin(uWindow.x); q = vec2(c * q.x - s * q.y, s * q.x + c * q.y); return textureLod(uRose, vec2(q.x, -q.y) * 0.5 + 0.5, lod).rgb; }
/** How brightly the panes burn so far out. */
float burns(float r) { return smoothstep(uWindow.y + 0.06, uWindow.y - 0.10, r) * (0.85 + uWindow.w * exp(-sq((r - uWindow.z) / 0.16))); }
void main() {
  vec2 q = vP / R; float r = length(q), px = 1.5 / (uHintRes.y * R), lod = max(log2(512.0 * px) - 0.6, 0.0);
  float in_ = smoothstep(0.0, 0.16, uHint), round_ = smoothstep(1.0 + px, 1.0 - px, r);
  vec3 col = vec3(0.0), glass = vec3(0.0);
  if (r < 1.02) {
    glass = panes(q, lod);
    float lead = 1.0 - smoothstep(0.02, 0.16, glass.r + glass.g + glass.b);
    // the stone between the panes: the picture's own light on it, and its edge towards the lit glass
    vec3 near = panes(q * 1.012, lod + 1.5), room = min(behind(vec2(0.5), 7.0), 1.2), show = min(behind(gl_FragCoord.xy / uHintRes, 5.0), 1.5);
    vec3 stone = (room * 0.06 + show * 0.06 + 0.010) * (0.7 + 0.5 * vnoise(q * 40.0)) + pane(near) * burns(r) * 0.10;
    col = pane(glass) * burns(r) * 1.30 * (0.86 + 0.28 * vnoise(q * 23.0 + 5.0)) + stone * lead;
  }
  // a ring of stone round it, lit from above
  float ring = smoothstep(px, -px, abs(r - 1.035) - 0.035), lip = clamp(dot(unit(q), unit(vec2(-0.5, 0.8))) * sign(1.035 - r) , -1.0, 1.0);
  col = mix(col, min(behind(vec2(0.5), 7.0), 1.2) * (0.13 + 0.11 * lip) + 0.02 + 0.018 * lip, ring);
  float solid = max(round_, ring);
  // its colours fall from it, down and to the left
  vec3 fall = vec3(0.0); float away = max(r - 1.0, 0.0);
  if (r > 1.0) {
    vec2 to = vec2(0.42, 0.40);
    for (int i = 0; i < 14; i++) { vec2 s = q + to * (float(i) + 0.35 * hash21(gl_FragCoord.xy)) * 0.28; float rs = length(s); fall += pane(panes(s, 5.2)) * burns(rs) * smoothstep(1.05, 0.85, rs); }
    fall *= 0.024 * exp(-away * 0.85) * smoothstep(-0.75, 0.75, -dot(unit(q), unit(to)));
    fall += pane(vec3(0.33)) * 0.05 * exp(-away * 3.0) * smoothstep(0.0, 0.5, uWindow.y);
  }
  vec2 e = abs((vP + vec2(0.12, 0.11)) / vec2(0.38, 0.35)); float window = smoothstep(1.0, 0.62, max(e.x, e.y));
  gl_FragColor = vec4(col * solid + fall * window * (1.0 - solid), max(solid, max(0.35, hold(gl_FragCoord.xy / uHintRes, 0.5)) * smoothstep(0.35, 0.0, away))) * in_;
}`;

const CANDLE_VS = /* glsl */ `
uniform vec4 uCandle[${CANDLES}];   // where, how large, how bright
varying vec2 vC; varying vec2 vOn;
void main() {
  vec4 c = uCandle[gl_InstanceID]; float n = float(gl_InstanceID); vC = position.xy;
  vOn = vec2(c.w, 0.86 + 0.14 * sin(uHintT * (5.0 + 4.0 * hash11(n)) + n * 9.0) * sin(uHintT * 3.1 + n * 5.0));   // how much of it is there; its flame flickers
  gl_Position = c.w > 0.0 ? vec4((c.x + vC.x * c.z) * 2.0 * uHintRes.y / uHintRes.x, (c.y + vC.y * c.z) * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const CANDLE_FS = PARTS + /* glsl */ `
varying vec2 vC; varying vec2 vOn;
void main() {
  // the wax: a round stick with a hollow, glowing top and a run or two down its side; the wick; the flame, a drop of light; and its glow
  vec2 p = vC, f = p - vec2(0.0, 0.15), uv = gl_FragCoord.xy / uHintRes; float px = fwidth(p.x), W = 0.105, x = p.x / W;
  float top = -0.04 - 0.022 * x * x + 0.012 * sin(p.x * 60.0), foot = -0.74 - 0.045 * sqrt(max(1.0 - min(x * x, 1.0), 0.0));
  float run = smoothstep(0.024, 0.010, abs(p.x - 0.052)) * smoothstep(-0.34, -0.30, p.y) * 0.014;
  float wax = smoothstep(W + run + px, W + run - px, abs(p.x)) * smoothstep(foot - px, foot + px, p.y) * smoothstep(top + px, top - px, p.y);
  float wy = f.y > 0.0 ? f.y * 0.40 : f.y * 1.1, flame = exp(-sq(length(vec2(f.x * 1.2, wy)) * 13.0)), glow = exp(-dot(f, f) * 9.0) * 0.13 + exp(-dot(f, f) * 60.0) * 0.34;
  vec3 fire = mix(hue(uHintA), vec3(0.62, 0.34, 0.11), 0.70), show = behind(uv, 5.0); show /= 1.0 + lum(show);
  float round_ = sqrt(max(1.0 - min(x * x, 1.0), 0.0)), deep = top - p.y;
  vec3 body = (fire * vOn.y * (1.55 * exp(-deep * 9.0) + 0.24 * exp(-deep * 2.2)) + vec3(0.30, 0.27, 0.22) * (0.10 + 0.5 * show)) * (0.25 + 0.75 * round_) + fire * 0.10 * smoothstep(0.35, 0.75, x) * round_;
  float wick = smoothstep(0.012 + px, 0.012 - px, abs(p.x)) * step(top - 0.01, p.y) * smoothstep(0.09, 0.07, p.y);
  body = mix(body, vec3(0.012), wick);
  float edge = smoothstep(1.0, 0.7, max(abs(p.x), abs(p.y))), solid = max(wax, wick);
  gl_FragColor = vec4(body * solid + (fire * glow * 1.4 + mix(fire, vec3(0.5), 0.5) * flame * 4.5) * edge * vOn.y, solid) * vOn.x;
}`;

export class ChamberHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uWindow = { value: new THREE.Vector4() };
  private uCandle = { value: Array.from({ length: CANDLES }, function () { return new THREE.Vector4(); }) };
  private strong = 0;
  private travel = new Travel();
  private size: THREE.Vector2;
  private each: number[][];

  /** `rose`: the picture of the scene's own west rose. */
  constructor(rose: THREE.Texture) {
    const w = new THREE.Mesh(quads(1), hintMaterial(ROSE_VS, ROSE_FS, { uRose: { value: rose }, uWindow: this.uWindow }));
    const m = new THREE.Mesh(quads(CANDLES), hintMaterial(CANDLE_VS, CANDLE_FS, { uCandle: this.uCandle }));
    w.frustumCulled = m.frustumCulled = false; m.renderOrder = 1;
    this.size = (m.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    this.scene.add(w, m);
    const rnd = numbers(1194);
    this.each = Array.from({ length: CANDLES }, function (_, i) { return [i % 2 ? 1 : -1, rnd(), (i + rnd() * 0.6) / CANDLES, rnd()]; });
    this.enter();
  }

  enter(): void { this.strong = 0; this.travel.enter(); this.uWindow.value.set(0, 0, 0, 0); }

  update(h: HintFrame): void {
    const o = h.own;
    if (o.onKick) this.strong = 1; else if (o.onBeat) this.strong = 0;
    // it turns at its own track's tempo, once in 256 beats; a kick's wave runs out through it within the beat
    this.travel.go(h);
    this.uWindow.value.set((this.travel.at * Math.PI / 128) % (2 * Math.PI), 1.2 * clamp01((h.level - 0.05) / 0.75), 1.25 * landing(o.beatPhase * 0.7),
      0.75 * this.strong * clamp01(o.beatPhase * 10) * (1 - o.beatPhase));
    // the candles rise by the edges, each in its own time, and are gone before they reach the window
    const wide = 0.5 * this.size.x / Math.max(1, this.size.y);
    for (let i = 0; i < CANDLES; i++) {
      const [side, a, b, c] = this.each[i], u = (b + h.t * (0.018 + 0.010 * c)) % 1, size = 0.060 + 0.030 * c;
      const x = side * (wide - 0.05 - 0.20 * a * a) + 0.012 * Math.sin(h.t * 0.5 + 40 * c), y = -0.56 + 0.52 * u;
      const on = clamp01((h.level * 1.25 - 0.8 * a) / 0.2) * clamp01(u * 8) * clamp01((1 - u) * 4);
      this.uCandle.value[i].set(x, y, size, on);
    }
  }
}
