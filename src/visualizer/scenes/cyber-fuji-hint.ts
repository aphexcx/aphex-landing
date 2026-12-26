// Cyber Fuji's hint over another scene (Scene.hint, hints.ts). A lake rises into the lower left corner of the picture, where no
// word reaches (WORDS), and mirrors what is over it; out of it comes the scene's own Fuji, small, its summit white. Now and then
// its crater throws a glowing stone, and that goes into the lake on a bar line of its own track. At the upper right, over the
// highest word, the cherry bough reaches in along the edge, and its petals drift by. As it leaves the bough is drawn back and the
// lake sinks with its mountain.

import * as THREE from 'three';
import { hintMaterial } from '../hints';
import { Hint, HintFrame } from '../scene';
import { clamp01, FAR, Inset, landing, LENS, numbers, ON_SCREEN, PARTS, quads, WORDS } from './hint-parts';

/** What it is made of: the scene's own things (cyber-fuji.ts), filled as its files come in. */
export interface FujiParts {
  mountain: THREE.BufferGeometry; summit: number; span: number;     // its height, the side of its maps
  surf: THREE.Texture; shade: THREE.Texture; moon: readonly number[]; ribs: THREE.Texture;
  wood: THREE.BufferGeometry; limb: number; twigs: THREE.InstancedBufferGeometry; bark: THREE.Texture;
  stone: THREE.BufferGeometry;
}

/** Heights of the picture: how high the summit is, where the lake's far shore lies, where the mountain stands from the left edge, where a stone goes in from there, and where the lake ends. */
const HIGH = 0.072, SHORE = WORDS.low - HIGH - 0.004, STANDS = 0.088, INTO_X = 0.075, INTO_Y = -0.013, ENDS = 0.24;
/** The bough: how large, and those of its thirteen twigs that keep to the limb (the others hang down among the letters). */
const BOUGH = 0.10, TWIGS = [0, 1, 2, 3, 6, 10];
/** Beats of a stone's flight; from one to the next; and until all of its splash is gone. */
const FLIGHT = 3, APART = 16, LIFE = FLIGHT + 4.5;
const PETALS = 34, SPARKS = 130;
/** Half the parts of the screen that the mountain, the bough and the stone are drawn in, and how sharp (pixels a height). */
const PLACE_W = 0.165, PLACE_H = 0.048, BOUGH_W = 0.165, BOUGH_H = 0.06, STONE_R = 0.028, SHARP = 1500;
const FIRE = /* glsl */ `
/** The colour of heat: a dull glow, then orange, then nearly white. */
vec3 hot(float t) { t = max(t, 0.0); return mix(hue(uHintA), vec3(0.85, 0.22, 0.02), 0.84) * 1.8 * min(t, 1.3) + vec3(0.80, 0.55, 0.22) * smoothstep(0.75, 1.9, t); }
`;

