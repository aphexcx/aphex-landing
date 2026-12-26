// The horses of Liquid Metal's storm: a sculpted horse (live/liquid-metal/, see the CREDITS.md there) cast in the pool's
// own metal. They burst out of the great wave that comes from the horizon, ride it towards us and go under behind the
// letters; between the waves one or two rear up out of the sea.
//
// They are real geometry, so they are drawn on their own into a picture as large as the scene's: for every pixel the way
// the surface looks (its length: how much light the folds let in) and how far off it is. The scene's trace puts them
// among its waves by that distance and gives them its light, and finds them once more in the metal's mirror.

import * as THREE from 'three';
import { Stock } from '../stock';
import { pageRenderer } from './kit';

/** How many there can be at once. */
export const HORSES = 5;
/** Beats: how long one takes to burst out, and to go under at the end of its time. */
const UP = 1.2, UNDER = 1.5;
/** How far down in the metal one waits, and how high it stands out at its highest: its own middle over the metal, in its own measure (1: from its tail's foot to its ears). */
const DEEP = -0.85, HIGH = 0.1;

export interface Horse {
  /** Beats since it broke the surface (below 0: still to come); its time is over at `len` (and none is there). */
  age: number; len: number;
  /** Where it breaks the surface, as one sees it from the shore: how far to the right of the pool's middle and how far
   *  behind it; how far it comes on in a beat; by how much its wave runs aslant to the way we look (radians). */
  across: number; out: number; on: number; slant: number;
  /** How far it looks past us (radians), how large it is, how far it leans on (radians). */
  turn: number; size: number; lean: number;
  /** How high the metal stands where it is: it follows the sea within a quarter of a beat. */
  base: number;
}

function clamp01(x: number): number { return Math.min(1, Math.max(0, x)); }
function smooth(e0: number, e1: number, x: number): number { const k = clamp01((x - e0) / (e1 - e0)); return k * k * (3 - 2 * k); }

/** How far out of the metal a horse is at an age: 0 under it, 1 at its highest. */
export function outOf(h: Pick<Horse, 'age' | 'len'>): number {
  if (h.age <= 0 || h.age >= h.len) return 0;
  const up = 1 - Math.pow(1 - clamp01(h.age / UP), 2.4);
  return up * (1 - smooth(h.len - UNDER, h.len, h.age));
}

