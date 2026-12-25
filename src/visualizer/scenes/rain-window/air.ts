// What whirls round us up in the storm: leaves off the tree, splinters of the window, rain.

import * as THREE from 'three';
import { hash, Kit, mat, mesh, Now, OVER, Part, quads } from './contract';
import { LEAF_AT, LEAF_LIT, LEAF_NEAR, leafSheet, leafUniforms } from './leaves';

// What whirls round us up there: leaves off the tree, slivers of the window, rain. It comes from ahead and passes us.
const WHIRL_WAY = /* glsl */ `
uniform vec3 uWhirl;   // how much, the way flown, how far it has turned (both go with the beat)
float whirlFar, whirlSeen;
/** Where the one with these four numbers is, as the camera sees it. How far ahead: whirlFar; how much of it is there: whirlSeen. */
vec3 whirlAt(vec4 r) {
  float f = fract(r.x + uWhirl.y * (0.6 + 0.8 * r.w));
  whirlFar = 34.0 * (1.0 - f) + 0.6;
  float arm = step(0.30, fract(r.w * 7.0)), spread = (r.z - 0.5) * mix(6.2832, 0.9, arm);   // most of it in three arms that wind towards us
  float w = mix(0.9 + 11.0 * pow(r.y, 0.7), 2.2 + 2.4 * r.y, arm), a = floor(fract(r.w * 31.0) * 3.0) * 2.0944 + spread + whirlFar * 0.17 + uWhirl.z * mix(0.6 + 5.0 / (1.0 + w), 1.5, arm);
  whirlSeen = uWhirl.x * smoothstep(0.12, 0.45, f) * step(r.x * 0.98, uWhirl.x);
  return vec3(cos(a) * w, sin(a) * w * 0.8, -whirlFar);
}
`;
const WHIRL_VS = /* glsl */ `
attribute vec4 aRnd;
varying vec2 vP; varying vec3 vK; varying float vR;
void main() {
  vR = aRnd.z;
  vec3 c = whirlAt(aRnd), along = normalize(vec3(-c.y * 1.3, c.x, 1.1 * length(c.xy) + 0.01));
  float kind = step(0.40, aRnd.w);                           // 0 a sliver, 1 rain
  float turn = uWhirl.z * (3.0 + 9.0 * aRnd.y) + aRnd.z * 40.0;
  vec3 v = kind < 0.5
    ? (vec3(cos(turn), sin(turn), 0.0) * position.x + vec3(-sin(turn), cos(turn), 0.0) * position.y * (0.3 + 0.7 * abs(sin(turn * 0.7)))) * 0.065
    : along * position.x * 0.55 + vec3(along.y, -along.x, 0.0) * position.y * 0.010;
  vP = position.xy;
  vK = vec3(kind, whirlSeen * smoothstep(1.2, 4.5, whirlFar), abs(sin(turn * 1.3)));
  gl_Position = projectionMatrix * vec4(c + v, 1.0);
}`;
const WHIRL_FS = /* glsl */ `
varying vec2 vP; varying vec3 vK; varying float vR;
float within(vec2 a, vec2 b) { vec2 e = unit(vec3(b - a, 0.0)).xy, q = vP - a; return e.x * q.y - e.y * q.x; }   // how far inside the side from a to b
void main() {
  float a; vec3 col;
  if (vK.x < 0.5) {
    // a splinter of the pane, three sides: next to nothing to see, but for the one broken edge that faces the light, and
    // once in a turn the whole of it flashes
    float r1 = fract(vR * 17.0), r2 = fract(vR * 43.0), light = 6.2832 * vK.z;
    vec2 A = vec2(-0.94, mix(-0.90, -0.10, r1)), B = vec2(0.94, mix(-0.90, 0.0, r2)), C = vec2(mix(-0.75, 0.75, fract(vR * 71.0)), 0.94);
    vec3 d = vec3(within(A, B), within(B, C), within(C, A)); float m = min(d.x, min(d.y, d.z)), e = max(fwidth(m), 0.01);
    vec3 lit_ = pow(max(cos(light + vec3(0.0, 2.1, 4.2) + vR * 30.0), 0.0) * vec3(1.0), vec3(3.0)), edge = smoothstep(vec3(0.20 + e), vec3(0.02), d) * lit_;
    // (what flashes is a mirror's picture of the light: it runs over the splinter, and never fills it)
    float flash = pow(vK.z, 24.0) * smoothstep(0.75, 0.0, abs(vP.y * 0.8 + vP.x * 0.6 - 2.2 * cos(light * 2.0))), rim = max(edge.x, max(edge.y, edge.z));
    a = smoothstep(0.0, e, m) * (0.08 + 0.10 * smoothstep(-0.8, 0.8, vP.y) + 0.12 * smoothstep(0.24, 0.0, m) + 0.70 * rim + 0.60 * flash);
    col = mix(uGlow, vec3(1.0), 0.5) * (0.05 + 0.55 * rim + 0.9 * flash + uBolt.z) + mix(uHaze, vec3(0.30, 0.42, 0.40), 0.35) * 0.55;
  }
  else { a = (1.0 - vP.y * vP.y) * (1.0 - vP.x * vP.x) * 0.55; col = vec3(0.16, 0.185, 0.22) + uHaze * 0.25 + uBolt.z * 0.6; }
  a *= vK.y;
  gl_FragColor = vec4(col * a * (1.0 - uVeil.y), a);
}`;
// The leaves in it are the tree's own: each turns over and over as it is carried round, wet, now its upper side to us, now
// the other. Those that pass close by are out of focus, as anything is that comes that near an eye
const WHIRL_LEAF_VS = /* glsl */ `
attribute vec4 aRnd;
varying vec3 vC, vN; varying vec2 vT; varying vec4 vK;
void main() {
  vec4 r = vec4(aRnd.xyz, 0.35 * aRnd.w);
  r.y = mix(r.y, r.y * r.y, 0.6);                            // more of them near the middle of the way
  vec3 c = whirlAt(r), q, n; vec2 t; leafAt(int(fract(aRnd.w * 57.0) * 14.99), position.xy, q, n, t);
  q -= vec3(0.0, 0.45, 0.0);
  float turn = uWhirl.z * (2.0 + 5.0 * aRnd.y) + aRnd.z * 40.0, over = uWhirl.z * (1.1 + 2.3 * fract(aRnd.z * 9.0)) + aRnd.x * 30.0;
  vec3 axis = normalize(vec3(sin(aRnd.z * 60.0), cos(aRnd.y * 70.0), sin(aRnd.x * 80.0) + 0.02));
  const vec3 LONG = vec3(0.0, 1.0, 0.0);
  q = spun(spun(q, LONG, turn), axis, over); n = spun(spun(n, LONG, turn), axis, over);
  float soft = smoothstep(4.2, 1.4, whirlFar);
  vC = c + q * mix(0.15, 0.27, fract(aRnd.y * 17.0)) * (1.0 + 0.10 * soft); vN = n; vT = t;
  vK = vec4(whirlSeen * smoothstep(1.1, 2.0, whirlFar), soft, fract(aRnd.w * 91.0), whirlFar);
  gl_Position = vK.x > 0.002 ? projectionMatrix * vec4(vC, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const WHIRL_LEAF_FS = /* glsl */ `
