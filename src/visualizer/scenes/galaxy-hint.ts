// Galaxy's hint over another scene (Scene.hint, hints.ts): a small spiral galaxy low at the left, whose stars light up one
// after another as the hint grows, and every kick of its own track sends a wave of light out through its arms; and Voyager,
// the real one of the scene, that glides in at the upper right, its long boom out of the picture. As it leaves the stars go
// out and Voyager slides back out of sight.
//
// Voyager is a solid thing, and a hint has no depth: it is drawn into a picture of its own first, that corner of the screen.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, landing, PARTS, quads } from './hint-parts';
import { pageRenderer } from './kit';

/** The corner of the screen Voyager is drawn in, in heights of the picture: how wide, how high; and how many pixels it has. */
const WIDE = 0.66, HIGH = 0.52, PX = 1280, PY = 1008;
/** The model's unit in heights of the picture (its dish is 3.7 of them), and where the dish comes to rest from the corner. */
const UNIT = 0.046, REST_X = 0.235, REST_Y = 0.205;

const SPIRAL_VS = /* glsl */ `
varying vec2 vP;
void main() {
  vP = position.xy * vec2(0.37, 0.27);
  vec2 at = vec2(-0.5 * uHintRes.x / uHintRes.y + 0.262, -0.335) + vP;
  gl_Position = uHint > 0.0 ? vec4(at.x * 2.0 * uHintRes.y / uHintRes.x, at.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const SPIRAL_FS = PARTS + /* glsl */ `
