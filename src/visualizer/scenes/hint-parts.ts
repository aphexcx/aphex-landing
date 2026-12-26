// What several scenes' hints (hints.ts) are made of: quads drawn many times, and solid things that take their light from the
// picture behind them.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { HintFrame } from '../scene';
import { pageRenderer } from './kit';

/** One quad from -1 to 1, drawn `count` times; `per`: numbers of each copy's own. */
export function quads(count: number, per: Record<string, [Float32Array, number]> = {}): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  for (const k of Object.keys(per)) g.setAttribute(k, new THREE.InstancedBufferAttribute(per[k][0], per[k][1]));
  g.instanceCount = count;
  return g;
}

/** A run of numbers from 0 to 1 that is always the same one. */
export function numbers(seed: number): () => number {
  let s = seed;
  return function () { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

export function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
/** 0 to 1, quick at first and soft at the end. */
export function landing(x: number): number { const y = 1 - clamp01(x); return 1 - y * y * y; }

/**
 * An Inset drawn with this LENS has a height of the picture for its unit where it is FAR before the eye: things that stand
 * there (z -FAR) have their places on the screen, seen nearly flat on. onScreen(): such a place as the picture's (0..1).
 */
export const LENS = 0.1, FAR = 10;
export const ON_SCREEN = 'vec2 onScreen(vec3 w) { return w.xy * vec2(uHintRes.y / uHintRes.x, 1.0) + 0.5; }\n';

/**
 * Where the words of the shows stand on their drops and through their peaks, in heights of the picture from its middle, the same at
 * 16 to 9 and at 16 to 10. The highest a letter of any of them reaches is `top` (Cyber Fuji's second peak; Chillwave Planet 0.44,
 * Solines 0.42). The lowest are Horizon's: `low` in its drop, as wide as the picture; in its peaks the word stands on the very foot
 * of the picture, no wider than `side`, and on its way there its ends are at `out` and `foot`. To the left and the right no edge is
 * free: Galaxy's word and Zoom Through's are as wide as the picture. So what is solid in a hint stands over `top`, or under `low`
 * beyond `out`, or under `foot` beyond `side`: any show may be the one under it. (What is there for a beat or two does not count:
 * Flythrough's word as we pass through it, a hop of Dancing Cubes' camera. Nor do a scene's small copies and mirrors of its word.)
 */
export const WORDS = { top: 0.453, low: -0.403, out: 0.66, foot: -0.44, side: 0.56 };

/**
 * The beats that what travels goes by: a turn, a weave, a lap. It runs on at its track's tempo and takes no step when he cues the
 * track to another place. (What is struck on a beat goes by the track's own: HintFrame.own.)
 */
export class Travel {
  /** How many beats it has come. */
  at = 0;
  /** The whole beats of it, that change as the track's own beats do. */
  beat = 0;
  private was = NaN;
  private leapt = 0;        // what a cue leapt over, taken back
  private whole = 0;
  enter(): void { this.was = NaN; this.leapt = this.whole = 0; }
  go(h: HintFrame): void {
    const now = h.own.beatPos, leap = now - this.was - Math.max(0, h.dt) * h.own.bpm / 60;
    if (Math.abs(leap) > 0.15) { this.leapt -= leap; this.whole -= Math.round(leap); }
    this.was = now; this.at = now + this.leapt; this.beat = Math.floor(now) + this.whole;
  }
}

/** The colours of the show on the screen for things that glow, and the picture as polished metal shows it. */
export const PARTS = /* glsl */ `
/** A colour at full strength, its light held back, so that every palette glows alike. */
vec3 hue(vec3 c) { vec3 n = c / max(max(c.r, max(c.g, c.b)), 0.02); return n * min(1.0, 0.36 / max(lum(n), 0.01)); }
float sq(float x) { return x * x; }
/** The alpha that leaves no more than most of the picture's light at uv: what glows there can be many times brighter than white. */
float hold(vec2 uv, float most) { return 1.0 - min(1.0, most / max(lum(behind(uv, 3.0)), 1e-3)); }
vec3 turned(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 back(vec4 q, vec3 v) { return turned(vec4(-q.xyz, q.w), v); }
/** What chrome with normal n shows at \`at\` (0..1 of the picture): the picture about it, drawn together as a bent mirror does, and a long lamp over it. */
vec3 chrome(vec2 at, vec3 n, float lod) {
  vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
  vec3 see = behind(mix(at, vec2(0.5), 0.35) + r.xy * vec2(0.30, 0.42) * (1.0 - 0.35 * r.z), lod), room = behind(vec2(0.5), 7.0);
  see = see / (1.0 + 0.45 * see);
  float lamp = exp(-sq((r.y - 0.42) / 0.10)) + 0.5 * exp(-sq((r.y + 0.30) / 0.05)), dark = 0.45 + 0.55 * smoothstep(-0.55, 0.15, r.y);
  return see * dark * 0.85 + (min(room, 1.2) * 0.75 + 0.095) * lamp + 0.010;
}
`;

const LAY_VS = /* glsl */ `
uniform vec4 uPart;   // its part of the screen: the lower left corner from the middle, how wide and how high, in heights of the picture
uniform float uSeen;
varying vec2 vAt;
void main() {
  vAt = position.xy * 0.5 + 0.5;
  vec2 at = uPart.xy + uPart.zw * vAt;
  gl_Position = uSeen > 0.0 ? vec4(at.x * 2.0 * uHintRes.y / uHintRes.x, at.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const LAY_FS = /* glsl */ `
uniform sampler2D uPicture;
uniform float uSeen;
varying vec2 vAt;
void main() { vec2 e = min(vAt, 1.0 - vAt); gl_FragColor = texture2D(uPicture, vAt) * uSeen * smoothstep(0.0, 0.004, min(e.x, e.y)); }`;

/** A solid thing of a hint. A hint has no depth: the thing is drawn into a picture of its own first, that of the part of the screen it stands in, and laid over the screen from there. */
export class Inset {
  readonly scene = new THREE.Scene();
  /** What lays it over the screen: the hint's own scene holds it. */
  readonly lay: THREE.Mesh;
  /** Where the eye stands. It looks along -z. */
  readonly eye = new THREE.Camera();
  private uPart = { value: new THREE.Vector4() };
  private uSeen = { value: 0 };
  /** What is drawn. (A thing that only another one of the hint looks at is not laid over the screen.) */
  readonly picture: THREE.WebGLRenderTarget;
  private clear = new THREE.Color();

  /** `wide`, `high`: its picture's size in pixels. */
  constructor(wide: number, high: number) {
    this.picture = new THREE.WebGLRenderTarget(wide, high, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.lay = new THREE.Mesh(quads(1), hintMaterial(LAY_VS, LAY_FS, { uPicture: { value: this.picture.texture }, uPart: this.uPart, uSeen: this.uSeen }));
    this.lay.frustumCulled = false;
  }

  /** A thing in it: `geometry` drawn by a hint's shaders, with depth. */
  add(geometry: THREE.BufferGeometry, vertex: string, fragment: string, own: { [name: string]: THREE.IUniform } = {}): THREE.Mesh {
    const m = hintMaterial(vertex, fragment, own);
    m.depthTest = m.depthWrite = true; m.transparent = false; m.blending = THREE.NoBlending; m.side = THREE.FrontSide;
    const mesh = new THREE.Mesh(geometry, m);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  /**
   * Draws it. x, y: the lower left corner of its part of the screen from the middle; w, h: its size, all in heights of the picture.
   * lens: how much of the world, a unit before the eye, is as high as the picture. seen: how much of it there is, 0 to 1.
   */
  draw(x: number, y: number, w: number, h: number, lens: number, seen: number): void {
    this.uPart.value.set(x, y, w, h);
    this.uSeen.value = seen;
    const n = 0.1, k = lens * n, p = this.eye.projectionMatrix.makePerspective(x * k, (x + w) * k, (y + h) * k, y * k, n, 400);
    this.eye.projectionMatrixInverse.copy(p).invert();
    const r = pageRenderer;
    if (!r || seen <= 0) return; // (a test has no page, and no picture)
    const was = r.getRenderTarget(), alpha = r.getClearAlpha(), auto = r.autoClear;
    r.getClearColor(this.clear);
    r.setRenderTarget(this.picture); r.setClearColor(0x000000, 0); r.autoClear = true;
    r.render(this.scene, this.eye);
    r.setRenderTarget(was); r.setClearColor(this.clear, alpha); r.autoClear = auto;
  }
}
