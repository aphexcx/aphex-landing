// What Zoom Through sees when it turns over in a breakdown and looks up its ladder of logos: the James Webb telescope hanging
// beside it and drifting across before it, NASA's own model (live/zoom-through/, see the CREDITS.md there), its golden mirror turning towards us with the
// ladder's neon in it; and round the star the ladder hangs from the nebula that telescope photographed.
//
// The telescope is real geometry, drawn on its own into a picture as large as the screen; the scene's one shader lays that
// picture among the ladder's rungs by how far off it is.

import * as THREE from 'three';
import { U } from '../scene';
import { Stock } from '../stock';
import { pageRenderer } from './kit';

/** The palette's colours as this scene uses them (the scene's shader and the telescope's). */
export const COLOURS = /* glsl */ `
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// The colour at full strength: brightest channel at 1 (a pure red or blue stays pure, never blown up)
vec3 neon(vec3 c) { return c / max(max(c.r, max(c.g, c.b)), 0.03); }
// ... and as bright to the eye in every palette: a deep blue reads as bright as a white
vec3 even(vec3 c) { return c * min(3.0, inversesqrt(max(luma(c), 0.05) / 0.45)); }
// The three live colours, rotated by a continuous offset (0..3)
vec3 route(float k) {
  k = mod(k, 3.0);
  return k < 1.0 ? mix(uColA, uColB, k) : k < 2.0 ? mix(uColB, uColC, k - 1.0) : mix(uColC, uColA, k - 2.0);
}
`;
/** The nebula round +z, the way up the ladder: `d` a direction, uNeb.x its radius, uNeb.y how far it has turned, uNeb.z its light. */
export const NEBULA = /* glsl */ `
uniform sampler2D uNebula; // Webb's Southern Ring: the shell warm, the light inside it cold
uniform vec4 uNeb;
vec3 nebulaAt(vec3 d, float px) { // px: how wide a pixel sees, as a tangent
  if (uNeb.z <= 0.0 || d.z < 0.2) return vec3(0.0);
  vec2 q = d.xy / (d.z * uNeb.x);
  float s = sin(uNeb.y), k = cos(uNeb.y);
  q = vec2(q.x * k - q.y * s, q.x * s + q.y * k);
  if (dot(q, q) >= 1.0) return vec3(0.0);
  vec3 t = textureLod(uNebula, 0.5 + 0.5 * q, max(0.0, log2(1024.0 * px / uNeb.x))).rgb;
  float l = max(t.r, max(t.g, t.b)), warm = smoothstep(-0.25, 0.30, (t.r - t.b) / max(l, 0.02));
  // the palette's colours at their purest, so that no dark part turns to brown smoke; white only at its brightest
  vec3 c = mix(even(mix(uColA, neon(uColC), 0.45)), even(neon(uColB)), warm);
  // its threads stand out of the dark, the light inside the shell stays under the shell's own
  float k1 = pow(l, 1.7) * mix(0.42, 1.25, smoothstep(0.35, 0.80, warm));
  c = mix(c, vec3(1.0), smoothstep(0.80, 1.0, l) * 0.6) * k1;
  return mix(c, t * k1, 0.20) * uNeb.z;
}
`;

function clamp01(x: number): number { return Math.min(1, Math.max(0, x)); }
function mix(a: number, b: number, k: number): number { return a + (b - a) * k; }

/** Where it hangs at a moment of the breakdown (`side`: the one it comes up on), as seen along the way we look when we have turned over: to the side and up (as
 *  tangents), how far off, how large (1: ten metres of it), how far its mirror is turned away from us (radians). */
