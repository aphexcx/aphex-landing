// Machine's hint over another scene (Scene.hint, hints.ts): the reactor closes round the picture. The shaft's nearest ring of
// machined blocks looks in at the rim of the frame, most of it in the corners, each block pushed home in its own time; its
// lamps and panels come on one after another, a step on every beat; the ring clicks round a notch on the bar, as the
// scene's rings do. Now and then a shower of sparks where the metal grinds, on the kick of its own track, and a breath of
// steam. As it leaves the lamps go out one by one, the blocks draw back, and the hot metal cools.
//
// Units: half the height of the picture is 1. The ring is seen from its axis, so a block shows two of its sides: the end that
// faces us, and foreshortened the side that faces the axis, with the panel. Both can be worked out for a pixel without a
// step of marching, and every edge is as soft as a pixel: what is drawn over the picture has no multisampling. The metal is
// lit by the picture itself, so it belongs to a bright one as well as to a dark one.

import * as THREE from 'three';
import { hintMaterial, hintQuad } from '../hints';
import { Hint, HintFrame } from '../scene';

/** Blocks in the ring; no lamp of two neighbours comes on after the other (BLOCKS and STRIDE have no divisor in common). */
export const BLOCKS = 20;
const STRIDE = 7;
/** Showers of sparks at once, and the sparks in one. */
const SHOWERS = 2, SPARKS = 110;
/** Beats between two showers at least, and between two breaths of steam. */
const REST_SPARKS = 7, REST_STEAM = 18;

function c01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }

/** The colours of the show on the screen as the scene takes them: at full strength, and with their light held back. */
const TINT = /* glsl */ `
vec3 hueOf(vec3 c) { return c / max(max(c.r, max(c.g, c.b)), 0.02); }
vec3 normCol(vec3 c) { vec3 n = hueOf(c); return n * min(1.0, 0.36 / max(lum(n), 0.01)); }
/** Hot metal, 0 cold to 1: a deep red that brightens to orange, never to white. */
vec3 ember(float x) { float y = 1.0 - exp(-max(x, 0.0) * 1.6); y *= y; return vec3(1.0, 0.055, 0.008) * y * 0.20 + vec3(1.0, 0.30, 0.05) * y * y * y * 0.42; }
`;

