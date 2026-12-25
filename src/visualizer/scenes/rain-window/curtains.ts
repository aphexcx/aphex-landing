// The curtains: two lengths of linen that hang from rings on a rod. How they hang, and how the breeze moves them, was worked
// out beforehand by a simulation of cloth (curtains in room.bin.gz: every thread's place at rest, and a coarse sheet of how
// far each part is moved, a loop of five seconds). Here they are moved, and lit: from behind by the window and the sun, once
// through each layer that lies there (the layers are counted in a pass of their own), from before by the fire.

import * as THREE from 'three';
import { mod } from '../kit';
import { ADD, alone, Kit, lerp, mat, mesh, Now, OVER, target, WIN } from './contract';
import { GLASS, GlassUniforms } from './glass';
import { INDOORS } from './indoors';
import { ROD_Z } from './joinery';
import { Packed } from './stock';

/** The breeze's sheet: so many places each way, for each curtain; frames in a second. */
const COARSE = 25, RATE = 12;
/** Where the hem beside the glass hangs, and the lower hem. */
const HEM_X = 6.72, HEM_Y = WIN[2] + 0.03;
/** The rings (x, z): every pleat hangs from one, and they are not quite evenly drawn. */
export const RINGS = [-1, 1].reduce(function (all: number[][], s, k) {
  return all.concat([[6.72, 7.10, 7.48, 7.87, 8.26, 8.68, 9.04, 9.44, 9.86, 10.22], [6.72, 7.07, 7.49, 7.88, 8.26, 8.64, 9.01, 9.45, 9.83, 10.22]][k].map(function (x) { return [s * x, ROD_Z]; }));
}, []);

/** How many places the page puts for each one of the simulation's: the lines between them are smooth (a cubic spline). */
const FINER = 2;
function finer(P: ArrayLike<number>, n: number, cx: number, cy: number, nx: number, ny: number): Float32Array {
  const line = function (from: ArrayLike<number>, count: number, stride: number, at: number, to: Float32Array, many: number, out: number, step: number): void {
    const p = function (i: number): number { return i < 0 ? 2 * from[at] - from[at + stride] : i >= count ? 2 * from[at + (count - 1) * stride] - from[at + (count - 2) * stride] : from[at + i * stride]; };
    for (let k = 0; k < many; k++) {
      const x = k / (many - 1) * (count - 1), i = Math.min(count - 2, Math.floor(x)), t = x - i, u = 1 - t;
      to[out + k * step] = (u * u * u * p(i - 1) + (3 * t * t * t - 6 * t * t + 4) * p(i) + (3 * u * u * u - 6 * u * u + 4) * p(i + 1) + t * t * t * p(i + 2)) / 6;
    }
  };
  const rows = new Float32Array(nx * cy * n), all = new Float32Array(nx * ny * n);
  for (let j = 0; j < cy; j++) for (let c = 0; c < n; c++) line(P, cx, n, j * cx * n + c, rows, nx, j * nx * n + c, n);
  for (let i = 0; i < nx; i++) for (let c = 0; c < n; c++) line(rows, cy, nx * n, i * n + c, all, ny, i * n + c, nx * n);
  return all;
}

const clothVS = function (lit: boolean, place: string): string {
  return /* glsl */ `
attribute vec4 aU, aV;   // along the cloth's width and down it: how far, for the whole of it; w: which side it hangs, how open it lies behind
attribute vec3 aT;       // across it 0..1, down it 0..1, how open it lies before
uniform highp sampler2D uBreeze;
uniform vec3 uBlow;      // which frame of the breeze, how much of it, how many frames there are
varying vec3 vP, vN; varying vec4 vT;
vec3 at(vec2 t, float frame) {
  float side = aU.w < 0.0 ? 0.0 : 1.0;
  vec2 g = clamp(t, 0.0, 1.0) * ${(COARSE - 1).toFixed(1)} + 0.5;
  return textureLod(uBreeze, vec2((g.x + side * ${COARSE.toFixed(1)}) / ${(2 * COARSE).toFixed(1)}, (g.y + mod(frame, uBlow.z) * ${COARSE.toFixed(1)}) / (uBlow.z * ${COARSE.toFixed(1)})), 0.0).xyz;
}
/** How far the breeze has moved the cloth at t: a smooth line through four frames. */
vec3 blown(vec2 t) {
  float i = floor(uBlow.x), k = uBlow.x - i, k2 = k * k, k3 = k2 * k;
  vec3 o = at(t, i - 1.0 + uBlow.z) * (-k3 + 2.0 * k2 - k) + at(t, i) * (3.0 * k3 - 5.0 * k2 + 2.0) + at(t, i + 1.0) * (-3.0 * k3 + 4.0 * k2 + k) + at(t, i + 2.0) * (k3 - k2);
  return 0.5 * uBlow.y * o * vec3(aU.w, 1.0, 1.0);
}
void main() {
  vec3 o = blown(aT.xy);
  vP = position + o;
  ${lit ? 'vec3 ou = (blown(aT.xy + vec2(0.05, 0.0)) - o) / 0.05, ov = (blown(aT.xy + vec2(0.0, 0.05)) - o) / 0.05; vN = unit(cross(aU.xyz + ou, aV.xyz + ov)) * -aU.w;' : ''}
  vT = vec4(aT, aV.w);
  ${place}
}`;
};
const CLOTH_VS = clothVS(true, 'gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);');
// (drawn before the room's camera is handed to anyone: the camera as every shader knows it)
const LAYER_VS = clothVS(false, 'vec3 d = vP - uEye; gl_Position = vec4(dot(d, uCamR) / uTan.x, dot(d, uCamU) / uTan.y, 0.0, max(dot(d, uCamF), 1e-3));');
/** Its nearest layer's place alone, a hair further off: then only what is in front is lit. */
const FIRST_VS = clothVS(false, 'gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);');
const LAYER_FS = 'varying vec4 vT; void main() { gl_FragColor = vec4(1.0 + step(0.965, vT.y) + step(vT.x, 0.022) + step(0.978, vT.x), 0.0, 0.0, 1.0); }';

