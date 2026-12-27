// The rain in the air outside. Near us it is drops, some ten thousand of them, each one falling in its place in the world:
// a thin streak as long as it falls while a picture is taken, blurred when it is close, too fine to see when it is far. They
// bend the light of the whole sky towards us, so they are as bright as a gray sky: seen before dark things, lost before the
// clouds. From forty metres on nobody sees drops: there it hangs in sheets, gray veils that drift with the wind and hide the
// far shore. Everything has its true depth: the tree and the meadow stand before what falls behind them.

import * as THREE from 'three';
import { c01, hash, Kit, LAKE, lerp, mat, mesh, Now, OVER, Part, quads } from './contract';

/** The boxes the drops fall through, before the eye: how wide, high and deep, where they begin, and how many are in them. */
const BOXES = [
  { size: [9, 7, 5], from: 0.35, count: 900 },
  { size: [34, 22, 18], from: 4, count: 9000 },
  { size: [96, 54, 44], from: 18, count: 16000 },
];
/** Drops are of four kinds, small slow ones to big fast ones: metres a second, and how much of the wind they take. */
const FALLS = [[5.2, 0.52], [6.4, 0.44], [7.6, 0.38], [8.8, 0.33]];
/** Faster than this (m/s) no drop comes at us: it would be seen in no two places. */
const MOST = 46;

const DROP_VS = /* glsl */ `
attribute vec4 aAt;           // where in its box (0..1), and a number of its own
attribute vec2 aBox;          // which box, which kind
uniform vec4 uBox[3];         // width, height, depth, where it begins
uniform vec3 uWay[12];        // how far each kind has fallen in each box (within the box)
uniform vec3 uFalls[4];       // how fast each kind falls now, seen from us (m/s)
uniform float uRain;
varying vec2 vP; varying vec2 vA;
void main() {
  int b = int(aBox.x + 0.5), k = int(aBox.y + 0.5);
  vec4 B = uBox[b];
  float mid = B.w + 0.5 * B.z;
  vec3 c = uStand + uCamF * (mid / max(-uCamF.z, 0.3)), low = c - 0.5 * B.xyz;
  vec3 p = low + mod(aAt.xyz * B.xyz + uWay[b * 4 + k] - low, B.xyz), v = uFalls[k];
  float open_ = 0.022 * (0.8 + 0.4 * aAt.w);                       // how long the shutter stands open (s)
  vec4 A = projectionMatrix * viewMatrix * vec4(p, 1.0), Z = projectionMatrix * viewMatrix * vec4(p - v * open_, 1.0);
  float far = max(A.w, 0.05), px = uRes.y / (2.0 * uTan.y);
  float size = 0.0011 + 0.00055 * aBox.y;                          // half its width (m)
  float fine = size * px / far, soft = (3.4 / far) * uRes.y / 1080.0, w = sqrt(fine * fine + soft * soft + 0.36);   // half the streak's width in pixels
  vec2 along = (A.xy / far - Z.xy / max(Z.w, 0.05)) * uRes, u = along / max(length(along), 1e-4);
  vec4 q = mix(Z, A, position.x * 0.5 + 0.5);
  q.xy += (vec2(-u.y, u.x) * position.y * w + u * position.x * w) * 2.0 / uRes * q.w;
  vP = position.xy;
  float in_ = step(aAt.w, uRain) * smoothstep(0.4, 0.8, far) * (uStand.z > 0.0 ? step(p.z, -0.15) : 1.0);   // (none falls in the room)
  float edge = smoothstep(B.w, B.w + 0.12 * B.z, far) * smoothstep(B.w + B.z, B.w + 0.75 * B.z, far);
  vA = vec2(in_ * edge * fine * 2.7 / (w * (1.0 + 1.1 * fine)), aAt.w);   // (a close one is wide and faint: it is gone from each place at once)
  vA.x *= mix(1.0, 0.5 + 2.6 * pow(fract(aAt.w * 37.0), 3.0), smoothstep(0.2, 0.7, uAloft.x));   // (in the storm some catch the light, most do not)
  gl_Position = vA.x > 0.002 && Z.w > 0.1 ? q : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const DROP_FS = /* glsl */ `