export function webbAt(p: number, round: number, side: number, aside: number): { x: number; y: number; off: number; size: number; turn: number; roll: number } {
  const k = clamp01(p), rise = 1 - Math.pow(1 - k, 3), near = Math.min(2, Math.max(0, round));
  // it comes up on the one side; then it drifts over to the other, close before the logos, and hides them one after another
  const x = clamp01((k - 0.38) / 0.42), over = x * x * (3 - 2 * x), close = 4 * over * (1 - over), off = 2.3 - 1.2 * close;
  return { x: side * mix(0.49, -0.47, over) + aside, y: mix(-0.62, 0.22, rise) - 0.30 * close, off, size: (0.51 + 0.04 * near) * (1 + 0.16 * k) * (1 + 0.35 * close) * off / 2.3, turn: side * mix(1.30, -0.5, Math.pow(k, 0.8)), roll: side * mix(-0.30, 0.18, k) };
}

export class Webb {
  /** For the scene's shader: the picture of it, and where it is: x: how far off, y: 1 when there is one to look for. */
  readonly uniforms = {
    uWebb: { value: null as THREE.Texture | null }, uWebbAt: { value: new THREE.Vector2(2.3, 0) },
    uNebula: { value: null as THREE.Texture | null }, uNeb: { value: new THREE.Vector4(0.5, 0, 0, 0) },
  };
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 20);
  private target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true });
  private mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  /** The same shape drawn first, for its depth alone: then only what one sees of it is lit. */
  private hull: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private made = false; // drawn once since the GPU knows of it
  /** The telescope alone (its faces and aKind are there once the files are in): the scene's hint draws it too. */
  readonly shape = new THREE.BufferGeometry();

  /** `shared`: the scene's own uniforms that light it (uFine, uRoute, uLad, uFall, uFoc). */
  constructor(stock: Stock, shared: { [name: string]: THREE.IUniform }) {
    this.uniforms.uNebula.value = stock.picture('southern-ring.webp', { colour: true });
    this.uniforms.uWebb.value = this.target.texture;
    const g = this.shape;
    stock.model('webb.bin.gz', function (p) {
      p.into(g, 'webb');
      g.setAttribute('aKind', new THREE.BufferAttribute(p.numbers('webb.k') as Uint8Array, 2, true));
    });
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: Object.assign({}, U, shared, { uNebula: this.uniforms.uNebula, uNeb: this.uniforms.uNeb }),
      vertexShader: WEBB_VS, fragmentShader: WEBB_FS, side: THREE.DoubleSide, blending: THREE.NoBlending, depthFunc: THREE.EqualDepth, depthWrite: false,
    }));
    this.hull = new THREE.Mesh(g, new THREE.ShaderMaterial({
      vertexShader: 'invariant gl_Position; void main() { vec4 w = modelMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: 'void main() { gl_FragColor = vec4(0.0); }',
      side: THREE.DoubleSide, blending: THREE.NoBlending, colorWrite: false,
    }));
    for (const m of [this.hull, this.mesh]) { m.frustumCulled = false; m.matrixAutoUpdate = false; this.scene.add(m); }
    this.hull.renderOrder = 0; this.mesh.renderOrder = 1;
    this.camera.matrixAutoUpdate = false;
  }
  restored(): void { this.made = false; }

  /** Hangs it up: `turned`: how far over we look when we have turned over (radians from straight down). */
  place(at: ReturnType<typeof webbAt>, turned: number, there: boolean): void {
    this.uniforms.uWebbAt.value.set(at.off, there ? 1 : 0);
    const s = Math.sin(turned), c = Math.cos(turned);
    const right = new THREE.Vector3(1, 0, 0), up = new THREE.Vector3(0, c, s), ahead = new THREE.Vector3(0, s, -c);
    const view = new THREE.Matrix4().makeBasis(right, up, ahead.clone().negate());
    // its mirror looks along its x, its shield lies under it: turned to us (x: out of the picture, z: up in it), then away by `turn`
    const own = new THREE.Matrix4().set(0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1);
    const pose = new THREE.Matrix4().makeRotationZ(at.roll).multiply(new THREE.Matrix4().makeRotationX(0.42)).multiply(new THREE.Matrix4().makeRotationY(at.turn));
    const m = this.mesh.matrix.copy(view).multiply(pose).multiply(own).scale(new THREE.Vector3(at.size, at.size, at.size));
    m.setPosition(right.multiplyScalar(at.x).addScaledVector(up, at.y).add(ahead).multiplyScalar(at.off).add(new THREE.Vector3(0, 0, 1)));
    this.hull.matrix.copy(m);
    this.mesh.matrixWorldNeedsUpdate = this.hull.matrixWorldNeedsUpdate = true;
  }

  /** Draws it as the scene's camera sees it (its place; right, up and ahead are the columns of `look`; its focal length). */
  draw(from: THREE.Vector3, look: THREE.Matrix3, foc: number, w: number, h: number): void {
    const r = pageRenderer, c = this.camera, e = look.elements;
    if (!r || (!this.uniforms.uWebbAt.value.y && this.made)) return; // (once at the page's opening: a first draw in the show would hold it up)
    this.made = true;
    if (this.target.width !== w || this.target.height !== h) this.target.setSize(w, h);
    c.fov = 2 * Math.atan(0.5 / foc) * 180 / Math.PI; c.aspect = w / h; c.updateProjectionMatrix();
    c.matrix.set(e[0], e[3], -e[6], from.x, e[1], e[4], -e[7], from.y, e[2], e[5], -e[8], from.z, 0, 0, 0, 1);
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

const WEBB_VS = /* glsl */ `
attribute vec2 aKind; // how much light its folds let in, what it is made of
varying vec3 vP, vO;
centroid varying vec3 vN;
varying float vLit;
flat varying int vKind;
invariant gl_Position;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vP = w.xyz; vO = position; vN = mat3(modelMatrix) * normal;
  vLit = aKind.x; vKind = int(aKind.y * 255.0 / 40.0 + 0.5);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
/** Foil drawn tight: how it is creased at p. */
export const FOIL = /* glsl */ `
float hash31(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
vec3 crumple(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); // foil: soft creases
  vec3 o = vec3(0.0);
  for (int k = 0; k < 8; k++) { vec3 c = vec3(k & 1, (k >> 1) & 1, (k >> 2) & 1), w = mix(1.0 - f, f, c); float h = hash31(i + c); o += w.x * w.y * w.z * vec3(h, fract(h * 17.3), fract(h * 71.9)); }
  return o - 0.5;
}
`;
const WEBB_FS = /* glsl */ `
uniform vec3 uColA, uColB, uColC;
uniform vec2 uRes;
uniform sampler2D uFine, uNight;
uniform vec4 uRoute, uLad, uFall;
uniform float uFoc;
varying vec3 vP, vO;
centroid varying vec3 vN;
varying float vLit;
flat varying int vKind;
${COLOURS}${NEBULA}
${FOIL}// The ladder as something beside it sees it along r: its logos, each in its own colour, one above the other. blur: in logo units
vec3 ladderIn(vec3 p, vec3 r, float blur) {
  vec2 to = vec2(0.0, 1.5) - p.xy;
  float a = dot(r.xy, r.xy);
  if (a < 1e-4) return vec3(0.0);
  float t = dot(to, r.xy) / a;
  if (t <= 0.0) return vec3(0.0);
  float side = (to.x * r.y - to.y * r.x) / sqrt(a), z = p.z + r.z * t, cl = fract(uLad.y), cb = floor(uLad.y);
  float k = floor((z + 1.4) / 1.25 - cl + 0.5);
  if (k < 0.0 || k > 10.0) return vec3(0.0);
  vec2 q = vec2(side, z - ((k + cl) * 1.25 - 1.4)) / 0.92, b = vec2(1.0, 0.25), c = clamp(q, -b, b);
  float d = max(texture2D(uFine, vec2(c.x * 0.5 + 0.5, c.y * 2.0 + 0.5)).r, length(q - c));
  float h = k + cl - 1.92, glint = exp(-(h - uLad.w) * (h - uLad.w) * 0.8);
  vec3 col = even(mix(neon(route(uRoute.x + mod(k - cb, 8.0) * 0.375)), neon(uColB), 0.45));
  return col * (smoothstep(blur, -blur, d) * (0.9 + 0.8 * glint) + 0.16 * exp(-max(d, 0.0) * 7.0)) * uLad.x;
}
void main() {
  vec3 v = normalize(vP - cameraPosition), n = normalize(vN + vec3(0.0, 0.0, 1e-5));
  if (dot(n, v) > 0.0) n = -n;
  float lit = 0.12 + 0.88 * vLit;
  if (vKind == 1 || vKind == 2) n = normalize(n + 0.13 * crumple(vO * vec3(7.0, 12.0, 30.0)) + 0.05 * crumple(vO * vec3(34.0, 34.0, 90.0))); // (film drawn tight: long soft creases)
  vec3 r = reflect(v, n);
  float edge = pow(clamp(1.0 + dot(v, n), 0.0, 1.0), 4.0), turn = length(fwidth(r));
  // its light: the neon ladder beside it, a tall soft lamp; the nebula over us; a little from everywhere
  vec3 to = normalize(vec3(vec2(0.0, 1.5) - vP.xy, 0.5));
  vec3 lamp = even(mix(uColA, neon(uColB), 0.45)), above = even(mix(uColA, neon(uColC), 0.45));
  float side = max(dot(n, to) * 0.8 + 0.2, 0.0);
  float front = max(-dot(n, v), 0.0); // the logos round us light what looks our way
  vec3 soft = (lamp * (side * 1.25 + front * 0.55) + above * (0.5 + 0.5 * n.z) * 0.20) * uLad.x * lit;
  vec3 seen = ladderIn(vP, r, 0.012 + turn * 1.6) + nebulaAt(r, max(turn, 1.0 / (uRes.y * uFoc))) * 1.6 + above * (0.03 + 0.25 * smoothstep(0.6, 1.0, r.z));
  vec3 c;
  if (vKind == 0) { // the mirror: gold, and all the light round it in it
    vec3 gold = mix(vec3(1.0, 0.68, 0.26), neon(mix(uColA, vec3(1.0, 0.68, 0.26), 0.5)), 0.34);
    // the sky in it, and far below the light we fell towards: bright on one side, dark on the other, each of its panes a little its own
    vec2 u = vec2(r.x + 0.3 * r.y, -r.z) * 0.42 + vec2(0.5, 0.42);
    vec3 sky = texture2D(uNight, u, 4.0).rgb;
    seen += ladderIn(vP, r, 0.012 + turn * 1.6) * 0.9 + sky * 0.9 * mix(vec3(1.0), above, 0.4) + lamp * 1.1 * exp(-5.0 * dot(r - vec3(-0.35, 0.45, -0.82), r - vec3(-0.35, 0.45, -0.82)));
    c = gold * (seen * 1.35 + (soft * 0.55 + lamp * 0.06 * uLad.x) * (0.30 + 0.80 * smoothstep(-0.5, 0.9, r.z + 0.5 * r.x))) * (0.55 + 0.45 * vLit) + edge * lamp * 0.25;
  } else if (vKind == 1) c = vec3(0.86, 0.88, 0.95) * (soft * 0.62 + seen * 0.85 * lit) + edge * lamp * 0.18 * lit;
  else if (vKind == 2) c = mix(vec3(0.86, 0.62, 0.72), neon(uColC), 0.35) * (soft * 0.55 + seen * 0.55 * lit) + edge * lamp * 0.15 * lit;
  else if (vKind == 3) c = vec3(0.10) * soft + (0.05 + 0.5 * edge) * seen * lit;
  else if (vKind == 5) c = vec3(0.05, 0.07, 0.16) * soft + (0.12 + edge) * seen * lit;
  else c = vec3(0.60) * soft + (0.10 + 0.6 * edge) * seen * lit;
  gl_FragColor = vec4(max(c, 0.0), 1.0);
}`;
