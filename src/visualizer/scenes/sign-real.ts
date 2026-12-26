// What is real in the Sign's festival (files under live/sign, each credited there): the people of the rows round us, the
// totems that others hold up, the big wheel, and where the photographed sky (live/night) hangs.
//
// Twelve people (MakeHuman bodies with hair and clothes) in three finenesses. Who stands in a place of the crowd's grid
// comes from the place alone, as for the rest of the crowd (sign.ts, PEOPLE_GLSL), and so does which of the twelve they
// are: that is decided here, on the processor, so each of the twelve is drawn only where they stand, and only where the
// camera can see them. They were modelled with straight arms out to their sides, thumbs up; the vertex shader bends
// those arms to the shoulder, elbow and wrist that the crowd's own dance gives them.

import * as THREE from 'three';
import { Packed, Stock } from '../stock';

export const PEOPLE = 12;
/** The people's own measures, as they are packed (metres): half the shoulders' width, the shoulders' height, half an arm. */
export const BODY = { SHOULDER: 0.185, HIGH: 1.4, HALF_ARM: 0.28 } as const;

/** The vertex shader of a real person. `field` and `people`: the scene's own GLSL of the field and of who stands where. */
export function realPeopleVS(field: string, people: string): string {
  return /* glsl */ `
${field}
${people}
attribute vec4 aShare;     // how much of it the head, the upper arm, the forearm and the hand move (the rest: the trunk)
attribute vec4 aFist;      // a closed hand less an open one (4000 to a metre); what it is: 0 cloth, 1 skin, 2 hair, 3 an eye
uniform vec3 uNeck;
varying vec3 vN, vF, vW;
varying vec4 vC;
varying vec3 vE;
varying vec2 vQ;
varying vec4 vL;
vec2 turned(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(p.x * c - p.y * s, p.y * c + p.x * s); }
void main() {
  person();
  vN = vec3(0.0, 1.0, 0.0); vF = vec3(0.0); vW = vec3(0.0); vC = vec4(0.0); vE = vec3(0.0); vQ = uv; vL = vec4(0.0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (gShown < 0.5) return;
  // half of them the other way round
  float way = fract(gQ.y * 61.7) < 0.5 ? -1.0 : 1.0;
  vec3 P = position * vec3(way, gH, 1.0), N = normal * vec3(way, 1.0, 1.0);
  if (aShare.x > 0.0) {
    // the head nods on the beat and looks up at the sign; now and then one looks at who stands beside them
    float w = aShare.x;
    float nod = -0.1 - 0.16 * uGlow.z + 0.13 * (0.35 + 0.65 * gQ.z) * gBob * min(1.0, uDance.x * 14.0);
    float tilt = 0.12 * sin(6.2831853 * (uGlow.w / 16.0 + gR.x)) + 0.1 * (gR.y - 0.5);
    float x = fract(uGlow.w / 32.0 + gR.x * 7.3);
    float look = 0.22 * sin(6.2831853 * (uGlow.w / 32.0 + gQ.z)) + (fract(gR.z * 43.1) < 0.5 ? -0.95 : 0.95) * step(0.5, fract(gR.w * 91.3)) * smoothstep(0.0, 0.05, x) * (1.0 - smoothstep(0.36, 0.42, x)) * (1.0 - 0.6 * uGlow.z);
    vec3 C = vec3(uNeck.x * way, uNeck.y * gH, uNeck.z);
    P -= C;
    P.yz = turned(P.yz, -nod * w); N.yz = turned(N.yz, -nod * w);
    P.xy = turned(P.xy, tilt * w); N.xy = turned(N.xy, tilt * w);
    P.xz = turned(P.xz, look * w); N.xz = turned(N.xz, look * w);
    P += C;
  }
  float limb = aShare.y + aShare.z + aShare.w;
  if (limb > 0.002) {
    float side = P.x < 0.0 ? -1.0 : 1.0;
    arm(side);
    float fist = gR.z < 0.3 && gPhone < 0.5 ? 1.0 : (side > 0.0 ? gPhone * 0.8 : 0.0);
    fist = aOff.z > 0.5 ? 1.0 : max(fist, 0.55 * (1.0 - gUp));
    // the arm's own frame as it was modelled: out along it, up (the thumb), back (of the elbow, of the hand)
    vec3 f = aFist.xyz / 4000.0 * fist;
    float o = (abs(position.x) - ${BODY.SHOULDER.toFixed(3)} + f.x * sign(position.x)) * gH, y = position.y - ${BODY.HIGH.toFixed(2)} + f.y, z = position.z + f.z, h = ${BODY.HALF_ARM.toFixed(2)} * gH;
    vec3 n = vec3(normal.x * sign(position.x), normal.yz);
    vec3 d1 = unit(gE - gS), d2 = unit(gW - gE);
    vec3 z1 = unit(gPole - d1 * dot(gPole, d1)), z2 = unit(gPole - d2 * dot(gPole, d2));
    vec3 y1 = side * cross(z1, d1), y2 = side * cross(z2, d2);
    // the hand's: raised, its palm to the front; hanging, its thumb to the front
    vec3 across = unit(cross(d2, vec3(0.0, 0.05, 1.0))), front = vec3(0.0, 0.0, -1.0);
    vec3 yh = unit(mix(unit(front - d2 * dot(front, d2)), -side * across, gUp)), zh = side * cross(d2, yh);
    vec3 yf = unit(mix(y2, yh, smoothstep(0.9, 2.0, o / h))), zf = side * cross(d2, yf);
    P = P * (1.0 - limb) + (gS + d1 * o + y1 * y + z1 * z) * aShare.y + (gE + d2 * (o - h) + yf * y + zf * z) * aShare.z + (gW + d2 * (o - 2.0 * h) + yh * y + zh * z) * aShare.w;
    N = N * (1.0 - limb) + (d1 * n.x + y1 * n.y + z1 * n.z) * aShare.y + (d2 * n.x + yf * n.y + zf * n.z) * aShare.z + (d2 * n.x + yh * n.y + zh * n.z) * aShare.w;
  }
  // their colours: as the rest of the crowd's
  vec3 cloth, skin, locks;
  worn(cloth, skin, locks);
  float what = aFist.w;
  vec3 F = toField(P);
  vec2 rt = vec2(-gFwd.y, gFwd.x);
  vN = vec3(rt.x * N.x - gFwd.x * N.z, N.y, rt.y * N.x - gFwd.y * N.z);
  vF = F;
  vW = toWorld(F);
  vL = vec4(P, what);
  cloth *= mix(0.3, 1.0, smoothstep(0.98, 1.0, position.y));      // dark trousers
  vC = vec4(what < 0.5 ? cloth : what < 1.5 ? skin : what < 2.5 ? locks : vec3(0.35), 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`;
}

