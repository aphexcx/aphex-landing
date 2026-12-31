// What the sun does in the lens we look through: an old zoom with an iris of seven blades. It shines into it at the second
// drop, the one flash of that drop, and a little of it stays for as long as the sun stands clear in the picture.
//
// - the veil: light that strays between the glasses and lies over everything, white gold at the sun, warm at the edges
// - the star: a blade's edge throws a fine ray to both sides, so seven blades make fourteen; and finer ones, off the glass's scratches
// - the ghosts: pictures of the iris itself, each thrown back twice between two glasses. They lie on the line from the sun
//   through the picture's middle, so each goes its own way when the camera moves, in the colours of the glasses' coats
// - the arc: one more of those, so wide that only its rim is seen
// - the dust on the front glass, out of focus, lit where the sun is near
//
// While it blinds us the iris stands wide open: the ghosts are large and round. It closes as the eye recovers.
//
// All of it is soft light, so it is drawn on a small picture of its own, which is then laid over everything.

import * as THREE from 'three';
import { ease } from '../kit';
import type { Look } from '../rain-window';
import { ADD, alone, c01, full, FULL_VS, Kit, mat, Now, Part, PLAIN, target, TAU } from './contract';
import { GLASS, GlassUniforms } from './glass';
import { DISC, freeAt, RIDGE } from './sunrise';

const BLADES = 7;
/** One number for each blade's edge, four and three of them, as a vec4 and a vec3. */
function blades(f: (a: number, i: number) => number): string {
  const v = Array.from({ length: BLADES }, function (_, i) { return f((i + 0.18) / BLADES * TAU, i).toFixed(5); });
  return 'vec4(' + v.slice(0, 4).join(', ') + '), vec3(' + v.slice(4).join(', ') + ')';
}

// Laid over everything. How much of the sun gets here is asked once for the whole picture (at its corners), so that it is the same
// everywhere, and here, not on the small picture: that one is drawn before this frame's view is
const OVER_VS = GLASS + /* glsl */ `
uniform sampler2D uView;
varying vec2 vUv; varying float vSeen;
void main() {
  vUv = uv; vSeen = 0.0;
  // the picture outside knows of the clouds, the leaves and the tree; the window of its own wood and of the word
  float lod = log2(max(uRes.y / 135.0, 1.0));
  for (int i = 0; i < 9; i++) {
    float a = float(i) * 2.4, r = sqrt(float(i) / 9.0);
    vec2 q = vec2(uSunAt.x, max(uSunAt.y, 0.5 * (uSunAt.y + ${(DISC + RIDGE).toFixed(4)}))) + 0.012 * r * vec2(cos(a), sin(a));   // (while the ridge hides a part of it: the middle of what is out)
    float s = max(smoothstep(0.35, 2.2, lum(textureLod(uView, clamp(toScreen(q), 0.004, 0.996), lod).rgb)), uMorn.x);   // (its first rim is a point: too small to be measured there, and nothing stands before it in the notch)
    if (uEye.z > 0.1) { vec2 g = uEye.xy + (q + 0.010 * r * vec2(cos(a), sin(a))) * uEye.z; s *= paneAt(g) * (1.0 - 0.30 * wordMask(g)); }
    vSeen += s / 9.0;
  }
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const OVER_FS = /* glsl */ `
uniform sampler2D uLight;
varying vec2 vUv; varying float vSeen;
void main() {
  // (a tent over its neighbours, or the fine rays show the small picture's steps)
  vec2 e = 0.5 / vec2(textureSize(uLight, 0));
  vec4 c = 0.25 * (texture2D(uLight, vUv + e) + texture2D(uLight, vUv - e) + texture2D(uLight, vUv + vec2(e.x, -e.y)) + texture2D(uLight, vUv + vec2(-e.x, e.y)));
  gl_FragColor = vec4(c.rgb * vSeen * (1.0 - uVeil.x) * (1.0 - uVeil.y), 1.0 - (1.0 - c.a) * vSeen);
}`;
const LENS_FS = /* glsl */ `
uniform vec4 uGlare;    // how much it blinds, the glare that goes slowly, the rest that stays, the flare on the line
uniform vec2 uCentre;
varying vec2 vUv;
struct Seven { vec4 a; vec3 b; };
const Seven BX = Seven(${blades(function (a) { return Math.cos(a); })}), BY = Seven(${blades(function (a) { return Math.sin(a); })}), LONG = Seven(${blades(function (_, i) { return [1, 0.62, 0.84, 0.5, 0.95, 0.7, 0.56][i]; })});
vec2 S; float open_;   // where the sun is, from the picture's middle (the picture is 1 high); how far the iris stands open
vec3 bell(vec3 x) { return exp(-x * x); }
/** How far out q lies in the iris: 1 on its edge. */
float iris(vec2 q) {
  vec4 a = q.x * BX.a + q.y * BY.a; vec3 b = q.x * BX.b + q.y * BY.b;
  return mix(max(max(max(a.x, a.y), max(a.z, a.w)), max(max(b.x, b.y), b.z)), length(q), 0.30 + 0.65 * open_);
}
/** The sun's colour, deeper with k, and never far from gold: 1 as it is. */
vec3 deeper(float k) { return pow(max(mix(uSunC, vec3(1.36, 0.96, 0.42), 0.35), 0.001), vec3(k)); }
/** What a coat of the glass throws back: 0 amber, 1 rose, 2 teal, 3 a blue violet. */
vec3 coat(float t) {
  return mix(mix(mix(vec3(1.00, 0.58, 0.20), vec3(1.00, 0.30, 0.52), clamp(t, 0.0, 1.0)), vec3(0.16, 0.86, 0.72), clamp(t - 1.0, 0.0, 1.0)), vec3(0.34, 0.42, 1.00), clamp(t - 2.0, 0.0, 1.0));
}
/**
 * One ghost. k: where on the line (1 at the sun, 0 in the middle); size; soft: how far out of focus; how: its rim, how full it is within,
 * how much of it the barrel cuts off; hue: coat(), and how far that goes on from one side of it to the other.
 */