export class Herd {
  readonly horses: Horse[] = [];
  /** For the scene's shader: the picture, how many horses there are to look for, and the swell each one pushes up (where, how high, how wide). */
  readonly uniforms = {
    lmHerd: { value: null as THREE.Texture | null },
    lmHerds: { value: 0 },
    lmHump: { value: [] as THREE.Vector4[] },
  };
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(2 * Math.atan(0.3) * 180 / Math.PI, 16 / 9, 0.05, 12); // the trace's lens
  private target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: true });
  private geometry = new THREE.InstancedBufferGeometry();
  private at = new THREE.InstancedBufferAttribute(new Float32Array(HORSES * 4), 4);
  private how = new THREE.InstancedBufferAttribute(new Float32Array(HORSES * 4), 4);
  /** The bearing of the way we look (radians, from the pool's y): they ride a wave that turns with us. */
  private bearing = 0;
  private made = false; // drawn once since the GPU knows of it: its program and its picture are there

  constructor(stock: Stock) {
    for (let i = 0; i < HORSES; i++) {
      this.horses.push({ age: 0, len: 0, across: 0, out: 0, on: 0, slant: 0, turn: 0, size: 0, lean: 0, base: 0 });
      this.uniforms.lmHump.value.push(new THREE.Vector4());
    }
    this.uniforms.lmHerd.value = this.target.texture;
    const g = this.geometry;
    this.at.setUsage(THREE.DynamicDrawUsage); this.how.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('aAt', this.at); g.setAttribute('aHow', this.how);
    g.instanceCount = 0;
    stock.model('horse.bin.gz', function (p) {
      p.into(g, 'horse');
      g.setAttribute('aMoves', new THREE.BufferAttribute(p.numbers('horse.w') as Uint8Array, 4, true));
    });
    const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uShape: { value: stock.picture('horse-n.webp') } }, vertexShader: HORSE_VS, fragmentShader: HORSE_FS, blending: THREE.NoBlending,
    }));
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.camera.matrixAutoUpdate = false;
  }

  /** What is lost with the GPU's context comes back with its next picture. */
  restored(): void { this.made = false; }
  clear(): void { this.horses.forEach(function (h) { h.age = h.len = 0; }); }

  /** Sends one: the first that is free. */
  send(h: Horse): void { const free = this.horses.find(function (o) { return o.age >= o.len; }); if (free) Object.assign(free, h); }
  /** `db` beats on; `bearing`: which way we look now. `stay` false: the storm is over, those that are out go under. */
  step(db: number, stay: boolean, bearing: number): void {
    this.bearing = bearing;
    this.horses.forEach(function (h) {
      if (h.age >= h.len) return;
      if (!stay) { if (h.age <= 0) h.age = h.len; else if (h.age < h.len - UNDER) h.len = Math.max(h.age, UP * 0.5) + UNDER; }
      h.age += db;
    });
  }
  /** Where horse `i` is in the pool now. */
  spot(i: number, to: { x: number; y: number }): void {
    const h = this.horses[i], w = this.bearing + h.slant, s = Math.sin(w), c = Math.cos(w), out = h.out - h.on * Math.max(0, h.age);
    to.x = s * out + c * h.across; to.y = c * out - s * h.across;
  }

  /**
   * Sets them up for a frame. `beat`: the music's own beat (a stroke of the forelegs is two of them); `level`: the
   * metal's height at a spot, `db` beats after the last frame; `here`: how much of the metal is here (1 but for the show's own exit and entrance).
   */
  place(beat: number, level: (x: number, y: number) => number, here: number, db: number): void {
    const at = this.at.array as Float32Array, how = this.how.array as Float32Array, spot = { x: 0, y: 0 };
    let n = 0;
    for (let i = 0; i < HORSES; i++) {
      const h = this.horses[i], out = outOf(h) * here, hump = this.uniforms.lmHump.value[i];
      this.spot(i, spot);
      const sea = level(spot.x, spot.y);
      if (out <= 0) { h.base = sea; hump.set(0, 0, 0, 1); continue; }
      h.base += (sea - h.base) * (1 - Math.exp(-db * 5));
      const under = smooth(h.len - UNDER, h.len, h.age), up = 1 - smooth(0, UP * 1.4, h.age), stroke = Math.PI * beat + i * 2.1;
      // it leaps up nose first, rocks with its stroke, and dives
      const pitch = 0.5 * up - h.lean * (1 - up) - 0.95 * under + 0.07 * Math.sin(stroke + 0.8);
      const z = h.base + h.size * (DEEP + (HIGH - DEEP) * out + 0.035 * Math.sin(stroke * 2));
      at[n * 4] = spot.x; at[n * 4 + 1] = spot.y; at[n * 4 + 2] = z; at[n * 4 + 3] = Math.PI / 2 - this.bearing - h.slant + h.turn;
      how[n * 4] = h.size; how[n * 4 + 1] = pitch; how[n * 4 + 2] = stroke; how[n * 4 + 3] = 1 + 1.2 * up;
      // the metal heaves up as it breaks through, and stays drawn up round it
      const breaks = Math.exp(-Math.pow((h.age - 0.35) / 0.5, 2)) + 0.7 * Math.exp(-Math.pow((h.age - h.len + 0.7) / 0.5, 2));
      hump.set(spot.x, spot.y, h.size * (0.10 + 0.16 * breaks) * smooth(0, 0.3, out), h.size * 0.34);
      n++;
    }
    this.geometry.instanceCount = n;
    this.uniforms.lmHerds.value = n;
    this.at.needsUpdate = this.how.needsUpdate = true;
  }

  /** Draws them as the trace's camera sees them (its place, and the ways it looks: right, up, ahead), w by h pixels. */
  draw(from: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, ahead: THREE.Vector3, w: number, h: number): void {
    const r = pageRenderer, c = this.camera;
    if (!r || (!this.uniforms.lmHerds.value && this.made)) return; // (once at the page's opening: a first draw in the show would hold it up)
    // (with none to draw that one time draws one of no size: a draw of nothing would not make its program ready)
    this.geometry.instanceCount = Math.max(1, this.uniforms.lmHerds.value);
    this.made = true;
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    c.aspect = w / h; c.updateProjectionMatrix();
    c.matrix.makeBasis(right, up, ahead.clone().negate()).setPosition(from);
    c.matrixWorldNeedsUpdate = true;
    const was = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(this.target);
    r.setClearColor(0x000000, 0);
    r.clear(true, true, false);
    r.render(this.scene, c);
    r.setRenderTarget(was);
    r.autoClear = auto;
  }
}