/** A whole number for a place, the same here as in the shaders (sign.ts, PEOPLE_GLSL). */
export function placeHash(x: number, z: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(z, 0x165667b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
/** Which of the twelve stands in a place (a whole number each way): from the place alone. */
export function whoStands(x: number, z: number): number { return placeHash(x, z) % PEOPLE; }

export type Fineness = 'near' | 'mid' | 'far';
/** One fineness of the twelve: who of them is drawn where, this frame. */
export class Rows {
  readonly meshes: THREE.Mesh[] = [];
  private off: THREE.InstancedBufferAttribute[] = [];
  private geo: THREE.InstancedBufferGeometry[] = [];
  private necks: THREE.Vector3[] = [];
  private frustum = new THREE.Frustum();
  private m = new THREE.Matrix4();
  private ball = new THREE.Sphere();

  /** `n`: places each way from the middle one; `grid`: that place, and from and to what distance (m) they are drawn. */
  constructor(private lod: Fineness, private n: number, readonly grid: THREE.Vector4, private cell: number, private carrier: boolean,
    material: (own: { [name: string]: THREE.IUniform }) => THREE.ShaderMaterial) {
    const cap = Math.ceil((2 * n + 1) * (2 * n + 1) / PEOPLE * 2) + 8;
    for (let i = 0; i < PEOPLE; i++) {
      const g = new THREE.InstancedBufferGeometry(), a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3), neck = new THREE.Vector3(0, 1.53, 0);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aOff', a);
      g.instanceCount = 0;
      const mesh = new THREE.Mesh(g, material({ uGrid: { value: grid }, uNeck: { value: neck } }));
      mesh.frustumCulled = false;
      this.off.push(a); this.geo.push(g); this.necks.push(neck); this.meshes.push(mesh);
    }
  }

  /** The twelve, unpacked. */
  fill(p: Packed): void {
    const necks = p.numbers('necks');
    for (let i = 0; i < PEOPLE; i++) {
      const g = this.geo[i], name = this.lod + i;
      p.into(g, name);
      g.setAttribute('aShare', new THREE.BufferAttribute(p.numbers(name + '.w') as Uint8Array, 4, true));
      g.setAttribute('aFist', new THREE.BufferAttribute(p.numbers(name + '.q') as Int16Array, 4));
      this.necks[i].set(necks[i * 3], necks[i * 3 + 1], necks[i * 3 + 2]);
    }
  }

  /** Who is drawn: everyone of this fineness's distance that the camera can see. `c`: the camera in the field, `walk`: how
   *  far the crowd has passed us, `fld`: the field in the world. */
  place(cam: THREE.PerspectiveCamera, c: THREE.Vector3, walk: THREE.Vector2, fld: THREE.Vector4): void {
    const n = this.n, G = this.grid, ROOM = 1.4;       // (people make way: up to so far from their place)
    this.frustum.setFromProjectionMatrix(this.m.copy(cam.matrixWorld).invert().premultiply(cam.projectionMatrix));
    this.ball.radius = (1.5 + ROOM) / fld.w;
    for (const g of this.geo) g.instanceCount = 0;
    const up = c.y - 1.5;
    for (let z = -n; z <= n; z++) for (let x = -n; x <= n; x++) {
      const px = (G.x + x + 0.5) * this.cell + walk.x, pz = (G.y + z + 0.5) * this.cell + walk.y;
      const d = Math.hypot(px - c.x, pz - c.z), near = Math.hypot(Math.max(0, d - ROOM), up), far = Math.hypot(d + ROOM, up);
      if (near > G.w || far < G.z) continue;
      this.ball.center.set(fld.x + px / fld.w, fld.y + 1.2 / fld.w, fld.z + pz / fld.w);
      if (this.frustum.intersectsSphere(this.ball)) this.put(whoStands(G.x + x, G.y + z), x, z, 0);
    }
    if (this.carrier) this.put(0, 0, 0, 1);
    for (const a of this.off) a.needsUpdate = true;
  }
  private put(i: number, x: number, z: number, carrier: number): void {
    const g = this.geo[i], a = this.off[i], k = g.instanceCount;
    if (k >= a.count) return;
    a.setXYZ(k, x, z, carrier);
    g.instanceCount = k + 1;
  }
}

/** The people's pictures and shapes, asked for as the scene is built. */
export function askPeople(stock: Stock, rows: Rows[]): void {
  stock.model('people.bin.gz', function (p) { rows.forEach(function (r) { r.fill(p); }); });
}

// ---- other people's totems ----

/** Of so many people two hold up a totem of their own and one a flag. */
export const BEARERS = 420;
/** Far off a totem comes up out of the crowd, and never all at once: its size there, 0 to 1, in GLSL. */
const TOTEM_FAR = '(1.0 - smoothstep(36.0, 46.0, gDist))';
/** How high a totem's pole ends (m), in GLSL: there the thing stands, and its lamps go round it. */
export const TOTEM_POLE = '(2.62 + 0.62 * gR.x) * ' + TOTEM_FAR;
const THINGS = 8;                 // a rubber duck, a garden gnome, a horse's head, a stone cat, a Roman, bananas, a boombox, an elephant
const TALL = [0.62, 0.80, 0.72, 0.66, 0.74, 0.62, 0.52, 0.58];
const STRING = 46;                // lamps on a string: up the pole, then round the thing
const TOTEMS_FAR = 46;            // metres
const TOTEMS_FINE = 18;           // so far off a lighter one will do

type Mat = (vs: string, fs: string, extra?: Partial<THREE.ShaderMaterialParameters>) => THREE.ShaderMaterial;

const thingVS = (field: string, people: string): string => /* glsl */ `
${field}
${people}
uniform float uFair;       // the fairground's lamps: 1, and next to nothing in the held breath before a drop
varying vec3 vN, vF, vW;
varying vec4 vC;
varying vec3 vE;
varying vec2 vQ;
varying vec4 vL;
void main() {
  person();
  vN = vec3(0.0, 1.0, 0.0); vF = vec3(0.0); vW = vec3(0.0); vC = vec4(0.0); vE = vec3(0.0); vQ = uv; vL = vec4(0.0, 0.0, 0.0, 5.0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (gShown < 0.5 || gDist < 7.0) return;
  // it looks back over the crowd, for their friends to find them, and turns a little as they dance
  float a = (gR.w - 0.5) * 1.6 + 0.35 * sin(6.2831853 * (uGlow.w / 16.0 + gQ.z)), c = cos(a), s = sin(a);
  vec3 P = vec3(position.x * c + position.z * s, position.y, position.z * c - position.x * s), N = vec3(normal.x * c + normal.z * s, normal.y, normal.z * c - normal.x * s);
  vec3 F = toField(P * ${TOTEM_FAR} + onPole(${TOTEM_POLE}));
  vec2 rt = vec2(-gFwd.y, gFwd.x);
  vN = vec3(rt.x * N.x - gFwd.x * N.z, N.y, rt.y * N.x - gFwd.y * N.z);
  vF = F;
  vW = toWorld(F);
  vE = mix(uBandA, uBandB, 0.5 + 0.5 * sin(6.2831853 * uGlow.w * 0.125 + gR.x * 9.0)) * (0.75 + 0.4 * gBob) * uFair;
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}
`;
const stringVS = (field: string, people: string): string => /* glsl */ `
${field}
${people}
attribute float aAlong;    // how far along the string this lamp is
uniform float uPx, uTall, uFair;
varying vec3 vCol;
varying vec2 vP;
void main() {
  person();
  vCol = vec3(0.0); vP = position.xy * 2.0;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (gShown < 0.5 || gDist < 7.0) return;
  float top = ${TOTEM_POLE}, k = clamp((aAlong - 0.55) / 0.45, 0.0, 1.0), up = aAlong < 0.55 ? mix(min(1.75, top), top, aAlong / 0.55) : top;
  float a = aAlong * 6.2831853 * (aAlong < 0.55 ? 9.0 : 6.0) + gR.x * 6.0, r = aAlong < 0.55 ? 0.03 : 0.27 * sin(3.14159265 * (0.16 + 0.74 * k)) + 0.05;
  vec3 F = toField(onPole(up) + vec3(cos(a) * r, k * uTall * 1.02, sin(a) * r) * ${TOTEM_FAR});
  vec4 mv = viewMatrix * vec4(toWorld(F), 1.0);
  float z = -mv.z * uFld.w;
  if (z < 3.0) return;
  float ppm = uPx / z, core = 0.013, R = max(core * ppm, 0.8), seen = min(1.0, core * core * ppm * ppm / (R * R));
  // light runs up the string, a wave every two beats
  float w = 0.5 + 0.5 * cos(6.2831853 * (aAlong * 2.0 - uGlow.w * 0.5 + gR.y));
  vCol = mix(uBandA, uBandB, step(0.5, fract(aAlong * ${(STRING / 2).toFixed(1)}))) * (0.5 + 2.6 * w * w) * max(seen, 0.12) * exp(-z * 0.012) * 2.2 * uFair * (1.0 - smoothstep(34.0, 44.0, gDist));
  mv.xy += vP * R * 3.4 / uPx * -mv.z;
  gl_Position = projectionMatrix * mv;
  vP *= 3.4;
}
`;

/** The other totems of the field: which stand where, this frame. */
export class Totems {
  readonly meshes: THREE.Mesh[] = [];
  private off: THREE.InstancedBufferAttribute[] = [];
  private geo: THREE.InstancedBufferGeometry[][] = [];
  private grid = new THREE.Vector4(1e9, 0, 0, TOTEMS_FAR);
  private there: number[] = [];      // who bears a totem round the middle place: its x, z and which thing
  /** The rubber duck, the garden gnome, and the pictures on all the things: for the scene's hint, filled as the files come in. */
  readonly duck = new THREE.BufferGeometry();
  readonly gnome = new THREE.BufferGeometry();
  readonly pictures: { [name: string]: THREE.IUniform };

  constructor(stock: Stock, private cell: number, field: string, people: string, fs: string, lampFS: string, mat: Mat) {
    const pictures = this.pictures = { uThing: { value: stock.picture('totems.webp', { colour: true }) }, uThingN: { value: stock.picture('totems-n.webp') } };
    for (let n = 0; n < 2 * THINGS; n++) {               // (fine ones, then the light ones)
      const i = n % THINGS, a = new THREE.InstancedBufferAttribute(new Float32Array(64 * 3), 3), g = new THREE.InstancedBufferGeometry(), l = new THREE.InstancedBufferGeometry();
      a.setUsage(THREE.DynamicDrawUsage);
      const own = { uGrid: { value: this.grid }, uTall: { value: TALL[i] } };
      const m = mat(thingVS(field, people), fs, { defines: { THING: '' } });
      m.uniforms = Object.assign({}, m.uniforms, pictures, own);
      const lm = mat(stringVS(field, people), lampFS, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      lm.uniforms = Object.assign({}, lm.uniforms, own);
      const p: number[] = [], t: number[] = [], idx: number[] = [];
      for (let k = 0; k < STRING; k++) {
        p.push(-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0);
        for (let q = 0; q < 4; q++) t.push((k + 0.5) / STRING);
        idx.push(k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3);
      }
      l.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); l.setAttribute('aAlong', new THREE.Float32BufferAttribute(t, 1)); l.setIndex(idx);
      for (const x of [g, l]) { x.setAttribute('aOff', a); x.instanceCount = 0; }
      const thing = new THREE.Mesh(g, m), string = new THREE.Mesh(l, lm);
      thing.frustumCulled = string.frustumCulled = false;
      string.renderOrder = 4;
      this.off.push(a); this.geo.push([g, l]); this.meshes.push(thing, string);
    }
    stock.model('totems.bin.gz', (p) => {
      this.geo.forEach(function (g, i) { p.into(g[0], (i < THINGS ? 't' : 'f') + i % THINGS); });
      [this.duck, this.gnome].forEach((one, i) => {        // (the same numbers, so the GPU has them once)
        const g = this.geo[i][0];
        for (const k of ['position', 'normal', 'uv']) one.setAttribute(k, g.getAttribute(k));
        one.setIndex(g.index);
      });
    });
  }

  /** Those within reach, ahead of the camera more than behind it. */
  place(c: THREE.Vector3, fwd: THREE.Vector3, walk: THREE.Vector2): void {
    const G = this.grid, x0 = Math.floor((c.x + fwd.x * 16 - walk.x) / this.cell), z0 = Math.floor((c.z + fwd.z * 16 - walk.y) / this.cell);
    if (x0 !== G.x || z0 !== G.y) {
      G.x = x0; G.y = z0;
      this.there.length = 0;
      const n = Math.ceil(40 / this.cell);
      for (let z = -n; z <= n; z++) for (let x = -n; x <= n; x++) {
        const h = placeHash(x0 + x, z0 + z), b = Math.floor(h / PEOPLE) % BEARERS;
        if (b === 1 || b === 2) this.there.push(x, z, Math.floor(h / (PEOPLE * BEARERS)) % THINGS);
      }
    }
    for (const g of this.geo) g[0].instanceCount = 0;
    for (let q = 0; q < this.there.length; q += 3) {
      const x = this.there[q], z = this.there[q + 1], px = (x0 + x + 0.5) * this.cell + walk.x - c.x, pz = (z0 + z + 0.5) * this.cell + walk.y - c.z;
      const i = this.there[q + 2] + (px * px + pz * pz + c.y * c.y > TOTEMS_FINE * TOTEMS_FINE ? THINGS : 0), g = this.geo[i], a = this.off[i], k = g[0].instanceCount;
      if (k >= a.count) continue;
      a.setXYZ(k, x, z, 0);
      g[0].instanceCount = k + 1;
    }
    for (const g of this.geo) g[1].instanceCount = g[0].instanceCount;
    for (const a of this.off) a.needsUpdate = true;
  }
}

// ---- the big wheel at the far side of the fairground ----

const HUB = 'vec3(64.0, 25.0, -118.0)';
const RIM = 21;                   // its rim's radius (m)
const WHEEL_GLSL = /* glsl */ `
uniform float uWheel, uFair;      // how far it has turned (radians); its lamps' light
// a point of the wheel (from its hub, its face towards z) in the field; h: a cabin's pin (x, y), and 0 what stands, 1 what turns, 2 what hangs
vec3 swung(vec3 p) { const float c = 0.9780, s = 0.2085; return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s); }
vec2 turned(vec2 p) { float c = cos(uWheel), s = sin(uWheel); return vec2(p.x * c - p.y * s, p.y * c + p.x * s); }
vec3 onWheel(vec3 p, vec3 h) {
  if (h.z > 1.5) p.xy += turned(h.xy) - h.xy; else if (h.z > 0.5) p.xy = turned(p.xy);
  return ${HUB} + swung(p);
}
// its lamps in patterns on the beat, each a smooth wave: arms winding round, rings running out (r 0..1, a in turns)
float lampsAt(float r, float a) {
  float b = uGlow.w;
  vec2 x = 0.5 + 0.5 * cos(6.2831853 * vec2(a * 3.0 + r * 0.8 - b * 0.25, r * 1.4 - b * 0.5));
  x *= x;
  return mix(x.x, x.y, smoothstep(0.3, 0.7, 0.5 + 0.5 * cos(6.2831853 * b / 64.0)));
}
`;
const wheelVS = (field: string): string => /* glsl */ `
${field}
${WHEEL_GLSL}
attribute vec3 aHang;
varying vec3 vN, vF;
varying vec3 vH;
void main() {
  vec3 F = onWheel(position, aHang), N = normal;
  if (aHang.z > 0.5 && aHang.z < 1.5) N.xy = turned(N.xy);
  vN = swung(N); vF = F; vH = vec3(position.xy, aHang.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(toWorld(F), 1.0);
}
`;
const wheelFS = (field: string): string => /* glsl */ `
${field}
${WHEEL_GLSL}
uniform vec3 uStageCol, uStripCol, uLogoCol, uFogCol;
uniform vec4 uSignL;
varying vec3 vN, vF;
varying vec3 vH;
void main() {
  if (vF.y < 1.5) discard;                                     // it stands behind the crowd's heads
  vec3 N = vN / max(length(vN), 1e-4), V = uCamF - vF;
  float d = length(V);
  if (dot(N, V) < 0.0) N = -N;
  vec3 L = vec3(-18.0, 12.0, -70.0) - vF;
  L = L / max(length(L), 1e-3);
  float r = length(vH.xy) / ${RIM.toFixed(1)}, a = atan(vH.y, vH.x + 1e-4) / 6.2831853;
  vec3 col = uFogCol * 0.7 + uStageCol * (0.10 + 0.55 * max(dot(N, L), 0.0));        // painted steel in the stage's light and the haze
  if (vH.z > 1.5) col = col * 0.8 + mix(uStripCol, uLogoCol, step(0.5, fract(a * 9.0 + 0.25))) * 0.10 * (0.5 + 0.5 * N.y);
  else if (vH.z > 0.5) col += uStripCol * (0.03 + 0.20 * lampsAt(r, a)) * uFair;             // and of its own lamps
  col = mix(col, uFogCol * 0.42, 1.0 - exp(-d * uSignL.w));
  gl_FragColor = vec4(col, 1.0);
}
`;
const bulbVS = (field: string): string => /* glsl */ `
${field}
${WHEEL_GLSL}
attribute vec4 aBulb;      // its place, and whose: a spoke's 0, the rim's 1, a cabin's 2
attribute vec2 aPin;
uniform vec3 uStripCol, uLogoCol;
uniform float uPx;
varying vec3 vCol;
varying vec2 vP;
void main() {
  vec3 F = onWheel(aBulb.xyz, aBulb.w > 1.5 ? vec3(aPin, 2.0) : vec3(0.0, 0.0, 1.0));
  vec4 mv = viewMatrix * vec4(toWorld(F), 1.0);
  vP = position.xy * 2.0; vCol = vec3(0.0);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  float z = -mv.z * uFld.w;
  if (z < 4.0 || F.y < 1.8) return;
  float ppm = uPx / z, core = aBulb.w > 0.5 ? 0.17 : 0.12, R = max(core * ppm, 0.7), seen = min(1.0, core * core * ppm * ppm / (R * R));
  float r = length(aBulb.xy) / ${RIM.toFixed(1)}, a = atan(aBulb.y, aBulb.x) / 6.2831853, w = lampsAt(r, a);
  float spoke = floor(a * 18.0 + 18.5);
  if (aBulb.w < 0.5) vCol = mix(uStripCol, uLogoCol, step(0.5, mod(spoke, 2.0))) * (0.10 + 1.15 * w);
  else if (aBulb.w < 1.5) vCol = uLogoCol * (0.45 + 0.75 * w);
  else vCol = vec3(1.0, 0.86, 0.66) * 0.30;
  vCol *= max(seen, 0.25) * exp(-z * 0.002) * uFair;
  mv.xy += vP * R * 3.2 / uPx * -mv.z;
  gl_Position = projectionMatrix * mv;
  vP *= 3.2;
}
`;

/** The big wheel: steel, eighteen cabins that hang upright, and its lamps. */
export class Wheel {
  readonly meshes: THREE.Mesh[];
  constructor(stock: Stock, field: string, lampFS: string, mat: Mat) {
    const g = new THREE.BufferGeometry(), b = new THREE.InstancedBufferGeometry();
    b.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    b.setIndex([0, 1, 2, 0, 2, 3]);
    b.instanceCount = 0;
    this.meshes = [new THREE.Mesh(g, mat(wheelVS(field), wheelFS(field), { side: THREE.DoubleSide })),
      new THREE.Mesh(b, mat(bulbVS(field), lampFS, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }))];
    this.meshes.forEach(function (m) { m.frustumCulled = false; });
    this.meshes[1].renderOrder = 1;
    stock.model('wheel.bin.gz', function (p) {
      p.into(g, 'wheel');
      g.setAttribute('aHang', new THREE.BufferAttribute(p.numbers('wheel.h') as Float32Array, 3));
      const spokes = p.numbers('bulbs'), cabins = p.numbers('cabins'), at: number[] = [], pin: number[] = [], RIMS = 108;
      for (let i = 0; i < spokes.length; i += 3) { at.push(spokes[i], spokes[i + 1], spokes[i + 2] + 0.1, 0); pin.push(0, 0); }
      for (let i = 0; i < RIMS; i++) { const a = i / RIMS * Math.PI * 2; at.push(Math.cos(a) * RIM, Math.sin(a) * RIM, 2.9, 1); pin.push(0, 0); }
      for (let i = 0; i < cabins.length; i += 5) { at.push(cabins[i], cabins[i + 1], cabins[i + 2] + 1.4, 2); pin.push(cabins[i + 3], cabins[i + 4]); }
      b.setAttribute('aBulb', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
      b.setAttribute('aPin', new THREE.InstancedBufferAttribute(new Float32Array(pin), 2));
      b.instanceCount = at.length / 4;
    });
  }
}

// ---- the night: where the Milky Way's picture hangs ----

/** Its own right, up and middle, as GLSL vectors: over the field, a little to the right of the stage, rising to the right. */
export const NIGHT = (function () {
  const yaw = 0.12, pitch = 0.46, roll = 0.2;
  const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, -yaw, roll, 'YXZ')), e = m.elements;
  const v = function (i: number, k: number): string { return 'vec3(' + [0, 1, 2].map(function (j) { return (e[i * 4 + j] * k).toFixed(5); }).join(', ') + ')'; };
  return { X: v(0, 1), Y: v(1, 1), Z: v(2, -1) };
})();