const RING_FS = TINT + /* glsl */ `
#define N ${BLOCKS.toFixed(1)}
uniform vec4 uRing;     // how far it has clicked round, how many lamps are lit, how hot the metal is, the beats (for what moves on a panel)
uniform vec3 uSound;    // the hint's own track, eased
const float RIN = 6.0, DEEP = 1.72, FOCUS = 7.95;   // the shaft: its inner radius, how deep a block is, the lens
/** What a block is like: four numbers of its own. */
vec4 own(float k) { return vec4(hash21(vec2(k, 3.7)), hash21(vec2(k, 11.3)), hash21(vec2(k, 23.9)), hash21(vec2(k, 41.1))); }
/** How far in the block's inner side stands at x across it (0 its panel, over 0 what stands up from it), and how it is cut there. */
float standsUp(float x, vec4 h, float w, out float edge) {
  float a = abs(x) / w, lip = smoothstep(0.76, 0.775, a) * (1.0 - smoothstep(0.985, 1.0, a));
  edge = min(abs(a - 0.77), abs(a - 0.99));
  float y = 0.25 * lip;
  if (h.y > 0.70) { float b = (x - 0.46 * w * (h.x > 0.5 ? 1.0 : -1.0)) / 0.20; float box_ = 1.0 - smoothstep(0.97, 1.0, abs(b)); y = max(y, 0.46 * box_); edge = min(edge, abs(abs(b) - 1.0) * 0.20); }   // a housing
  else if (h.y > 0.42) { float p = min(abs(x - 0.36), abs(x + 0.36)) / 0.085; y = max(y, 0.16 * sqrt(max(1.0 - p * p, 0.0))); }                                                                      // two pipes
  return y;
}
/** The panel's light at q (0..1 across, 0..1 into the shaft): what kind it is hangs on the block. */
float panel(vec2 q, vec4 h, vec2 fw) {
  float kind = floor(h.z * 4.0), frame = 1.0 - smoothstep(0.0, 0.09, min(min(q.x, 1.0 - q.x), 0.7 * q.y));
  // every one is a sheet of small cells: dark lines between them
  vec2 g = abs(fract(q * vec2(14.0, 3.0)) - 0.5), w = fw * vec2(14.0, 3.0);
  float cells = (1.0 - 0.62 * smoothstep(0.42 - w.x, 0.46 + w.x, g.x)) * (1.0 - 0.7 * smoothstep(0.44 - w.y, 0.47 + w.y, g.y));
  if (kind < 1.0) return cells * (0.50 + 0.7 * frame);                                                          // a light box
  if (kind < 2.0) { float f = abs(fract(q.x * 7.0) - 0.5) * 2.0, u = fw.x * 14.0; return 0.06 + 1.15 * smoothstep(0.40 - u, 0.40 + u, f); }   // a grille of fins before the light
  if (kind < 3.0) return cells * (0.10 + 1.25 * step(floor(q.x * 14.0) / 14.0, uSound.y * 0.95 + 0.06));        // a level meter: how loud its own track is
  float t = fract(q.y * 1.5 - uRing.w * 0.5 + h.x), tube = exp(-pow(abs(q.x - 0.5) * 6.5, 2.0));                // a tube, dashes of light running down it
  return cells * 0.14 + tube * (0.45 + 0.9 * smoothstep(0.30, 0.55, t) * (1.0 - smoothstep(0.80, 1.0, t))) + 0.35 * frame;
}
/**
 * One ring of the shaft, its blocks from \`from\` on into the depth, clicked round by \`spin\`: its colour times how much of the pixel
 * it covers, and that. \`which\`: 0 the ring before us, 1 the one behind it. shade: what it takes from what lies behind it.
 */
vec4 ringAt(vec2 s, float r, float spin, float from, float which, vec3 room, vec3 by, vec2 in_, out float shade) {
  float asp = uHintRes.x / uHintRes.y, px = 2.0 / uHintRes.y, to = from + DEEP, per = from / FOCUS;
  float a = atan(s.y, s.x) - spin, step_ = 6.2831853 / N, k = floor(a / step_ + 0.5), d = a - k * step_;
  k = mod(k, N);
  vec4 h = own(k + which * 31.0);
  // its turn: the blocks come home one after another, and go the same way
  float order = mod(k * ${STRIDE.toFixed(1)} + which * 3.0, N), home = clamp(uHint * 1.6 - 0.6 * order / N, 0.0, 1.0);
  home = home * home * (3.0 - 2.0 * home);
  float rin = RIN - 0.24 * h.w * h.w + (1.0 - home) * 1.9, w = 0.74 + 0.12 * h.x;
  float lit = clamp(uRing.y - order, 0.0, 1.0), catch_ = 4.0 * lit * (1.0 - lit), on = lit * home, live = step(0.52, fract(h.x * 7.0 + h.z * 3.0)) * 0.96 + 0.04;   // (half the panels are dead: their lamps burn all the same)
  // where the ray meets it: at its near end, at y over its inner side; else on that side, some way in
  float y = r * per * cos(d), t = tan(d), e0, up = standsUp(rin * t, h, w, e0);
  up = standsUp((rin - up) * t, h, w, e0);
  float inner = rin - up, x = min(y, inner) * t;
  float side = (w - abs(x)) / per, deep = (y - inner * from / to) / per;       // inside the block's outline, on the screen
  float cover = smoothstep(-0.6 * px, 0.6 * px, side) * smoothstep(-0.6 * px, 0.6 * px, deep);
  shade = home * exp(-max(-min(side, deep), 0.0) * 15.0);
  if (cover <= 0.0) return vec4(0.0);
  vec2 way = in_ * vec2(1.0 / asp, 1.0);
  vec3 pc = normCol(h.w < 0.55 ? uHintB : h.w < 0.85 ? uHintC : uHintA), lampC = mix(normCol(uHintB), vec3(1.0, 0.60, 0.26), 0.6);
  float hot = uRing.z * (0.10 + 1.05 * h.z * h.z * h.z), endOn = smoothstep(-0.7 * px, 0.7 * px, (y - inner) / per);     // 1 on the end that faces us, 0 on the inner side

  float fp = px * per;                                                         // a pixel, in the shaft's units

  // ---- The inner side, seen along it: the panel between its lips, brightest where it is nearest
  float z = clamp((inner * from / max(y, 0.1) - from) / DEEP, 0.0, 1.0), xi = inner * t / w;
  vec2 q = vec2(xi / 0.76 * 0.5 + 0.5, z), fw = vec2(px * per / w * 0.66, px * per * from / (inner * DEEP));
  float flat_ = 1.0 - smoothstep(0.0, 0.03, up), seam = smoothstep(0.44, 0.5, abs(fract(z * 3.0 + h.x) - 0.5)), far_ = exp(-1.9 * z);
  vec3 mirror = behind(vUv + way * (0.08 + 0.45 * z), 3.5);                    // polished along the shaft, it mirrors the picture a little
  mirror = mirror / (1.0 + 1.6 * mirror);
  vec3 steel = (by * 0.055 + room * 0.035 + vec3(0.0045, 0.0050, 0.0060)) * (0.3 + 0.7 * hash21(vec2(floor(z * 3.0 + h.x), k))) * (1.0 - 0.6 * seam) + mirror * 0.055 * (1.0 - 0.5 * seam);
  steel += pc * on * live * (0.10 + 0.30 * smoothstep(0.22, 0.0, e0)) * (0.35 + 0.5 * uSound.x) * far_;             // the panel's light on what stands round it
  float light = panel(q, h, fw) * (0.80 + 0.25 * uSound.x) + 1.2 * catch_;
  vec3 glass = on * live * (pc * light * 1.75 * far_ + mix(pc, vec3(0.36), 0.45) * (1.0 * light * light * exp(-z * 5.0) + 1.9 * exp(-z * 26.0))) + mirror * 0.07 + vec3(0.0015);
  vec3 inside_ = mix(steel * mix(1.0, 0.35, z), glass, flat_);
  // its small lamp, let into the lip on one side: that one burns in every block
  vec2 li = vec2((xi - (h.x > 0.5 ? -0.875 : 0.875)) * w, (z - 0.22) * 0.30), lw = vec2(fp, fw.y * 0.30);
  float bulb = smoothstep(0.052 + lw.x, 0.052 - lw.x, abs(li.x)) * smoothstep(0.030 + lw.y, 0.030 - lw.y, abs(li.y));
  inside_ += lampC * on * 0.030 / (0.030 + dot(li, li) * 14.0) * (1.0 - 0.7 * flat_);
  inside_ = mix(inside_, vec3(0.006) + mix(lampC, vec3(1.0), 0.30) * on * (2.0 + 2.6 * catch_), bulb);
  // hot metal: uneven, in crusts, hottest where it faces the shaft and in its seams
  float crust = 0.65 * vnoise(vec2(xi * 3.4 + k * 7.0, z * 2.6 + h.x * 9.0)) + 0.35 * vnoise(vec2(xi * 9.0 + k * 5.0, z * 8.0));
  inside_ += ember(hot * (0.30 + 0.85 * smoothstep(0.15, 0.85, crust) + 0.40 * seam)) * mix(1.0, 0.5, z) * (1.0 - 0.8 * flat_ * on * live);

  // ---- The end that faces us: plates, seams, rivets, small lit windows, and the lamp in its cage on the lip
  vec2 f = vec2(y * t, y - rin);                                               // across, and out from the panel
  vec2 cell = f * vec2(1.9, 2.4) + h.xy * 3.0, id = floor(cell), c = abs(fract(cell) - 0.5);
  float groove = max(smoothstep(0.485 - 3.0 * fp, 0.5, c.x), smoothstep(0.482 - 3.8 * fp, 0.5, c.y));
  float tone = hash21(id + h.zw * 7.0), rivet = smoothstep(0.040 + fp, 0.040 - fp, length((c - 0.40) / vec2(1.9, 2.4)));
  float worn = vnoise(f * vec2(9.0, 4.0) + k * 13.0);
  vec3 skin = (by * 0.034 + room * 0.034 + vec3(0.0042, 0.0047, 0.0058)) * (0.45 + 0.75 * tone + 0.5 * (worn - 0.5)) * (1.0 - 0.75 * groove) + room * 0.022 * rivet;
  // hazard stripes along the inner edge of some
  if (h.w > 0.66) { float st = abs(fract((f.x + f.y) * 2.6) - 0.5) * 2.0, sw = fp * 6.0, band = smoothstep(0.03, 0.03 + fp, f.y) * smoothstep(0.24 + fp, 0.24, f.y); skin = mix(skin, (by * 0.13 + room * 0.09 + vec3(0.014, 0.011, 0.005)) * vec3(1.0, 0.74, 0.30), band * smoothstep(0.5 - sw, 0.5 + sw, st) * 0.75 * smoothstep(0.2, 0.6, worn + 0.2)); }
  vec2 lp = f - vec2((h.x > 0.5 ? -0.875 : 0.875) * w, -0.03);
  float ld = length(max(abs(lp) - vec2(0.022, 0.062), 0.0)), lamp = smoothstep(0.020 + fp, 0.020 - fp, ld);
  float pool = 0.040 / (0.035 + dot(lp, lp) * 4.5);
  skin += lampC * on * (1.0 + 1.6 * catch_) * pool * (0.35 + 0.65 * tone) * (1.0 - 0.6 * groove) * 0.8;
  skin = mix(skin, vec3(0.006) + mix(lampC, vec3(1.0), 0.30) * on * (2.2 + 2.6 * catch_), lamp);
  vec2 wg = f * vec2(9.0, 7.0), wi = floor(wg), wf = abs(fract(wg) - 0.5);
  float win = smoothstep(0.30 + fp * 8.0, 0.30 - fp * 2.0, wf.x) * smoothstep(0.22 + fp * 6.0, 0.22 - fp * 2.0, wf.y) * step(0.55, hash21(vec2(wi.y, k * 3.1))) * step(0.40, hash21(wi + k * 5.0)) * step(0.30, f.y);
  skin += mix(pc, lampC, step(0.5, hash21(wi * 1.7 + k))) * win * on * 1.1;
  float burnt = 0.65 * vnoise(f * 2.8 + k * 17.0) + 0.35 * vnoise(f * 8.5 + k * 3.0);
  skin += ember(hot * exp(-max(f.y + 0.25, 0.0) * 2.4) * (0.55 + 1.10 * smoothstep(0.15, 0.85, burnt) + 0.60 * groove));
  skin *= mix(0.45, 1.0, smoothstep(0.0, 0.10, (w - abs(f.x))));               // darker into the gap beside it

  vec3 col = mix(inside_, skin, endOn);
  // the edges are bevelled: a line of the picture's light on each, brightest between the end and the inner side
  float bevel = exp(-abs(y - inner) / per / (1.2 * px + 0.0010)), rim = exp(-max(deep, 0.0) / (1.2 * px + 0.0008)), flank = exp(-max(side, 0.0) / (1.1 * px + 0.0007));
  col += (by * 0.26 + room * 0.22 + vec3(0.012, 0.014, 0.017)) * (0.80 * bevel + 0.30 * rim * (1.0 - endOn) + 0.20 * flank);
  col += pc * on * live * 0.40 * bevel * flat_;
  return vec4(col * mix(1.0, 0.62, which) * cover, cover);
}
void main() {
  float asp = uHintRes.x / uHintRes.y;
  vec2 s = (vUv * 2.0 - 1.0) * vec2(asp, 1.0);
  // (a wide or a narrow screen: the ring goes by the corner of the picture)
  float r = length(s) * 2.04 * inversesqrt(asp * asp + 1.0);
  if (r < 1.42) discard;
  vec2 in_ = unit(-s);                                                         // towards the middle of the picture
  vec3 room = min(behind(vec2(0.5), 7.0), 1.5), by = min(behind(vUv + in_ * vec2(1.0 / asp, 1.0) * 0.16, 5.0), 1.5);
  float s0, s1, half_ = 3.1415927 / N;
  // two rings, one behind the other; they click round against each other
  vec4 a = ringAt(s, r, uRing.x, 24.0, 0.0, room, by, in_, s0);
  vec4 b = a.a < 0.999 ? ringAt(s, r, half_ - uRing.x, 25.9, 1.0, room, by, in_, s1) : vec4(0.0);
  if (a.a >= 0.999) s1 = 0.0;
  b.rgb *= 1.0 - 0.75 * s0 * (1.0 - a.a);                                      // the near ring stands before it
  vec4 c = a + b * (1.0 - a.a);
  float shade = 0.45 * max(s0, s1) * smoothstep(1.42, 1.58, r) * (1.0 - c.a);
  if (c.a + shade < 0.004) discard;
  gl_FragColor = vec4(c.rgb, c.a + shade);
}`;