vec3 ghost(vec2 p, float k, float size, float soft, vec3 how, vec2 hue) {
  vec2 q = (p - S * k) / (size * (1.0 + 0.30 * open_)), ax = S / max(length(S), 0.04);
  float h = iris(q);
  if (h > 1.3) return vec3(0.0);
  float side = dot(q, ax) * sign(k);
  vec3 r = vec3(h) + vec3(-0.022, 0.0, 0.026) * (1.0 + 1.4 * side);                    // (each colour is bent a little differently)
  vec3 in_ = 1.0 - smoothstep(vec3(1.0 - soft), vec3(1.0 + 0.4 * soft), r), rim = bell((r - 1.0 + 0.55 * soft) / (0.42 * soft + 0.02));
  float cut = 1.0 - smoothstep(1.0 - 0.25 - soft, 1.15, length(q + ax * sign(k) * how.z)) * step(0.001, how.z);
  return coat(hue.x + hue.y * side) * (in_ * mix(1.0, 0.25 + 0.75 * h * h, how.y) * (1.0 + 0.5 * side) + rim * how.x) * cut;
}
/** Dust on the front glass, far out of focus: soft discs, each a little brighter at its edge. */
float dustAt(vec2 p, float n, float seed) {
  vec2 i = floor(p * n + seed), f = fract(p * n + seed) - 0.5;
  float a = hash21(i), b = hash21(i + 17.7), r = mix(0.10, 0.34, b * b);
  float d = length(f - (vec2(a, hash21(i + 5.1)) - 0.5) * (1.0 - 2.0 * r) * 0.9) / r;
  return step(0.52, hash21(i + 41.3)) * (1.0 - smoothstep(0.75, 1.0, d)) * (0.55 + 0.45 * d * d) * (0.3 + 0.7 * a);
}
void main() {
  vec2 asp = vec2(uRes.x / uRes.y, 1.0), p = (vUv - 0.5) * asp;
  S = (uCentre - 0.5) * asp;
  vec2 to = p - S; float d = length(to), blind = uGlare.x, slow = uGlare.y, rest = uGlare.z;
  open_ = clamp(slow, 0.0, 1.0);
  vec2 way = to / max(d, 1e-4);
  vec3 gold = mix(uSunC, vec3(1.0), 0.25), warm = deeper(1.8), col = vec3(0.0);

  // ---- The veil: the further from the sun, the deeper its colour
  float ball = pow(1.0 + sq(d / 0.044), -1.30), wide = exp(-d * 3.4), out_ = smoothstep(0.0, 0.7, d), uneven = 0.80 + 0.40 * fbm(p * 2.1 + 7.0);
  col += gold * ball * (10.0 * blind + 2.4 * slow + 0.25 * rest);
  col += uneven * (deeper(1.5 + 2.7 * out_) * (2.1 * wide + 0.56 * exp(-d * 0.9)) * blind + deeper(1.2 + 1.2 * out_) * (wide * (0.26 * slow + 0.03 * rest) + 0.10 * exp(-d * 0.9) * slow));

  // ---- The star. Red is spread further than blue
  vec4 xa = abs(to.x * BY.a - to.y * BX.a), ya = to.x * BX.a + to.y * BY.a; vec3 xb = abs(to.x * BY.b - to.y * BX.b), yb = to.x * BX.b + to.y * BY.b;
  float w = 0.0009 + 0.0050 * d;
  float spikes = dot(exp(-xa / w), LONG.a * (1.0 + 0.35 * sign(ya))) + dot(exp(-xb / w), LONG.b * (1.0 - 0.35 * sign(yb)));
  float hair = vnoise(way * 41.0 + 3.0) * vnoise(way * 13.0 + 0.04 * uAir.z), broad = sq(vnoise(way * 2.7 + 11.0 + 0.015 * uAir.z)) * vnoise(way * 7.0 + 20.0);
  vec3 far = exp(-d * vec3(4.6, 5.6, 7.4) / (0.55 + 0.75 * open_));
  col += gold * far * (spikes * (2.6 * blind + 1.7 * slow + 0.26 * rest) + hair * hair * smoothstep(0.0, 0.16, d) * (8.0 * blind + 6.0 * slow + 0.9 * rest));
  col += warm * broad * exp(-d * 1.6) * smoothstep(0.02, 0.22, d) * (1.8 * blind + 1.3 * slow + 0.10 * rest);

  // ---- The arc round it, whole only where the light falls into the barrel
  vec3 ring = bell((vec3(d) - 0.435 * vec3(1.040, 1.0, 0.965)) / 0.013);
  float lies = 0.06 + 0.94 * smoothstep(-0.1, 0.95, dot(way, vec2(-0.80, -0.60)));
  col += (ring * vec3(1.0, 0.75, 0.62) + 0.12 * smoothstep(0.30, 0.43, d) * smoothstep(0.445, 0.43, d)) * lies * (0.55 + 0.9 * vnoise(way * 9.0 + 2.0)) * uSunC * (0.42 * slow + 0.04 * rest);

  // ---- The ghosts, out of the blinding as it goes
  vec3 g = vec3(0.0);
  g += 0.15 * ghost(p, -8.2, 0.215, 0.10, vec3(0.55, 0.8, 0.55), vec2(1.9, 0.8));
  g += 0.10 * ghost(p, -6.1, 0.120, 0.16, vec3(0.20, 0.3, 0.0), vec2(0.2, 0.4));
  g += 0.13 * ghost(p, -5.6, 0.052, 0.12, vec3(0.70, 0.9, 0.0), vec2(1.0, 0.3));
  g += 0.10 * ghost(p, -5.25, 0.056, 0.14, vec3(0.50, 0.9, 0.0), vec2(1.6, 0.3));
  g += 0.18 * ghost(p, -3.7, 0.026, 0.30, vec3(0.00, 0.0, 0.0), vec2(0.0, 0.2));
  g += 0.07 * ghost(p, -2.6, 0.170, 0.22, vec3(0.30, 0.7, 0.35), vec2(0.6, 0.6));
  g += 0.09 * ghost(p, -1.5, 0.036, 0.42, vec3(0.20, 0.4, 0.0), vec2(2.1, 0.5));
  g += 0.10 * ghost(p, 3.1, 0.075, 0.13, vec3(0.60, 0.8, 0.0), vec2(2.7, 0.5));
  g += 0.09 * ghost(p, 5.6, 0.150, 0.11, vec3(0.50, 0.8, 0.50), vec2(0.1, 0.7));
  g += 0.05 * ghost(p, 8.6, 0.330, 0.20, vec3(0.35, 0.8, 0.30), vec2(1.2, 0.9));
  col += g * mix(vec3(1.0), uSunC, 0.5) * (2.0 * slow * (1.0 - 0.7 * blind) + 0.34 * rest);

  // ---- The flare on the line: a wide warm streak through the sun, and its light over all of the picture
  if (uGlare.w > 0.0) col += uGlare.w * (gold * (0.95 * exp(-abs(p.y - S.y) * 120.0) + 0.30 * exp(-abs(p.y - S.y) * 26.0)) * exp(-abs(p.x - S.x) * 1.5) + deeper(1.6) * 0.16 * exp(-d * 0.8));

  // ---- The dust
  col += gold * (dustAt(p, 9.0, 3.0) + 0.7 * dustAt(p, 17.0, 11.0)) * exp(-d * 4.2) * (0.9 * blind + 0.6 * slow + 0.05 * rest);

  // (what is dazzled sees the rest darker, most of all round the light: so the word stands clear of it again within half a beat)
  gl_FragColor = vec4(min(col, vec3(24.0)), max(1.0 - 0.45 * blind - slow * (0.42 + 0.38 * exp(-d * d * 7.0)), 0.08));
}`;

/** How it comes and goes, `b` beats after the drop: how much it blinds (it holds for a tenth of a second and is gone by half a beat), and the glare that takes the eye eight beats to get over. */
export function glareAt(b: number): [number, number] {
  const x = Math.max(0, b);
  return [Math.exp(-Math.pow(x / 0.27, 1.6)), Math.exp(-x / 2.2) * (1 - ease((x - 4) / 4))];
}
/** Its light over the picture, and the picture as dark as its alpha says. */
const DAZZLED = Object.assign({}, ADD, { blendDst: THREE.SrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
/** Seconds in which it comes up: four frames. */
const RISE = 0.07;
/** How fast the glare, the blinding and the rest of the sun in the lens go at the most (a second): faster than any of them ever does by itself, so that only a hot cue meets it. */
const FALLS = 3, CLEARS = 12, MOVES = 2.5;

export class Lens implements Part {
  private uGlare = { value: new THREE.Vector4() };
  private up = 1;            // how far the flash has come up, and how much of it there is
  private much = 1;
  private slow = 0;          // the glare and the blinding as they are now, and the rest of the sun in the lens
  private blind = 0;
  private rest = 0;
  /** The sun's flare on the line, 0 to 1 (rain-window.ts, flareAt). */
  flare = 0;
  private sun: THREE.Mesh;
  private light = target(16, 16);
  private lensPass: THREE.Scene;
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  room: THREE.Object3D[];
  passes: THREE.Object3D[];
  /** `view`: the picture outside; `uCentre`: where the sun is on the screen. */
  constructor(kit: Kit, glass: GlassUniforms, view: THREE.Texture, private uCentre: { value: THREE.Vector2 }) {
    this.passes = [this.lensPass = alone(full(mat(kit, FULL_VS, LENS_FS, { uGlare: this.uGlare, uCentre }, PLAIN)))];
    this.sun = full(mat(kit, OVER_VS, OVER_FS, Object.assign({ uView: { value: view }, uLight: { value: this.light.texture } }, glass), DAZZLED), 21);
    this.room = [this.sun];
  }
  enter(): void { this.up = this.much = 1; this.flare = this.slow = this.blind = this.rest = 0; this.uGlare.value.set(0, 0, 0, 0); }
  /**
   * How much of the sun is in the lens besides the flash, from the look as it is (`l`) and as the story wants it (`goes`). While it crests the
   * ridge the bloom alone says it (sunrise.ts); by day it is there as soon as the land lies in the sun. `cued`: a hot cue has just taken us
   * elsewhere: it goes where the story wants it in some frames, never in one. `cut`: the whole picture is cut.
   */
  shines(l: Readonly<Look>, goes: Readonly<Look>, cut: boolean, cued: boolean, dt: number): void {
    const crests = freeAt(goes.rise) < 1, there = function (o: Readonly<Look>): number { return Math.max(o.glint, crests ? 0 : c01((o.sun - 0.45) / 0.3)); };
    if (cut) { this.rest = there(goes); this.slow = this.blind = 0; return; }
    const most = MOVES * dt;
    this.rest += Math.max(-most, Math.min(most, there(cued ? goes : l) - this.rest));
  }
  /**
   * The flash, `b` beats after the drop that is the sun's (a large number: none). `begins`: with this frame it does, and so much of
   * it (1: all; 0: it does not begin); `there`: and we have jumped into it, so it is there at once. Returns how much brighter the
   * sun itself is by it, 0 to 1.
   */
  flash(b: number, begins: number, there: boolean, dt: number): number {
    if (begins > 0) { this.up = there ? 1 : 0; this.much = begins; }
    this.up = Math.min(1, this.up + dt / RISE);
    const [blind, slow] = glareAt(b), up = b < 16 ? ease(this.up) * this.much : 0;
    this.blind = Math.max(up * blind, this.blind - CLEARS * dt); this.slow = Math.max(up * slow, this.slow - FALLS * dt);
    this.uGlare.value.x = this.blind; this.uGlare.value.y = this.slow + 0.30 * this.flare * (1 - this.slow); this.uGlare.value.w = this.flare;
    return this.slow;
  }
  update(n: Now): void {
    const G = this.uGlare.value, c = this.uCentre.value, in_ = Math.min(c.x, 1 - c.x, c.y, 1 - c.y), clear = n.through * this.rest;
    G.z = clear * ease((in_ + 0.04) / 0.08) * (1 + 0.3 * (n.swell - 0.5) * n.intensity * n.sunny + 0.9 * this.flare);
    this.sun.visible = G.x + G.y + G.z + G.w > 0.004;
  }
  resize(w: number, h: number): void { const k = Math.min(0.5, 720 / h); this.light.setSize(Math.max(1, Math.round(w * k)), Math.max(1, Math.round(h * k))); }
  draw(r: THREE.WebGLRenderer): void {
    if (!this.sun.visible) return;
    r.setRenderTarget(this.light); r.render(this.lensPass, this.flat);
  }
}