const CLOTH_FS = /* glsl */ `
uniform sampler2D uLinen, uLayers;
varying vec3 vP, vN; varying vec4 vT;
void main() {
  vec3 v = normalize(uEye - vP), n = normalize(vN), day = daylight();
  float face = dot(n, v) < 0.0 ? -1.0 : 1.0, open = face > 0.0 ? vT.z : vT.w, back = face > 0.0 ? vT.w : vT.z;
  open = folded(clamp(open * 1.1, 0.0, 1.0), 0.62); back = folded(back, 0.62);
  n *= face;
  vec2 t = vT.xy * vec2(8.8, 8.48) / 2.7;                                // (the scan is 27 cm of cloth)
  vec3 w = texture2D(uLinen, t).rgb;
  float near = smoothstep(26.0, 5.0, distance(uEye, vP));
  n = bumped(n, vP, t, (w.xy - 0.5) * vec2(1.0, -1.0) * (0.8 + 1.4 * near));
  float thread = (w.z - 0.5) * 2.0;
  // hems: the cloth lies double there, and a line of stitches holds it
  float hem = max(step(0.965, vT.y), max(step(vT.x, 0.022), step(0.978, vT.x)));
  float line = min(abs(vT.y - 0.965) * 8.48, min(abs(vT.x - 0.022), abs(vT.x - 0.978)) * 8.8);
  float stitch = smoothstep(0.022, 0.006, line) * (0.55 + 0.45 * step(0.35, fract((vT.x + vT.y) * 52.0)));
  vec2 q = 1.3 / uRes, c = gl_FragCoord.xy / uRes;                      // (counted without smooth edges: four places make one)
  float layers = 0.25 * (texture2D(uLayers, c + q).r + texture2D(uLayers, c - q).r + texture2D(uLayers, c + vec2(q.x, -q.y)).r + texture2D(uLayers, c + vec2(-q.x, q.y)).r);
  layers = max(layers, 1.0 + hem);
  vec3 base = vec3(0.66, 0.60, 0.50) * (1.0 + 0.28 * thread) * (1.0 - 0.30 * stitch);
  // through it: each layer takes more than half, and warms what it lets pass
  vec3 s = sunIn(), pass = vec3(0.40, 0.355, 0.285) * (1.0 - 0.42 * thread) * (1.0 - 0.5 * stitch) * pow(vec3(0.66, 0.60, 0.52), vec3(layers - 1.0));
  float sun = through(cameBy(vP), 0.0), lean = abs(dot(n, s));
  vec3 col = pass * (windowOn(vP, -n) * 1.5 * day * mix(0.45, 1.0, back) + sunlight() * sun * (0.35 + 0.65 * lean) * 1.15);
  // and from this side: the room, and the fire, which finds every fold
  col += base * ((windowOn(vP, n) * day + around(vP, n, day)) * open + firelit(vP, n) * open * 0.46 + sunlight() * sun * max(dot(n, s), 0.0));
  // what can be seen between the threads
  float a = 1.0 - 0.10 * exp(-1.6 * (layers - 1.0)) * (1.0 - 0.6 * thread);
  a = clamp(a, 0.0, 1.0);
  gl_FragColor = vec4(col * (1.0 - uVeil.y), a);
}`;

export class Curtains {
  room: THREE.Object3D[];
  passes: THREE.Object3D[];
  private geo = new THREE.BufferGeometry();
  private layers = target(16, 16);
  private pass: THREE.Scene;
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private breeze = new THREE.DataTexture(new Uint16Array(2 * COARSE * COARSE * 4), 2 * COARSE, COARSE, THREE.RGBAFormat, THREE.HalfFloatType);
  private uBlow = { value: new THREE.Vector3(0, 0, 1) };
  private uBreeze = { value: this.breeze };