/** Sparks: streaks along their flight, thrown off one place of the ring; white hot, then orange, then an ember. */
const SPARK_VS = TINT + /* glsl */ `
uniform vec4 uShower[${SHOWERS}];   // where (x, y), seconds since, its number
uniform vec4 uThrown[${SHOWERS}];   // which way (x, y), how many of them (0..1), nothing
varying vec3 vCol; varying vec2 vQ;
vec2 at(vec2 born, vec2 v, float t, float drag) { float s_ = (1.0 - exp(-t * drag)) / drag; return born + v * s_ + vec2(0.0, -0.95) * t * t; }
void main() {
  int g = gl_InstanceID / ${SPARKS};
  float i = float(gl_InstanceID - g * ${SPARKS}), n = uShower[g].w;
  float h1 = hash21(vec2(i, n)), h2 = hash21(vec2(i + 37.0, n * 1.3)), h3 = hash21(vec2(i * 1.7, n + 71.0)), h4 = hash21(vec2(i + 5.0, n * 2.1 + 9.0));
  // they do not all come at once: the metal grinds for a third of a second
  float age = uShower[g].z - 0.30 * h4 * h4, life = 0.40 + 1.25 * h2 * h2, k = 1.0 - age / life;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0); vCol = vec3(0.0); vQ = position.xy;
  if (age <= 0.0 || k <= 0.0 || h3 > uThrown[g].z) return;
  vec2 dir = uThrown[g].xy, across = vec2(-dir.y, dir.x);
  float fast = 0.5 + 2.3 * h1 * h1;
  vec2 v = (dir + across * (h3 / max(uThrown[g].z, 0.01) - 0.5) * 0.9) * fast, born = uShower[g].xy + across * (h2 - 0.5) * 0.05;
  vec2 p0 = at(born, v, age, 1.7), p1 = at(born, v, max(age - 0.030 - 0.022 * h2, 0.0), 1.7);
  float asp = uHintRes.x / uHintRes.y, least = 2.0 / uHintRes.y, wide = max(least, 0.0011 + 0.0016 * h4);   // (two pixels at the least, soft to both sides: there is no antialiasing)
  vec2 u = unit(p0 - p1 + vec2(1e-5, 0.0)), g2 = mix(p1, p0, position.x * 0.5 + 0.5) + u * position.x * wide + vec2(-u.y, u.x) * position.y * wide * (0.55 + 0.45 * k);
  gl_Position = vec4(g2.x / asp, g2.y, 0.0, 1.0);
  vec3 c = mix(vec3(0.75, 0.10, 0.02), vec3(1.0, 0.46, 0.12), smoothstep(0.05, 0.45, k));
  c = mix(c, vec3(1.0, 0.90, 0.72), smoothstep(0.45, 0.85, k));
  vCol = c * (0.45 + 2.2 * k * k) * smoothstep(0.0, 0.25, k) * min(uHint * 2.5, 1.0) * (0.45 + 0.55 * h1);
}`;
const SPARK_FS = /* glsl */ `
varying vec3 vCol; varying vec2 vQ;
void main() { gl_FragColor = vec4(vCol * (1.0 - vQ.y * vQ.y) * smoothstep(-1.0, 0.4, vQ.x), 0.0); }`;

