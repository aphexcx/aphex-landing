// Flythrough's hint over another scene (Scene.hint, hints.ts): one of its cars comes up beside us in the lower left corner,
// its bar of light burning, the picture in its paint. High at the right hangs a piece of the start line, and its five pairs
// of lamps come on one after another, each on a bar line of its own track. And on every bar line a gate of light flies over
// us: a thin frame that opens out past the edges of the picture, and runs along the car's roof as it passes. As the hint
// leaves, the lamps go out one by one and the car falls back out of the picture.

import * as THREE from 'three';
import { hintMaterial, hintQuad } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, Inset, landing, PARTS, quads, Travel } from './hint-parts';

/** The eye over the road, in the scene's units, and how much of the world a unit before it is as high as the picture. */
const EYE = 8.0, LENS = 0.95;
/** The car: where the middle of its rear stands from the eye (at 16:9), how far ahead, and how it is turned. */
const CAR_X = -0.685, CAR_Z = -18.6, YAW = 0.12;
/** The car's part of the screen, in heights of the picture. */
const PART_W = 0.60, PART_H = 0.31;
/** The gates: units travelled in a beat, and how far ahead of us one is at the bar line: there its pillars leave the picture (at 16:9); how high over their road we fly. */
const PACE = 26, AT_BAR = 28.5, UNDER = 5.4;
const LAMPS = 5;

const GATE_FS = PARTS + /* glsl */ `
uniform vec2 uGate;   // how far ahead of us the gate is, how bright
const float PX = 24.0, PY = 17.0, PC = 6.0;   // half its width, its height, its corner
float seg(vec2 p, vec2 a, vec2 b) { vec2 pa = p - a, ba = b - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
void main() {
  if (uGate.y <= 0.0) discard;
  float s = uGate.x * ${LENS.toFixed(2)};                                          // units of the gate's plane in a height of the picture
  vec2 p = (vUv - 0.5) * vec2(uHintRes.x / uHintRes.y, 1.0) * s + vec2(0.0, ${UNDER.toFixed(1)}); p.x = abs(p.x);
  float d = min(min(seg(p, vec2(0.0, PY), vec2(PX - PC, PY)), seg(p, vec2(PX - PC, PY), vec2(PX, PY - PC))), seg(p, vec2(PX, PY - PC), vec2(PX, 0.0)));
  float foot = smoothstep(-0.5, 7.0, p.y), px = 1.5 * s / uHintRes.y, w = 0.11;
  vec3 c = mix(hue(uHintB), hue(uHintA), 0.35);
  float core = smoothstep(w + px, w - px * 0.5, d), halo = exp(-d * 1.9) * 0.28 + exp(-d * 0.70) * 0.018;
  // the rows of small dashes inside and outside of it, as the scene's gates have
  float along = p.y > PY - 2.5 ? p.x : p.y, dash = smoothstep(0.10 + px, 0.10 - px * 0.5, abs(abs(d) - 1.35)) * smoothstep(0.30, 0.34, abs(fract(along / 3.0) - 0.5));
  float k = uGate.y * foot;
  gl_FragColor = vec4((mix(c, vec3(0.36), 0.55) * core * 1.7 + c * (halo + dash * 0.22)) * k, clamp(core * 0.7 + hold(vUv, 0.5) * halo, 0.0, 0.9) * k);
}`;

/** The piece of the start line, in the scene's units: its lamps 3.6 apart, the middle of the last pair at x 0. */
const LINE_VS = /* glsl */ `
varying vec2 vP;
uniform float uDown;   // how far it still hangs above the picture
void main() {
  vP = vec2(-24.0 + 33.0 * (position.x * 0.5 + 0.5), 1.0 + 15.0 * (position.y * 0.5 + 0.5));
  float wide = 0.5 * uHintRes.x / uHintRes.y, k = 0.0185;
  vec2 at = vec2(wide - 0.085 + vP.x * k, 0.5 + (vP.y - 13.7) * k + 0.0011 * vP.x + 0.22 * uDown);
  gl_Position = uHint > 0.0 ? vec4(at.x / wide, at.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const LINE_FS = PARTS + /* glsl */ `
