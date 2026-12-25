// What the storm carries round with it up there: leaves off the tree, splinters of the window. (The rain is rain.ts's.)

import * as THREE from 'three';
import { hash, Kit, mat, mesh, Now, OVER, Part, quads } from './contract';
import { LEAF_AT, LEAF_LIT, LEAF_NEAR, leafSheet, leafUniforms } from './leaves';

// The storm turns round its eye, before us (sky.ts, STORM): so do they, from left to right on our side of it and back again
// far behind it, the inner ones faster, and they climb. In metres from the camera, but the way the world lies: we sway, they
// do not. While a picture is taken they go on: each is drawn BLUR times along the way it goes in that time, thinner by as much.
const BLUR = 13;
const WHIRL_WAY = /* glsl */ `
#define BLUR ${BLUR}
uniform vec3 uWhirl;   // how much, the way flown, how far it has turned (both go with the beat)
uniform float uOpen;   // how much further it turns while a picture is taken
float whirlFar, whirlSeen;
/** Where the one with these four numbers is when the storm has turned by \`turn\`. */
vec3 whirlAt(vec4 r, float turn) {
  // most fly in gusts, close together; a few alone
  float gang = floor(r.w * 13.0) / 13.0, alone_ = step(0.72, fract(r.w * 13.0)), far = mix(6.0 + 11.0 * hash11(gang * 91.0 + 3.0), 3.0 + 16.0 * r.y, alone_) + 5.0 * (r.y - 0.5);
  float a = 6.2832 * (alone_ > 0.5 ? r.x : gang * 3.0 + 0.16 * (r.x - 0.5) + 0.05 * r.z) - turn * 34.0 / (far + 3.5), up = fract(r.z + 0.05 * turn * (1.0 + r.y));
  far += 1.1 * sin(a * 3.0 + r.x * 40.0) + 0.5 * sin(a * 7.0 + r.z * 50.0);
  vec3 c = vec3(3.0 + far * cos(a), 0.0, -13.0 + far * sin(a));
  c.y = mix(-9.0, 10.0, up) + 0.20 * c.x + 0.7 * sin(a * 5.0 + r.y * 30.0) + 0.35 * sin(a * 13.0 + r.w * 60.0);
  whirlSeen = smoothstep(0.0, 0.06, up) * smoothstep(1.0, 0.94, up) * step(fract(r.y * 7.3 + r.x) * 0.98, uWhirl.x);
  return c;
}
vec3 fromCamera(vec3 c) { return vec3(dot(c, uCamR), dot(c, uCamU), -dot(c, uCamF)); }
/** How much of the light each of its pictures takes, so that all of them together are as thick as it is there on the whole. */
float shareOf(float a, float stays) { return 1.0 - edgeOn(min(a, 0.995) * stays, 1.0 / (stays * float(BLUR))); }
/** What part of the time it covers a place on its way: its own size and how far it goes meanwhile. */
float staysAt(vec4 r, float size) { return size / (size + distance(whirlAt(r, uWhirl.z), whirlAt(r, uWhirl.z + uOpen))); }
`;
const WHIRL_VS = /* glsl */ `
attribute vec4 aRnd;
varying vec2 vP; varying vec3 vK; varying float vR;
void main() {
  float at = uWhirl.z + uOpen * (float(gl_InstanceID % BLUR) + 0.5) / float(BLUR), size = mix(0.02, 0.075, aRnd.y * aRnd.y);
  vec3 c = fromCamera(whirlAt(aRnd, at)); whirlFar = -c.z;
  float turn = at * (40.0 + 90.0 * aRnd.x) + aRnd.z * 40.0;
  vec3 v = vec3(cos(turn), sin(turn), 0.0) * position.x + vec3(-sin(turn), cos(turn), 0.0) * position.y * (0.10 + 0.9 * abs(sin(turn * 0.7)));
  vR = aRnd.z; vP = position.xy;
  vK = vec3(staysAt(aRnd, 2.0 * size), whirlSeen * smoothstep(1.0, 2.0, whirlFar) * smoothstep(30.0, 18.0, whirlFar), abs(sin(turn * 1.3)));
  gl_Position = vK.y > 0.002 ? projectionMatrix * vec4(c + v * size, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const WHIRL_FS = /* glsl */ `