/** A breath of steam: thick where it leaves the block, torn as it goes, and thin at last. */
const STEAM_VS = /* glsl */ `
uniform vec4 uSteam;   // where it comes out (x, y), which way (an angle), 0..1 through it
varying vec2 vQ;
void main() {
  vQ = position.xy * 0.5 + 0.5;
  vec2 d = vec2(cos(uSteam.z), sin(uSteam.z)), n = vec2(-d.y, d.x);
  vec2 g = uSteam.xy + d * vQ.x * 0.95 + n * position.y * 0.42 + vec2(0.0, 0.16) * vQ.x * vQ.x;
  gl_Position = uSteam.w > 0.0 && uSteam.w < 1.0 ? vec4(g.x * uHintRes.y / uHintRes.x, g.y, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}`;
const STEAM_FS = /* glsl */ `
uniform vec4 uSteam;
varying vec2 vQ;
void main() {
  float t = uSteam.w, x = vQ.x, y = vQ.y * 2.0 - 1.0, wide = 0.12 + 0.75 * sqrt(x);
  vec2 p = vec2(x * 3.2 - t * 5.0, y * 1.9 / wide);
  float n = 0.55 * vnoise(p * 1.4 + 3.0) + 0.30 * vnoise(p * 3.1 + vec2(-t * 3.0, 9.0)) + 0.15 * vnoise(p * 6.7 + vec2(-t * 6.0, 21.0));
  float reach = smoothstep(0.0, 0.35, t) * 1.05, body = smoothstep(1.0, 0.25, abs(y) / wide) * smoothstep(reach, reach * 0.45, x) * smoothstep(0.0, 0.05, x);
  float k = body * smoothstep(0.28, 0.78, n + 0.22 * (1.0 - x)) * smoothstep(0.0, 0.10, t) * (1.0 - smoothstep(0.35, 1.0, t)) * 0.50 * min(uHint * 1.6, 1.0);
  if (k < 0.003) discard;
  vec3 c = behind(gl_FragCoord.xy / uHintRes, 5.0) * 0.85 + behind(vec2(0.5), 8.0) * 0.55 + vec3(0.020, 0.022, 0.026);
  gl_FragColor = vec4(c * (0.75 + 0.5 * n) * k, k);
}`;

