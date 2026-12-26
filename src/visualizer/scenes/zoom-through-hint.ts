// Zoom Through's hint over another scene (Scene.hint, hints.ts): its endless fall, small. In the upper right corner stands the
// far point of light, and round it the nebula opens, one out of the other for ever: a new one every bar of its own track,
// with a push on every beat, as the scene falls through its nest. In the upper left corner the Webb telescope glides in and
// turns its golden mirror to us, and the show falls into itself in the gold. Dust flies out of the star past us along the edges. As the
// hint leaves the fall runs backwards, as in the scene's own end: the shells shrink into the point.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, Inset, landing, numbers, PARTS, quads } from './hint-parts';
import { FOIL } from './zoom-through-webb';

/** The eye looks from this far: there a unit is a height of the picture. */
const FAR = 5;
// All of it stands in the upper corners, over the slope of the A and over the X of the largest words there are (test/hint-words.ts:
// Cyber Fuji's, Solines', Nixie's). There is less room at 16 to 10 than at 16 to 9
/** The telescope: how large ten metres of it are where the picture is `wide` to each side of its middle, its place from the upper left corner in those, and the part of the screen it is drawn in. */
export function webbSize(wide: number): number { return Math.min(0.095, Math.max(0.045, 0.064 + 0.29 * (wide - 0.8))); }
const WEBB_X = 0.85, WEBB_Y = -0.70, PART = { w: 0.20, h: 0.165 };
/** The point of light from the upper right corner, and how far out the nebula reaches. */
export const STAR_X = -0.042, STAR_Y = -0.040, REACH = 0.044;
/** How much larger each nebula is than the next one in it, and how many are drawn. */
const NEST = 2.7, SHELLS = 3;
const MOTES = 44;

const NEBULA_VS = /* glsl */ `
uniform vec4 uFall;
varying vec2 vP;
void main() {
  vP = position.xy * ${(REACH * 1.45).toFixed(4)};
  vec2 at = vec2(0.5 * uHintRes.x / uHintRes.y + ${STAR_X.toFixed(3)}, 0.5 + ${STAR_Y.toFixed(3)}) + vP;
  gl_Position = uFall.w > 0.0 ? vec4(at.x * 2.0 * uHintRes.y / uHintRes.x, at.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const NEBULA_FS = PARTS + /* glsl */ `