uniform float uLit[${LAMPS}];
varying vec2 vP;
/** A round bar from a to b, r thick: its colour is the picture on polished metal. x: how near its middle, 1 there; the least so far stays. */
void tube(vec2 p, vec2 a, vec2 b, float r, inout float near, inout vec2 lean) {
  vec2 pa = p - a, ba = b - a, q = pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0); float d = length(q) - r;
  if (d < near) { near = d; lean = q / r; }
}
void main() {
  vec2 p = vP, uv = gl_FragCoord.xy / uHintRes; float px = 0.75 * length(fwidth(vP));
  vec3 A = hue(uHintA), B = hue(uHintB), warm = mix(B, A, 0.45), room = min(behind(vec2(0.5), 7.0), 1.2);
  // the truss: two chords, a zigzag between them, its end
  float d = 1e3; vec2 lean = vec2(0.0);
  float k = mod(p.x, 4.0), e = floor(p.x / 4.0) * 4.0;
  tube(p, vec2(e, 11.5), vec2(e + 2.0, 13.4), 0.13, d, lean); tube(p, vec2(e + 2.0, 13.4), vec2(e + 4.0, 11.5), 0.13, d, lean);
  tube(p, vec2(-16.6, 11.5), vec2(20.0, 11.5), 0.24, d, lean); tube(p, vec2(-16.6, 13.4), vec2(20.0, 13.4), 0.24, d, lean); tube(p, vec2(-16.6, 11.5), vec2(-16.6, 13.4), 0.24, d, lean);
  float inside = step(-16.6 - 0.24, p.x), truss = smoothstep(px, -px, d) * inside;
  vec3 n = unit(vec3(lean, 0.6)), col = chrome(uv, n, 4.0) * 0.75 + warm * 0.02; float al = truss;
  col *= truss;
  // the light of the lamps on it and in the air
  float glow = 0.0, up = 0.0;
  for (int i = 0; i < ${LAMPS}; i++) {
    vec2 g = p - vec2((float(i) - 4.0) * 3.6, 9.2); float l = uLit[i];
    glow += l * (exp(-dot(g, g) * 0.16) * 0.16 + exp(-dot(g, g) * 0.050) * 0.05); up += l * exp(-g.x * g.x * 0.12) * exp(-abs(p.y - 11.3) * 1.2);
  }
  col += truss * warm * up * (0.5 - 0.5 * lean.y) * 0.8;
  // the housings that hang under it: a box with a bright rim, two lamps in it
  float f = clamp(floor(p.x / 3.6 + 4.5), 0.0, ${(LAMPS - 1).toFixed(1)}); int i = int(f); float lit = uLit[i];
  vec2 q = p - vec2((f - 4.0) * 3.6, 9.2), b = abs(q) - vec2(1.42, 2.12) + 0.35; float box = length(max(b, 0.0)) + min(max(b.x, b.y), 0.0) - 0.35;
  float hang = smoothstep(0.16 + px, 0.16 - px, abs(abs(q.x) - 0.8)) * smoothstep(11.2, 11.0, p.y) * step(10.6, p.y);
  col = mix(col, room * 0.05 + 0.012, hang * (1.0 - al)); al = max(al, hang);
  float in_ = smoothstep(px, -px, box);
  if (in_ > 0.0) {
    vec3 bn = unit(vec3(q.x * 0.10, q.y * 0.07 + 0.15, 1.0)); vec3 h = chrome(uv, bn, 5.0) * 0.10 + room * 0.02 + 0.004;
    h += (chrome(uv, unit(vec3(sign(q.x) * step(1.2, abs(q.x)), sign(q.y) * step(1.9, abs(q.y)) + 0.01, 0.7)), 4.0) * 0.6 + warm * lit * 0.10) * smoothstep(-0.16 - px, -0.10, box);
    vec2 c = vec2(q.x, abs(q.y) - 1.0); float r = length(c), R = 0.80;
    // a dark ring about the lens, then the lens: a sheet of small lights behind glass
    h = mix(h, vec3(0.002), smoothstep(R + 0.14 + px, R + 0.14 - px, r));
    float lens = smoothstep(R + px, R - px, r); vec2 cell = c / 0.235, id = floor(cell), at = fract(cell) - 0.5;
    float dots = mix(smoothstep(0.46, 0.22, length(at)), 0.52, smoothstep(0.35, 0.9, px / 0.235)), z = sqrt(max(1.0 - r * r / (R * R), 0.0));
    vec3 cold = room * 0.045 * (0.4 + dots) + behind(uv + c * vec2(-0.02, 0.05), 4.0) * 0.10 * (1.0 - z) + 0.004;
    vec3 hot = mix(warm, vec3(0.36), 0.45) * (0.55 + 1.9 * dots) * (0.75 + 0.6 * z);
    h = mix(h, mix(cold, hot * (1.0 + 0.25 * uHintBeat), lit) + vec3(0.10) * smoothstep(0.30, 0.0, length((c - vec2(-0.26, 0.34)) * vec2(1.0, 1.8))) * (1.0 - lit), lens);
    col = mix(col, h, in_); al = max(al, in_);
  }
  float far = smoothstep(1.0, 6.0, p.y) * smoothstep(-24.0, -17.5, p.x);
  gl_FragColor = vec4(col + warm * glow * (1.15 + 0.35 * uHintBeat) * (1.0 - 0.7 * al) * far, clamp(al + hold(uv, 0.7) * min(glow * 4.0, 1.0) * far * (1.0 - al), 0.0, 1.0)) * smoothstep(0.0, 0.06, uHint);
}`;

/** The scene's car, as its own shader stands it on the road: its wheels roll, it is turned about its rear. */
const ROAD = /* glsl */ `
uniform vec4 uCar;    // where its rear stands from the eye, its yaw
uniform vec4 uRun;    // how far its wheels have rolled, how far its gate is ahead of us and how bright, the brake lamps
/** What a car sees along r from w: the picture that stands before us, the road under it dark, and the gate as it flies over. */
vec3 sees(vec3 w, vec3 r, float b) {
  vec2 at = vec2(w.x, w.y - ${EYE.toFixed(1)}) / max(-w.z, 1.0) / ${LENS.toFixed(2)} * vec2(uHintRes.y / uHintRes.x, 1.0) + 0.5;
  vec3 see = behind(mix(at, vec2(0.5), 0.45) + r.xy * vec2(0.34, 0.40) * (1.0 - 0.35 * r.z), 2.5 + 14.0 * b); see = see / (1.0 + 0.45 * see);
  vec3 room = min(behind(vec2(0.5), 7.0), 1.2), c = mix(hue(uHintB), hue(uHintA), 0.35);
  float sky = smoothstep(-0.05, 0.12, r.y);
  vec3 o = see * mix(0.12, 1.0, sky) + (room * 0.5 + 0.05) * exp(-sq((r.y - 0.30) / (0.10 + b))) * 0.6;
  if (r.y > -0.01) {
    float t = min((24.0 - sign(r.x) * w.x) / max(abs(r.x), 1e-3), (17.0 - w.y) / max(r.y, 1e-3)), z = w.z + r.z * t + uRun.y, k = 0.6 + 6.0 * b;
    o += mix(c, vec3(0.36), 0.35) * exp(-z * z / (k * k)) * uRun.z * 3.2 * exp(-t * 0.004);
  } else { float x = abs(w.x + r.x * max(w.y, 0.05) / -r.y + 1.0) - 8.0; o += c * exp(-x * x / (0.2 + 4.0 * b)) * 0.55; }
  return o;
}
vec3 place(vec3 p) { float c = cos(uCar.w), s = sin(uCar.w); return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x); }
`;
const CAR_VS = PARTS + ROAD + /* glsl */ `
attribute vec4 aKind;   // what it is made of, and which wheel it belongs to (0: none)
varying vec3 vP, vN, vW; flat varying float vKind;
const vec3 HUB[5] = vec3[5](vec3(0.0), vec3(-2.147, 0.845, -7.535), vec3(2.147, 0.845, -7.535), vec3(-2.166, 0.845, -1.378), vec3(2.166, 0.845, -1.378));
void main() {
  vec3 p = position, n = normal; int wheel = int(aKind.y + 0.5);
  if (wheel > 0) {
    p -= HUB[wheel];
    if (wheel < 3) { const vec2 T = vec2(0.8660254, 0.5); p.xz = vec2(T.x * p.x + T.y * p.z, T.x * p.z - T.y * p.x); n.xz = vec2(T.x * n.x + T.y * n.z, T.x * n.z - T.y * n.x); }   // (the model's front wheels are steered by 30 degrees: straight, or they reel as they roll)
    float c = cos(uRun.x), s = sin(uRun.x); p.yz = vec2(c * p.y + s * p.z, c * p.z - s * p.y); n.yz = vec2(c * n.y + s * n.z, c * n.z - s * n.y); p += HUB[wheel];
  }
  vP = p; vKind = aKind.x; vN = place(n);
  vec3 w = place(p) + uCar.xyz; vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const CAR_FS = PARTS + ROAD + /* glsl */ `
varying vec3 vP, vN, vW; flat varying float vKind;
void main() {
  vec3 V = unit(vW - vec3(0.0, ${EYE.toFixed(1)}, 0.0)), N = unit(vN), R = reflect(V, N);
  float ndv = clamp(-dot(V, N), 0.0, 1.0), fr = pow(clamp(1.0 - ndv, 0.0, 1.0), 5.0), clear = 1.0 - smoothstep(0.15, 0.7, length(fwidth(N)));   // (a crease finer than a pixel mirrors nothing sharp)
  vec3 room = min(behind(vec2(0.5), 7.0), 1.2), c = hue(uHintB), lampC = mix(hue(uHintA), hue(uHintB), 0.35), col;
  float shade = mix(1.0, smoothstep(-0.1, 1.3, vP.y), 0.75 * smoothstep(0.3, -0.5, N.y)), brake = uRun.w;
  if (vKind < 0.5) col = sees(vW, R, 0.0) * (0.06 + 0.94 * fr) * clear + sees(vW, R, 0.09) * (c * 0.75 + 0.04) * 1.1 + (c * 0.5 + room * 0.15) * (0.05 + 0.05 * max(N.y, 0.0));
  else if (vKind < 1.5) col = sees(vW, R, 0.02) * (0.05 + 0.95 * fr) * clear + 0.003;
  else if (vKind < 2.5) col = sees(vW, R, 0.2) * (0.02 + 0.3 * fr);
  else if (vKind < 3.5) col = sees(vW, R, 0.0) * (0.10 + 0.90 * fr) * clear;
  else if (vKind < 4.5) col = mix(lampC, vec3(0.36), 0.25) * (2.6 + 3.4 * brake);
  else if (vKind < 5.5) col = lampC * (1.2 + 2.4 * brake);
  else if (vKind < 6.5) col = sees(vW, R, 0.3) * (0.03 + 0.12 * fr);
  else if (vKind < 7.5) col = sees(vW, R, 0.04) * 0.8 * clear + lampC * 0.03;
  else if (vKind < 8.5) col = vec3(0.30);
  else col = lampC * (1.0 + 2.0 * brake);
  if (!(vKind > 7.5 || (vKind > 3.5 && vKind < 5.5))) {
    col *= shade;
    // its own lamps on its tail
    col += lampC * exp(-sq((vP.y - 2.1) * 1.6)) * exp(vP.z * 1.2) * 0.10 * (0.6 + brake) * max(N.z, 0.0);
  }
  gl_FragColor = vec4(min(col, 12.0), 1.0);
}`;
/** The piece of road it stands on: wet, dark under the car, the light of its lamps on it and the lines that run by. */
const GROUND_VS = PARTS + ROAD + /* glsl */ `
varying vec3 vW;
void main() { vW = vec3(uCar.x + position.x * 9.0, 0.0, uCar.z - 4.0 + position.y * 11.0); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const GROUND_FS = PARTS + ROAD + /* glsl */ `
uniform float uWay;   // how far we have come along the road
varying vec3 vW;
void main() {
  vec3 p = vW - uCar.xyz; float c = cos(uCar.w), s = sin(uCar.w); p.xz = vec2(c * p.x - s * p.z, c * p.z + s * p.x);   // on the car's own axes
  vec3 lampC = mix(hue(uHintA), hue(uHintB), 0.35), edge = mix(hue(uHintB), hue(uHintA), 0.35);
  vec2 e = abs(p.xz - vec2(0.0, -4.8)) - vec2(2.2, 4.4); float under = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0);
  float dark = 0.80 * smoothstep(1.3, -0.5, under);
  // the lamps in the wet road: two smears toward us, torn by its grain
  float grain = 0.65 + 0.7 * vnoise(vec2(vW.x * 2.1, vW.z * 1.1 + uHintBeats * 5.0)), back_ = max(p.z, 0.0), wet = (exp(-sq((p.x - 1.3) / (0.5 + 0.12 * back_))) + exp(-sq((p.x + 1.3) / (0.5 + 0.12 * back_)))) * exp(-back_ * 0.55) * smoothstep(-0.6, 0.5, p.z);
  vec3 col = lampC * wet * grain * (0.26 + 0.40 * uRun.w);
  // a line of light at the road's edge, and the dashes of its lane, that run toward us with its own track
  float px = fwidth(vW.x) * 1.2, fade = smoothstep(6.4, 4.2, abs(vW.x - uCar.x)) * smoothstep(11.0, 5.0, abs(vW.z - uCar.z + 4.0));
  fade *= smoothstep(0.0, 0.12, ${PART_W.toFixed(2)} - 0.5 * uHintRes.x / uHintRes.y - vW.x / max(-vW.z, 1.0) / ${LENS.toFixed(2)});   // it ends softly, inside its part of the screen
  float dash = smoothstep(0.13 + px, 0.13 - px, abs(p.x - 4.6)) * smoothstep(0.24, 0.27, abs(fract((vW.z - uWay) / 13.0) - 0.5));
  col += edge * dash * 0.75;
  float gate = exp(-sq((vW.z + uRun.y) / 1.6)) * uRun.z;
  col += edge * gate * 0.30 * (1.0 - smoothstep(0.5, -0.5, under)) * smoothstep(5.6, 2.2, abs(vW.x - uCar.x));
  gl_FragColor = vec4(col * fade, clamp((dark + 0.28 * smoothstep(5.0, 0.0, under)) * fade + dash * fade * 0.6, 0.0, 1.0));
}`;

export class FlythroughHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uGate = { value: new THREE.Vector2() };
  private uDown = { value: 1 };
  private uLit = { value: new Array<number>(LAMPS).fill(0) };
  private uCar = { value: new THREE.Vector4() };
  private uRun = { value: new THREE.Vector4() };
  private uWay = { value: 0 };
  private travel = new Travel();
  private inset = new Inset(1100, 570);
  private body = new THREE.BufferGeometry();
  private lit = 0;        // how many pairs of lamps burn: it changes on a bar line
  private fresh = true;
  private size: THREE.Vector2;

  constructor() {
    const line = new THREE.Mesh(quads(1), hintMaterial(LINE_VS, LINE_FS, { uLit: this.uLit, uDown: this.uDown }));
    line.frustumCulled = false; line.renderOrder = 2; this.inset.lay.renderOrder = 1;
    this.scene.add(hintQuad(GATE_FS, { uGate: this.uGate }), this.inset.lay, line);
    const own = { uCar: this.uCar, uRun: this.uRun }, g = new THREE.PlaneGeometry(2, 2);
    const ground = this.inset.add(g, GROUND_VS, GROUND_FS, Object.assign({ uWay: this.uWay }, own)), m = ground.material as THREE.ShaderMaterial;
    m.blending = THREE.CustomBlending; m.depthTest = m.depthWrite = false; m.side = THREE.DoubleSide; ground.renderOrder = -1;
    this.inset.add(this.body, CAR_VS, CAR_FS, own);
    this.inset.eye.position.y = EYE;
    this.size = m.uniforms.uHintRes.value as THREE.Vector2;
    this.enter();
  }

  /** The scene's own car, once its file is in: the same buffers. */
  drives(car: THREE.BufferGeometry): void {
    this.body.setIndex(car.getIndex());
    for (const k of ['position', 'normal', 'aKind']) this.body.setAttribute(k, car.getAttribute(k));
  }

  enter(): void { this.lit = 0; this.fresh = true; this.uLit.value.fill(0); this.uRun.value.w = 0; this.uGate.value.set(0, 0); this.travel.enter(); }

  update(h: HintFrame): void {
    const o = h.own, wide = 0.5 * this.size.x / Math.max(1, this.size.y), inBar = o.beatInBar + o.beatPhase;
    // the gate that is nearest: it leaves the picture on the bar line, and has flown over us and the car a beat later
    const to = inBar > 2 ? 4 - inBar : -inBar, ahead = AT_BAR + to * PACE;
    const shown = clamp01((1.42 * AT_BAR - ahead) / (0.34 * AT_BAR)) * clamp01((ahead - 6) / 8) * clamp01(h.level * 5);
    this.uGate.value.set(Math.max(ahead, 1), shown * shown * (3 - 2 * shown) * (0.4 + 0.6 * h.level));

    // the lamps: one pair more, or one less, on a bar line
    const want = h.level <= 0.08 ? 0 : Math.min(LAMPS, Math.ceil((h.level - 0.08) / 0.17));
    if (this.fresh) { this.lit = want; for (let i = 0; i < LAMPS; i++) this.uLit.value[i] = i < want ? 1 : 0; }
    else if (o.onBar && want !== this.lit) this.lit += Math.sign(want - this.lit);
    this.fresh = false;
    for (let i = 0; i < LAMPS; i++) this.uLit.value[i] += ((i < this.lit ? 1 : 0) - this.uLit.value[i]) * (1 - Math.exp(-h.dt * (i < this.lit ? 22 : 7)));
    this.uDown.value = 1 - landing(h.level * 5);

    // the car: up from behind us, from under the lower left corner, then it weaves a little at its own track's tempo
    this.travel.go(h);
    const come = landing((h.level - 0.04) / 0.62), off = 1 - come, b = this.travel.at, lens = LENS;
    const x = (-(wide - 0.889) + CAR_X) * -CAR_Z * lens + 0.55 * Math.sin(b * 0.23) + 0.25 * Math.sin(b * 0.61 + 1);
    this.uCar.value.set(x - 5.2 * off, 0, CAR_Z + 0.8 * Math.sin(b * 0.17 + 2) + 12 * off, YAW - 0.045 * Math.cos(b * 0.23) - 0.10 * off);
    const brake = o.onKick ? 1 : this.uRun.value.w * Math.exp(-h.dt * 6);
    this.uRun.value.set((b * PACE / 0.845) % (2 * Math.PI), ahead, clamp01((60 - ahead) / 30) * clamp01((ahead + 20) / 12) * clamp01(h.level * 5), h.dt > 0 ? brake : 0);
    this.uWay.value = (b * PACE) % 13;
    this.inset.draw(-wide, -0.5, PART_W, PART_H, lens, clamp01(come * 6));   // (it is still out of the picture then)
  }
}