varying vec3 vC, vN; varying vec2 vT; varying vec4 vK;
void main() {
  vec2 at = vec2(vT.x * ${(2048 / 1680).toFixed(5)}, vT.y);
  vec4 c = vK.y > 0.01 ? textureLod(uLeaf, at, 5.5 * vK.y) : texture2D(uLeaf, at);
  float a = mix(leafCut(c.a), smoothstep(0.05, 0.95, c.a), smoothstep(0.0, 0.25, vK.y));
  if (a < 0.01) discard;
  vec3 v = unit(-vC), n = unit(vN), b = leafBent(vT) * (1.0 - vK.y); float up = step(0.0, dot(n, v));
  n = bumped(up > 0.5 ? n : -n, vC, vT, (up * 2.0 - 1.0) * 1.5 * b.xy);
  mat3 out_ = mat3(uCamR, uCamU, -uCamF);                    // from the camera's own space to the storm's
  vec3 base = c.rgb * mix(vec3(0.95, 1.15, 0.8), vec3(1.7, 1.05, 0.5), vK.z * vK.z) * (1.0 + 0.8 * b.z);
  // no sun up here: the gray of the clouds from all sides, the lightning, and its wet side shines
  float over = dot(n, normalize(vec3(-0.25, 0.85, 0.45)));
  vec3 col = leafLit(base, b.z, out_ * n, up, out_ * v, 1.0, 0.0, 0.6) * vec3(1.10, 1.22, 0.78) * (0.9 + 1.0 * over);
  vec3 h = normalize(vec3(-0.25, 0.75, 0.6));
  col += (uHaze * 0.9 + uBolt.z * 1.6 + uGlow * 0.12) * (pow(clamp(dot(n, h), 0.0, 1.0), 36.0) * 0.9 + 0.10 * pow(clamp(dot(n, h), 0.0, 1.0), 5.0)) * (0.35 + 0.5 * up);
  col = mix(col, uHaze * 0.55 + uBolt.w * 0.15, 1.0 - exp(-max(vK.w - 4.0, 0.0) * 0.024));
  a *= vK.x * (1.0 - 0.35 * vK.y);
  gl_FragColor = vec4(col * a * (1.0 - uVeil.y), a);
}`;
const WHIRLS = 1900, WHIRL_LEAVES = 1100;

export class Air implements Part {
  uWhirl = { value: new THREE.Vector3() };
  whirl = new THREE.Group();
  room: THREE.Object3D[];
  constructor(kit: Kit) {
    const own = Object.assign({ uWhirl: this.uWhirl }, leafUniforms(kit)), how = Object.assign({}, OVER, { depthTest: false, depthWrite: false });
    const rnd = function (count: number, from: number): THREE.InstancedBufferAttribute {
      const r = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
      for (let i = 0; i < count; i++) r.setXYZW(i, hash(i * 1.31 + from), hash(i * 2.17 + 3 + from), hash(i * 3.73 + 7 + from), hash(i * 5.11 + 1 + from));
      return r;
    };
    const small = quads(WHIRLS, {}), leaves = leafSheet(2, 5);
    small.setAttribute('aRnd', rnd(WHIRLS, 0)); small.instanceCount = WHIRLS;
    leaves.setAttribute('aRnd', rnd(WHIRL_LEAVES, 40)); leaves.instanceCount = WHIRL_LEAVES;
    this.whirl.add(mesh(small, mat(kit, WHIRL_WAY + WHIRL_VS, WHIRL_FS, own, how), 8), mesh(leaves, mat(kit, LEAF_AT + WHIRL_WAY + WHIRL_LEAF_VS, LEAF_LIT + LEAF_NEAR + WHIRL_LEAF_FS, own, how), 9));
    this.room = [this.whirl];
  }
  update(n: Now): void { this.whirl.visible = n.look.whirl * n.look.aloft > 0.01; }
}
