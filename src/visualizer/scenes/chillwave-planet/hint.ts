// Chillwave Planet's hint over another scene (Scene.hint, hints.ts): the man in NASA's spacesuit floats in at the upper right,
// small, and the picture that is on the screen stands in his gold visor. In the lower left corner a little moon turns, its
// real rocks hop on every beat of its own track, higher on the bar line, and a thin ring stands round it. As it leaves, he
// drifts up and away and the moon sinks.
//
// Both are solid things, each drawn into a picture of its own part of the screen first (Inset, hint-parts.ts).

import * as THREE from 'three';
import { hintMaterial } from '../../hints';
import { Hint, HintFrame } from '../../scene';
import { clamp01, Inset, landing, numbers, PARTS, quads, Travel } from '../hint-parts';
import { BUMPED, inside, MAN_VS } from './near';

type Uni = Record<string, THREE.IUniform>;
/** The eye looks from this far at both: there a unit is a height of the picture. */
const FAR = 6;
/** The moon: its radius, and its middle from the lower left corner. */
const R = 0.50, MOON_X = 0.035, MOON_Y = -0.345;
/** The rocks on it: how many, all the way round, how many of them stand in the picture at most, and how far it turns in a beat. */
const ROCKS = 17, NEAR = 8, TURN = 2 * Math.PI / 288;
/** The parts of the screen the two stand in. */
const MAN_W = 0.42, MAN_H = 0.46, MOON_W = 0.54, MOON_H = 0.33;

// The light on them is the picture's: what glows in the middle lights them from there, with a little of its own for a dark one
const LIGHT = PARTS + BUMPED + /* glsl */ `
vec3 lit(vec3 n, vec3 L, vec3 V) {
  vec3 room = min(behind(vec2(0.5), 7.0), 2.5), show = min(behind(vec2(0.48, 0.52), 5.0), 3.5);
  vec3 lamp = room * 0.65 + show * 0.55 + 0.46 * mix(vec3(1.0), hue(uHintA) * 2.2, 0.35);
  float s = max(dot(n, L), 0.0), wide = clamp(dot(n, L) * 0.7 + 0.3, 0.0, 1.0), rim = pow(clamp(1.0 + dot(n, V), 0.0, 1.0), 3.0);
  return lamp * (1.25 * s + 0.22 * wide * wide) + (room * 0.22 + 0.012) * (0.5 + 0.5 * n.y) + hue(uHintB) * (0.05 + 0.55 * rim);
}
`;
const SOLID_VS = /* glsl */ `
varying vec3 vPos, vN, vObj; varying vec2 vT;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vPos = w.xyz; vObj = position; vT = uv; vN = mat3(modelMatrix) * normal; gl_Position = projectionMatrix * viewMatrix * w; }`;

