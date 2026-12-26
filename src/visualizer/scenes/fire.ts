// Fire on the word: real flames (computed fluids, rendered frame by frame: live/fire/, see the CREDITS.md there) that stand on
// every upward edge of the logo's letters. They are drawn into a picture of their own, in the word's own places, as heat alone;
// a scene reads it with fireAt() and gives it its colours, its light and its place in the picture. Nixie, Particles and Solines
// burn their words with it.
//
// Every flame has its own place in its sequence and its own speed, so no two of them flicker together.

import * as THREE from 'three';
import { LETTERS, outline } from '../logo';
import { Stock } from '../stock';
import { pageRenderer } from './kit';

/** The sheets: frames across, frames down, a frame's width by its height. Each has FRAMES frames and loops. */
const FRAMES = 160;
const SHEETS = [
  { file: 'torn.webp', across: 20, down: 8, shape: 128 / 228 }, // threads round a heart
  { file: 'thin.webp', across: 20, down: 8, shape: 160 / 318 }, // threads alone, the highest tips
];
/** Frames of a sheet a second. */
const PACE = 40;
/** The picture of the fire, in halves of the word: from x -REACH to REACH, from y FOOT to HEAD (the letters: -1..1, -0.2..0.2). */
const REACH = 1.2, FOOT = -0.24;
export const HEAD = 0.8;
const WIDE = 2880, TALL = Math.round(WIDE * (HEAD - FOOT) / (2 * REACH));

/** One flame: where it stands (halves of the word from its middle), and what is its own. */
export interface Flame { x: number; y: number; letter: number; sheet: number; size: number; start: number; pace: number; flip: number }

/** The flames of the word: one every few steps along each edge that looks up. The same ones on every visit. */
export function flames(): Flame[] {
  const out: Flame[] = [];
  let n = 0;
  LETTERS.forEach(function (polys, letter) {
    const e = outline(polys);
    for (let i = 0; i < e.length; i += 4) {
      const x0 = (e[i] - 600) / 600, y0 = (150 - e[i + 1]) / 600, dx = (e[i + 2] - e[i]) / 600, dy = (e[i + 1] - e[i + 3]) / 600;
      if (!(dx > 0)) continue; // the letters run round clockwise: an edge that goes to the right looks up
      const count = Math.max(1, Math.round(Math.hypot(dx, dy) / 0.044));
      for (let k = 0; k < count; k++, n++) {
        // golden steps: neighbours are never alike, and no two flames of the word stand at one frame
        const a = n * 0.61803399 % 1, b = n * 0.75487767 % 1, c = n * 0.56984029 % 1, at = (k + 0.5 + (b - 0.5) * 0.5) / count;
        out.push({ x: x0 + dx * at, y: y0 + dy * at, letter, sheet: n % 2, size: 0.70 + 0.35 * c, start: a * FRAMES, pace: 0.86 + 0.28 * b, flip: n % 4 < 2 ? 1 : -1 });
      }
    }
  });
  return out;
}

/** How the word burns in a frame. */
export interface Burning {
  /** Seconds, for the flames' own motion. */
  t: number;
  /** How high a flame's frame stands, in halves of the word (a tip can reach the top of it). */
  tall: number;
  /** Each letter's share of the fire. */
  power: ArrayLike<number>;
  /** What burns lower down (between the bars, along the strokes) beside the top edges' 1. */
  low: number;
}