const HORSE_VS = /* glsl */ `
attribute vec4 aMoves; // its share of: the right foreleg's stroke, the left one's, the head's nod, the mane's
attribute vec4 aAt;    // where its middle is in the pool, which way it looks
attribute vec4 aHow;   // its size, how far its nose is up, its stroke, how wild the mane is
varying vec3 vP, vN;
varying vec2 vUvs;
// about the axis across it, through c
void swing(inout vec3 p, inout vec3 n, vec3 c, float a) {
  float s = sin(a), k = cos(a);
  p -= c; p = vec3(p.x * k + p.z * s, p.y, p.z * k - p.x * s) + c;
  n = vec3(n.x * k + n.z * s, n.y, n.z * k - n.x * s);
}
void main() {
  vec3 p = position, n = normal;
  swing(p, n, vec3(-0.20, 0.065, 0.185), aMoves.x * 0.62 * sin(aHow.z));
  swing(p, n, vec3(-0.20, -0.090, 0.150), aMoves.y * 0.62 * sin(aHow.z + 3.14159));
  vec3 f = vec3(sin(aHow.z * 1.5 + p.z * 13.0), 1.3 * sin(aHow.z + p.x * 17.0 + p.z * 9.0), cos(aHow.z * 1.5 + p.x * 11.0));
  p += aMoves.w * aHow.w * 0.030 * f;
  swing(p, n, vec3(-0.025, 0.0, 0.25), aMoves.z * (0.13 * sin(aHow.z * 2.0 + 0.6) + 0.04));
  swing(p, n, vec3(0.10, 0.0, -0.10), aHow.y);
  p *= aHow.x;
  float s = sin(aAt.w), k = cos(aAt.w);
  p.xy = vec2(p.x * k - p.y * s, p.x * s + p.y * k); n.xy = vec2(n.x * k - n.y * s, n.x * s + n.y * k);
  vP = p + aAt.xyz; vN = n; vUvs = uv;
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
const HORSE_FS = /* glsl */ `
uniform sampler2D uShape; // its fine shape (x, y) and how much light reaches it (z)
varying vec3 vP, vN;
varying vec2 vUvs;
void main() {
  vec3 n = normalize(vN + vec3(0.0, 0.0, 1e-5)), t = texture2D(uShape, vUvs).xyz;
  vec2 m = t.xy * 2.0 - 1.0;
  vec3 dx = dFdx(vP), dy = dFdy(vP), px = cross(n, dx), py = cross(dy, n);
  vec2 ux = dFdx(vUvs), uy = dFdy(vUvs);
  vec3 a = py * ux.x + px * uy.x, b = py * ux.y + px * uy.y;
  float k = inversesqrt(max(max(dot(a, a), dot(b, b)), 1e-20));
  n = normalize(n * max(sqrt(max(0.0, 1.0 - dot(m, m))), 0.2) + (a * m.x - b * m.y) * k); // (v runs down the picture)
  gl_FragColor = vec4(n * (0.25 + 0.75 * t.z), length(vP - cameraPosition));
}`;