const MAN_FS = LIGHT + /* glsl */ `
uniform sampler2D uSkin, uSkinN;
varying vec3 vPos, vN, vObj; varying vec2 vT;
void main() {
  vec3 V = unit(vPos); float root = texture2D(uSkin, vT).r; vec2 b = texture2D(uSkinN, vT).rg * 2.0 - 1.0;
  vec3 n = bumped(unit(vN), vPos, vT, vec2(b.x, -b.y)); if (dot(n, V) > 0.2) n = -n;
  root = mix(root, 0.27 + 0.70 * root, smoothstep(0.05, 0.16, root));      // (the dust on the cloth is grey, not soot)
  vec3 col = (0.018 + root * root) * lit(n, unit(vec3(-0.75, -0.10, 0.62)), V) * 1.15;
  col *= 0.30 + 0.70 * smoothstep(-0.55, 0.45, dot(n, unit(vec3(-0.75, -0.10, 0.62))));   // one side of him is in the dark
  col /= 1.0 + 0.5 * max(col.r, max(col.g, col.b));                        // white cloth in full light keeps its folds
  if (!gl_FrontFacing) col *= 0.06;                                        // inside a sleeve it is dark
  gl_FragColor = vec4(col, 1.0);
}`;
const VISOR_FS = LIGHT + /* glsl */ `
varying vec3 vPos, vN, vObj; varying vec2 vT;
void main() {
  vec3 V = unit(vPos), n = unit(vN); if (dot(n, V) > 0.0) n = -n;
  vec3 r = unit(reflect(V, n)), gold = vec3(1.0, 0.66, 0.24); float edge = pow(clamp(1.0 + dot(V, n), 0.0, 1.0), 4.0);
  // the picture on the screen, the whole of it, bent round the dome as a mirror shows it; a small lamp above
  vec2 q = (vObj.xy - vec2(0.0, 0.66)) / vec2(0.165, 0.125);                 // -1..1 over the dome
  vec3 see = behind(vec2(0.5) + vec2(-0.46, 0.50) * q * (0.78 + 0.30 * dot(q, q)), 2.0); see = see / (1.0 + 0.35 * see);
  see = mix(see, vec3(lum(see)), 0.25);
  vec3 col = see * mix(gold, vec3(1.0), edge) * 2.4 + gold * (0.050 + 0.10 * clamp(q.y + 0.5, 0.0, 1.0) + 1.6 * smoothstep(0.985, 0.998, dot(r, unit(vec3(-0.45, 0.55, 0.70)))));
  col += mix(hue(uHintB), hue(uHintA), 0.55) * gold * edge * 1.6;
  gl_FragColor = vec4(min(col, 8.0), 1.0);
}`;
const ROCK_FS = LIGHT + /* glsl */ `
uniform sampler2D uSkin, uSkinN;
uniform vec4 uMoon;   // the moon's middle, its radius
varying vec3 vPos, vN, vObj; varying vec2 vT;
void main() {
  vec3 V = unit(vPos); float skin = texture2D(uSkin, vT).r; vec2 b = texture2D(uSkinN, vT).rg * 2.0 - 1.0;
  vec3 n = bumped(unit(vN), vPos, vT, vec2(b.x, -b.y) * 1.25);
  float high = length(vPos - uMoon.xyz) - uMoon.w;                           // dark where it lies in the soil
  vec3 col = stoneOf(skin) * 0.95 * mix(vec3(1.0), 0.35 + 2.0 * hue(uHintB), 0.35) * lit(n, unit(vec3(0.86, 0.46, 0.10)), V) * mix(0.30, 1.0, smoothstep(-0.004, 0.022, high)) * 1.25;
  gl_FragColor = vec4(col, 1.0);
}`;
const GROUND_VS = /* glsl */ `
varying vec3 vPos, vN, vObj;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vPos = w.xyz; vObj = position; vN = mat3(modelMatrix) * position; gl_Position = projectionMatrix * viewMatrix * w; }`;
const GROUND_FS = LIGHT + /* glsl */ `
uniform sampler2D uSkin, uSkinN;
uniform vec4 uShade[${NEAR}];   // each rock in the picture: the way to it from the middle, how large; 0: there are no more
varying vec3 vPos, vN, vObj;
/** A bowl with a rim in some of the cells: how much the ground leans there, in its two directions. */
vec2 bowls(vec2 q, float n, float seed) {
  vec2 g = q * n, id = floor(g), f = fract(g) - 0.5 - 0.35 * (vec2(hash21(id + seed), hash21(id + seed + 3.3)) - 0.5);
  float r = 0.12 + 0.22 * hash21(id + seed + 7.7), d = length(f) / r;
  return f / r * (smoothstep(1.0, 0.55, d) * 1.1 - 1.2 * smoothstep(0.80, 0.98, d) * smoothstep(1.35, 1.0, d)) * step(0.45, hash21(id + seed + 5.1));
}
void main() {
  vec3 V = unit(vPos), o = unit(vObj), N = unit(vN);
  // the soil lies on it in bands round the axis we look along: that one's ends are out of the picture
  float a = atan(o.y, o.x + (o.x == 0.0 ? 1e-6 : 0.0)); vec2 q = vec2(a * 2.0690, asin(clamp(o.z, -1.0, 1.0)) * 2.0);
  vec2 b = texture2D(uSkinN, q).rg * 2.0 - 1.0, k = bowls(q, 2.6, 1.0) * 0.75 + bowls(q + 7.3, 6.0, 4.0) * 0.60 + b * vec2(1.1, -1.1);
  vec3 e = unit(cross(vec3(0.0, 0.0, 1.0), N)), u = cross(N, e), n = unit(N - e * k.x * 0.8 - u * k.y * 0.8);
  float shade = 1.0;
  for (int i = 0; i < ${NEAR}; i++) { vec4 s = uShade[i]; if (s.w <= 0.0) break; shade *= 1.0 - 0.75 * smoothstep(1.25, 0.35, length(N - s.xyz) / s.w); }
  vec3 L = unit(vec3(0.90, 0.34, -0.04)), base = stoneOf(texture2D(uSkin, q).r) * 0.62 * mix(vec3(1.0), 0.35 + 2.0 * hue(uHintB), 0.22);
  float day = smoothstep(-0.05, 0.75, dot(N, L));                              // low light: it falls off round the ball, and every bowl shows
  gl_FragColor = vec4(base * lit(n, L, V) * shade * (0.05 + 0.95 * day * day) * 1.7, 1.0);
}`;