function quadStrip(count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.instanceCount = count;
  return g;
}

export class MachineHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  readonly uRing = { value: new THREE.Vector4() };
  private uSound = { value: new THREE.Vector3() };
  private uShower = { value: Array.from({ length: SHOWERS }, function () { return new THREE.Vector4(0, 0, 99, 0); }) };
  private uThrown = { value: Array.from({ length: SHOWERS }, function () { return new THREE.Vector4(1, 0, 0, 0); }) };
  private uSteam = { value: new THREE.Vector4() };
  private sparks: THREE.Mesh;
  private steam: THREE.Mesh;
  private sd = 1;
  private notch = 0;         // notches it has clicked, and seconds since the last
  private click = 99;
  private lit = 0;           // lamps that are to be lit, a step on every beat
  private kick = 0;          // its own track's lows, a little behind: a kick stands out over it
  private calm = 0;          // beats until sparks may fly again; and until the next breath of steam
  private still = 0;
  private next = 0;          // which shower is the next
  private fresh = true;
  private size = new THREE.Vector2(16, 9);

  constructor() {
    const ring = hintQuad(RING_FS, { uRing: this.uRing, uSound: this.uSound });
    this.size = (ring.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    this.steam = new THREE.Mesh(quadStrip(1), hintMaterial(STEAM_VS, STEAM_FS, { uSteam: this.uSteam }));
    this.sparks = new THREE.Mesh(quadStrip(SHOWERS * SPARKS), hintMaterial(SPARK_VS, SPARK_FS, { uShower: this.uShower, uThrown: this.uThrown }));
    [this.steam, ring, this.sparks].forEach((m, i) => { m.renderOrder = i; m.frustumCulled = false; this.scene.add(m); });
    this.enter();
  }

  private rnd(): number { this.sd = (this.sd * 16807) % 2147483647; return this.sd / 2147483647; }

  enter(): void {
    this.sd = 1701;
    this.notch = this.lit = this.kick = this.next = 0;
    this.click = 99;
    this.calm = 5; this.still = 9;
    this.uRing.value.set(0, 0, 0, 0);
    this.uSound.value.set(0, 0, 0);
    for (const s of this.uShower.value) s.set(0, 0, 99, 0);
    this.uSteam.value.set(0, 0, 0, 0);
    this.sparks.visible = this.steam.visible = false;
    this.fresh = true;
  }

  /** A place on the ring's inner edge that is in the picture, on one side or the other, and the way out of it. */
  private place(): { x: number; y: number; side: number; turn: number } {
    const wide = this.size.x / Math.max(1, this.size.y), side = this.rnd() < 0.5 ? -1 : 1, turn = this.rnd() < 0.62 ? 1 : -1;
    const a = lerp(0.24, 0.46, this.rnd()), r = 1.72 * Math.hypot(wide, 1) / 2.04;
    return { x: side * Math.min(wide * 0.985, r * Math.cos(a)), y: turn * r * Math.sin(a), side, turn };
  }

  update(h: HintFrame): void {
    const a = h.audio, dt = Math.min(0.1, h.dt), beats = dt * Math.max(0, a.bpm) / 60, R = this.uRing.value, leaving = h.side === 'leaving';
    const near = function (from: number, to: number, sec: number): number { return from + (to - from) * (1 - Math.exp(-dt / sec)); };

    // The ring: a notch on the bar, quick, a little too far and back
    if (a.onBar) { this.notch++; this.click = 0; }
    this.click += dt;
    const c = c01(this.click / 0.34), over = 1 + 2.2 * Math.pow(c - 1, 3) + 1.2 * Math.pow(c - 1, 2);
    R.x = -(this.notch - 1 + (this.notch ? over : 1)) * Math.PI * 2 / BLOCKS / 2;
    // The lamps: on every beat as many more, or fewer, as the hint has grown or gone; when it goes fast they go with it
    const due = h.level * (BLOCKS + 1);
    if (this.fresh && leaving) { this.lit = R.y = BLOCKS; R.z = h.level; } // it has just run: every lamp burns, and the metal is hot
    this.fresh = false;
    if (a.onBeat || h.dt === 0) this.lit = due > this.lit ? Math.min(BLOCKS, Math.floor(due)) : Math.ceil(due);
    R.y = dt > 0 ? near(R.y, Math.min(this.lit, due + 2), 0.09) : this.lit;
    // The metal: hot from the machine it has just been, and cooling; cold when it is only coming
    R.z = dt > 0 ? near(R.z, leaving ? h.level : 0, 0.5) : R.z;
    R.w += beats;
    const S = this.uSound.value;
    S.set(near(S.x, c01(h.own.low), 0.12), near(S.y, c01(h.own.mid), 0.10), near(S.z, c01(h.own.high), 0.08));

    // Sparks: on a kick of its own track, now and then; a track that has none yet throws a few as the ring clicks
    const hit = h.own.low > 0.45 && h.own.low > this.kick * 1.18 + 0.06;
    this.kick = near(this.kick, h.own.low, 0.10);
    this.calm -= beats;
    if (h.level > 0.75 && this.calm <= 0 && (hit || (a.onBar && this.calm < -8))) {
      const p = this.place(), s = this.uShower.value[this.next], t = this.uThrown.value[this.next];
      const down = lerp(-0.25, 0.75, this.rnd()) * (p.turn > 0 ? 1 : -1.1), x = -p.side, l = Math.hypot(x, -down);
      s.set(p.x, p.y, 0, 1 + Math.floor(this.rnd() * 500));
      t.set(x / l, -down / l, hit ? 1 : 0.6, 0);
      this.next = (this.next + 1) % SHOWERS;
      this.calm = REST_SPARKS + 6 * this.rnd();
    }
    let fly = false;
    for (const s of this.uShower.value) { s.z = Math.min(99, s.z + dt); fly = fly || s.z < 1.8; }
    this.sparks.visible = fly;

    // Steam: a breath from a corner, four seconds of it
    this.still -= beats;
    if (h.level > 0.4 && this.still <= 0) {
      const p = this.place();
      this.uSteam.value.set(p.x + p.side * 0.05, -Math.abs(p.y) - 0.04, p.side > 0 ? Math.PI - lerp(0.05, 0.5, this.rnd()) : lerp(0.05, 0.5, this.rnd()), 1e-4);
      this.still = REST_STEAM + 10 * this.rnd();
    } else if (this.uSteam.value.w > 0) this.uSteam.value.w = Math.min(1, this.uSteam.value.w + dt / 4.2);
    this.steam.visible = this.uSteam.value.w > 0 && this.uSteam.value.w < 1;
  }
}