const FUJI_VS = /* glsl */ `
varying vec3 vP, vW; varying mat3 vTurn;
void main() { vP = position; vTurn = mat3(unit(modelMatrix[0].xyz), unit(modelMatrix[1].xyz), unit(modelMatrix[2].xyz)); vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
function fujiFS(f: FujiParts): string { return PARTS + ON_SCREEN + FIRE + /* glsl */ `
uniform sampler2D uSurf, uShade, uRibs;   // which way its ground leans (r, b), how hollow it is, its gullies; the moon's light on it; photographed rock
uniform vec2 uCrater;                      // how it glows, and the beat
varying vec3 vP, vW; varying mat3 vTurn;
void main() {
  vec2 uv = vP.xz / ${f.span.toFixed(1)} + 0.5; vec4 s = texture2D(uSurf, uv);
  vec3 n = vec3(s.x * 2.0 - 1.0, 0.0, s.y * 2.0 - 1.0); n.y = sqrt(max(1.0 - dot(n.xz, n.xz), 0.02));
  vec3 rib = texture2D(uRibs, vP.xy / vec2(19.0, 22.0)).rgb; n = unit(n + vec3((rib.x * 2.0 - 1.0) * 0.8, 0.0, 0.0));
  float h = vP.y / ${f.summit.toFixed(1)}, hollow = s.z, rough = vnoise(vP.xz * 0.35), stone = rib.z;
  // the snow lies deeper in the gullies; what stands out steep stays bare
  float snow = smoothstep(-0.02, 0.05, h - 0.52 + (rough - 0.5) * 0.16 + (hollow - 0.5) * 0.42 + (0.5 - stone) * 0.22);
  vec3 room = min(behind(vec2(0.5), 7.0), 1.2), show = min(behind(onScreen(vW), 5.0), 1.6), cool = mix(hue(uHintB), vec3(0.36), 0.45);
  float moon = max(dot(n, vec3(${f.moon.map(function (x) { return x.toFixed(3); }).join(', ')})), 0.0) * texture2D(uShade, uv).r;
  vec3 N = vTurn * n; float edge = clamp(1.0 - abs(N.z), 0.0, 1.0); edge *= edge * edge;
  vec3 light = (cool * 0.15 + room * 0.37) * (0.4 + 0.6 * n.y) * (1.2 - 0.8 * hollow) + (cool * 1.15 + room * 0.9) * moon + show * 0.20;
  vec3 col = mix((cool * 0.13 + 0.015) * (0.4 + 1.2 * stone), vec3(0.95), snow) * light + (show * 0.25 + cool * 0.22) * edge;
  // its lit crater, and a little fire in the gullies under it
  float lip = smoothstep(0.93, 1.02, h);
  col += hot(lip * uCrater.x) + hot(smoothstep(0.35, 0.8, s.w) * smoothstep(0.45, 1.0, h) * uCrater.x * (0.35 + 0.3 * uCrater.y)) * 0.55;
  gl_FragColor = vec4(col, 1.0);
}`; }

const LAKE_VS = /* glsl */ `
uniform vec4 uLake;   // where its far shore is, how much of it there is, where it ends, how wide the picture is (its half)
varying vec2 vP;
void main() {
  vP = vec2(position.x * uLake.w, mix(-0.502, uLake.x, position.y * 0.5 + 0.5));
  gl_Position = uLake.y > 0.0 && uLake.x > -0.5 ? vec4(position.x, vP.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const LAKE_FS = PARTS + FIRE + /* glsl */ `
uniform vec4 uLake;
uniform vec4 uFall;       // the last stone that went in: where, how many beats ago, how much of it there is
uniform sampler2D uFuji;  // the mountain, as it was just drawn
uniform vec4 uFujiAt;     // its middle and half its size
varying vec2 vP;
void main() {
  float d = uLake.x - vP.y, out_ = d / 0.03;
  // what moves on it: slow swell, finer and flatter towards the far shore, and the rings where a stone went in
  vec2 q = vec2(vP.x, 0.5 / (d + 0.05));
  float a = vnoise(vec2(q.x * 26.0 + uHintT * 0.25, q.y * 9.0 + uHintT * 0.9)), b = vnoise(vec2(q.x * 57.0 - uHintT * 0.4, q.y * 17.0 + uHintT * 1.3));
  vec2 bend = vec2(a - 0.5, b - 0.5) * vec2(0.012, 0.020) * (0.25 + out_);
  vec2 to = vec2(vP.x - uFall.x, (vP.y - uFall.y) * 4.2); float r = length(to), ring = 0.0, glow = 0.0;
  if (uFall.w > 0.0) {
    float x = r - 0.015 - 0.055 * uFall.z;
    ring = sin(x * 210.0) * exp(-sq(x / 0.034)) * exp(-uFall.z * 0.55) * uFall.w;
    glow = exp(-r * 15.0) * exp(-uFall.z * 0.9) * uFall.w;
  }
  bend += unit(to) * ring * 0.014;
  // the picture, and the mountain, upside down in it
  vec2 m = vec2(vP.x + bend.x, uLake.x + d * 1.9 + bend.y);
  vec3 sky = behind(m * vec2(0.5 / uLake.w, 1.0) + 0.5, 1.0 + 2.5 * out_); sky = sky / (1.0 + 0.30 * sky);
  vec4 f = texture2D(uFuji, (vec2(vP.x + bend.x * 1.6, uLake.x + 0.006 + d * 2.0 + bend.y) - uFujiAt.xy) / uFujiAt.zw * 0.5 + 0.5);
  if (abs(vP.x + bend.x * 1.6 - uFujiAt.x) > uFujiAt.z) f = vec4(0.0);
  vec3 ink = mix(hue(uHintB), hue(uHintC), 0.5);
  vec3 col = (sky * 0.62 * (1.0 - 0.9 * f.a) + f.rgb * 0.55) * mix(1.0, 0.62, clamp(out_, 0.0, 1.0)) + ink * (0.012 + 0.030 * max(a * b - 0.30, 0.0) * 3.0);
  col += (ink * 0.35 + sky * 0.4) * max(ring, 0.0) + hot(glow * 1.05) * (0.45 + 0.55 * b) * 0.7 * step(0.001, glow);
  // to the right it is thinner and thinner, until there is only the picture
  float k = smoothstep(0.0, 0.015, d) * mix(1.0, 0.0, smoothstep(uLake.z - 0.10, uLake.z, vP.x)) * uLake.y;
  gl_FragColor = vec4(col, 1.0) * k;
}`;

// ---- the bough ----
const WOOD_VS = /* glsl */ `
varying vec3 vN, vW; varying vec2 vUv;
void main() { vUv = uv; vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const BOUGH_LIGHT = PARTS + ON_SCREEN + /* glsl */ `
vec3 falls(vec3 at, vec3 n) {
  vec3 room = min(behind(vec2(0.5), 7.0), 1.2), show = min(behind(onScreen(at), 5.0), 1.6), pale = mix(hue(uHintA), vec3(0.42), 0.55);
  float front = 0.5 + 0.5 * dot(n, vec3(-0.55, -0.10, 0.83)), edge = clamp(1.0 - abs(n.z), 0.0, 1.0);
  return (pale * 0.95 + room * 0.95 + show * 0.55 + 0.06) * front * front + (show * 0.5 + pale * 0.25) * edge * edge * edge;
}
`;
const WOOD_FS = BOUGH_LIGHT + /* glsl */ `
uniform sampler2D uBark;
varying vec3 vN, vW; varying vec2 vUv;
void main() { float l = dot(texture2D(uBark, vUv).rgb, vec3(0.3, 0.55, 0.15)); gl_FragColor = vec4(falls(vW, unit(vN)) * (0.07 + 1.05 * l) * vec3(0.62, 0.50, 0.44), 1.0); }`;
const TWIG_VS = PARTS + /* glsl */ `
attribute vec4 aKind;    // the scan's colours, and how open to the light it lies
attribute vec4 aAt;      // where on the bough this twig sits, its size
attribute vec4 aTurn;    // how it is turned
uniform float uWind;
varying vec3 vN, vW; varying vec4 vK;
void main() {
  float own = fract(aAt.x * 3.17 + aAt.y * 5.31), far = length(position); vec3 p = position;
  // the whole twig nods in the wind, and every petal by itself
  p += far * far * vec3(0.035 * sin(uHintT * 0.9 + own * 40.0) - 0.10 * uWind, 0.03 * uWind, 0.03 * sin(uHintT * 0.7 + own * 60.0));
  p += normal * 0.006 * sin(uHintT * 2.3 + dot(position, vec3(9.0, 7.0, 11.0)) + own * 30.0) * smoothstep(0.4, 0.8, aKind.g);
  vN = mat3(modelMatrix) * turned(aTurn, normal); vK = aKind;
  vec4 w = modelMatrix * vec4(aAt.xyz + turned(aTurn, p) * aAt.w, 1.0); vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const TWIG_FS = BOUGH_LIGHT + /* glsl */ `
varying vec3 vN, vW; varying vec4 vK;
void main() {
  // the photographed colours name the part, the palette gives it its own: white petals, warm buds and stalks, golden threads
  vec4 k = clamp(vK, 0.0, 1.0); vec3 c = k.rgb * k.rgb, warm = mix(hue(uHintA), vec3(0.62, 0.16, 0.18), 0.6); float l = dot(c, vec3(0.3, 0.55, 0.15));
  float red = clamp((c.r - c.g) / max(c.r, 1e-3) * 1.9 - 0.12, 0.0, 1.0), gold = clamp((c.g - c.b) / max(c.g, 1e-3) * 1.5 - 0.35, 0.0, 1.0);
  vec3 alb = mix(vec3(1.0, 0.84, 0.89) * l * 2.6, warm * (0.08 + 2.2 * l), red * 0.85);
  alb = mix(alb, vec3(0.95, 0.72, 0.30) * (0.05 + 1.4 * l), gold * 0.7);
  vec3 n = unit(vN); float from_ = n.z < 0.0 ? 0.82 : 1.0; if (n.z < 0.0) n = -n;      // (petals are thin: from behind the light comes through them)
  gl_FragColor = vec4(alb * falls(vW, n) * from_ * (0.22 + 0.97 * k.a * k.a), 1.0);
}`;

const PETAL_VS = /* glsl */ `
attribute vec4 aOwn;
uniform vec4 uAir;       // how far the wind has taken them; how much of the hint there is; how wide the picture is (its half)
varying vec2 vQ; varying vec4 vHow;
void main() {
  // each has its own way across the picture, from the bough's side down to the left, and turns as it goes
  float size = 0.0085 + 0.0085 * aOwn.w, go = uAir.x * (0.6 + 0.8 * aOwn.z);
  vec2 box = vec2(uAir.z * 2.0 + 0.1, 1.1), p = (fract(vec2(aOwn.x - go, aOwn.y - go * 0.62)) - 0.5) * box;
  p += vec2(sin(uHintT * (0.6 + aOwn.z) + aOwn.w * 40.0), 0.4 * sin(uHintT * (0.9 + aOwn.w) + aOwn.z * 40.0)) * 0.018;
  float a = uHintT * (0.5 + aOwn.z) + aOwn.x * 40.0, lay = uHintT * (0.9 + 0.8 * aOwn.w) + aOwn.y * 40.0;
  vec2 q = position.xy; vQ = q;
  q = vec2(q.x * (0.30 + 0.70 * abs(cos(lay))), q.y) * size;                                 // (it tumbles: now its face, now its edge)
  p += vec2(cos(a) * q.x - sin(a) * q.y, sin(a) * q.x + cos(a) * q.y);
  float free = smoothstep(0.22, 0.52, length(p * vec2(0.62, 1.0)));                            // few cross the middle
  vHow = vec4(smoothstep(aOwn.w * 0.8, aOwn.w * 0.8 + 0.2, uAir.y) * (0.12 + 0.88 * free), cos(lay), aOwn.z, size);
  gl_Position = vHow.x > 0.0 ? vec4(p.x / uAir.z, p.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const PETAL_FS = PARTS + /* glsl */ `
varying vec2 vQ; varying vec4 vHow;
void main() {
  // a petal: narrow where it held on, round, with a notch at its end
  float w = 0.80 * sqrt(max(1.0 - sq((vQ.y - 0.12) / 0.86), 0.0)) * (0.62 + 0.38 * smoothstep(-0.9, 0.35, vQ.y)), px = 1.2 / (uHintRes.y * vHow.w);
  float d = max(abs(vQ.x) - w, (vQ.y - 0.74 - 0.55 * abs(vQ.x)) * 0.8), on = smoothstep(px, -px, d) * vHow.x;
  vec2 uv = gl_FragCoord.xy / uHintRes;
  vec3 show = min(behind(uv, 5.0), 1.6), room = min(behind(vec2(0.5), 7.0), 1.2), pale = mix(hue(uHintA), vec3(0.42), 0.55);
  float lit = 0.45 + 0.55 * abs(vHow.y), fold = 1.0 - 0.35 * exp(-sq(vQ.x / 0.10)) * smoothstep(0.7, -0.6, vQ.y);
  vec3 col = vec3(1.0, 0.82, 0.88) * (pale * 0.72 + room * 0.75 + show * 0.55 + 0.03) * lit * fold * mix(0.75, 1.05, smoothstep(-0.8, 0.6, vQ.y));
  gl_FragColor = vec4(col, 0.94) * on;
}`;

// ---- the stone, and what it leaves in the air ----
const STONE_VS = /* glsl */ `
attribute vec4 aRock;
varying vec3 vN, vW; varying vec2 vR;
void main() { vN = mat3(modelMatrix) * normal; vR = aRock.xy; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const STONE_FS = PARTS + ON_SCREEN + FIRE + /* glsl */ `
uniform float uHeat;
varying vec3 vN, vW; varying vec2 vR;
void main() {
  vec3 n = unit(vN), show = min(behind(onScreen(vW), 5.0), 1.6);
  float rim = clamp(1.0 - abs(n.z), 0.0, 1.0); rim *= rim * rim;
  // it cools from its ridges in: the hollows glow last
  float e = uHeat * 1.20 + vR.y * 2.4 - 1.50;
  gl_FragColor = vec4((show * 0.25 + 0.05) * (0.10 + 1.1 * vR.x * vR.x) * (0.6 + 0.4 * n.y) + hot(e) * smoothstep(0.0, 0.4, e) + hot(0.8 * rim * (0.4 + uHeat)), 1.0);
}`;
const SPARK_VS = PARTS + /* glsl */ `
attribute vec4 aOwn;
uniform vec4 uStone;     // beats since it was thrown, how much of it there is, seconds a beat
uniform vec4 uFrom, uTo; // the crater and the place in the lake; how high its way bulges
varying vec2 vQ; varying vec3 vK;
void main() {
  bool wet = aOwn.z > 0.55; float puff = step(0.88, fract(aOwn.x * 7.13 + aOwn.y * 3.7)), at = wet ? 1.0 : aOwn.w;
  float s = (uStone.x - at * ${FLIGHT.toFixed(1)}) * uStone.z, life = 0.0, size = 0.0; vec2 v = vec2(0.0);
  vec2 p = mix(uFrom.xy, uTo.xy, at) + vec2(0.0, uFrom.z * 4.0 * at * (1.0 - at));
  if (s > 0.0) {
    if (wet) {
      // the splash: half of it a column, half a crown; and a little steam
      float side = aOwn.x * 2.0 - 1.0; bool jet = aOwn.y > 0.5;
      v = puff > 0.5 ? vec2(0.03 * side, 0.05 + 0.03 * aOwn.w) : jet ? vec2(0.030 * side, 0.12 + 0.17 * aOwn.w) : vec2(0.15 * side, 0.09 + 0.09 * aOwn.w * (1.0 - side * side));
      p += v * s - vec2(0.0, puff > 0.5 ? 0.0 : 0.20 * s * s); v.y -= puff > 0.5 ? 0.0 : 0.40 * s;
      life = clamp(1.0 - s / mix(1.15, 1.9, puff), 0.0, 1.0) * smoothstep(0.0, 0.10, s) * (puff > 0.5 ? 1.0 : smoothstep(-0.012, 0.0, p.y - uTo.y));
      size = mix(0.0016 + 0.0022 * aOwn.w * aOwn.w, 0.016 + 0.022 * s, puff);
    } else {
      // the embers along its way
      p += (vec2(fract(aOwn.x * 9.0), fract(aOwn.y * 9.0)) - 0.5) * (0.014 + 0.05 * s) - vec2(0.0, 0.03 * s * s);
      v = (uTo.xy - uFrom.xy) * 0.25; life = exp(-s * 2.4) * smoothstep(0.0, 0.05, s); size = mix(0.0014 + 0.0018 * aOwn.w, 0.008 + 0.02 * s, puff);
    }
  }
  life *= uStone.y; vQ = position.xy; vK = vec3(life, puff, wet ? 1.0 : 0.0);
  vec2 way = puff > 0.5 ? vec2(0.0, 1.0) : unit(v + vec2(1e-5, 0.0));
  p += way * position.y * (size + (puff > 0.5 ? 0.0 : length(v) * 0.018)) + vec2(way.y, -way.x) * position.x * size;
  gl_Position = life > 0.004 ? vec4(p.x * 2.0 * uHintRes.y / uHintRes.x, p.y * 2.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const SPARK_FS = PARTS + FIRE + /* glsl */ `
varying vec2 vQ; varying vec3 vK;
void main() {
  float r = dot(vQ, vQ), d = max(exp(-r * 3.2) - 0.041, 0.0);
  vec3 show = min(behind(gl_FragCoord.xy / uHintRes, 5.0), 1.2);
  if (vK.y > 0.5) gl_FragColor = vec4((show * 0.35 + 0.02 + hot(0.22 * vK.x)) * d * vK.x * 0.5, d * vK.x * 0.35);
  else gl_FragColor = vec4((hot(1.45 * vK.x) * 1.5 + (show * 0.5 + 0.06) * vK.z * vK.x) * d, 0.0);
}`;

export class CyberFujiHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private place = new Inset(2 * PLACE_W * SHARP, 2 * PLACE_H * SHARP);
  private branch = new Inset(2 * BOUGH_W * SHARP, 2 * BOUGH_H * SHARP);
  private thrown = new Inset(2 * STONE_R * SHARP, 2 * STONE_R * SHARP);
  private uFujiAt = { value: new THREE.Vector4(0, 0, PLACE_W, PLACE_H) };
  private fuji: THREE.Mesh;
  private bough = new THREE.Group();
  private stone: THREE.Mesh;
  private uCrater = { value: new THREE.Vector2() };
  private uLake = { value: new THREE.Vector4(-1, 0, 0, 1) };
  private uFall = { value: new THREE.Vector4() };
  private uAir = { value: new THREE.Vector4(0, 0, 1, 0) };
  private uWind = { value: 0 };
  private uHeat = { value: 0 };
  private uStone = { value: new THREE.Vector4(0, 0, 0.43, 0) };
  private uFrom = { value: new THREE.Vector4() };
  private uTo = { value: new THREE.Vector4() };
  private fresh = true;
  private up = 1;           // how far the lake has come up since the scene's own mountain has gone, 0 to 1
  private age = LIFE;       // beats since the last stone was thrown
  private calm = 0;         // beats until the next one
  private heat = 0;         // of the crater
  private gust = 0;
  private size: THREE.Vector2;

  constructor(f: FujiParts) {
    const scale = HIGH / f.summit;
    this.fuji = this.place.add(f.mountain, FUJI_VS, fujiFS(f), { uSurf: { value: f.surf }, uShade: { value: f.shade }, uRibs: { value: f.ribs }, uCrater: this.uCrater });
    this.fuji.scale.setScalar(scale); this.fuji.rotation.x = 0.055;
    const twigs = new THREE.InstancedBufferGeometry(), at = f.twigs.getAttribute('aAt') as THREE.InstancedBufferAttribute, turn = f.twigs.getAttribute('aTurn') as THREE.InstancedBufferAttribute;
    const some = function (a: THREE.InstancedBufferAttribute): THREE.InstancedBufferAttribute {
      return new THREE.InstancedBufferAttribute(Float32Array.from({ length: TWIGS.length * 4 }, function (_, i) { return a.getComponent(TWIGS[i >> 2], i % 4); }), 4);
    };
    twigs.setAttribute('aAt', some(at)); twigs.setAttribute('aTurn', some(turn));
    twigs.instanceCount = TWIGS.length;
    const limb = new THREE.BufferGeometry();                                    // (its branches carry the twigs that hang)
    for (const k of Object.keys(f.wood.attributes)) limb.setAttribute(k, f.wood.getAttribute(k));
    limb.setIndex(Array.from(f.wood.index!.array.slice(0, f.limb)));
    const blossom = this.branch.add(twigs, TWIG_VS, TWIG_FS, { uWind: this.uWind }), wood = this.branch.add(limb, WOOD_VS, WOOD_FS, { uBark: { value: f.bark } });
    for (const m of [blossom, wood]) (m.material as THREE.ShaderMaterial).side = THREE.DoubleSide;
    this.bough.add(wood, blossom);
    this.branch.scene.add(this.bough);
    this.share = function (): void {        // (the scan comes in with the scene's files, into the scene's own twigs)
      if (twigs.index || !f.twigs.index) return;
      for (const k of ['position', 'normal', 'aKind']) twigs.setAttribute(k, f.twigs.getAttribute(k));
      twigs.setIndex(f.twigs.index);
    };
    this.stone = this.thrown.add(f.stone, STONE_VS, STONE_FS, { uHeat: this.uHeat });

    const rnd = numbers(3776), own = function (n: number): Float32Array { return Float32Array.from({ length: n * 4 }, rnd); };
    const add = (g: THREE.InstancedBufferGeometry, vs: string, fs: string, u: { [name: string]: THREE.IUniform }): THREE.Mesh => {
      const m = new THREE.Mesh(g, hintMaterial(vs, fs, u));
      m.frustumCulled = false;
      return m;
    };
    const lake = add(quads(1), LAKE_VS, LAKE_FS, { uLake: this.uLake, uFall: this.uFall, uFuji: { value: this.place.picture.texture }, uFujiAt: this.uFujiAt });
    const sparks = add(quads(SPARKS, { aOwn: [own(SPARKS), 4] }), SPARK_VS, SPARK_FS, { uStone: this.uStone, uFrom: this.uFrom, uTo: this.uTo });
    const petals = add(quads(PETALS, { aOwn: [own(PETALS), 4] }), PETAL_VS, PETAL_FS, { uAir: this.uAir });
    [lake, this.place.lay, sparks, this.thrown.lay, this.branch.lay, petals].forEach((m, i) => { m.renderOrder = i; this.scene.add(m); });
    this.size = (lake.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    this.enter();
  }
  private share: () => void;

  enter(): void {
    this.fresh = true; this.age = LIFE; this.calm = 3; this.heat = 0; this.gust = 0; this.uWind.value = 0;
    this.uAir.value.x = 0; this.uStone.value.set(0, 0, 0.43, 0); this.uFall.value.set(0, 0, 0, 0);
  }

  update(h: HintFrame): void {
    this.share();
    const o = h.own, beats = h.dt * o.bpm / 60, wide = 0.5 * this.size.x / Math.max(1, this.size.y);
    // the lake rises, and the mountain out of it
    if (this.fresh) { this.up = h.side === 'leaving' && h.dt > 0 ? -0.5 : 1; this.fresh = false; }     // (four beats: the scene's own mountain is still going out)
    this.up = Math.min(1, this.up + beats / 8);
    const rise = landing(h.level * 1.05) * landing(this.up), shore = SHORE - (HIGH + 0.10) * (1 - rise), x = -wide + STANDS;
    this.uLake.value.set(shore, clamp01(h.level / 0.08), ENDS - wide, wide);
    this.uFujiAt.value.x = x; this.uFujiAt.value.y = shore - 0.011 + PLACE_H;
    this.fuji.position.set(x, shore, -FAR);

    // a stone: thrown on the second beat of a bar, so that it goes into the lake as the next one begins; then it flies, whatever is cued
    this.calm -= beats; this.age = Math.min(LIFE, this.age + beats);
    if (o.onBeat && o.beatInBar === 1 && this.calm <= 0.5 && h.level > 0.35) { this.age = o.beatPhase; this.calm = APART; }
    const age = this.age, s = this.uStone.value.set(age, age < LIFE ? clamp01(h.level * 2.5) : 0, 60 / Math.max(60, o.bpm), 0), sinks = Math.max(0, age - FLIGHT);
    const u = clamp01(s.x / FLIGHT), y0 = shore + HIGH, y1 = shore + INTO_Y, bulge = 0.030;
    this.uFrom.value.set(x, y0, bulge, 0); this.uTo.value.set(x + INTO_X, y1, 0, 0);
    const at = this.stone.position.set(x + INTO_X * u, y0 + (y1 - y0) * u + bulge * 4 * u * (1 - u) - 0.03 * sinks, -FAR);
    this.stone.scale.setScalar(0.007 + 0.013 * u);
    this.stone.rotation.set(0.7 + 2.1 * s.x, 0.4 + 1.3 * s.x, 0.3 * s.x);
    this.uHeat.value = 1.15 - 0.45 * u;
    this.uFall.value.set(x + INTO_X, y1, Math.max(0, s.x - FLIGHT), s.x >= FLIGHT ? s.y : 0);
    this.heat += ((age < 1.5 ? 1.25 : 0.42) - this.heat) * (1 - Math.exp(-h.dt * (age < 1.5 ? 14 : 1.6)));
    this.uCrater.value.set(this.heat, clamp01(o.low) * Math.exp(-3 * o.beatPhase));

    // the bough reaches in from the corner; a breath of wind on every fourth bar line moves it and takes the petals along
    if (o.onBar && o.bar % 4 === 0) this.gust = 1;
    this.gust *= Math.exp(-h.dt * 0.8);
    this.uWind.value += (this.gust - this.uWind.value) * (1 - Math.exp(-h.dt * 2.5));
    const come = landing(clamp01(h.level * 1.15 - 0.10)), away = 1 - come;
    this.bough.scale.setScalar(BOUGH);
    this.bough.position.set(wide - 3.8 * BOUGH + 0.45 * away + 0.004 * Math.sin(h.t * 0.5), WORDS.top - 0.68 * BOUGH + 0.12 * away + 0.002 * Math.sin(h.t * 0.37 + 1), -FAR);
    this.bough.rotation.z = -0.10 + 0.012 * Math.sin(h.t * 0.41) + 0.03 * this.uWind.value;
    this.uAir.value.set(this.uAir.value.x + h.dt * (0.030 + 0.075 * this.uWind.value), h.level, wide, 0);
    const seen = clamp01(h.level / 0.08);
    this.place.draw(x - PLACE_W, this.uFujiAt.value.y - PLACE_H, 2 * PLACE_W, 2 * PLACE_H, LENS, seen);
    this.branch.draw(wide - 0.125 - BOUGH_W, WORDS.top + 0.03 - BOUGH_H, 2 * BOUGH_W, 2 * BOUGH_H, LENS, seen);
    this.thrown.draw(at.x - STONE_R, at.y - STONE_R, 2 * STONE_R, 2 * STONE_R, LENS, h.dt <= 0 && h.t <= 0 ? 1 : s.y * clamp01(age * 1.8) * clamp01(1 - sinks / 0.5));   // (the warm-up sees one too)
  }
}
