// What flies in the air: the rain outside, and what whirls round us up in the storm.

import * as THREE from 'three';
import { ADD, FULL_VS, full, hash, Kit, mat, mesh, Now, OVER, Part, quads } from './contract';

// What whirls round us up there: leaves off the tree, slivers of the window, rain. It comes from ahead and passes us.
const WHIRL_VS = /* glsl */ `
attribute vec4 aRnd;
uniform vec3 uWhirl;   // how much, the way flown, how far it has turned (both go with the beat)
varying vec2 vP; varying vec3 vK;
void main() {
  float f = fract(aRnd.x + uWhirl.y * (0.6 + 0.8 * aRnd.w)), deep = 34.0 * (1.0 - f) + 0.6;
  float arm = step(0.30, fract(aRnd.w * 7.0)), spread = (aRnd.z - 0.5) * mix(6.2832, 0.9, arm);   // most of it in three arms that wind towards us
  float r = mix(0.9 + 11.0 * pow(aRnd.y, 0.7), 2.2 + 2.4 * aRnd.y, arm), a = floor(fract(aRnd.w * 31.0) * 3.0) * 2.0944 + spread + deep * 0.17 + uWhirl.z * mix(0.6 + 5.0 / (1.0 + r), 1.5, arm);
  vec3 c = vec3(cos(a) * r, sin(a) * r * 0.8, -deep), along = normalize(vec3(-sin(a) * 1.3, cos(a), 1.1));
  float kind = step(0.35, aRnd.w) + step(0.55, aRnd.w);      // 0 a leaf, 1 a sliver, 2 rain
  float turn = uWhirl.z * (3.0 + 9.0 * aRnd.y) + aRnd.z * 40.0;
  vec3 v = kind < 1.5
    ? (vec3(cos(turn), sin(turn), 0.0) * position.x + vec3(-sin(turn), cos(turn), 0.0) * position.y * (0.2 + 0.5 * abs(sin(turn * 0.7)))) * (kind < 0.5 ? 0.085 : 0.05)
    : along * position.x * 0.55 + vec3(along.y, -along.x, 0.0) * position.y * 0.010;
  vP = position.xy;
  vK = vec3(kind, uWhirl.x * smoothstep(0.12, 0.45, f) * smoothstep(1.2, 4.5, deep) * step(aRnd.x * 0.98, uWhirl.x), abs(sin(turn * 1.3)));
  gl_Position = projectionMatrix * vec4(c + v, 1.0);
}`;
const WHIRL_FS = /* glsl */ `
varying vec2 vP; varying vec3 vK;
void main() {
  float a; vec3 col;
  if (vK.x < 0.5) { a = smoothstep(1.0, 0.8, length(vec2(vP.x, vP.y * (1.0 + 0.5 * vP.x)))); col = mix(uColB, uGlow, 0.35) * (0.02 + 0.10 * vK.z * vK.z + uBolt.z * 0.30); }
  else if (vK.x < 1.5) { a = smoothstep(1.0, 0.85, abs(vP.x) + abs(vP.y)) * (0.35 + 0.65 * vK.z); col = mix(uGlow, vec3(1.0), 0.5) * (0.12 + 0.9 * pow(vK.z, 6.0) + uBolt.z); }
  else { a = (1.0 - vP.y * vP.y) * (1.0 - vP.x * vP.x) * 0.55; col = vec3(0.16, 0.185, 0.22) + uHaze * 0.25 + uBolt.z * 0.6; }
  a *= vK.y;
  gl_FragColor = vec4(col * a * (1.0 - uVeil.y), a);
}`;
const WHIRLS = 2600;
/** The rain between us and the land, over all that stands there. */
const RAIN_FS = /* glsl */ `
varying vec2 vUv;
/** Streaks of rain, a few sheets of them one behind the other. */
float streaks(vec2 q, float gain) {
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    float k = float(i), z = 5.0 + 6.5 * k * (0.6 + 0.4 * k);
    vec2 u = q * z;
    u.x += u.y * (0.10 + 0.22 * uAir.y) + k * 3.7;
    u.x *= 13.0;
    float id = floor(u.x), r = hash11(id + k * 91.0);
    u.y = u.y * 0.42 + uAir.z * (2.3 + 0.6 * r) + r * 17.0;
    float c = hash21(vec2(id, floor(u.y) + k * 13.0)), f = fract(u.y);
    s += step(1.0 - 0.75 * gain, c) * smoothstep(0.30, 0.0, abs(fract(u.x) - 0.5)) * smoothstep(0.0, 0.25, f) * smoothstep(0.75, 0.35, f) * (0.5 + 0.5 * c) / (1.0 + 0.35 * k);
  }
  return s;
}
void main() { gl_FragColor = vec4((vec3(0.045, 0.052, 0.062) + uHaze * 0.08 + uBolt.z * 0.35) * streaks(plane(ray(vUv)), uAir.x) * uAir.x, 0.0); }`;

export class Air implements Part {
  uWhirl = { value: new THREE.Vector3() };
  whirl: THREE.Mesh;
  outside: THREE.Object3D[];
  room: THREE.Object3D[];
  constructor(kit: Kit) {
    const wg = quads(WHIRLS, { aRnd: 4 }), rnd = wg.getAttribute('aRnd') as THREE.InstancedBufferAttribute;
    for (let i = 0; i < WHIRLS; i++) rnd.setXYZW(i, hash(i * 1.31), hash(i * 2.17 + 3), hash(i * 3.73 + 7), hash(i * 5.11 + 1));
    wg.instanceCount = WHIRLS;
    this.whirl = mesh(wg, mat(kit, WHIRL_VS, WHIRL_FS, { uWhirl: this.uWhirl }, Object.assign({}, OVER, { depthTest: false, depthWrite: false })), 8);
    this.room = [this.whirl];
    this.outside = [full(mat(kit, FULL_VS, RAIN_FS, {}, ADD), 10)];
  }
  update(n: Now): void { this.whirl.visible = n.look.whirl * n.look.aloft > 0.01; }
}
