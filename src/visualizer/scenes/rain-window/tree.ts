// The tree by the lake, and the swing on its bough. A scanned tree whose limbs were bent, before it was packed, to where the
// picture wants them: the long bough reaches out to the left over the word, and the ropes of the swing go round it (each
// turn of them was laid on the bark itself). Its places are metres round its foot, as it stands. Its leaves: some twenty
// thousand scanned places, each with four more leaves round its twig.
//
// How it moves (SWAY): the trunk leans as one, each limb nods in its own time, the more the further out, the twigs tremble,
// and each leaf rocks on its stem. The packed file says how far out on its limb and on its twig every point is.

import * as THREE from 'three';
import { mod } from '../kit';
import { BREEZE } from './breeze';
import { groundAt, groundSeen, hash, Kit, mat, mesh, Now, Part, TAU, TREE } from './contract';
import { LEAF_AT, LEAF_LIT, leafSheet, leafUniforms } from './leaves';

const SWAY = BREEZE + /* glsl */ `
uniform vec3 uFoot;      // where it stands
uniform vec4 uSwing;     // the swing: how far it has swung, how far the wind leans it along the bough, how far it has turned, how far the bough gives
/** How the wind moves the place p (m from the foot). w: how far out on its limb, which limb, how far out on its twig; g: the gust there. */
vec3 swayed(vec3 p, vec3 w, float g) {
  float T = uAir.z, k = w.y * 37.0, up = max(p.y, 0.0) / 8.0, gale = uGust.y, far_ = w.x * w.x * 0.6 + w.x * 0.4;
  const vec3 W = vec3(0.91, 0.0, 0.41);
  vec3 d = W * up * up * (0.12 * gale + 0.14 * g + (0.008 + 0.09 * gale) * sin(T * 1.25));
  d += far_ * (W * (0.20 * gale + 0.30 * g + (0.02 + 0.20 * gale) * sin(T * (1.45 + 0.5 * fract(k)) + k)) + vec3(0.0, 1.0, 0.0) * ((0.018 + 0.18 * gale) * sin(T * (1.9 + 0.6 * fract(k * 1.7)) + k * 1.7) - 0.07 * gale));
  d += w.z * ((0.010 + 0.12 * g + 0.03 * gale) * vec3(sin(dot(p, vec3(2.1, 3.3, 1.7)) + T * 4.6), 0.7 * sin(dot(p, vec3(3.1, -1.9, 2.7)) + T * 5.7), cos(dot(p, vec3(1.3, 2.9, -3.1)) + T * 5.1)) + W * 0.16 * g);
  float b = breezeAt(uFoot.xz + p.xz, 0.3);   // (a bough is heavy: it answers late, and little)
  d += far_ * b * (W * 0.055 - vec3(0.0, 0.025, 0.0));
  d.y -= far_ * step(0.99, w.y) * uSwing.w;
  return d;
}
`;
const WOOD_VS = /* glsl */ `
attribute vec4 aHang;    // how far out on its limb, which limb, how far out on its twig, how open it lies
varying vec3 vP, vN, vQ; varying vec2 vT; varying float vAo;
void main() {
  vec3 p = position + swayed(position, aHang.xyz, gustAt(uFoot.xz + position.xz));
  vP = uFoot + p; vQ = position; vN = normal; vAo = aHang.w;
#ifdef BARE
  vT = vec2(0.0);
#else
  vT = uv;
#endif
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
const BARK_FS = /* glsl */ `
uniform sampler2D uBark, uBarkN;
varying vec3 vP, vN, vQ; varying vec2 vT; varying float vAo;
void main() {
  vec3 n = unit(vN), v = unit(uStand - vP);
#ifdef BARE
  // a twig has no place in the picture of its own: it takes a clean piece of the bark, by where it is
  vec2 q = vec2(dot(vQ.xz, vec2(0.8, 0.6)), vQ.y + 0.35 * vQ.x) * 0.55, t = vec2(0.065, 0.74) + abs(fract(q) * 2.0 - 1.0) * vec2(0.115, 0.22);
  vec3 base = texture2D(uBark, t).rgb * 0.95; vec2 b = vec2(0.0);
#else
  vec3 base = texture2D(uBark, vT).rgb; vec2 b = texture2D(uBarkN, vT).xy * 2.0 - 1.0;
  n = bumped(n, vP, vT, vec2(b.x, -b.y) * 1.5);
#endif
  float l = lum(base);
  // moss on the side the weather comes from, where the bark is rough
  float moss = smoothstep(0.35, 0.95, dot(unit(vN), vec3(-0.72, 0.50, 0.30)) * 0.8 + 0.55 * vnoise(vQ.xy * 5.0 + vQ.z * 3.0) + 0.25 * vnoise(vQ.zy * 21.0) - 0.05 * vQ.y);
  base = mix(base, vec3(0.055, 0.080, 0.018) * (0.5 + 2.6 * l) + uLand * 0.05, 0.55 * moss);
  float sun = shadeAt(vP);
  // it stands before the light: what we see of it is lit by the sky behind us and by the bright meadow round it
  vec3 col = lit(base, n, v, 0.82, (0.3 + 0.7 * vAo) * mix(0.45, 1.0, smoothstep(0.02, 0.22, l)), 0.0, sun);
  col += base * uSunC * uSunAt.z * patchAt(vP.xz) * mix(vec3(1.0), uLand / max(lum(uLand), 0.03), 0.45) * 0.62 * (0.6 - 0.4 * n.y) * (0.3 + 0.7 * vAo) * exp(-0.18 * vQ.y);
  // in the rain its ridges shine with what light there is, and the lightning finds all of it
  col += (uHaze * 0.55 + uBolt.z * 0.35) * uGust.w * vAo * (0.25 + 3.0 * l) * (0.16 * pow(max(dot(n, vec3(-0.51, 0.69, 0.51)), 0.0), 5.0) + 0.30 * edgeOn(dot(n, v), 4.0));
  col += base * (uHaze * 0.55 + uZenith) * (1.0 - uSky.x) * (0.35 + 0.65 * vAo) * 0.8;
  gl_FragColor = vec4(hazed(col, vP), 1.0);
}`;
const LEAF_VS = /* glsl */ `
attribute vec3 aAt; attribute vec4 aTurn, aLook, aHang;   // where its stem is, how it is turned; its size, its hue, how much of the sun gets there, how open it lies; aHang.w: its shape
varying vec3 vP, vN; varying vec2 vT; varying vec3 vK;
void main() {
  vec3 q, n; vec2 t; leafAt(int(aHang.w * 255.0 + 0.5), position.xy, q, n, t);
  float r = fract(aLook.y * 7.31 + aAt.x * 3.7), g = gustAt(uFoot.xz + aAt.xz), T = uAir.z, size = aLook.x * 0.2;
  // it rocks on its stem, over its length and across it; in a gust it streams
  float a = (0.07 + 0.62 * g) * sin(T * (4.0 + 5.0 * r) + r * 40.0) * q.y, b = (0.10 + 0.85 * g) * sin(T * (5.1 + 6.0 * r) + r * 71.0);
  q = vec3(q.x * cos(b), q.y, q.z - q.x * sin(b)); n = vec3(n.x * cos(b) + n.z * sin(b), n.y, n.z * cos(b) - n.x * sin(b));
  q = vec3(q.x, q.y * cos(a) - q.z * sin(a), q.y * sin(a) + q.z * cos(a)); n = vec3(n.x, n.y * cos(a) - n.z * sin(a), n.y * sin(a) + n.z * cos(a));
  q = turned(q, aTurn); n = turned(n, aTurn);
  float l = length(q); q += vec3(0.91, 0.0, 0.41) * (0.75 * g + 0.25 * uGust.y) * l - vec3(0.0, 0.12, 0.0) * uGust.w * l; q *= l / max(length(q), 1e-4);
  vP = uFoot + aAt + swayed(aAt, aHang.xyz, g) + q * size;
  vN = n; vT = t; vK = aLook.yzw;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
const LEAF_FS = /* glsl */ `
varying vec3 vP, vN; varying vec2 vT; varying vec3 vK;
void main() {
  vec4 c = leafPic(vT); float a = leafCut(c.a);
  if (a < 0.02) discard;
  vec3 v = unit(uStand - vP), n = unit(vN); float up = step(0.0, dot(n, v));
  // young ones are light, old ones dark, here and there one turns yellow; and a bough is a little greener than the next
  float old = fract(vK.x * 13.0), far_ = vnoise(vP.xy * 0.9 + vP.z);
  vec3 base = c.rgb * mix(vec3(1.25, 1.35, 0.9), vec3(0.62, 0.78, 0.72), old) * mix(0.8, 1.2, far_);
  base = mix(base, vec3(0.42, 0.30, 0.035) * (0.4 + 2.5 * lum(c.rgb)), smoothstep(0.955, 0.975, vK.x));
  // what the sun does not reach straight it reaches through other leaves, and each of them makes it greener
  float sun = shadeAt(vP) * mix(0.35, 1.0, vK.y);
  vec3 col = leafLit(base, 0.35 * smoothstep(0.13, 0.22, lum(c.rgb)), up > 0.5 ? n : -n, up, v, 0.22 + 0.78 * vK.z, sun, uGust.w);
  col += base * vec3(0.85, 1.15, 0.30) * uSunC * uSunAt.z * patchAt(vP.xz) * 1.05 * vK.y * (0.4 + 0.6 * vK.z);
  gl_FragColor = vec4(hazed(col, vP), a);
}`;
const SHADE_FS = 'void main() { gl_FragColor = vec4(1.0); }';

const SWING_VS = /* glsl */ `
attribute vec2 aKind;            // 0 rope, 1 wood, 4 loose threads; 1 when it swings, 0 when it stays round the bough
uniform vec3 uFrom, uTo;         // where the ropes come down from the bough
uniform vec2 uOut;               // how far out on the limb those are
varying vec3 vP, vN; varying vec2 vT; varying float vKind;
void main() {
  float apart = max(length(uTo - uFrom), 1e-6);
  vec3 u = unit(uTo - uFrom), p = position, n = normal, c = uFrom + u * dot(p - uFrom, u), at = mix(uFrom, uTo, clamp(dot(p - uFrom, u) / apart, 0.0, 1.0));
  if (aKind.y > 0.5) {
    float down = max(c.y - p.y, 0.0), low = down / 5.0;
    float turn = uSwing.z * low * low; vec3 m = 0.5 * (uFrom + uTo);     // the seat turns a little, and the ropes with it
    p.xz = m.xz + mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * (p.xz - m.xz); n.xz = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * n.xz;
    float by = uSwing.x * (1.0 + 0.10 * low * (1.0 - low));
    p = c + spun(p - c, u, by); n = spun(n, u, by);
    p += u * uSwing.y * down;
  }
  vec3 w = vec3(mix(uOut.x, uOut.y, clamp(dot(at - uFrom, u) / apart, 0.0, 1.0)), 1.0, 0.0);
  p += swayed(vec3(at.x, at.y, at.z), w, 0.0);
  vP = uFoot + p; vN = n; vT = uv; vKind = aKind.x;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
const SWING_FS = /* glsl */ `
uniform sampler2D uOak;
varying vec3 vP, vN; varying vec2 vT; varying float vKind;
void main() {
  vec3 n = unit(vN), v = unit(uStand - vP), base; float ao = 0.9;
  if (vKind > 0.5 && vKind < 1.5) {
    // a board that has hung out in all weathers: gray, its grain open, a dark ring where each rope goes through
    vec3 o = texture2D(uOak, vec2(vT.y * 1.6 + 0.31, vT.x * 1.1 + 0.4)).rgb; float l = lum(o), crack = smoothstep(0.62, 0.70, vnoise(vec2(vT.y * 140.0, vT.x * 5.0)));
    base = mix(vec3(l) * vec3(1.0, 0.97, 0.90), o, 0.30) * (0.75 + 0.5 * vnoise(vec2(vT.y * 260.0, vT.x * 9.0))) * (1.0 - 0.6 * crack) * 1.15;
    base *= mix(1.15, 0.8, smoothstep(0.05, 0.24, abs(vT.x))); base *= 0.35 + 0.65 * smoothstep(0.027, 0.046, length(vec2(abs(vT.x) - 0.25, vT.y)));
  } else {
    // three strands laid round each other
    float s = fract(vT.x * 1.5 + vT.y * 9.0), k = abs(s * 2.0 - 1.0);
    base = vec3(0.34, 0.265, 0.165) * (0.75 + 0.5 * vnoise(vT * vec2(18.0, 420.0))) * (vKind > 1.5 ? 1.35 : 1.0);
    ao *= vKind > 1.5 ? 1.0 : 1.0 - 0.65 * smoothstep(0.55, 1.0, k);
  }
  gl_FragColor = vec4(hazed(lit(base, n, v, 0.85, ao, vKind > 1.5 ? 0.4 : 0.05, shadeAt(vP)), vP), 1.0);
}`;

/** How many leaves stand where the scan has one; the size of each beside the scan's own. */
const ROUND = 5, SMALLER = 0.88;

export class Tree implements Part {
  outside: THREE.Object3D[] = [];
  shades: THREE.Object3D[] = [];
  private uFoot = { value: new THREE.Vector3(TREE[0], groundAt(TREE[0], TREE[1]) - 0.20, TREE[1]) };   // (its lowest hand's width is in the ground)
  private uSwing = { value: new THREE.Vector4() };
  private swung = 0;        // how hard it swings
  private lean = 0;

  constructor(kit: Kit) {
    const own = Object.assign({ uFoot: this.uFoot, uSwing: this.uSwing, uBark: { value: kit.stock.picture('bark.webp', { repeat: true, colour: true }) }, uBarkN: { value: kit.stock.picture('bark-n.webp', { repeat: true }) } }, leafUniforms(kit));
    const both = { side: THREE.DoubleSide }, bare = { defines: { BARE: 1 } };
    const trunk = new THREE.BufferGeometry(), twigs = new THREE.BufferGeometry(), swing = new THREE.BufferGeometry(), leaves = leafSheet(2, 4), thrown = leafSheet(1, 3);
    leaves.instanceCount = thrown.instanceCount = 0;
    const ropes = { uFrom: { value: new THREE.Vector3(0, 1, 0) }, uTo: { value: new THREE.Vector3(1, 1, 0) }, uOut: { value: new THREE.Vector2() }, uOak: { value: kit.stock.picture('oak.webp', { repeat: true, colour: true }) } };
    const add = (g: THREE.BufferGeometry, vs: string, fs: string, how: object, order: number, more: object = {}): void => {
      this.outside.push(mesh(g, mat(kit, vs, fs, Object.assign({}, own, more), how), order));
    };
    const shade = (g: THREE.BufferGeometry, vs: string, how: object, more: object = {}): void => { this.shades.push(mesh(g, mat(kit, vs, SHADE_FS, Object.assign({}, own, more), how))); };
    add(trunk, SWAY + WOOD_VS, BARK_FS, {}, 4); shade(trunk, SWAY + WOOD_VS, {});
    add(twigs, SWAY + WOOD_VS, BARK_FS, bare, 4); shade(twigs, SWAY + WOOD_VS, bare);
    add(swing, LEAF_AT + SWAY + SWING_VS, SWING_FS, both, 4, ropes); shade(swing, LEAF_AT + SWAY + SWING_VS, both, ropes);
    add(leaves, LEAF_AT + SWAY + LEAF_VS, LEAF_LIT + LEAF_FS, { side: THREE.DoubleSide, alphaToCoverage: true }, 5); shade(thrown, LEAF_AT + SWAY + LEAF_VS, both);

    kit.stock.model('tree.bin.gz', function (p) {
      p.into(trunk, 'trunk'); p.into(twigs, 'twigs');
      trunk.setAttribute('aHang', new THREE.BufferAttribute(p.numbers('trunk.w') as Uint8Array, 4, true));
      twigs.setAttribute('aHang', new THREE.BufferAttribute(p.numbers('twigs.w') as Uint8Array, 4, true));
      swing.setAttribute('position', new THREE.BufferAttribute(p.numbers('swing.p'), 3)); swing.setAttribute('normal', new THREE.BufferAttribute(p.numbers('swing.n') as Int8Array, 4, true));
      swing.setAttribute('uv', new THREE.BufferAttribute(p.numbers('swing.t'), 2)); swing.setAttribute('aKind', new THREE.BufferAttribute(p.numbers('swing.k'), 2));
      swing.setIndex(new THREE.BufferAttribute(p.numbers('swing.i') as Uint16Array, 1));
      const at = p.numbers('swing.at');
      ropes.uFrom.value.set(at[0], at[1], at[2]); ropes.uTo.value.set(at[3], at[4], at[5]); ropes.uOut.value.set(at[6], at[7]);
      foliage(leaves, p.places('leaf.p'), p.numbers('leaf.q'), p.numbers('leaf.s'), p.numbers('leaf.w'), p.numbers('leaf.d'), p.numbers('leaf.k'));
      for (const name of ['aAt', 'aTurn', 'aLook', 'aHang']) thrown.setAttribute(name, leaves.getAttribute(name));
      thrown.instanceCount = Math.ceil(leaves.instanceCount / ROUND * 1.4);   // (the first ones are the scan's own, spread over the whole crown)
    });
  }

  update(n: Now): void {
    const here = groundSeen(n.look.aloft); for (const o of this.outside) o.visible = here;
    // The swing goes to and fro once in eight beats, near enough its own time on ropes this long: a little on a quiet day,
    // harder in the wind. The bough gives as it passes the lowest point, where it weighs the most
    const wind = Math.min(1, n.look.wind), want = 0.050 + 0.028 * n.intensity + 0.085 * wind, k = 1 - Math.exp(-n.dt / 1.2);
    if (n.cut) { this.swung = want; this.lean = wind; }
    this.swung += (want - this.swung) * k; this.lean += (wind - this.lean) * k;
    const w = TAU * mod(n.f.audio.beatPos / 8, 1), T = n.clock, S = this.uSwing.value;
    // (it swings mostly towards us and away; what the room sees of it is how it goes from side to side with that, a long oval)
    S.set(this.swung * Math.sin(w), -(0.010 + 0.075 * this.lean + (0.008 + 0.030 * this.lean) * Math.sin(T * 0.83)) + 0.62 * this.swung * Math.sin(w + 0.9), (0.10 + 0.30 * this.lean) * Math.sin(T * 0.61 + 0.6 * Math.sin(T * 0.37)), 0.05 + 0.35 * this.swung * (1 + Math.cos(2 * w)));
  }
}

const TURNS = [0, 1, -1, 2.6, 1.8];
/** The leaves' places: each of the scan's, and round the same twig four more, turned and a little shifted. */
function foliage(g: THREE.InstancedBufferGeometry, at: Float32Array, turn: ArrayLike<number>, size: ArrayLike<number>, hang: ArrayLike<number>, sun: ArrayLike<number>, kinds: ArrayLike<number>): void {
  const n = size.length, all = n * ROUND, A = new Float32Array(all * 3), Q = new Int16Array(all * 4), L = new Uint8Array(all * 4), H = new Uint8Array(all * 4);
  const q = new THREE.Quaternion(), r = new THREE.Quaternion(), x = new THREE.Vector3(), d = new THREE.Vector3();
  let kind = 0, left = kinds[0];
  const of = new Uint8Array(n);
  for (let i = 0; i < n; i++) { while (left === 0 && kind < kinds.length - 1) left = kinds[++kind]; of[i] = kind; left--; }
  for (let i = 0; i < n; i++) {
    const from = (i * 7919) % n;                         // (any run of them is spread over the crown)
    for (let j = 0; j < ROUND; j++) {
      const o = i + j * n, h = hash(from * 0.731 + j * 5.3), h2 = hash(from * 1.137 + j * 3.1);
      q.set(turn[from * 4] / 127, turn[from * 4 + 1] / 127, turn[from * 4 + 2] / 127, turn[from * 4 + 3] / 127).normalize();
      d.set(0, 1, 0).applyQuaternion(q);                 // along the leaf
      let shift = 0;
      if (j) {
        x.set(h - 0.5, hash(from * 0.317 + j) - 0.3, h2 - 0.5).normalize(); d.multiplyScalar(0.8).add(x).normalize();
        r.setFromAxisAngle(d, TURNS[j] * (1.2 + 1.1 * h)); q.premultiply(r);
        shift = 0.09 * (h2 - 0.5);
      }
      for (let c = 0; c < 3; c++) A[o * 3 + c] = at[from * 3 + c] + (j ? d.getComponent(c) * shift : 0);
      Q[o * 4] = q.x * 32767; Q[o * 4 + 1] = q.y * 32767; Q[o * 4 + 2] = q.z * 32767; Q[o * 4 + 3] = q.w * 32767;
      L[o * 4] = Math.min(255, size[from] * SMALLER * (0.75 + 0.5 * h2)); L[o * 4 + 1] = 255 * h; L[o * 4 + 2] = sun[from]; L[o * 4 + 3] = hang[from * 4 + 3];
      H[o * 4] = hang[from * 4]; H[o * 4 + 1] = hang[from * 4 + 1]; H[o * 4 + 2] = hang[from * 4 + 2]; H[o * 4 + 3] = j ? (of[from] + j * 4) % 15 : of[from];
    }
  }
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(A, 3)); g.setAttribute('aTurn', new THREE.InstancedBufferAttribute(Q, 4, true));
  g.setAttribute('aLook', new THREE.InstancedBufferAttribute(L, 4, true)); g.setAttribute('aHang', new THREE.InstancedBufferAttribute(H, 4, true));
  g.instanceCount = all;
}