  constructor(kit: Kit, glass: GlassUniforms, view: THREE.Texture) {
    const how = { uBreeze: this.uBreeze, uBlow: this.uBlow };
    this.pass = alone(mesh(this.geo, mat(kit, LAYER_VS, LAYER_FS, how, Object.assign({}, ADD, { side: THREE.DoubleSide }))));
    this.passes = [this.pass];
    const cloth = mat(kit, CLOTH_VS, GLASS + INDOORS + CLOTH_FS, Object.assign({ uView: { value: view }, uLinen: { value: kit.stock.picture('linen-n.webp', { repeat: true }) }, uLayers: { value: this.layers.texture } }, how, glass), Object.assign({}, OVER));
    const first = mat(kit, FIRST_VS, 'void main() { gl_FragColor = vec4(0.0); }', how, Object.assign({}, OVER, { colorWrite: false, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 2 }));
    this.room = [mesh(this.geo, first, 5), mesh(this.geo, cloth, 5.5)];
  }

  /** The simulated cloth, from its file: both sides in one. `rings`: where each pleat's ring holds it goes in here (x, z). */
  hang(p: Packed): void {
    const pos: number[] = [], U: number[] = [], V: number[] = [], T: number[] = [], idx: number[] = [], frames = p.head('curtain0.w').n / (COARSE * COARSE);
    const sheet = new Uint16Array(2 * COARSE * COARSE * frames * 4), half = THREE.DataUtils.toHalfFloat;
    [-1, 1].forEach(function (side, k) {
      const P = p.places('curtain' + k + '.p'), A = p.numbers('curtain' + k + '.a'), [cx, cy] = p.numbers('curtain' + k + '.size'), at = pos.length / 3;
      const nx = (cx - 1) * FINER + 1, ny = (cy - 1) * FINER + 1, Q = finer(P, 3, cx, cy, nx, ny), O = finer(A, 2, cx, cy, nx, ny);
      const q = function (i: number, j: number, c: number): number { return Q[(j * nx + i) * 3 + c] * (c ? 1 : side) * 10; };
      const slope = function (o: number[], i0: number, j0: number, i1: number, j1: number, w: number): void { const d = Math.max(1e-6, (i1 - i0) / (nx - 1) + (j1 - j0) / (ny - 1)); for (let c = 0; c < 3; c++) o.push((q(i1, j1, c) - q(i0, j0, c)) / d); o.push(w); };
      for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
        pos.push(side * HEM_X + q(i, j, 0), HEM_Y + q(i, j, 1), ROD_Z + q(i, j, 2));
        slope(U, Math.max(0, i - 1), j, Math.min(nx - 1, i + 1), j, side);
        slope(V, i, Math.max(0, j - 1), i, Math.min(ny - 1, j + 1), O[(j * nx + i) * 2 + 1] / 255);
        T.push(i / (nx - 1), j / (ny - 1), O[(j * nx + i) * 2] / 255);
        if (i < nx - 1 && j < ny - 1) { const a = at + j * nx + i; idx.push(a, a + 1, a + nx + 1, a, a + nx + 1, a + nx); }
      }
      const W = p.places('curtain' + k + '.w');
      for (let f = 0; f < frames; f++) for (let j = 0; j < COARSE; j++) for (let i = 0; i < COARSE; i++) for (let c = 0; c < 3; c++) {
        sheet[(((f * COARSE + j) * 2 * COARSE) + k * COARSE + i) * 4 + c] = half(W[((f * COARSE + j) * COARSE + i) * 3 + c] * (k ? 9 : 11.5));
      }
    });
    const g = this.geo, f = function (a: number[], n: number): THREE.BufferAttribute { return new THREE.Float32BufferAttribute(a, n); };
    g.setAttribute('position', f(pos, 3)); g.setAttribute('aU', f(U, 4)); g.setAttribute('aV', f(V, 4)); g.setAttribute('aT', f(T, 3));
    g.setIndex(idx);
    this.breeze.dispose();
    const t = this.uBreeze.value = this.breeze = new THREE.DataTexture(sheet, 2 * COARSE, COARSE * frames, THREE.RGBAFormat, THREE.HalfFloatType);
    t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true;
    this.uBlow.value.z = frames;
  }

  enter(): void { this.uBlow.value.x = 0; }
  /** The breeze: a draught through the shut window while it storms, the day's own air once the casements stand open. */
  update(n: Now): void {
    const b = this.uBlow.value, open = n.look.open, draught = 0.05 + 0.16 * n.look.wind;
    b.y = lerp(draught * 1.4, 1.25 + 0.5 * Math.min(1, n.look.wind * 2), open);
    b.x = mod(b.x + n.dt * RATE * lerp(0.55 + 0.35 * n.look.wind, 0.85, open), b.z);
  }
  resize(w: number, h: number): void { this.layers.setSize(w, h); }
  draw(r: THREE.WebGLRenderer): void {
    r.setRenderTarget(this.layers); r.setClearColor(0x000000, 0); r.clear();
    r.render(this.pass, this.flat);
  }
}