uniform sampler2D uNebula;   // Webb's Southern Ring: the shell warm, the light inside it cold
uniform vec4 uFall;          // how far we have fallen from one shell to the next (0 to 1); how far it has turned; the kick; how much of it is open
varying vec2 vP;
void main() {
  float px = 1.0 / uHintRes.y, open = uFall.w, d = length(vP), r = d / (${REACH.toFixed(4)} * open + 1e-4), grow = smoothstep(0.0, 0.12, uHint);
  vec3 A = mix(hue(uHintA), vec3(0.36), 0.15), B = hue(uHintB), C = mix(hue(uHintA), hue(uHintC), 0.55), light = vec3(0.0); float body = 0.0;
  // one out of the other: each comes out of the point, opens, and thins out at the rim. (All of a shell hangs on k: on the bar line it is where the next one was)
  for (int i = 0; i < ${SHELLS}; i++) {
    float k = uFall.x + float(i), size = pow(${NEST.toFixed(1)}, k - ${(SHELLS - 1).toFixed(1)}), a = uFall.y + 0.45 * k, s = sin(a), c = cos(a);
    vec2 q = vec2(c * vP.x - s * vP.y, s * vP.x + c * vP.y) / (${REACH.toFixed(4)} * open * size + 1e-4);
    if (dot(q, q) >= 1.0) continue;
    vec3 t = textureLod(uNebula, 0.5 + 0.5 * q, max(0.0, log2(512.0 * px / (${REACH.toFixed(4)} * open * size + 1e-4)))).rgb;
    float l = max(t.r, max(t.g, t.b)), warm = smoothstep(-0.25, 0.30, (t.r - t.b) / max(l, 0.02)), here = smoothstep(0.0, 0.9, k) * smoothstep(${SHELLS.toFixed(1)}, ${(SHELLS - 0.75).toFixed(2)}, k);
    // (as the scene shows it: the palette's colours, its threads out of the dark, white only at its brightest)
    float w = pow(max(l, 0.0), 1.5) * mix(0.24, 1.35, smoothstep(0.35, 0.80, warm)) * here;
    light += (mix(mix(C, B, warm), vec3(0.42), smoothstep(0.75, 1.0, l) * 0.6) * 1.75 + t * 0.18) * w;
    // (it holds back what is behind its threads and its shell, not a disc of the sky)
    vec3 thick = textureLod(uNebula, 0.5 + 0.5 * q, 5.5).rgb; body = max(body, here * smoothstep(0.04, 0.34, max(thick.r, max(thick.g, thick.b))) * smoothstep(1.0, 0.75, length(q)));
  }
  // the point itself: a hot heart, a flat streak and thin spikes, that burn up on its own kick
  float a = d > 1e-6 ? atan(vP.y, vP.x) + uFall.y * 0.3 : 0.0, ray = pow(abs(cos(a * 3.0)), 60.0) + 0.5 * pow(abs(cos(a * 3.0 + 0.5236)), 90.0), burn = 0.75 + 0.9 * uFall.z;
  float window = smoothstep(${(REACH * 1.45).toFixed(4)}, ${(REACH * 0.95).toFixed(4)}, max(abs(vP.x), abs(vP.y)));
  light += (A * 1.7 + 0.4) * burn * (1.6 * exp(-sq(d / 0.0040)) + 0.22 * exp(-d * 60.0) + 0.55 * ray * exp(-d * 26.0) + 0.55 * exp(-abs(vP.y) * 420.0) * exp(-abs(vP.x) * 13.0));
  light += B * uFall.z * exp(-sq((r - 0.25 - 0.8 * (1.0 - uFall.z)) / 0.10)) * 0.35 * open;
  float dark = max(max(0.55, hold(gl_FragCoord.xy / uHintRes, 0.22)) * body, 0.62 * hold(gl_FragCoord.xy / uHintRes, 0.40) * smoothstep(1.05, 0.30, r));
  gl_FragColor = vec4(light * window, min(dark, 0.95) * window) * grow;
}`;

const MOTE_VS = /* glsl */ `
attribute vec4 aWay;     // which way it flies (an angle), where on its way it began, how large, its colour
uniform vec3 uTrip;      // how far we have fallen in all; how fast; which way
varying vec2 vQ; flat varying vec2 vHow;
void main() {
  // it flies out of the star, and is seen near it and where it passes the edges, not before the middle
  float wide = 0.5 * uHintRes.x / uHintRes.y, u = fract(aWay.y + uTrip.x * 0.5), out_ = 0.05 * exp(3.64 * u); vec2 d = vec2(cos(aWay.x), sin(aWay.x)), at = vec2(wide + ${STAR_X.toFixed(3)}, 0.5 + ${STAR_Y.toFixed(3)}) + d * out_;
  float edge = max(abs(at.x) / wide, abs(at.y) * 2.0), on = max(smoothstep(0.66, 0.92, edge), smoothstep(0.22, 0.10, out_)) * smoothstep(0.0, 0.12, u) * smoothstep(0.0, 0.10, 1.0 - u) * smoothstep(aWay.y * 0.7, aWay.y * 0.7 + 0.2, uHint);
  float px = 1.0 / uHintRes.y, r = max(aWay.z * (0.5 + u), 0.8 * px), l = r + min(out_, 0.9) * (0.010 + 0.060 * uTrip.y);
  vQ = vec2(position.x * (uTrip.z < 0.0 ? -1.0 : 1.0), position.y); vHow = vec2(on * min(1.0, aWay.z * (0.5 + u) / r), aWay.w);
  vec2 s = at + d * position.x * l * 1.6 + vec2(-d.y, d.x) * position.y * r * 2.2;
  gl_Position = on > 0.002 ? vec4(s.x * 2.0 * uHintRes.y / uHintRes.x, s.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const MOTE_FS = PARTS + /* glsl */ `
varying vec2 vQ; flat varying vec2 vHow;
void main() {
  // a bright head and a thin tail
  float k = (0.40 * smoothstep(-1.0, 0.6, vQ.x) * smoothstep(1.0, 0.7, vQ.x) + 1.1 * exp(-sq((vQ.x - 0.62) / 0.13))) * exp(-4.5 * vQ.y * vQ.y) * smoothstep(1.0, 0.7, abs(vQ.y));
  vec3 by = min(behind(gl_FragCoord.xy / uHintRes, 5.0), 2.0);
  gl_FragColor = vec4((mix(hue(uHintA), hue(uHintB), vHow.y) * 1.5 + 0.25) * (0.75 + lum(by)) * k * vHow.x, 0.0);
}`;

const WEBB_VS = /* glsl */ `
attribute vec2 aKind;   // how much light its folds let in, what it is made of
varying vec3 vN, vW, vO; varying float vLit; flat varying int vKind;
void main() {
  vO = position; vLit = aKind.x; vKind = int(aKind.y * 255.0 / 40.0 + 0.5); vN = mat3(modelMatrix) * normal;
  vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w;
}`;
const WEBB_FS = PARTS + FOIL + /* glsl */ `
uniform vec4 uFall;
uniform vec2 uGlint;     // the kick's light on the mirror: how far across it is, how strong
varying vec3 vN, vW, vO; varying float vLit; flat varying int vKind;
/** The show in the gold, falling into itself: what is in its middle comes on and on. */
vec3 falling(vec2 l) {
  float z = uFall.x, a = 0.44 * pow(${NEST.toFixed(1)}, -z); vec2 f = vec2(-l.x, l.y), far = abs(mod(0.5 + f * a * ${NEST.toFixed(1)} + 1.0, 2.0) - 1.0);   // (past its edge it comes back mirrored)
  vec3 c = mix(behind(0.5 + f * a, 1.5), behind(far, 1.5), smoothstep(0.30, 1.0, z)); return c * 1.5 / (1.0 + 1.6 * lum(c));
}
void main() {
  vec3 v = unit(vW), n = unit(vN); if (dot(n, v) > 0.0) n = -n;
  float lit = 0.12 + 0.88 * vLit;
  if (vKind == 1 || vKind == 2) n = unit(n + 0.26 * crumple(vO * vec3(5.0, 9.0, 30.0)) + 0.10 * crumple(vO * vec3(26.0, 26.0, 90.0)));   // (film drawn tight: long soft creases)
  vec3 r = reflect(v, n); float edge = pow(clamp(1.0 + dot(v, n), 0.0, 1.0), 4.0), front = max(-dot(n, v), 0.0);
  // it is lit by the show, from the middle of the picture, and by a little light of its own over a dark one
  vec2 at = vW.xy / max(-vW.z, 0.1) * ${FAR.toFixed(1)} * vec2(uHintRes.y / uHintRes.x, 1.0) + 0.5;
  vec3 room = min(behind(vec2(0.5), 7.0), 1.5), show = min(behind(vec2(0.5, 0.45), 5.0), 2.5), key = room * 0.7 + show * 0.6 + 0.40 * mix(vec3(1.0), hue(uHintA) * 2.0, 0.4);
  float side = max(dot(n, unit(vec3(0.80, -0.20, 0.45))), 0.0);
  vec3 soft = (key * (0.06 + 1.25 * side * side + 0.35 * side + 0.22 * front) + hue(uHintB) * 0.30 * (0.5 + 0.5 * n.y)) * lit;
  vec3 seen = behind(at + r.xy * vec2(0.30, 0.42), 4.0); seen = seen / (1.0 + 0.6 * lum(seen)) + (room * 0.7 + 0.13) * (exp(-sq((r.y - 0.42) / 0.12)) + 1.4 * exp(-sq((r.x - 0.30) / 0.10) - sq(r.y / 0.5))) + 0.010;
  vec3 c;
  if (vKind == 0) {   // the mirror: gold, its panes each a little its own
    vec2 l = vec2(vO.y, vO.z - 0.03) / 0.31; vec3 gold = mix(vec3(1.0, 0.68, 0.26), hue(uHintA) * 2.0, 0.18);
    float glint = uGlint.y * exp(-sq((l.x * 0.8 + l.y * 0.6 - uGlint.x) / 0.22));
    c = gold * (falling(l + (n.xy - vec2(0.0, 0.1)) * 0.25) * 1.15 + soft * 0.60 + seen * 0.35 + (0.10 + 0.13 * smoothstep(-1.0, 1.0, l.x + l.y)) * (0.6 + lum(room))) * (0.55 + 0.45 * vLit) + (gold + 0.25) * glint * 0.75 + edge * key * 0.2;
  } else if (vKind == 1) c = vec3(0.86, 0.88, 0.95) * (soft * 0.34 + seen * 1.05 * lit + vec3(1.0, 0.68, 0.26) * lum(key) * 0.30 * exp(-6.0 * dot(vO.xy - vec2(0.15, 0.0), vO.xy - vec2(0.15, 0.0)))) + edge * key * 0.25 * lit;   // (near the mirror its gold falls on it)
  else if (vKind == 2) c = mix(vec3(0.86, 0.62, 0.72), hue(uHintC) * 2.0, 0.35) * (soft * 0.42 + seen * 0.80 * lit) + edge * key * 0.22 * lit;
  else if (vKind == 3) c = vec3(0.10) * soft + (0.05 + 0.5 * edge) * seen * lit;
  else if (vKind == 5) c = vec3(0.05, 0.07, 0.16) * soft + (0.12 + edge) * seen * lit;
  else c = vec3(0.60) * soft + (0.10 + 0.6 * edge) * seen * lit;
  gl_FragColor = vec4(max(c, 0.0), 1.0);
}`;

/** The fall within a bar: a quarter of the way on each beat, most of it at its beginning. */
function pushed(beatInBar: number, phase: number): number { return (beatInBar + 0.35 * phase + 0.65 * landing(phase * 1.3)) / 4; }
function near(x: number): number { return x - Math.round(x); }

export class ZoomThroughHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private inset = new Inset(700, 576);
  private uFall = { value: new THREE.Vector4() };
  private uTrip = { value: new THREE.Vector3() };
  private uGlint = { value: new THREE.Vector2(-2, 0) };
  private webb: THREE.Mesh;
  private trip = 0;             // how far we have fallen, in shells: back again as the hint leaves
  private at = NaN;             // where in its bar its own track was a frame ago (pushed)
  private way = 1;              // 1 falling, -1 back
  private speed = 0;
  private strong = 0;
  private size: THREE.Vector2;
  private pose = new THREE.Matrix4(); private turn = new THREE.Matrix4();
  /** The telescope's own ways: its mirror looks along x, its shield lies under it; turned to us (x: out of the picture, z: up in it). */
  private own = new THREE.Matrix4().set(0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1);

  /** The scene's own telescope and its photograph of the nebula. */
  constructor(webb: THREE.BufferGeometry, nebula: THREE.IUniform) {
    const rnd = numbers(3391), way = new Float32Array(MOTES * 4);
    for (let i = 0; i < MOTES; i++) way.set([(0.92 + 0.72 * (i + rnd() * 0.8) / MOTES) * Math.PI, rnd(), 0.0012 + 0.0022 * rnd() * rnd(), rnd()], i * 4);
    const neb = new THREE.Mesh(quads(1), hintMaterial(NEBULA_VS, NEBULA_FS, { uNebula: nebula, uFall: this.uFall }));
    const dust = new THREE.Mesh(quads(MOTES, { aWay: [way, 4] }), hintMaterial(MOTE_VS, MOTE_FS, { uTrip: this.uTrip }));
    this.size = (neb.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    this.webb = this.inset.add(webb, WEBB_VS, WEBB_FS, { uFall: this.uFall, uGlint: this.uGlint });
    (this.webb.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
    this.webb.matrixAutoUpdate = false;
    [neb, dust, this.inset.lay].forEach((m, i) => { m.renderOrder = i; m.frustumCulled = false; this.scene.add(m); });
    this.enter();
  }

  enter(): void { this.trip = this.speed = this.strong = 0; this.at = NaN; this.way = 1; this.uFall.value.set(0, 0, 0, 0); this.uTrip.value.set(0, 0, 1); this.uGlint.value.set(-2, 0); }

  update(h: HintFrame): void {
    const o = h.own, wide = 0.5 * this.size.x / Math.max(1, this.size.y), t = h.t, back = h.side === 'leaving' ? -1 : 1, at = pushed(o.beatInBar, o.beatPhase), beats = h.dt * o.bpm / 60;
    // The fall: a shell a bar, on the bar line. A hot cue only shifts the track's place in its bar: that is made up for within a bar, never in one frame
    if (this.at !== this.at) { this.trip = back * at; this.way = back; } else {
      let step = near(at - this.at); if (step < 0 || step > 0.75 * beats + 1e-6) step = beats / 4;   // (its own way is never faster than that)
      this.way += (back - this.way) * (1 - Math.exp(-beats * 0.8));
      const on = step * this.way; this.trip += on + near(back * at - this.trip - on) * (1 - Math.exp(-beats));
      this.speed = h.dt > 0 ? step / Math.max(beats / 4, 1e-6) : 0;
    }
    this.at = at;
    if (o.onKick) this.strong = 1; else if (o.onBeat) this.strong = 0;
    const kick = this.strong * Math.exp(-3.5 * o.beatPhase) * clamp01(o.beatPhase * 14);
    this.uFall.value.set(this.trip - Math.floor(this.trip), 0.05 * t, kick, landing(h.level / 0.77));
    this.uTrip.value.set(this.trip, clamp01(this.speed / 3), this.way);
    this.uGlint.value.set(-1.5 + 3 * landing(o.beatPhase * 0.8), this.strong * (1 - o.beatPhase) * clamp01(o.beatPhase * 10));

    // The telescope: in from beyond the left edge, its back to us at first, then its mirror
    const come = landing((h.level - 0.36) / 0.50), off = 1 - come;   // (it is gone when the hint only lingers: never one half of it at the edge)
    const size = webbSize(wide), m = this.webb.matrix.makeRotationZ(-0.10 + 0.05 * Math.sin(t * 0.17) - 0.20 * off).multiply(this.turn.makeRotationX(0.40)).multiply(this.pose.makeRotationY(0.42 - 1.9 * off + 0.10 * Math.sin(t * 0.13))).multiply(this.own).multiply(this.turn.makeScale(size, size, size));
    m.setPosition(-wide + WEBB_X * size - 0.22 * off, 0.5 + WEBB_Y * size + 0.002 * Math.sin(t * 0.29), -FAR);
    this.webb.matrixWorldNeedsUpdate = true;
    this.inset.draw(-wide, 0.5 - PART.h, PART.w, PART.h, 1 / FAR, come > 0 ? 1 : 0);
  }
}