uniform vec3 uDisc;   // how far it has turned; the wave: how far out, how strong
varying vec2 vP;
/** Stars that turn with the disc: q on it, n cells across, turn its cosine and sine; lit the share of them that burns, where how likely one is there. */
float stars(vec2 q, float n, vec2 turn, float lit, float where) {
  vec2 g = q * n, i = floor(g), f = fract(g) - 0.5 - 0.5 * (vec2(hash21(i + 3.7), hash21(i + 9.1)) - 0.5);
  f = vec2(turn.x * f.x - turn.y * f.y, (turn.x * f.y + turn.y * f.x) * 0.44);                         // (round on the screen: the disc lies aslant)
  float h = hash21(i + n), big = pow(hash21(i + 1.9), 6.0), px = n * fwidth(gl_FragCoord.x) / (0.235 * uHintRes.y);
  float on = smoothstep(h, h + 0.05, lit) * smoothstep(0.0, 0.12, where - hash21(i + 5.3)), size = max(0.05 + 0.16 * big, 0.9 * px), d = length(f) / size;
  return on * exp(-d * d * 1.6) * (0.25 + 1.9 * big) * smoothstep(0.24, 0.14, length(f));
}
void main() {
  float cr = cos(-0.30), sr = sin(-0.30);
  vec2 p = vec2(cr * vP.x + sr * vP.y, cr * vP.y - sr * vP.x), q = p / vec2(1.0, 0.44) / 0.235;   // on the disc, 1 at its rim
  float r = length(q), a = atan(q.y, q.x + (q.x == 0.0 ? 1e-6 : 0.0)), lr = log(max(r, 0.02));
  float window = smoothstep(1.25, 0.75, r);
  if (window <= 0.0) { gl_FragColor = vec4(0.0); return; }
  float ct = cos(uDisc.x), st = sin(uDisc.x); vec2 t = vec2(ct * q.x + st * q.y, ct * q.y - st * q.x);
  float wind = a - uDisc.x + 2.6 * lr, cloud = vnoise(t * 5.0 + 3.0) * 0.6 + vnoise(t * 13.0) * 0.4;
  float arm = pow(max(0.5 + 0.5 * cos(2.0 * wind + 1.1 * (cloud - 0.5)), 0.0), 2.2);   // (a cosine can be a hair past -1 on the GPU)
  float lane = pow(max(0.5 + 0.5 * cos(2.0 * wind + 1.15 + 1.6 * (cloud - 0.5)), 0.0), 5.0) * smoothstep(0.14, 0.3, r);          // dust on the inner side of each arm
  float body = exp(-2.4 * r) * smoothstep(1.2, 0.7, r), core = exp(-r * r * 60.0) + 0.45 * exp(-r * 9.0);
  float wave = uDisc.z * exp(-sq((r - uDisc.y) / 0.085));
  vec3 A = mix(hue(uHintA), vec3(0.47, 0.35, 0.20), 0.60), B = mix(hue(uHintB), vec3(0.34, 0.34, 0.36), 0.25), C = mix(B, hue(uHintC), 0.5);
  float lit = uHint * 0.95;
  float dense = exp(-1.7 * r) * 1.5 * (0.12 + arm * (0.45 + cloud)) * (1.0 - 0.7 * lane), s = 1.3 * stars(t, 9.0, vec2(ct, st), lit, dense * 1.5) + stars(t + 7.3, 21.0, vec2(ct, st), lit, dense) + 0.7 * stars(t.yx + 3.1, 37.0, vec2(ct, -st), lit, dense);
  float grow = smoothstep(0.0, 0.7, uHint);
  vec3 light = (mix(C, B, arm) * body * (0.30 + 2.2 * arm * (0.4 + cloud)) * (1.0 - 0.75 * lane) + A * core * 2.6) * grow;
  light += mix(B, A, arm) * wave * (0.25 + 1.6 * arm) * smoothstep(1.2, 0.8, r) * 0.9 * grow;
  light += (mix(B, A, 0.75) * 3.2 + 0.2) * s * smoothstep(1.2, 0.95, r) * (0.9 + 0.5 * wave);
  // it holds back what is behind it, so that it can be seen over a bright picture too
  float dark = window * grow * (0.62 * smoothstep(1.15, 0.35, r) + 0.25 * lane * body);
  gl_FragColor = vec4(light * window, clamp(max(dark, hold(gl_FragCoord.xy / uHintRes, 0.30) * grow * smoothstep(1.15, 0.6, r)), 0.0, 0.97));
}`;

const PROBE_VS = /* glsl */ `
varying vec3 vN, vW; varying vec2 vAt;
void main() { vAt = uv; vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const PROBE_FS = PARTS + /* glsl */ `
uniform sampler2D uProbeTex;
uniform vec3 uCorner;    // the corner of the picture in heights of it from its middle; the spark on the record
varying vec3 vN, vW; varying vec2 vAt;
void main() {
  vec3 N = unit(vN); if (N.z < 0.0) N = -N;
  vec3 base = texture2D(uProbeTex, vAt).rgb;
  float metal = smoothstep(0.35, 0.7, 1.0 - base.b / max(base.r, 0.02)) * smoothstep(0.02, 0.12, base.r);
  // its light is the picture's: what glows in the middle lights it from there, and its skin mirrors what is about it
  vec2 at = vec2((uCorner.x + vW.x) * uHintRes.y / uHintRes.x, uCorner.y + vW.y) + 0.5;
  vec3 room = min(behind(vec2(0.5), 7.0), 1.5), show = min(behind(vec2(0.42, 0.5), 5.0), 2.5), key = room * 0.7 + show * 0.6 + 0.42 * mix(vec3(1.0), hue(uHintA) * 2.0, 0.4);
  float sun = max(dot(N, unit(vec3(-0.80, 0.45, 0.25))), 0.0), rim = pow(clamp(1.0 - N.z, 0.0, 1.0), 3.0), top = 0.5 + 0.5 * N.y;
  vec3 col = base * (key * (0.05 + 2.1 * sun * sun + 0.5 * sun) + room * 0.30 * top) * (1.0 - 0.7 * metal);
  col += chrome(at, N, 4.0) * mix(vec3(0.05 + 0.5 * rim), base * 1.5, metal) + (hue(uHintB) * 0.35 + show * 0.25) * rim;
  // the record of gold: two fans of light that turn with its own track, brighter on its kick
  vec2 g = (vAt - vec2(${(74 / 1280).toFixed(5)}, ${(177.5 / 1280).toFixed(5)})) * ${(1280 / 71).toFixed(3)}; float r = length(g);
  if (r < 1.0 && base.r > 0.1) {
    float w = atan(g.y, g.x + 1e-6) - uHintBeats * 0.7854;
    col += vec3(1.0, 0.72, 0.28) * (sq(sq(cos(w))) * sq(sq(cos(w))) + 0.12) * smoothstep(0.08, 0.3, r) * (0.55 + 0.9 * uCorner.z);
  }
  gl_FragColor = vec4(col, 1.0);
}`;
const LAY_VS = /* glsl */ `
varying vec2 vAt;
void main() {
  vAt = position.xy * 0.5 + 0.5;
  vec2 size = vec2(${WIDE.toFixed(2)} * uHintRes.y / uHintRes.x, ${HIGH.toFixed(2)});
  gl_Position = uHint > 0.0 ? vec4(1.0 - 2.0 * size * (1.0 - vAt), 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const LAY_FS = /* glsl */ `
uniform sampler2D uProbe;
varying vec2 vAt;
void main() { gl_FragColor = texture2D(uProbe, vAt) * smoothstep(0.0, 0.10, uHint); }`;

export class GalaxyHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uDisc = { value: new THREE.Vector3() };
  private uCorner = { value: new THREE.Vector3() };
  private strong = 0;                 // how strong the kick was that sent the wave
  private corner = new THREE.Scene();
  private eye = new THREE.OrthographicCamera(-WIDE, 0, 0, -HIGH, 0.1, 10);   // heights of the picture, from its upper right corner
  private picture = new THREE.WebGLRenderTarget(PX, PY, { type: THREE.HalfFloatType, samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private probe: THREE.Mesh;
  private size: THREE.Vector2;
  private x = new THREE.Vector3(); private y = new THREE.Vector3(); private z = new THREE.Vector3(); private clear = new THREE.Color();

  /** The scene's own model of Voyager and its picture: they are there once the scene is loaded. */
  constructor(voyager: THREE.BufferGeometry, picture: THREE.Texture) {
    const spiral = new THREE.Mesh(quads(1), hintMaterial(SPIRAL_VS, SPIRAL_FS, { uDisc: this.uDisc }));
    const lay = new THREE.Mesh(quads(1), hintMaterial(LAY_VS, LAY_FS, { uProbe: { value: this.picture.texture } }));
    spiral.frustumCulled = lay.frustumCulled = false; lay.renderOrder = 1;
    this.scene.add(spiral, lay);
    const m = hintMaterial(PROBE_VS, PROBE_FS, { uProbeTex: { value: picture }, uCorner: this.uCorner });
    m.depthTest = m.depthWrite = true; m.transparent = false; m.blending = THREE.NoBlending;
    this.size = m.uniforms.uHintRes.value as THREE.Vector2;
    this.probe = new THREE.Mesh(voyager, m);
    this.probe.frustumCulled = false; this.probe.matrixAutoUpdate = false;
    this.corner.add(this.probe);
    this.eye.position.z = 5;
    this.enter();
  }

  enter(): void { this.strong = 0; this.uDisc.value.set(0, 0, 0); }

  update(h: HintFrame): void {
    const o = h.own;
    // the spiral turns with its own track; a kick's wave runs out through it within the beat
    if (o.onKick) this.strong = 1; else if (o.onBeat) this.strong = 0;
    this.uDisc.value.set((-o.beatPos * Math.PI / 48) % (2 * Math.PI), 1.15 * landing(o.beatPhase * 0.75), this.strong * clamp01(o.beatPhase * 12) * (1 - o.beatPhase) * h.level);

    // Voyager: in from beyond the right edge, then it hangs there and sways
    const come = landing(clamp01((h.level - 0.12) / 0.88)), t = h.t, sway = 0.16 * Math.sin(t * 0.21) + 0.35 * (1 - come);
    this.uCorner.value.set(0.5 * this.size.x / Math.max(1, this.size.y), 0.5, o.onKick ? 1 : this.uCorner.value.z * Math.exp(-h.dt * 6));
    if (h.dt <= 0) this.uCorner.value.z = 0;
    const X = this.x, Y = this.y, Z = this.z.set(-0.62 + 0.10 * Math.sin(t * 0.17), -0.20 + 0.07 * Math.sin(t * 0.13 + 1), 0.76).normalize();
    // its dish looks at us and to the middle, its long boom goes up and out at the corner
    Y.set(-Math.cos(0.62 + sway), -Math.sin(0.62 + sway), 0); Y.addScaledVector(Z, -Y.dot(Z)).normalize(); X.crossVectors(Y, Z);
    const m = this.probe.matrix.makeBasis(X.multiplyScalar(UNIT), Y.multiplyScalar(UNIT), Z.multiplyScalar(UNIT));
    m.setPosition(-REST_X + 0.55 * (1 - come), -REST_Y + 0.012 * Math.sin(t * 0.31) + 0.10 * (1 - come), 0);
    this.probe.matrixWorldNeedsUpdate = true;
    this.draw();
  }

  private draw(): void {
    const r = pageRenderer;
    if (!r) return; // a test: no page, no picture
    const back = r.getRenderTarget(), alpha = r.getClearAlpha(), auto = r.autoClear;
    r.getClearColor(this.clear);
    r.setRenderTarget(this.picture); r.setClearColor(0x000000, 0); r.autoClear = true;
    r.render(this.corner, this.eye);
    r.setRenderTarget(back); r.setClearColor(this.clear, alpha); r.autoClear = auto;
  }
}
