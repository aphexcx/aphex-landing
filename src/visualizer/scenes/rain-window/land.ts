// Our side of the lake: the ground with its trodden path and its puddles, the stones at the water; and, from files beside
// this one, what grows on it (grass.ts) and the old pier (pier.ts).

import * as THREE from 'three';
import { groundAt, groundSeen, hash, Kit, LAKE, mat, mesh, Now, Part, shoreAt, TREE } from './contract';
import { ALL_LAND, Growth, LIE, lieAt, pathMid } from './grass';
import { SHORE } from './lake';
import { pier } from './pier';

export { meadow } from './grass';

// ---------------------------------------------------------------------------
// The ground

const GROUND_VS = /* glsl */ `
attribute vec2 aLie;
varying vec3 vP, vN; varying vec2 vLie;
void main() { vP = position; vN = normal; vLie = aLie; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const GROUND_FS = LIE + ALL_LAND + SHORE + /* glsl */ `
uniform sampler2D uGround, uGroundN, uMud, uMudN, uStones, uStonesN;
varying vec3 vP, vN; varying vec2 vLie;
/** The rings that rain drops make on standing water: how the surface leans. */
vec2 ringsAt(vec2 p) {
  vec2 o = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    vec2 q = p * (i == 0 ? 7.0 : 11.0) + float(i) * 3.7, c = floor(q);
    float at = uAir.z * 1.7 + hash21(c) * 7.0, age = fract(at), n = floor(at);
    vec2 d = q - c - 0.25 - 0.5 * vec2(hash21(c + n * 1.7), hash21(c + n * 2.9 + 5.0));
    float r = length(d);
    o += d / max(r, 0.05) * sin((r - age * 0.45) * 42.0) * exp(-sq((r - age * 0.45) * 14.0)) * (1.0 - age);
  }
  return o;
}
void main() {
  vec2 q = vP.xz; vec3 v = eyeWay(vP);
  float n1 = vnoise(q * 1.3), n2 = vnoise(q * 5.1), n3 = vnoise(q * 0.45 + 7.0), wet = uGust.w, far = distance(vP, uStand);
  float d = pathAt(q) + (n1 - 0.5) * 0.50 + (n2 - 0.5) * 0.18, trod = 1.0 - smoothstep(0.22, 0.66, d), t = -q.y / shoreAt(q.x), over = vP.y - LAKE;
  float bare = max(trod, 1.0 - smoothstep(0.35, 0.95, distance(q, vec2(${TREE[0].toFixed(2)}, ${TREE[1].toFixed(2)})) + (n1 - 0.5) * 0.5));
  float stony = (1.0 - vLie.x) * smoothstep(0.86, 0.93, t);
  // three photographs: grass and leaves, mud, pebbles; each twice in two sizes, so that no pattern shows
  vec2 a = q * 0.36, b = q * 0.85 + 0.3, c = q * 0.75;
  vec3 g = mix(texture2D(uGround, a).rgb, texture2D(uGround, a.yx * 0.31 + 0.4).rgb, 0.35), gn = texture2D(uGroundN, a).rgb;
  vec3 m = mix(texture2D(uMud, b).rgb, texture2D(uMud, b.yx * 0.37).rgb, 0.55) * vec3(1.55, 1.12, 0.74) * (0.72 + 0.56 * n1), mn = texture2D(uMudN, b).rgb;
  vec3 s = texture2D(uStones, c).rgb, sn = texture2D(uStonesN, c).rgb;
  m = mix(m, g * vec3(0.80, 0.70, 0.52), 0.6 * smoothstep(0.42, 0.70, n2));   // (leaves and roots in it)
  float pebble = stony * smoothstep(0.30, 0.52, n1 * 0.6 + n2 * 0.4 + 0.55 * smoothstep(0.95, 1.0, t));
  float mud = max(bare, stony);
  vec3 base = mix(g * vec3(0.72, 0.74, 0.55), m, mud); base = mix(base, s * 0.85, pebble);
  vec3 bn = mix(mix(gn, mn, mud), sn, pebble);
  // the grass keeps the light from it, thickest in the middle of the meadow
  float ao = mix(1.0, 0.20, vLie.x * (1.0 - bare)) * mix(0.62, 1.0, max(smoothstep(0.55, 0.15, d), 1.0 - vLie.x));
  // wet at the water's edge: a dark band that never dries, and on it the sheet of water that a wave has just left
  float soaked = washedAt(vP), swash = swashAt(q), sheet = smoothstep(0.060 + 0.02 * n2, 0.0, over - swash) * soaked;
  base *= mix(1.0, 0.45, soaked * (1.0 - wet));
  vec3 n = bumped(unit(vN), vP, a, vec2(bn.r * 2.0 - 1.0, 1.0 - bn.g * 2.0) * mix(mix(1.1, 0.75, mud), 0.42, trod) * mix(1.0, 1.6, pebble) * (1.0 - 0.7 * smoothstep(8.0, 22.0, far)));
  float rough = mix(mix(bn.b, 1.0 + 0.5 * wet, max(bare, wet)), 0.25, soaked);   // (earth is dull even when it is wet, trodden or between the grass; its puddles shine)
  // puddles: in the path's hollows, while it is wet
  float low = 0.62 * vnoise(q * vec2(1.5, 0.95) + 3.1) + 0.30 * n1 + 0.10 * n2, brim = mix(1.05, 0.40, smoothstep(0.25, 0.95, wet)) + 0.55 * smoothstep(0.05, 0.55, d);
  float puddle = smoothstep(brim, brim + 0.045, low) * bare;
  base = mix(base, base * 0.55, smoothstep(brim - 0.14, brim, low) * bare);
  n = unit(mix(n, vec3(0.0, 1.0, 0.0), 0.72 * sheet)); rough = mix(rough, 0.10, sheet);
  float sun = shadeAt(vP);
  vec3 col = lit(base, n, v, rough, ao, 0.0, sun * mix(1.0, 0.25, vLie.x * (1.0 - bare)));
  col = mix(col, stillAt(v, n, sun), 0.9 * sheet * (0.02 + 0.98 * edgeOn(dot(n, v), 5.0)));
  if (puddle > 0.001) {
    vec2 r = ringsAt(q) * uAir.x * 0.09 + (vec2(vnoise(q * 9.0 + uAir.z), vnoise(q * 9.0 - uAir.z + 40.0)) - 0.5) * 0.035 * (0.3 + uAir.y);
    vec3 w = unit(vec3(r.x, 1.0, r.y));
    float f = 0.02 + 0.98 * edgeOn(dot(w, v), 5.0);
    col = mix(col, mix(base * 0.35 * skyLight(vec3(0.0, 1.0, 0.0)), stillAt(v, w, sun), f), puddle);
  }
  gl_FragColor = vec4(risen(hazed(col, vP)), 1.0);
}`;
/** The ground as a mesh: x -40..40, from the house to where it is deep under the lake; finest where it is seen best. */
function ground(): THREE.BufferGeometry {
  const NX = 200, NZ = 150, g = new THREE.PlaneGeometry(2, 1, NX, NZ), p = g.getAttribute('position'), lie = new Float32Array(p.count * 2), o = { h: 0, c: 0 };
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), x = 17 * u + 23 * Math.pow(u, 7), z = -40 * (0.5 + p.getY(i));
    lieAt(x, z, o);
    p.setXYZ(i, x, groundAt(x, z), z); lie[i * 2] = o.c; lie[i * 2 + 1] = o.h;
  }
  g.setAttribute('aLie', new THREE.BufferAttribute(lie, 2));
  g.computeVertexNormals();
  return g;
}

// ---------------------------------------------------------------------------
// The stones

const STONE_AT = /* glsl */ `
attribute vec4 aAt, aTurn;   // where, and how big; how it lies (a quaternion)
vec3 turned(vec3 v, vec4 q) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
`;
const ROCK_VS = STONE_AT + /* glsl */ `
varying vec3 vP, vN; varying vec2 vT;
void main() { vP = aAt.xyz + turned(position, aTurn) * aAt.w; vN = turned(normal, aTurn); vT = uv; gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0); }`;
const ROCK_FS = ALL_LAND + SHORE + /* glsl */ `
uniform sampler2D uRock, uRockN;
varying vec3 vP, vN; varying vec2 vT;
void main() {
  vec3 v = eyeWay(vP), base = texture2D(uRock, vT).rgb; vec2 b = texture2D(uRockN, vT).rg * 2.0 - 1.0;
  float near = washedAt(vP - vec3(0.0, 0.05 + 0.06 * vnoise(vP.xz * 7.0), 0.0)), g = vP.y - groundAt(vP.xz);
  vec3 n = bumped(unit(vN), vP, vT, vec2(b.x, -b.y) * 1.3);
  base = mix(base * 1.75, base * vec3(1.05, 1.45, 0.58), smoothstep(0.45, 0.9, n.y + 0.5 * (vnoise(vP.xz * 5.0) - 0.5)) * 0.55);   // moss on top
  base *= mix(1.0, 0.42, near * (1.0 - uGust.w));
  vec3 col = lit(base, n, v, mix(0.85, 0.30, near), mix(0.35, 1.0, smoothstep(0.0, 0.30, g)), 0.0, shadeAt(vP));
  gl_FragColor = vec4(risen(hazed(col, vP)), 1.0);
}`;
/** Which stone, x, how far out from the shore line (m; or, with a last 1, z), how big, turned, how deep it sits. */
const ROCKS = [
  ['10', -4.0, 0.35, 0.62, 0.4, 0.16], ['08', -2.9, -0.25, 0.70, 2.1, 0.10], ['12', -4.9, 1.15, 0.52, 3.0, 0.16],
  ['12', 1.3, 0.55, 0.42, 1.2, 0.12], ['08', 2.1, 0.10, 0.52, 4.2, 0.08],
  ['07', 8.6, 0.45, 0.70, 0.3, 0.16], ['12', 10.3, -0.20, 0.62, 5.0, 0.12], ['08', 11.0, 0.95, 0.80, 1.1, 0.16], ['08', 7.0, 0.8, 0.55, 2.6, 0.12],
  ['10', -11.2, 0.40, 0.80, 2.2, 0.18], ['08', -12.6, -0.15, 0.75, 0.7, 0.10], ['12', -10.6, 0.9, 0.50, 4.4, 0.14], ['07', -16.4, 0.3, 0.75, 3.3, 0.2], ['10', 15.6, 0.2, 0.7, 5.6, 0.16],
  ['12', 0.9, -9.2, 0.30, 1.0, 0.06, 1], ['08', -3.3, -13.2, 0.46, 2.0, 0.08, 1], ['10', 7.9, -12.4, 0.44, 4.0, 0.10, 1], ['12', -8.8, -14.8, 0.50, 0.2, 0.10, 1], ['08', 2.9, -17.4, 0.50, 5.2, 0.10, 1],
] as Array<[string, number, number, number, number, number, number?]>;
function stones(kit: Kit): { outside: THREE.Object3D[]; shades: THREE.Object3D[] } {
  const own = { uRock: { value: kit.stock.picture('rock.webp', { colour: true }) }, uRockN: { value: kit.stock.picture('rock-n.webp') } };
  const m = mat(kit, ROCK_VS, ROCK_FS, own), dark = mat(kit, ROCK_VS, 'void main() { gl_FragColor = vec4(1.0); }', own), outside: THREE.Object3D[] = [], shades: THREE.Object3D[] = [];
  for (const which of ['07', '08', '10', '12']) {
    const g = new THREE.InstancedBufferGeometry(), at: number[] = [], turn: number[] = [];
    ROCKS.filter(function (r) { return r[0] === which; }).forEach(function (r, i) {
      const z = r[6] ? r[2] : -shoreAt(r[1]) - r[2], lean = (hash(i * 3.1 + r[1]) - 0.5) * 0.3, q = new THREE.Quaternion().setFromEuler(new THREE.Euler(lean, r[4], lean * 0.7));
      at.push(r[1], groundAt(r[1], z) - r[5], z, r[3]); turn.push(q.x, q.y, q.z, q.w);
    });
    g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
    g.setAttribute('aTurn', new THREE.InstancedBufferAttribute(new Float32Array(turn), 4));
    g.instanceCount = at.length / 4;
    kit.stock.model('things.bin.gz', function (p) { p.into(g, 'rock' + which); });
    outside.push(mesh(g, m, 4)); shades.push(mesh(g, dark));
  }
  return { outside, shades };
}

const PEBBLE_VS = STONE_AT + /* glsl */ `
uniform sampler2D uStones;
varying vec3 vP, vN, vC;
void main() {
  vec3 seed = fract(aAt.xzx * vec3(7.13, 5.71, 3.37)), q = position * (1.0 + 0.22 * sin(position.yzx * 3.1 + seed * TAU) + 0.16 * sin(position.zxy * 5.3 + seed.zxy * TAU));
  vP = aAt.xyz + turned(q * vec3(1.0, 0.55, 0.8), aTurn) * aAt.w; vN = turned(unit(position / vec3(1.0, 0.55, 0.8)), aTurn);
  vC = textureLod(uStones, seed.xy, 4.0).rgb * vec3(1.0, 0.92, 0.80) * (0.8 + 0.7 * seed.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
const PEBBLE_FS = ALL_LAND + SHORE + /* glsl */ `
varying vec3 vP, vN, vC;
void main() {
  float soaked = washedAt(vP - vec3(0.0, 0.03, 0.0)), low = smoothstep(-0.01, 0.03, vP.y - groundAt(vP.xz));
  vec3 base = vC * mix(1.0, 0.5, soaked * (1.0 - uGust.w)) * (0.8 + 0.4 * vnoise(vP.xz * 90.0 + vP.y * 70.0));
  gl_FragColor = vec4(risen(hazed(lit(base, unit(vN), eyeWay(vP), mix(0.75, 0.25, soaked), mix(0.70, 1.15, low), 0.10, shadeAt(vP)), vP)), 1.0);
}`;
/** The small stones: at the water's edge, and trodden into the path. */
function pebbles(kit: Kit, stones_: THREE.IUniform): THREE.Object3D {
  const g = new THREE.InstancedBufferGeometry(), ball = new THREE.IcosahedronGeometry(1, 1), at: number[] = [], turn: number[] = [], q = new THREE.Quaternion(), e = new THREE.Euler(), lie = { h: 0, c: 0 };
  g.setAttribute('position', ball.getAttribute('position'));
  for (let i = 0; at.length < 4 * 1300 && i < 6000; i++) {
    const h = function (k: number): number { return hash(i * 1.37 + k * 17.9); }, path = i % 5 === 0;
    let x = (h(1) * 2 - 1) * 20, z = -shoreAt(x) * (0.90 + 0.115 * h(2)), r = 0.018 + 0.085 * Math.pow(h(3), 3);
    if (path) { z = -3 - 17.5 * h(2); x = pathMid(z) + (h(1) + h(4) - 1) * 0.75; r = 0.007 + 0.024 * h(3) * h(5); }
    if (lieAt(x, z, lie).c > 0.75) continue;
    q.setFromEuler(e.set((h(6) - 0.5) * 0.8, h(7) * 6.28, (h(8) - 0.5) * 0.8));
    at.push(x, groundAt(x, z) + r * 0.15, z, r); turn.push(q.x, q.y, q.z, q.w);
  }
  g.setAttribute('aAt', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
  g.setAttribute('aTurn', new THREE.InstancedBufferAttribute(new Float32Array(turn), 4));
  g.instanceCount = at.length / 4;
  return mesh(g, mat(kit, PEBBLE_VS, PEBBLE_FS, { uStones: stones_ }), 4);
}

export class Land implements Part {
  outside: THREE.Object3D[];
  shades: THREE.Object3D[];
  /** What stands in the water or right at it: the lake mirrors it. */
  standing: THREE.Object3D[];
  private growth: Growth;
  constructor(kit: Kit) {
    const S = kit.stock, own: { [name: string]: THREE.IUniform } = {};
    [['uGround', 'ground'], ['uMud', 'mud'], ['uStones', 'pebbles']].forEach(function (a) {
      own[a[0]] = { value: S.picture(a[1] + '.webp', { repeat: true, colour: true }) }; own[a[0] + 'N'] = { value: S.picture(a[1] + '-n.webp', { repeat: true }) };
    });
    const rocks = stones(kit), old = pier(kit);
    this.growth = new Growth(kit);
    // (the ground last of all: most of it lies behind the grass, and what is hidden is not drawn)
    this.outside = [mesh(ground(), mat(kit, GROUND_VS, GROUND_FS, own), 8), pebbles(kit, own.uStones) as THREE.Mesh].concat(rocks.outside as THREE.Mesh[], old.outside as THREE.Mesh[], this.growth.outside as THREE.Mesh[]);
    this.shades = rocks.shades.concat(old.shades);
    this.standing = rocks.outside.concat(old.outside);
  }
  /** Up in the cloud there is no land any more. */
  update(n: Now): void { const here = groundSeen(n.look.aloft); for (const o of this.outside) o.visible = here; this.growth.update(n, here); }
}