export class WordFire {
  /** For fireAt(). */
  readonly uniforms = { uWordFire: { value: null as THREE.Texture | null } };
  private stock = new Stock('fire');
  private all = flames();
  private target = new THREE.WebGLRenderTarget(WIDE, TALL, { type: THREE.HalfFloatType, format: THREE.RedFormat, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-REACH, REACH, HEAD, FOOT, -1, 1);
  private sets: Array<{ of: Flame[]; at: THREE.InstancedBufferAttribute; how: THREE.InstancedBufferAttribute }> = [];
  private made = false; // drawn once since the GPU knows of it: its programs and pictures are there

  constructor() {
    this.uniforms.uWordFire.value = this.target.texture;
    SHEETS.forEach((s, i) => {
      const of = this.all.filter(function (f) { return f.sheet === i; });
      const g = new THREE.InstancedBufferGeometry(), quad = new THREE.PlaneGeometry(1, 1);
      g.setIndex(quad.index);
      g.setAttribute('position', quad.getAttribute('position'));
      const at = new THREE.InstancedBufferAttribute(new Float32Array(of.length * 4), 4), how = new THREE.InstancedBufferAttribute(new Float32Array(of.length * 3), 3);
      at.setUsage(THREE.DynamicDrawUsage); how.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aAt', at); g.setAttribute('aHow', how);
      g.instanceCount = of.length;
      const picture = this.stock.picture(s.file);
      picture.format = THREE.RedFormat; // grey: a quarter of the memory
      const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
        uniforms: { uSheet: { value: picture }, uGrid: { value: new THREE.Vector2(s.across, s.down) } },
        vertexShader: FLAME_VS, fragmentShader: FLAME_FS, side: THREE.DoubleSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      }));
      mesh.frustumCulled = false;
      this.scene.add(mesh);
      this.sets.push({ of, at, how });
    });
  }

  /** What it draws by itself, for the page's warm-up (the scene's passScenes()): a shader of it that would not run is then named there. */
  passes(): THREE.Scene[] { return [this.scene]; }

  load(): Promise<void> {
    const c = pageRenderer && pageRenderer.domElement;
    if (c) c.addEventListener('webglcontextrestored', () => { this.made = false; });
    return this.stock.load();
  }

  /** Draws the fire as it burns in this frame. Without any (or without a page) nothing is done. */
  draw(b: Burning, on: boolean): void {
    this.place(b);
    const r = pageRenderer;
    if (!r || (!on && this.made)) return; // (once at the page's opening: a first draw in the show would hold it up)
    this.made = true;
    const was = r.getRenderTarget(), auto = r.autoClear;
    r.autoClear = false;
    r.setRenderTarget(this.target);
    r.setClearColor(0x000000, 0);
    r.clear(true, false, false);
    r.render(this.scene, this.camera);
    r.setRenderTarget(was);
    r.autoClear = auto;
  }

  private place(b: Burning): void {
    for (const s of this.sets) {
      const at = s.at.array as Float32Array, how = s.how.array as Float32Array, shape = SHEETS[this.sets.indexOf(s)].shape;
      s.of.forEach(function (f, i) {
        const p = Math.max(0, Math.min(1, b.power[f.letter]));
        // the top edges burn whole; a flame that has a bar over it, or stands on a stroke's side, is a smaller one
        const top = Math.max(0, Math.min(1, (f.y - 0.08) / 0.11)), share = b.low + (1 - b.low) * top * top * (3 - 2 * top);
        const swell = 1 + 0.3 * Math.sin(b.t * (3.4 * f.pace - 2.3) + f.start), h = b.tall * f.size * swell * (0.55 + 0.45 * share) * (0.35 + 0.65 * p);
        at[i * 4] = f.x; at[i * 4 + 1] = f.y - 0.075 * h; at[i * 4 + 2] = h * shape * f.flip; at[i * 4 + 3] = h; // its round foot stays behind the letter
        const n = (f.start + b.t * PACE * f.pace) % FRAMES;
        how[i * 3] = Math.floor(n); how[i * 3 + 1] = n - Math.floor(n); how[i * 3 + 2] = p * (0.65 + 0.35 * share); // (smaller, not much colder: a cold flame over a blue glow is pink smoke)
      });
      s.at.needsUpdate = s.how.needsUpdate = true;
    }
  }
}

const FLAME_VS = /* glsl */ `
attribute vec4 aAt; // its foot, its width (negative: the other way round) and its height
attribute vec3 aHow; // the frame, how far on to the next one, its heat
uniform vec2 uGrid;
varying vec2 vA, vB;
flat varying vec2 vHow;
vec2 cell(float n, vec2 u) { return (vec2(mod(n, uGrid.x), floor(n / uGrid.x)) + u) / uGrid; }
void main() {
  vec2 u = vec2(position.x + 0.5, 0.5 - position.y); // down the picture
  vA = cell(aHow.x, u);
  vB = cell(mod(aHow.x + 1.0, ${FRAMES.toFixed(1)}), u);
  vHow = aHow.yz;
  gl_Position = projectionMatrix * vec4(aAt.x + position.x * aAt.z, aAt.y + (position.y + 0.5) * aAt.w, 0.0, 1.0);
}`;
const FLAME_FS = /* glsl */ `
uniform sampler2D uSheet; // the root of the heat
varying vec2 vA, vB;
flat varying vec2 vHow;
void main() {
  float h = mix(texture2D(uSheet, vA).r, texture2D(uSheet, vB).r, vHow.x);
  gl_FragColor = vec4(h * h * vHow.y, 0.0, 0.0, 1.0);
}`;

/**
 * The heat at a place of the word's own (halves of the word from its middle): 1 is a flame's white heart, more where flames
 * lie over each other. px: how wide a pixel of the screen is there, in the same measure.
 */
export const FIRE_AT = /* glsl */ `
uniform sampler2D uWordFire;
float fireAt(vec2 q, float px) {
  vec2 u = vec2(q.x / ${(2 * REACH).toFixed(3)} + 0.5, (q.y - ${FOOT.toFixed(3)}) / ${(HEAD - FOOT).toFixed(3)});
  if (abs(u.x - 0.5) > 0.5 || abs(u.y - 0.5) > 0.5) return 0.0;
  return textureLod(uWordFire, u, max(0.0, log2(max(px, 1e-5) * ${(WIDE / (2 * REACH)).toFixed(1)}))).r;
}
`;