varying vec2 vP; varying vec3 vK; varying float vR;
float within(vec2 a, vec2 b) { vec2 e = unit(vec3(b - a, 0.0)).xy, q = vP - a; return e.x * q.y - e.y * q.x; }   // how far inside the side from a to b
void main() {
  // a splinter of the pane, three sides: next to nothing to see, but for the one broken edge that faces the light, and
  // once in a turn the whole of it flashes
  float r1 = fract(vR * 17.0), r2 = fract(vR * 43.0), light = 6.2832 * vK.z;
  vec2 A = vec2(-0.94, mix(-0.90, -0.10, r1)), B = vec2(0.94, mix(-0.90, 0.0, r2)), C = vec2(mix(-0.75, 0.75, fract(vR * 71.0)), 0.94);
  vec3 d = vec3(within(A, B), within(B, C), within(C, A)); float m = min(d.x, min(d.y, d.z)), e = max(fwidth(m), 0.01);
  vec3 lit_ = pow(max(cos(light + vec3(0.0, 2.1, 4.2) + vR * 30.0), 0.0) * vec3(1.0), vec3(3.0)), edge = smoothstep(vec3(0.16 + e), vec3(0.0), d) * lit_;
  float flash = pow(vK.z, 30.0) * smoothstep(0.75, 0.0, abs(vP.y * 0.8 + vP.x * 0.6 - 2.2 * cos(light * 2.0))), rim = max(edge.x, max(edge.y, edge.z));
  float a = smoothstep(0.0, e, m) * (0.05 + 0.08 * smoothstep(0.24, 0.0, m) + 0.55 * rim + 0.60 * flash);
  vec3 col = mix(uGlow, vec3(1.0), 0.5) * (0.05 + 0.35 * rim + 1.6 * flash + uBolt.z) + mix(uHaze, vec3(0.30, 0.42, 0.40), 0.35) * 0.40;
  a = shareOf(a, vK.x) * vK.y;
  gl_FragColor = vec4(col * a * (1.0 - uVeil.y), a);
}`;
// The leaves are the tree's own: each turns over and over as it is carried round, wet, now its upper side to us, now the
// other. The camera is sharp from some eight metres on: what passes close by is a soft smear
const WHIRL_LEAF_VS = /* glsl */ `
attribute vec4 aRnd;
varying vec3 vC, vN; varying vec2 vT; varying vec4 vK; varying vec3 vE;
void main() {
  float at = uWhirl.z + uOpen * (float(gl_InstanceID % BLUR) + 0.5) / float(BLUR), size = mix(0.16, 0.32, fract(aRnd.y * 17.0));
  vec3 c = whirlAt(aRnd, at), q, n; vec2 t; int k = int(fract(aRnd.w * 57.0) * 14.99); leafAt(k, position.xy, q, n, t);

  q -= vec3(0.0, 0.45, 0.0);
  float turn = at * (24.0 + 50.0 * aRnd.y) + aRnd.z * 40.0, over = at * (9.0 + 22.0 * fract(aRnd.z * 9.0)) + aRnd.x * 30.0;
  vec3 axis = normalize(vec3(sin(aRnd.z * 60.0), cos(aRnd.y * 70.0), sin(aRnd.x * 80.0) + 0.02));
  const vec3 LONG = vec3(0.0, 1.0, 0.0);
  q = spun(spun(q, LONG, turn), axis, over); n = spun(spun(n, LONG, turn), axis, over);
  // (seen along its edge it has no width, and its pictures would stand apart like the teeth of a comb: each reaches as far as the next)
  vec3 step_ = (whirlAt(aRnd, uWhirl.z + uOpen) - whirlAt(aRnd, uWhirl.z)) / float(BLUR), wide = spun(spun(vec3(1.0, 0.0, 0.0), LONG, turn), axis, over);
  vC = fromCamera(c + q * size + step_ * 1.2 * position.x * (dot(wide, step_) < 0.0 ? -1.0 : 1.0)); vN = fromCamera(n); vT = t; whirlFar = -fromCamera(c).z;
  // how far out of focus: the blur's width in lengths of the leaf
  float soft = 0.030 * max(1.0 / max(whirlFar, 0.5) - 1.0 / 8.0, 0.0) / size * whirlFar;
  float stays = staysAt(aRnd, 0.6 * size);
  vE = vec3(position.x, position.y * 2.0 - 1.0, clamp(max(soft, 0.9 * (0.6 / stays - 0.6) / float(BLUR)), 0.0, 0.30));   // (nor sharper than the steps between its pictures: no vein is seen seven times)
  vK = vec4(whirlSeen * smoothstep(0.7, 1.5, whirlFar), stays, fract(aRnd.w * 91.0), whirlFar);
  gl_Position = vK.x > 0.002 ? projectionMatrix * vec4(vC, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const WHIRL_LEAF_FS = /* glsl */ `
varying vec3 vC, vN; varying vec2 vT; varying vec4 vK; varying vec3 vE;
void main() {
  vec2 at = vec2(vT.x * ${(2048 / 1680).toFixed(5)}, vT.y);
  float blur = vE.z, lod = blur > 0.004 ? log2(max(blur * 330.0, 1.0)) : 0.0; vec2 tx = dFdx(at), ty = dFdy(at);
  vec4 c = blur > 0.004 ? textureLod(uLeaf, at, lod) : textureGrad(uLeaf, at, tx, ty);
  // sharp, its edge is the scan's; out of focus it is only as wide as the blur: a leaf's shape gone soft
  float a = mix(leafCut(c.a), smoothstep(1.0 + 3.2 * blur, 1.0 - 3.2 * blur - 0.01, length(vE.xy)), smoothstep(0.004, 0.03, blur));
  if (a < 0.01) discard;
  vec3 v = unit(-vC), n = unit(vN), b = leafBent(vT) * smoothstep(0.05, 0.0, blur); float up = step(0.0, dot(n, v));
  n = bumped(up > 0.5 ? n : -n, vC, vT, (up * 2.0 - 1.0) * 1.5 * b.xy);
  n = unit(n + 1.2 * smoothstep(0.0, 0.05, blur) * v);       // (what is a smear has no bright line where it turns away from us)
  mat3 out_ = mat3(uCamR, uCamU, -uCamF);                    // from the camera's own space to the storm's
  vec3 base = c.rgb / max(c.a, 0.2) * mix(vec3(0.95, 1.15, 0.8), vec3(1.7, 1.05, 0.5), vK.z * vK.z) * (1.0 + 0.8 * b.z);
  // no sun up here: the gray of the clouds from all sides, the lightning, and its wet side shines
  vec3 w = out_ * n;
  float over = dot(w, normalize(vec3(-0.50, 0.75, 0.20)));
  vec3 col = leafLit(base, b.z, w, up, out_ * v, 1.0, 0.0, 0.6) * vec3(1.10, 1.22, 0.78) * (0.9 + 1.0 * over);
  vec3 h = normalize(vec3(-0.35, 0.70, 0.6));
  col += (uHaze * 0.9 + uBolt.z * 1.6 + uGlow * 0.12) * (pow(clamp(dot(n, h), 0.0, 1.0), 36.0) * 0.9 + 0.10 * pow(clamp(dot(n, h), 0.0, 1.0), 5.0)) * (0.35 + 0.5 * up);
  col = mix(col, vec3(0.040, 0.046, 0.057) + uHaze * 0.22 + uBolt.w * 0.12, 1.0 - exp(-max(vK.w - 4.0, 0.0) * 0.040));
  a = shareOf(a, vK.y) * vK.x;
  gl_FragColor = vec4(col * a * (1.0 - uVeil.y), a);
}`;
const SPLINTERS = 420, LEAVES = 1500;
/** How long the shutter stands open (s), and how far the storm may turn in it at the most. */
const SHUTTER = 1 / 40, MOST = 0.02;

export class Air implements Part {
  uWhirl = { value: new THREE.Vector3() };
  private uOpen = { value: 0 };
  private was = 0;           // how far it had turned on the frame before
  whirl = new THREE.Group();
  room: THREE.Object3D[];
  constructor(kit: Kit) {
    const own = Object.assign({ uWhirl: this.uWhirl, uOpen: this.uOpen }, leafUniforms(kit)), how = Object.assign({}, OVER, { depthTest: false, depthWrite: false });
    const rnd = function (count: number, from: number): THREE.InstancedBufferAttribute {
      const r = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4, false, BLUR);
      for (let i = 0; i < count; i++) r.setXYZW(i, hash(i * 1.31 + from), hash(i * 2.17 + 3 + from), hash(i * 3.73 + 7 + from), hash(i * 5.11 + 1 + from));
      return r;
    };
    const small = quads(1, {}), leaves = leafSheet(2, 5, 0.30);
    small.setAttribute('aRnd', rnd(SPLINTERS, 0)); small.instanceCount = SPLINTERS * BLUR;
    leaves.setAttribute('aRnd', rnd(LEAVES, 40)); leaves.instanceCount = LEAVES * BLUR;
    this.whirl.add(mesh(small, mat(kit, WHIRL_WAY + WHIRL_VS, WHIRL_WAY + WHIRL_FS, own, how), 8), mesh(leaves, mat(kit, LEAF_AT + WHIRL_WAY + WHIRL_LEAF_VS, WHIRL_WAY + LEAF_LIT + LEAF_NEAR + WHIRL_LEAF_FS, own, how), 9));
    this.room = [this.whirl];
  }
  enter(): void { this.was = 0; this.uOpen.value = 0; }
  update(n: Now): void {
    this.whirl.visible = n.look.whirl * n.look.aloft > 0.01;
    const turned = this.uWhirl.value.z;
    if (n.dt > 0) this.uOpen.value = Math.max(0, Math.min(MOST, (turned - this.was) / n.dt * SHUTTER));
    this.was = turned;
  }
}