varying vec2 vP; varying vec2 vA;
void main() {
  float a = vA.x * (1.0 - sq(vP.x) * sq(vP.x)) * sq(1.0 - vP.y * vP.y) * (0.18 + 0.24 * fract(vA.y * 17.0));
  vec3 light = uHaze * 1.15 + vec3(0.045, 0.05, 0.057) + uSunC * uSunAt.z * 0.25 + uBolt.z * vec3(0.75, 0.82, 0.95);
  gl_FragColor = vec4(light * a, a * 0.8);
}`;

/** How far off each veil hangs (m), and how much of what is behind it hides where it is thick. */
const VEILS = [[1400, 0.62], [420, 0.40], [130, 0.24], [44, 0.12]];
const VEIL_VS = /* glsl */ `
uniform vec2 uVeilAt;
varying vec3 vP;
void main() {
  float d = uVeilAt.x;
  vP = vec3(uStand.x + position.x * d * 1.6, LAKE + (position.y * 0.5 + 0.5) * d * 1.5 + step(0.0, position.y) * 30.0, uStand.z - d);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
const VEIL_FS = /* glsl */ `
uniform vec2 uVeilAt;
uniform vec2 uSlant;      // how far the rain leans (m to the right for each m down), how far the veils have drifted (m)
varying vec3 vP;
void main() {
  float d = uVeilAt.x, h = vP.y - LAKE, k = 1.0 / (0.16 * d + 5.0);
  // seen from us: a sheet is as wide as a few of our own steps here, and hills far off
  vec2 q = vec2((vP.x + h * uSlant.x - uSlant.y) * k, h * k * 0.16);
  float big = vnoise(q * vec2(0.55, 0.5) + d), mid = vnoise(q * vec2(1.7, 0.8) + 7.0 + d), fine = vnoise(q * vec2(6.0, 1.0) + 31.0), grain = vnoise(vec2(q.x * 26.0, h * k * 1.6 + uAir.z * 1.9));
  // near enough to see it fall: streaks too fine to be drops of their own
  float fall = 0.0;
  if (d < 200.0) for (int i = 0; i < 3; i++) {
    float j = float(i), wide = d * (0.0011 + 0.0005 * j), long_ = d * (0.016 + 0.006 * j);
    vec2 u = vec2((vP.x + h * uSlant.x) / wide, h + uAir.z * (7.0 + 1.3 * j));
    float col = floor(u.x), r = hash11(col + j * 31.0);
    u.y = u.y / (long_ * (0.5 + 1.2 * fract(r * 13.0))) + r * 9.0;
    float c = hash21(vec2(col, mod(floor(u.y), 4096.0)) + j * 7.0), f = fract(u.y);
    fall += sq(max(c - 0.72, 0.0) / 0.28) * sq(1.0 - sq(fract(u.x) * 2.0 - 1.0)) * smoothstep(0.0, 0.45, f) * smoothstep(1.0, 0.55, f);
  }
  float s = smoothstep(0.24, 0.92, 0.62 * big + 0.30 * mid + 0.14 * fine) * (0.86 + 0.28 * grain);
  float a = uVeilAt.y * (0.20 + 1.0 * s) * smoothstep(0.0, 1.0, uAir.x * 1.05) * mix(0.75, 1.0, uAir.y) * smoothstep(0.0, 2.9, h);
  a *= mix(1.0, 0.30, smoothstep(0.05, 0.26, (vP.y - uStand.y) / d));   // (up there it is the clouds we want to see)
  a += 0.13 * fall * uAir.x * (0.15 + 1.1 * s) * smoothstep(0.0, 2.9, h);
  a = clamp(a, 0.0, 0.92) * (1.0 - smoothstep(0.05, 0.24, uAloft.x));
  vec3 col = (uHaze * mix(0.52, 0.70, s) + vec3(0.018, 0.022, 0.028)) * (1.0 + 0.5 * fall) + boltC(0.6) * uBolt.w * (0.012 + 0.0016 / (sq((vP.x - uStand.x) / d - uBolt.x) + 0.012));   // (a strike lights the rain round its line)
  gl_FragColor = vec4(col * a, a);
}`;

export class Rain implements Part {
  outside: THREE.Object3D[];
  private uWay = { value: [] as THREE.Vector3[] };
  private falls = FALLS.map(function () { return new THREE.Vector3(0, -7, 0); });   // how each kind falls in the world; and as we see it, who move
  private uSeen = { value: FALLS.map(function () { return new THREE.Vector3(0, -7, 0); }) };
  private uRain = { value: 0 };
  /** Are we inside a cloud (Sky.within)? */
  within = false;
  private inCloud = 0;
  private uSlant = { value: new THREE.Vector2() };
  private stood = new THREE.Vector3();   // where we stood on the frame before; how fast we go (m/s)
  private goes = new THREE.Vector3();

  constructor(private kit: Kit) {
    const all = BOXES.reduce(function (n, b) { return n + b.count; }, 0), g = quads(all, { aAt: 4, aBox: 2 });
    const at = g.getAttribute('aAt') as THREE.InstancedBufferAttribute, box = g.getAttribute('aBox') as THREE.InstancedBufferAttribute;
    let i = 0;
    BOXES.forEach((b, j) => {
      for (let c = 0; c < b.count; c++, i++) { at.setXYZW(i, hash(i * 1.17 + 0.3), hash(i * 2.31 + 5), hash(i * 3.07 + 9), hash(i * 4.93 + 2)); box.setXY(i, j, i % 4); }
      for (let k = 0; k < 4; k++) this.uWay.value.push(new THREE.Vector3());
    });
    g.instanceCount = all;
    const how = Object.assign({}, OVER, { depthTest: true, depthWrite: false });
    const drops = mesh(g, mat(kit, DROP_VS, DROP_FS, { uBox: { value: BOXES.map(function (b) { return new THREE.Vector4(b.size[0], b.size[1], b.size[2], b.from); }) }, uWay: this.uWay, uFalls: this.uSeen, uRain: this.uRain }, how), 10);
    this.outside = VEILS.map((v) => mesh(new THREE.PlaneGeometry(2, 2), mat(kit, VEIL_VS, VEIL_FS, { uVeilAt: { value: new THREE.Vector2(v[0], v[1]) }, uSlant: this.uSlant }, how), 10)).concat([drops]);
  }
  enter(): void { this.goes.set(0, 0, 0); this.stood.copy(this.kit.outside.position); for (const w of this.uWay.value) w.set(0, 0, 0); this.uSlant.value.set(0, 0); this.uRain.value = this.inCloud = 0; this.within = false; }
  update(n: Now): void {
    const rain = c01(n.look.rain), t = n.clock, seen = rain > 0.01;
    this.outside.forEach(function (o, i) { o.visible = seen && (i >= VEILS.length || n.look.aloft < 0.24); });   // (in the clouds and over them no veil hangs)
    if (!seen) return;
    // the gusts: they lean it over, and let it stand up again
    const gust = 0.72 + 0.26 * Math.sin(t * 0.83) * Math.sin(t * 0.37 + 1) + 0.22 * Math.sin(t * 1.9 + 2 * Math.sin(t * 0.5)), wind = n.wind * gust;
    // we fly into it: over the land as fast as the land goes away under us, up in the storm as fast as a drop can still be seen
    // (with the beat, as we fly). What a drop's streak is, is its fall and our way together: so they come at us from where we go
    const up = c01((n.look.aloft - 0.2) / 0.5), pace = this.kit.shared.uPace.value as THREE.Vector4, here = this.kit.outside.position, g = this.goes;
    if (n.cut || n.dt <= 0) g.set(0, 0, 0); else { const k = 1 - Math.exp(-n.dt * 12); g.x += ((here.x - this.stood.x) / n.dt - g.x) * k; g.y += ((here.y - this.stood.y) / n.dt - g.y) * k; g.z += ((here.z - this.stood.z) / n.dt - g.z) * k; }
    this.stood.copy(here);
    const fast = Math.hypot(g.x, g.y, g.z), slow = Math.min(1, MOST / Math.max(fast, 1)), flies = n.look.aloft * MOST * (1 - Math.exp(-pace.y / 1.5)), more = Math.max(0, flies - fast * slow), l = Math.hypot(1, pace.z);
    for (let k = 0; k < 4; k++) {
      const v = this.falls[k].set(wind * FALLS[k][1], -FALLS[k][0], wind * FALLS[k][1] * 0.4);
      if (up > 0) v.set(lerp(v.x, 1 + wind * (0.15 + FALLS[k][1]), up), v.y - more * pace.z / l, v.z + more / l);
      this.uSeen.value[k].set(v.x - g.x * slow, v.y - g.y * slow, v.z - g.z * slow);
      for (let b = 0; b < 3; b++) {
        const w = this.uWay.value[b * 4 + k], s = BOXES[b].size;
        w.set((w.x + v.x * n.dt) % s[0], (w.y + v.y * n.dt) % s[1], (w.z + v.z * n.dt) % s[2]);
      }
    }
    this.inCloud += ((this.within ? 1 : 0) - this.inCloud) * (1 - Math.exp(-n.dt / 0.25));   // (in a cloud there is mist, and hardly a drop)
    this.uRain.value = Math.pow(rain, 0.8) * (1 - 0.8 * this.inCloud);
    this.uSlant.value.x = lerp(0.08, 0.34, c01(n.look.wind));
    this.uSlant.value.y = (this.uSlant.value.y + n.wind * 1.3 * n.dt) % 1e5;
  }
}