const RING_VS = /* glsl */ `
varying vec2 vP;
uniform vec4 uRing;   // the moon's middle; how far round the ring has turned; how much of it is drawn
void main() {
  vP = position.xy * 1.08;
  vec2 at = uRing.xy + vP;
  gl_Position = uHint > 0.0 ? vec4(at.x * 2.0 * uHintRes.y / uHintRes.x, at.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const RING_FS = PARTS + /* glsl */ `
uniform vec4 uRing;
varying vec2 vP;
void main() {
  // it lies aslant: an ellipse about the moon
  vec2 q = mat2(0.940, 0.342, -0.342, 0.940) * vP / vec2(1.0, 0.86) / ${(R / 0.62).toFixed(4)}; float r = length(q), a = atan(q.y, q.x + (q.x == 0.0 ? 1e-6 : 0.0));
  float in_ = smoothstep(0.735, 0.740, r) * smoothstep(0.792, 0.787, r);
  if (in_ <= 0.0) { gl_FragColor = vec4(0.0); return; }
  // fine grooves, a gap, and grains of ice that run round with it
  float x = (r - 0.738) / 0.052, g = 0.25 + 0.75 * vnoise(vec2(x * 15.0, 3.0)), gap = 1.0 - 0.9 * smoothstep(0.060, 0.030, abs(x - 0.62));
  vec2 c = vec2((a - uRing.z) * 95.0, x * 7.0), id = floor(c), f = fract(c) - 0.5; float h = hash21(vec2(mod(id.x, 597.0), id.y));
  float big = fract(h * 17.0), grain = smoothstep(0.12 + 0.28 * big * big, 0.02, length(f)) * step(0.90, h) * (0.25 + 0.9 * big * big);
  float sweep = smoothstep(0.0, 0.30, uRing.w - (1.75 - a) / 2.6);            // it is drawn from the left edge round to the foot
  vec3 A = mix(hue(uHintA), vec3(0.36), 0.35), B = hue(uHintB);
  float k = in_ * gap * sweep;
  gl_FragColor = vec4((mix(B, A, clamp(x, 0.0, 1.0)) * g * (0.62 + 0.35 * uHintBeat) + A * grain * 1.2) * k, (0.15 + 0.5 * hold(gl_FragCoord.xy / uHintRes, 0.35)) * g * k);
}`;

/** One of the scene's scans: its shape, and its pictures. */
export interface Scan { shape: THREE.BufferGeometry; face: Uni }

export class ChillwaveHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private uRing = { value: new THREE.Vector4() };
  private uMoon = { value: new THREE.Vector4(0, 0, -FAR, R) };
  private uShade = { value: Array.from({ length: NEAR }, function () { return new THREE.Vector4(); }) };
  private uLimbs = { value: new THREE.Vector4() };
  private uArms = { value: new THREE.Vector2() };
  private above = new Inset(610, 670);     // where he floats
  private below = new Inset(900, 520);     // where the moon turns
  private man = new THREE.Group();
  private ground: THREE.Mesh;
  private rocks: { o: THREE.Mesh; at: number; z: number; size: number; tilt: number }[] = [];
  private hop = 0;                         // how high the rocks hop on this beat
  private size: THREE.Vector2;
  private way = new THREE.Vector3();
  private travel = new Travel();

  /** The scene's own: the suit, its visor and the suit's pictures; two rocks; the soil's pictures. */
  constructor(worn: { suit: THREE.BufferGeometry; visor: THREE.BufferGeometry; dress: Uni }, scans: Scan[], soil: Uni) {
    const ring = new THREE.Mesh(quads(1), hintMaterial(RING_VS, RING_FS, { uRing: this.uRing }));
    ring.frustumCulled = false; this.below.lay.renderOrder = 1; this.above.lay.renderOrder = 2;
    this.scene.add(ring, this.below.lay, this.above.lay);
    this.size = (ring.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    const limbs = { uLimbs: this.uLimbs, uArms: this.uArms, uFeet: { value: new THREE.Vector2() } };
    const suit = this.above.add(worn.suit, inside(MAN_VS), inside(MAN_FS), Object.assign({}, worn.dress, limbs)), visor = this.above.add(worn.visor, inside(MAN_VS), inside(VISOR_FS), limbs);
    for (const m of [suit, visor]) (m.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
    this.man.add(suit, visor);
    this.above.scene.add(this.man);
    this.ground = this.below.add(new THREE.SphereGeometry(1, 128, 96), inside(GROUND_VS), inside(GROUND_FS), Object.assign({ uShade: this.uShade }, soil));
    const r = numbers(271);
    for (let i = 0; i < ROCKS; i++) {
      const s = scans[i % scans.length];
      this.rocks.push({
        o: this.below.add(s.shape, inside(SOLID_VS), inside(ROCK_FS), Object.assign({ uMoon: this.uMoon }, s.face)),
        at: (i + 0.55 * (r() - 0.5)) * 2 * Math.PI / ROCKS, z: 0.06 + 0.40 * r(), size: 0.024 + 0.030 * r() * r() + (i % 4 === 1 ? 0.034 : 0), tilt: r() * 6.28,
      });
    }
    this.enter();
  }

  enter(): void { this.hop = 0; this.travel.enter(); }

  update(h: HintFrame): void {
    this.travel.go(h);
    const o = h.own, t = h.t, b = this.travel.at, wide = 0.5 * this.size.x / Math.max(1, this.size.y);
    // the moon comes up out of the corner, and turns at its own track's tempo
    const up = landing(h.level * 1.6), mx = -wide + MOON_X - 0.10 * (1 - up), my = -0.5 + MOON_Y - 0.34 * (1 - up), turn = -(b * TURN) % (2 * Math.PI);
    this.uMoon.value.set(mx, my, -FAR, R);
    this.ground.position.set(mx, my, -FAR); this.ground.scale.setScalar(R); this.ground.rotation.z = turn;
    // the rocks: all of them up on the beat, down again before the next one
    if (o.onBeat) this.hop = o.onBar ? 1 : o.onKick ? 0.62 : 0.4;
    let seen = 0;
    for (let i = 0; i < ROCKS; i++) {
      const k = this.rocks[i], flat = Math.sqrt(1 - k.z * k.z), w = this.way.set(Math.cos(k.at + turn) * flat, Math.sin(k.at + turn) * flat, k.z);
      k.o.visible = my + w.y * R > -0.62 && mx + w.x * R > -wide - 0.12;
      const x = clamp01(o.beatPhase * (1.12 + 0.25 * (i % 3))), air = this.hop * 4 * x * (1 - x) * (0.022 + 0.45 * k.size) * clamp01(h.level * 3), lift = R + k.size * 0.42 + air;
      k.o.position.set(mx + w.x * lift, my + w.y * lift, -FAR + w.z * lift);
      k.o.scale.setScalar(k.size); k.o.rotation.set(k.tilt, k.tilt * 1.7, turn + k.at);
      // its shade lies beside it, away from the light
      if (k.o.visible && seen < NEAR) { const s = k.size / R * 1.25; w.x -= 0.35 * s; w.y -= 0.25 * s; w.z -= 0.1 * s; w.normalize(); this.uShade.value[seen++].set(w.x, w.y, w.z, s); }
    }
    for (; seen < NEAR; seen++) this.uShade.value[seen].set(0, 0, 0, 0);
    this.uRing.value.set(mx, my, (-b * TURN * 2.5) % (2 * Math.PI), 1.3 * clamp01((h.level - 0.22) / 0.6));
    this.below.draw(-wide, -0.5, MOON_W, MOON_H, 1 / FAR, clamp01(h.level * 20));

    // the man: from beyond the corner, turning toward us as he comes; then he hangs there and sways
    const come = landing((h.level - 0.06) / 0.52), off = 1 - come;
    this.man.position.set(wide - 0.185 + 0.34 * off + 0.006 * Math.sin(t * 0.23 + 1), 0.275 + 0.20 * off + 0.009 * Math.sin(t * 0.37), -FAR);
    this.man.scale.setScalar(0.160);
    this.man.rotation.set(0.12 + 0.10 * Math.sin(t * 0.17), -0.72 + 2.2 * off + 0.16 * Math.sin(t * 0.11), 0.50 + 0.12 * Math.sin(t * 0.13 + 2) - 0.6 * off, 'ZXY');
    this.uLimbs.value.set(0.42 + 0.12 * Math.sin(t * 0.43), 0.86 + 0.12 * Math.sin(t * 0.37 + 2), 0.78 + 0.16 * Math.sin(t * 0.43 + 0.9), 1.18 + 0.14 * Math.sin(t * 0.37 + 3));
    this.uArms.value.set(-0.34 + 0.12 * Math.sin(t * 0.33 + 1), 0.52 + 0.13 * Math.sin(t * 0.29));
    this.above.draw(wide - MAN_W, 0.5 - MAN_H, MAN_W, MAN_H, 1 / FAR, clamp01(come * 6));
  }
}
