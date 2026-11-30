// Flythrough: an endless corridor of Aphex logos.
//
// A neon portal stands over the corridor on every beat, a neon outline of the logo on every other bar's
// downbeat, and every two bars a solid gate of the logo; the corridor curves away over a mirror floor. On the
// gate's downbeat the camera rushes in and threads the slot that runs through its letters, and a ring of light
// runs out over the floor. A light core far down the path shines through the gates, so each one throws
// logo-shaped shafts through the haze. Speed lines and dust give the near space depth.
//
// Its own exit and entrance are the corridor's lights: they go out from under the camera to the far end, the gates
// sinking into the mirror, while the light gathers into the core behind the far logo (lights out); and they come on
// again stretch by stretch on the beat, the gates rising (ignition).
//
// The camera's z is always 0: the world is drawn relative to it, so the
// numbers stay small however long the set runs.

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, U } from '../scene';
import { logoGeometry } from '../logo';
import { Base, persp } from './kit';

const SP = 10;          // world units between logo frames: one beat of travel at full speed
const G = 8;            // logo units to world units: frames and gates are 80 wide
const GATE = 8;         // every 8th frame is a solid gate: one every two bars
const LOGO_AT = 4;       // a neon logo outline on beat 4 of each gate's 8: every bar's downbeat passes a logo
const NL = 2;           // logo outlines drawn ahead of the camera (FRAME_FS has faded them out by 75 world units)
const FADE_R = 7.6;     // gate auras: drawn while nearer than this many beats
const NR = 14;          // ribs (one a beat) drawn ahead of the camera (RIB_FS has faded them out by 140 world units)
// The rush into a gate: through the gate the camera is (1 + RUSH_A) times as fast, easing in and out over
// RUSH_W beats each side. The travel (in beats) is unchanged, so every frame and gate still passes on its beat.
const RUSH_A = 4;
const RUSH_W = 1.25;
const RUSH_T = RUSH_A * RUSH_W * 16 / 15; // extra beats of distance each gate adds
const MEAN = GATE / (GATE + RUSH_T);      // beats of travel per beat of distance, on average
const GLIDE_MAX = 2.5;  // the fastest the travel rejoins the clock, in frames a beat (a frame a beat is normal)
const NG = 4;           // gates drawn (the one just passed, and three ahead)
const NOTCH = 0.42;     // camera height above the logo's centre (logo units): the slot under the top bars
const FLOOR_Y = -NOTCH * G - 9.6;
const LIGHT_AHEAD = 34; // the light core sits this many frames down the path
const FAR = 1000;       // the camera's far plane (kit's persp() has 400)
const STREAKS = 360;
const TOWERS = 56;      // monoliths flanking the corridor, half each side
const DUST = 1600;
const SPARKS = 700;

function clamp(x: number, a: number, b: number): number { return x < a ? a : x > b ? b : x; }
function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}
function mod(a: number, n: number): number { return ((a % n) + n) % n; }
function hash(n: number): number { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }

/** The camera's path, sideways, in frame units: a slow weave whose swing comes and goes. */
function pathX(d: number): number {
  const amp = 9 * (0.55 + 0.45 * Math.sin(d * 0.021 + 0.4));
  return amp * (0.65 * Math.sin(d * 0.19 + 0.7) + 0.35 * Math.sin(d * 0.083 + 2.1));
}
function pathY(d: number): number { return 0.6 * Math.sin(d * 0.13 + 1.1); }

function rushF(x: number): number { return x - 2 * x * x * x / 3 + x * x * x * x * x / 5; } // the integral of (1 - x^2)^2
/**
 * Distance along the corridor (in beats of normal speed, SP world units each) at travel d: one a beat, but
 * (1 + RUSH_A) times as fast through each gate. Continuous, increasing, and warp(d + GATE) = warp(d) + GATE + RUSH_T.
 */
export function warp(d: number): number {
  const n = Math.floor((d + GATE / 2) / GATE);
  const x = clamp((d - n * GATE) / RUSH_W, -1, 1);
  return d + n * RUSH_T + RUSH_A * RUSH_W * (rushF(x) + 8 / 15);
}

// ---------------------------------------------------------------------------
// The corridor's lights, for its own exit and entrance (transitions-interface.md). Distance ahead is measured in the
// move's own terms, litAt(): 0 at the camera, 1 at the far plane, running like the perspective (slow near, fast far).
// uLights: x = the front of the lights going out (out nearer than it), y = the front of the lights coming on (out
// beyond it), z = the flare where they come on, w = the light gathered into the core. uLitW: the fronts' soft edges,
// in the same measure: a share of the move, wider for a shorter move, so that no light comes on or goes out in one
// frame at any tempo. While the show simply plays: (-LIT_REST, LIT_REST, 0, 0), every light exactly 1.
export const LIT_REST = 10;
const LIT_K = 4.5;
const LIT_A = FAR / (Math.exp(LIT_K) - 1);
/** Where a thing `ahead` world units ahead of the camera lies in the move's measure (0 at the camera, 1 at FAR). */
export function litAt(ahead: number): number {
  return Math.log(1 + Math.max(ahead, 0) / LIT_A) / LIT_K;
}
/** A front's place when its move is at g (0..1), with soft edge w: from just short of the camera to just past FAR. */
function litFront(g: number, w: number): number {
  return -w + g * (1 + 2 * w);
}
/** The ignition's staircase on the music's beat x: a step on every whole beat, leaping on it and settling. */
function litStep(x: number): number {
  const n = Math.floor(x), f = x - n;
  return n + 1 - (1 - f) * (1 - f);
}
/** A soft edge for a move of `beats` beats: as wide a share of it as each light needs to take 3 frames at 174 BPM. */
function litEdge(beats: number, k: number): number {
  return clamp(k / Math.max(beats, 0.25), 0.04, 0.5);
}
/** How far on the lights `ahead` world units ahead of the camera are (0..1), without the flare. */
export function litBase(L: THREE.Vector4, W: THREE.Vector2, ahead: number): number {
  const q = litAt(ahead);
  return smooth(L.x - W.x, L.x + W.x, q) * (1 - smooth(L.y - W.y, L.y + W.y, q));
}
/** How lit a thing `ahead` world units ahead of the camera is: the CPU twin of lightsOn() in the shaders. */
export function lightsOn(L: THREE.Vector4, W: THREE.Vector2, ahead: number): number {
  const d = (litAt(ahead) - L.y) / (1.5 * W.y);
  return litBase(L, W, ahead) + L.z * Math.exp(-d * d);
}
const GATE_SINK = 20;   // how far a gate sinks into the mirror floor when its lights are out (it stands 18.4 above it)
const DEST_GROW = 1.3;  // the far logo grows by this share of its size when the light is all gathered into the core
// and is lifted by this much (of the view's height, at the light all gathered; with the square root of the light, so it
// clears its reflection from the first moment): its lowest edge stays above the floor line, its reflection wholly under
// the horizon and clear of it (the same lift in the reflection's own frame lowers it). The core then shines in the gap
// under the logo's crossbar.
const DEST_LIFT = 0.1;
const LIGHTS = /* glsl */ `
uniform vec4 uLights;
uniform vec2 uLitW;
#define LIT_K ${LIT_K.toFixed(2)}
#define LIT_A ${LIT_A.toFixed(5)}
// 1 while the show simply plays; its own exit puts the lights out from the camera outward, its entrance brings them
// back on the same way (a flare where they catch). Behind the camera counts as at it.
float litAt(float ahead) { return log(1.0 + max(ahead, 0.0) / LIT_A) / LIT_K; }
float litBase(float ahead) {
  float q = litAt(ahead);
  return smoothstep(uLights.x - uLitW.x, uLights.x + uLitW.x, q) * (1.0 - smoothstep(uLights.y - uLitW.y, uLights.y + uLitW.y, q));
}
float lightsOn(float ahead) {
  float d = (litAt(ahead) - uLights.y) / (1.5 * uLitW.y);
  return litBase(ahead) + uLights.z * exp(-d * d);
}
`;

// ---------------------------------------------------------------------------
// One NaN or Inf pixel would spread through the bloom and black out the whole screen. Every
// operation GLSL leaves undefined (normalize of zero, a division by what can be zero, pow of
// what can dip under zero, atan(0, 0)) is guarded where it happens; this only keeps every
// output in a range the half-float target holds.
const SAFE = /* glsl */ `
vec3 safe(vec3 c) { return clamp(c, 0.0, 64.0); }
`;

const FLY = GLSL_COMMON + LIGHTS + /* glsl */ `
uniform sampler2D uSdf;
uniform vec3 uLight;
uniform vec4 uGateA, uGateB;     // the next two gates: xyz = centre, w = 1 when there
uniform float uFloorY, uZoff, uPass, uGlow;
#define GW 8.0
#define SPW 10.0

// normalize() that a zero vector cannot turn into a NaN
vec3 nrm(vec3 v) { return v / max(length(v), 1e-6); }

// Signed distance to the logo's outline in logo units (x -5..5); < 0 inside the letters.
// The shared field (exact, from the letters' polygons) reaches 0.625 logo units; past the logo's box it grows
// with the distance to the box.
float logoSd(vec2 q) {
  vec2 uv = vec2(q.x * 0.1 + 0.5, q.y * 0.4 + 0.5);
  vec2 o = max(abs(uv - 0.5) - 0.5, 0.0) * vec2(10.0, 2.5);
  return (texture2D(uSdf, clamp(uv, 0.0, 1.0)).r - 0.5) * 1.25 + length(o);
}
// How much of the core's light gets past one gate to reach p (1 = all of it).
float gateLight(vec3 p, vec4 g) {
  if (g.w < 0.5 || p.z <= g.z) return 1.0;
  float k = (g.z - uLight.z) / max(p.z - uLight.z, 1e-3);
  vec2 q = uLight.xy + (p.xy - uLight.xy) * k - g.xy;
  return 1.0 - logo(q / (GW * 5.0)).x;
}
float lightAt(vec3 p) { return gateLight(p, uGateA) * gateLight(p, uGateB); }
// The haze seen along a direction: dark, warming toward the core.
vec3 haze(vec3 rd) {
  float c = max(dot(rd, nrm(uLight - cameraPosition)), 0.0);
  return uColC * 0.012 + mix(uColB, uColA, 0.4) * (pow(c, 6.0) * 0.05 + pow(c, 40.0) * 0.18);
}
vec3 palCol(float t) {
  t = mod(t, 3.0);
  return t < 1.0 ? mix(uColA, uColB, t) : t < 2.0 ? mix(uColB, uColC, t - 1.0) : mix(uColC, uColA, t - 2.0);
}
`;

// For fragment shaders only (fwidth)
const FLY_FS = FLY + SAFE + /* glsl */ `
// An antialiased line of half-width w (world units) at distance d; thin far lines dim rather than shimmer.
float line(float d, float w) {
  float fw = max(fwidth(d), 1e-4);
  float ww = max(w, fw);
  return (1.0 - smoothstep(ww - fw, ww + fw, abs(d))) * (w / ww);
}
`;

// ---------------------------------------------------------------------------
// The far layer, one fullscreen pass: sky, nebula, stars, the core, the logo at the
// far end, and god rays from the core around the gates and that logo.
const BG_VS = /* glsl */ `
uniform mat4 uCamWorld, uInvProj;
varying vec3 vDir;
void main() {
  vec4 v = uInvProj * vec4(position.xy, 1.0, 1.0);
  vDir = mat3(uCamWorld) * (v.xyz / (abs(v.w) < 1e-6 ? 1e-6 : v.w));
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const BG_FS = FLY_FS + /* glsl */ `
uniform vec3 uLightScr;   // xy = the core on screen (NDC), z = 1 when it is in front
uniform mat4 uCamWorld, uInvProj;
varying vec3 vDir;
float vn(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * vn(p); p = p * 2.07 + vec2(3.1, 1.7); a *= 0.5; }
  return s;
}
vec3 sky(vec3 rd) {
  float zz = abs(rd.x) + abs(rd.z) < 1e-6 ? 1e-6 : -rd.z;   // atan(0, 0) straight up or down
  vec2 sp = vec2(atan(rd.x, zz), asin(clamp(rd.y, -1.0, 1.0)));
  vec3 col = haze(rd);
  float up = smoothstep(-0.02, 0.3, sp.y);
  float n = fbm(sp * 2.4 + vec2(uTime * 0.004, 0.0));
  float n2 = fbm(sp * 5.5 - vec2(0.0, uTime * 0.006) + n * 1.7);
  float neb = smoothstep(0.38, 0.95, n * 0.6 + n2 * 0.55);
  col += mix(uColC, uColB, n2) * neb * neb * 0.12 * up;
  col += uColA * pow(neb, 5.0) * 0.06 * up;
  vec2 sc = sp * 75.0;
  vec2 id = floor(sc);
  float h = hash21(id);
  vec2 jo = vec2(hash21(id + 7.1), hash21(id + 3.3)) - 0.5;
  float star = step(0.972, h) * (1.0 - smoothstep(0.0, 0.13, length(fract(sc) - 0.5 - jo * 0.6)));
  col += mix(uColA, vec3(1.0), 0.6) * star * (0.55 + 0.45 * sin(uTime * (1.0 + h * 4.0) + h * 40.0)) * up;
  return col;
}
// The destination: the logo at the far end of the corridor, eclipsing the core (which shines
// through its slot, where the corridor goes). Fixed in angle: it is far enough away never to
// get closer. Returns the logo lookup there (x crisp, y glow), or 0 away from it.
#define DEST 0.17
#define DEST_GROW ${DEST_GROW.toFixed(2)}
#define DEST_LIFT ${DEST_LIFT.toFixed(3)}
vec2 destL(vec3 rd, vec3 dirL, vec3 rt, vec3 up) {
  float fz = dot(rd, dirL);
  if (fz < 0.85) return vec2(0.0);
  vec2 q = vec2(dot(rd, rt), dot(rd, up)) / fz;
  q.y -= DEST_LIFT * sqrt(max(uLights.w, 0.0));   // (grown, it is lifted: clear of the floor line and of its reflection)
  vec2 p = q / (DEST * (1.0 + 0.015 * uBeat) * (1.0 + DEST_GROW * uLights.w)) + vec2(0.0, 0.105);
  vec2 L = logo(p);
  // grown (its own move), its glow fades out before the edges of the logo's box rather than stopping at them
  vec2 e = 1.0 - abs(vec2(p.x, p.y * 4.0));
  L.y *= mix(1.0, smoothstep(0.0, 0.3, min(e.x, e.y)), uLights.w);
  return L;
}
vec3 dest(vec3 rd, vec3 dirL, vec3 rt, vec3 up, vec3 col) {
  vec2 L = destL(rd, dirL, rt, up);
  float halo = L.y * (1.0 - L.x);
  float corona = 0.5 + 1.6 * exp(-acos(clamp(dot(rd, dirL), -1.0, 1.0)) * 14.0 / (1.0 + DEST_GROW * uLights.w));
  col *= 1.0 - L.x * 0.94;
  // (its own move gathers the corridor's light into the core: the far logo's corona flares, an eclipse)
  return col + uColC * L.x * 0.025 + mix(uColA, uColB, 0.3) * halo * corona * (0.3 + 0.35 * uBeat + 0.5 * uLights.w);
}
// The logo at a fixed mip level for the god rays' march: a lookup inside a loop with a jitter per pixel has no
// usable derivatives, so the level is given (2: soft-edged shadows, and cheaper)
vec2 logoLod(vec2 p) {
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec2(0.0);
  return textureLod(uLogo, uv, 2.0).rg;
}
float destLod(vec3 rd, vec3 dirL, vec3 rt, vec3 up) {
  float fz = dot(rd, dirL);
  if (fz < 0.85) return 0.0;
  vec2 q = vec2(dot(rd, rt), dot(rd, up)) / fz;
  q.y -= DEST_LIFT * sqrt(max(uLights.w, 0.0));   // (grown, it is lifted: clear of the floor line and of its reflection)
  return logoLod(q / (DEST * (1.0 + 0.015 * uBeat) * (1.0 + DEST_GROW * uLights.w)) + vec2(0.0, 0.105)).x;
}
vec3 ndcRay(vec2 q) {
  vec4 v = uInvProj * vec4(q, 1.0, 1.0);
  return nrm(mat3(uCamWorld) * (v.xyz / (abs(v.w) < 1e-6 ? 1e-6 : v.w)));
}
// How much of the core can be seen at screen point q: the two gates ahead and the far logo block it.
float coreVis(vec2 q, vec3 ro, vec3 dirL, vec3 rt, vec3 up) {
  vec3 d = ndcRay(q);
  float vis = 1.0 - destLod(d, dirL, rt, up);
  if (d.z < -1e-3) {
    float t = (uGateA.z - ro.z) / d.z;
    // (a gate only where it stands above the floor: one sunk into it by the show's own move casts no shaft)
    if (t > 0.0 && ro.y + d.y * t > uFloorY) vis *= 1.0 - logoLod((ro.xy + d.xy * t - uGateA.xy) / (GW * 5.0)).x;
    t = (uGateB.z - ro.z) / d.z;
    if (t > 0.0 && ro.y + d.y * t > uFloorY) vis *= 1.0 - logoLod((ro.xy + d.xy * t - uGateB.xy) / (GW * 5.0)).x;
  }
  return vis;
}
void main() {
  vec3 rd = nrm(vDir);
  vec3 ro = cameraPosition;
  vec3 toL = nrm(uLight - ro);
  vec3 rt = nrm(cross(toL, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, toL);
  float c = max(dot(rd, toL), 0.0);
  vec3 col;
  if (rd.y < -1e-4) {
    // The floor is a dark mirror (it is drawn over this): the sky, the core and the far logo seen in it
    vec3 rr = vec3(rd.x, -rd.y, rd.z);
    vec3 lr = nrm(uLight - vec3(ro.x, 2.0 * uFloorY - ro.y, ro.z));
    vec3 rtr = nrm(cross(lr, vec3(0.0, 1.0, 0.0)));
    float cm = max(dot(rr, lr), 0.0);
    col = dest(rr, lr, rtr, cross(rtr, lr), sky(rr) * 0.4 + uColA * (pow(cm, 1500.0) * 3.0 + pow(cm, 80.0) * 0.3) * 0.6);
  } else {
    col = sky(rd);
  }
  // The core: kept small and not too hot, as it shines through the slot between the logo's middle letters
  col += uColA * (pow(c, 4000.0) * 2.2 + pow(c, 350.0) * 0.32) + mix(uColA, uColB, 0.5) * pow(c, 80.0) * (0.1 + 0.15 * uLights.w);
  col = dest(rd, toL, rt, up, col);
  // An anamorphic streak through the core, flat on the screen
  vec2 sp = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  vec2 dl = (sp - uLightScr.xy) * asp;
  col += mix(uColB, uColA, 0.35) * exp(-abs(dl.y) * 110.0) * exp(-abs(dl.x) * 1.1) * uLightScr.z * (0.35 + 0.4 * uBeat);
  // God rays: beams fanning out from the core. March from this pixel toward the core on the
  // screen to find how much of the core this beam sees past the gates and the far logo: they
  // cut dark wedges out of the fan.
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  float seen = 0.0, wsum = 0.0;
  for (int i = 0; i < 14; i++) {
    vec2 q = mix(sp, uLightScr.xy, (float(i) + j) / 14.0);
    float w = exp(-length((q - uLightScr.xy) * asp) * 6.0);
    seen += coreVis(q, ro, toL, rt, up) * w;
    wsum += w;
  }
  seen /= max(wsum, 1e-4);
  float r = length(dl);
  vec2 ang = dl / max(r, 1e-4);
  float b1 = vn(ang * 4.5 + vec2(uTime * 0.05, 0.0));
  float b2 = vn(ang * 11.0 - vec2(uTime * 0.08, 5.0));
  float beams = pow(b1, 4.0) * 1.3 + pow(b2, 6.0) * 0.9;
  col += mix(uColB, uColA, 0.4) * beams * seen * exp(-r * 1.7) * smoothstep(0.02, 0.12, r) * (0.24 + 0.3 * uBeat) * uGlow * uLightScr.z;
  gl_FragColor = vec4(safe(col), 1.0);
}`;

// ---------------------------------------------------------------------------
// The floor: a dark glossy plane, see-through at grazing angles so the
// mirrored world drawn under it shows; lit by the core between the gates' shadows.
const FLOOR_VS = /* glsl */ `
varying vec3 vW;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

export const FLOOR_FS = FLY_FS + /* glsl */ `
uniform vec4 uRing;   // the shock ring: xy = its centre (x, z), z = its radius, w = its strength
varying vec3 vW;
void main() {
  vec3 p = vW;
  vec3 v = p - cameraPosition;
  float dist = length(v);
  vec3 V = v / max(dist, 1e-4);
  float lit = lightAt(p);
  vec2 dl = uLight.xz - p.xz;
  float pool = 9000.0 / (dot(dl, dl) + 9000.0);
  vec3 col = mix(uColB, uColA, 0.5) * lit * pool * 0.5;
  // Panel seams: lanes along the path, and one across under every frame
  float zw = p.z - uZoff;   // the seams come toward the camera with the frames
  float fz = abs(fract(zw / SPW + 0.5) - 0.5) * SPW;
  float fx = abs(fract(p.x / 5.0 + 0.5) - 0.5) * 5.0;
  float seamZ = line(fz, 0.035);
  float seamX = line(fx, 0.025);
  float on = lightsOn(-p.z);   // the seams and the ring are the corridor's lights (the core's pool is not)
  col += mix(uColC, uColB, 0.5) * (seamZ * 0.6 + seamX * 0.3) * (0.25 + 1.2 * lit * pool + 0.5 * uBeat + 2.0 * uPass) * on;
  col += uColA * exp(-fz * 1.3) * 0.12 * (0.3 + 0.7 * uBeat) * lit * on;
  // The shock ring: light running out over the floor from the foot of the gate just passed
  if (uRing.w > 0.003) {
    float rr = length(p.xz - uRing.xy) - uRing.z;
    float wake = rr < 0.0 ? exp(rr * 0.06) * 0.1 : 0.0;   // the light it leaves behind, fading toward its centre
    col += (mix(uColA, uColB, 0.35) * (line(rr, 0.15 + uRing.z * 0.004) * 1.2 + exp(-abs(rr) * 0.5) * 0.1) + mix(uColB, uColC, 0.5) * wake) * uRing.w * on;
  }
  // A mirror at grazing angles, dark underfoot; gone into the haze far away
  float fres = 0.05 + 0.95 * pow(max(1.0 - abs(V.y), 0.0), 5.0);
  float alpha = mix(0.88, 0.22, fres) * exp(-dist * 0.0055);
  gl_FragColor = vec4(safe(col), clamp(alpha, 0.0, 1.0));
}`;

// ---------------------------------------------------------------------------
// The logo frames: flat planes drawing the logo's outline as neon from its
// distance field. One instanced draw; the mirror copy is the same with uMirror.
const FRAME_VS = /* glsl */ `
uniform float uFloorY, uMirror;
attribute vec3 aOff;
attribute vec4 aInfo;   // x brightness, y colour (0..3 round the palette), z style, w seed
varying vec2 vQ;
varying vec4 vInfo;
varying vec3 vW;
void main() {
  if (aInfo.x < 0.002) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }   // not drawn: outside the clip volume
  vQ = position.xy;
  vec3 w = vec3(position.xy * 8.0, 0.0) + aOff;
  if (uMirror > 0.5) w.y = 2.0 * uFloorY - w.y;
  vW = w;
  vInfo = aInfo;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const FRAME_FS = FLY_FS + /* glsl */ `
uniform float uMirror;
varying vec2 vQ;
varying vec4 vInfo;
varying vec3 vW;
void main() {
  float b = vInfo.x;
  if (b < 0.002) discard;
  float d = logoSd(vQ) * GW;        // world units
  float style = vInfo.z;
  vec3 c = palCol(vInfo.y);
  float core = line(d, 0.05);
  float e;
  if (style > 2.5) {
    // The aura behind a gate: the core's light spilling round its edges
    e = (exp(-max(d, 0.0) * 0.5) * 0.12 + exp(-max(d, 0.0) * 2.0) * 0.25) * (1.0 - smoothstep(2.4, 3.6, d));
  } else {
    e = line(d, 0.14) * 0.22 + exp(-abs(d) * 2.6) * 0.1 + exp(-abs(d) * 0.6) * 0.012;
    if (style > 0.5 && style < 1.5) {
      // a second, finer line just outside the first
      e += line(d - 0.3, 0.03) * 1.0 + exp(-abs(d - 0.3) * 3.0) * 0.03;
    } else if (style > 1.5) {
      // a hologram: scan lines fill the letters
      float inside = 1.0 - smoothstep(-0.2, 0.05, d);
      float scan = smoothstep(0.5, 1.0, sin(vW.y * 9.0 - uTime * 3.0 + vInfo.w * 6.0)) * 0.12 + 0.025;
      e += inside * scan;
    }
  }
  vec3 col = c * e * b + mix(c, vec3(1.0), 0.4) * core * b * 1.8 * step(style, 2.5);
  float dist = length(vW - cameraPosition);
  col *= exp(-dist * 0.011) * (1.0 - smoothstep(35.0, 75.0, dist)) * (1.0 - uMirror * 0.5);
  // each pass stays on its own side of the floor (the plane crosses it; the mirror pass would glow over the letters)
  if (uMirror > 0.5 ? vW.y > uFloorY : vW.y < uFloorY) discard;
  gl_FragColor = vec4(safe(col), 1.0);
}`;

// ---------------------------------------------------------------------------
// The ribs: a neon portal over the corridor on every beat (two pillars on the floor, chamfered corners, a beam
// overhead). Each rib is five quads, one per straight piece; a quad draws only the pixels its own piece is the
// nearest to, so the joints are not lit twice.
const RIB = /* glsl */ `
#define RX 50.0
#define RY 30.0
#define RC 10.0
#define RB 3.0
vec2 ribPt(float i) {
  return i < 0.5 ? vec2(-RX, 0.0) : i < 1.5 ? vec2(-RX, RY - RC) : i < 2.5 ? vec2(-RX + RC, RY)
    : i < 3.5 ? vec2(RX - RC, RY) : i < 4.5 ? vec2(RX, RY - RC) : vec2(RX, 0.0);
}
`;
const RIB_VS = RIB + /* glsl */ `
uniform float uFloorY, uMirror;
attribute vec3 aOff;    // the rib's foot on the path: x, and z (it stands on the floor)
attribute vec4 aInfo;   // x brightness, y colour (0..3 round the palette), z seed
varying vec2 vP;
varying float vSeg;
varying vec4 vInfo;
varying vec3 vW;
void main() {
  if (aInfo.x < 0.002) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float i = position.z;
  vec2 a = ribPt(i), b = ribPt(i + 1.0);
  vec2 dir = (b - a) / max(length(b - a), 1e-6);
  vec2 p = mix(a, b, position.x) + dir * (position.x * 2.0 - 1.0) * RB + vec2(-dir.y, dir.x) * position.y * RB;
  vP = p;
  vSeg = i;
  vInfo = aInfo;
  vec3 w = vec3(aOff.x + p.x, uFloorY + p.y, aOff.z);
  if (uMirror > 0.5) w.y = 2.0 * uFloorY - w.y;
  vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const RIB_FS = FLY_FS + RIB + /* glsl */ `
uniform float uMirror;
varying vec2 vP;
varying float vSeg;
varying vec4 vInfo;
varying vec3 vW;
void main() {
  // The nearest piece, and the distance along the rib from its left foot
  float best = 1e9, seg = 0.0, s = 0.0, acc = 0.0;
  for (int i = 0; i < 5; i++) {
    vec2 a = ribPt(float(i)), ba = ribPt(float(i) + 1.0) - a, pa = vP - a;
    float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
    float d = length(pa - ba * h);
    float len = length(ba);
    if (d < best) { best = d; seg = float(i); s = acc + h * len; }
    acc += len;
  }
  if (abs(seg - vSeg) > 0.5) discard;
  // each pass stays on its own side of the floor
  if (uMirror > 0.5 ? vW.y > uFloorY : vW.y < uFloorY) discard;
  float d = best;
  // A light climbs both pillars from the feet through the beat and meets at the top on the next beat
  float m = 1.0 - abs(s / acc - 0.5) * 2.0;      // 0 at the feet, 1 at the middle of the beam
  float comet = exp(-abs(m - uPhase) * acc * 0.1) * uInt;
  float e = line(d, 0.09) * (1.4 + 3.0 * comet) + (exp(-d * 1.8) * (0.16 + 0.5 * comet) + exp(-d * 0.6) * 0.03) * (1.0 - smoothstep(RB * 0.6, RB, d));
  // Fine detail: dashed rails either side of the tube, running up the pillars and over
  e += line(d - 0.55, 0.03) * step(0.5, fract(s * 0.3 - uTime * 0.7 + vInfo.z * 7.0)) * 0.45;
  vec3 col = mix(palCol(vInfo.y), vec3(1.0), 0.25) * e * vInfo.x;
  float dist = length(vW - cameraPosition);
  col *= exp(-dist * 0.006) * (1.0 - smoothstep(70.0, 140.0, dist)) * (1.0 - uMirror * 0.45);
  gl_FragColor = vec4(safe(col), 1.0);
}`;

// ---------------------------------------------------------------------------
// The monoliths: dark slabs flanking the corridor far out on both sides, with neon trims on their edges, a
// light strip up their inner face and thin bands across; they rise out of the haze far ahead and pass at the
// camera's speed, so the world has a middle distance that moves against the ribs and the sky.
export const TOWER_VS = LIGHTS + /* glsl */ `
uniform float uRun, uFloorY, uMirror;
attribute vec4 aT;    // x, z phase (0..1), width, depth
attribute vec4 aU;    // height, seed
varying vec3 vL;      // world units from the slab's base centre
varying vec3 vSize;
varying vec3 vN;
varying vec3 vW;
varying float vSeed;
flat varying float vOn;   // its lights (the trims, bands, windows and strip), one per slab
void main() {
  float span = 800.0;
  float z = 30.0 - mod(aT.y * span - uRun, span);   // toward the camera, as the frames
  vSize = vec3(aT.z, aU.x * smoothstep(-770.0, -540.0, z), aT.w);   // they rise out of the haze far ahead
  vL = position * vSize;
  // and sink into the floor as their lights go out (the show's own exit and entrance): clipped at it, whole
  float sunk = (1.0 - litBase(-z)) * (vSize.y + 1.0);
  vN = normal;
  vSeed = aU.y;
  vOn = lightsOn(-z);
  vec3 w = vec3(aT.x, uFloorY - sunk, z) + vL;
  if (uMirror > 0.5) { w.y = 2.0 * uFloorY - w.y; vN.y = -vN.y; }
  vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const TOWER_FS = FLY_FS + /* glsl */ `
uniform float uMirror;
varying vec3 vL;
varying vec3 vSize;
varying vec3 vN;
varying vec3 vW;
varying float vSeed;
flat varying float vOn;
void main() {
  // each pass stays on its own side of the floor: only a slab sinking into it (the show's own move) crosses it
  if (uMirror > 0.5 ? vW.y > uFloorY + 0.05 : vW.y < uFloorY - 0.05) discard;
  vec3 v = vW - cameraPosition;
  float dist = length(v);
  vec3 V = v / max(dist, 1e-4);
  // The face's own 2D coordinates: across it (from its middle) and up
  float side = step(0.5, abs(vN.x));
  float top = step(0.5, abs(vN.y));
  float u = mix(vL.x, vL.z, side);
  float hw = mix(vSize.x, vSize.z, side) * 0.5;
  float y = vL.y;
  float inner = side * step(0.0, -vN.x * sign(vW.x));   // the face toward the corridor
  // Dark glass: a faint sheen of the core and the sky
  vec3 col = uColC * 0.015 + mix(uColB, uColC, 0.5) * pow(1.0 - clamp(-dot(V, vN), 0.0, 1.0), 3.0) * 0.06;
  vec3 trim = mix(palCol(1.0 + vSeed * 1.2), vec3(1.0), 0.2) * vOn;   // its lights: the trims, the bands, the strip
  // Neon trims on the vertical edges and round the top
  float edges = line(hw - abs(u), 0.06) + line(vSize.y - y, 0.08) * (1.0 - top);
  col += trim * edges * (0.55 + 0.45 * uBeat);
  // Thin bands across, every few metres, and a few lit windows between them
  float band = line(abs(fract(y / 9.0 + vSeed + 0.5) - 0.5) * 9.0, 0.04);
  col += trim * band * 0.18 * (1.0 - top);
  vec2 cell = floor(vec2(u / 2.2, y / 3.0));
  float lit = step(0.965, hash21(cell + vSeed * 91.0)) * step(abs(u), hw - 1.0) * (1.0 - top);
  vec2 fc = fract(vec2(u / 2.2, y / 3.0)) - 0.5;
  col += mix(uColA, uColB, 0.6) * lit * (1.0 - smoothstep(0.18, 0.3, max(abs(fc.x), abs(fc.y)))) * (0.35 + 0.5 * uHigh) * vOn;
  // A light strip up the face toward the corridor; a pulse climbs it once a bar
  float strip = line(u, 0.12) * inner;
  float climb = exp(-abs(y / max(vSize.y, 1.0) - uBar) * 9.0);
  col += trim * strip * (0.35 + 2.5 * climb * uInt);
  col = mix(col, haze(V), smoothstep(120.0, 640.0, dist));
  if (uMirror > 0.5) col *= 0.5;
  gl_FragColor = vec4(safe(col), 1.0);
}`;

// ---------------------------------------------------------------------------
// The gates: the extruded logo, chrome with a neon inlay, LED cells and a
// seam of light through the slab.
const GATE_VS = /* glsl */ `
uniform vec3 uOff;
uniform float uFloorY, uMirror, uSink;   // uSink: how far it has sunk into the floor (its own exit and entrance)
varying vec3 vL;
varying vec3 vN;
varying vec3 vW;
void main() {
  vL = position;
  vN = normal;
  vec3 w = position * 8.0 + uOff - vec3(0.0, uSink, 0.0);
  if (uMirror > 0.5) { w.y = 2.0 * uFloorY - w.y; vN.y = -vN.y; }
  vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const GATE_FS = FLY_FS + /* glsl */ `
uniform float uMirror, uCharge, uFlashG, uSeedG;
uniform float uOn;   // its lights (all but the chrome's reflections), for the show's own exit and entrance
varying vec3 vL;
varying vec3 vN;
varying vec3 vW;
vec3 env(vec3 r, float cap) {
  vec3 c = uColC * 0.02 + uColB * 0.04 * smoothstep(-0.4, 0.6, r.y);
  float fwd = max(-r.z, 0.0);
  // The core mirrored: a soft highlight on the faces, only a thin streak on the slab's sides (seen at grazing angles)
  c += uColA * (cap * (pow(fwd, 400.0) * 3.0 + pow(fwd, 40.0) * 0.12) + (1.0 - cap) * pow(fwd, 3000.0) * 2.0);
  c += mix(uColB, uColA, 0.3) * pow(max(r.z, 0.0), 2.0) * 0.03;
  return c;
}
void main() {
  // each pass stays on its own side of the floor: only a gate sinking into it (its own move) ever crosses it
  if (uMirror > 0.5 ? vW.y > uFloorY : vW.y < uFloorY) discard;
  float nl = length(vN);
  vec3 N = nl > 1e-5 ? vN / nl : vec3(0.0, 0.0, 1.0);
  vec3 v = vW - cameraPosition;
  float dist = length(v);
  vec3 V = v / max(dist, 1e-4);
  float sd = logoSd(vL.xy) * GW;      // world units, < 0 inside
  float cap = smoothstep(0.6, 0.9, abs(N.z));
  float side = 1.0 - cap;
  float ndv = clamp(-dot(V, N), 0.0, 1.0);
  vec3 col = env(reflect(V, N), cap) * (0.35 + 0.65 * pow(1.0 - ndv, 4.0)) * (0.3 + 0.7 * cap);
  // A specular sweep crosses the faces once a bar
  float sweep = exp(-abs(fract(vL.x * 0.08 + vL.y * 0.15 - uBar + 0.5) - 0.5) * 40.0);
  col += mix(uColB, uColA, 0.5) * sweep * cap * (0.2 + 0.7 * uBeat) * uOn;
  // From afar the faces glow in the palette so the gate reads as a solid logo; close up they go
  // dark so the neon carries the slot
  col += mix(uColC, uColB, 0.35 + 0.4 * clamp(vL.y + 0.5, 0.0, 1.0)) * cap * smoothstep(14.0, 60.0, dist) * (0.32 + 0.25 * uBeat) * uOn;
  // Machined grooves along the bars
  col *= mix(1.0, 0.45, cap * smoothstep(0.36, 0.5, abs(fract(vL.y * 55.0) - 0.5)));
  // A neon inlay just inside each letter's edge
  float inl = line(sd + 0.45, 0.05);
  col += mix(uColA, vec3(1.0), 0.3) * inl * cap * (0.8 + 0.6 * uCharge + 1.0 * uFlashG) * uOn;
  // (min: at an edge-on sliver the interpolated position lands far outside the logo and exp() would overflow)
  col += uColA * exp(min(sd, 0.0) * 3.0) * cap * 0.06 * (0.5 + uCharge) * uOn;
  // LED cells; a sweep runs across the logo every bar
  vec2 cg = vL.xy * 30.0;
  float h = hash21(floor(cg) + uSeedG * 13.0);
  float sq = 1.0 - smoothstep(0.24, 0.34, max(abs(fract(cg.x) - 0.5), abs(fract(cg.y) - 0.5)));
  float led = step(0.93, h) * step(sd, -0.9) * sq * cap;
  float run = exp(-abs(fract(vL.x * 0.1 + 0.5 - uBar) - 0.5) * 10.0);
  col += mix(uColB, uColC, step(0.97, h)) * led * (0.12 + 1.2 * run * (0.3 + uBeat) + uFlashG) * uOn;
  // The slab's sides: a seam of light half way through, and bands across the depth
  col += uColB * exp(-abs(vL.z) * 28.0) * side * (0.4 + 0.8 * uCharge + 3.0 * uFlashG) * uOn;
  col += uColC * line(abs(fract(vL.z * 6.0 + 0.5) - 0.5), 0.04) * side * (0.25 + 1.5 * uFlashG) * uOn;
  col = mix(col, haze(V), smoothstep(90.0, 230.0, dist) * 0.85);
  if (uMirror > 0.5) col *= 0.55;
  gl_FragColor = vec4(safe(col), 1.0);
}`;

// ---------------------------------------------------------------------------
// Speed lines streaming past, and dust glinting in the shafts.
export const STREAK_VS = LIGHTS + /* glsl */ `
uniform float uRun, uLen;
uniform vec2 uCamXY;
uniform vec3 uColA, uColB, uColC;
attribute vec4 aS;   // angle, radius, phase, random
varying vec3 vC;
void main() {
  float span = 240.0;
  float speed = (3.0 + floor(aS.w * 4.0)) * 0.25;
  float z = 12.0 - mod(aS.z * span - uRun * speed, span);   // toward the camera, as the frames
  float len = 0.5 + uLen * (0.6 + aS.w * 1.6);
  vec2 dir = vec2(cos(aS.x), sin(aS.x));
  vec2 side = vec2(-dir.y, dir.x);
  float w = 0.02 + 0.03 * aS.w;
  vec3 p = vec3(uCamXY + dir * aS.y + side * position.x * w, z + position.y * len);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  float fade = smoothstep(-230.0, -150.0, z) * (1.0 - smoothstep(4.0, 12.0, z));
  vec3 c = aS.w < 0.33 ? uColA : aS.w < 0.75 ? uColB : uColC;
  vC = mix(c, vec3(1.0), 0.3) * fade * lightsOn(-z) * (0.15 + position.y * 0.85);   // bright at the head, the end nearest the camera
}`;

const STREAK_FS = SAFE + /* glsl */ `
uniform float uStreakGain;
varying vec3 vC;
void main() { gl_FragColor = vec4(safe(vC * uStreakGain), 1.0); }`;

export const DUST_VS = FLY + /* glsl */ `
uniform float uRun, uSize;
attribute vec4 aS;
varying vec3 vCol;
void main() {
  float span = 160.0;
  vec3 p = vec3((aS.x - 0.5) * 80.0, uFloorY + aS.y * 36.0, 6.0 - mod(aS.z * span - uRun, span));
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.35 + aS.w) / max(1.0, -mv.z);
  vec3 dl = uLight - p;
  float shaft = lightAt(p) * 40000.0 / (dot(dl, dl) + 30000.0);
  float tw = 0.6 + 0.4 * sin(uTime * (1.5 + aS.w * 4.0) + aS.w * 50.0);
  float fade = smoothstep(-154.0, -110.0, p.z) * (1.0 - smoothstep(1.0, 6.0, p.z));
  vCol = mix(uColB, uColA, aS.w) * (0.08 + 0.9 * shaft) * tw * fade * (0.7 + 0.6 * uHigh);
}`;

// Sparks thrown off the slot when the camera goes through a gate: they shoot ahead faster than the rush carries the
// camera out of the gate (so they are in front of it through the first beat), slow, fall toward the floor, and the
// camera flies through them over the next beats.
export const SPARK_VS = /* glsl */ `
uniform float uBurstT, uSize, uFloorY, uBurstGain;
uniform vec3 uBurstPos;
uniform vec3 uColA, uColB;
attribute vec4 aS;
varying vec3 vCol;
void main() {
  float t = uBurstT;
  float ang = aS.x * 6.2831853;
  vec2 dir = vec2(cos(ang) * 1.8, sin(ang));
  float k = 1.6 + aS.w * 1.4;
  float e = (1.0 - exp(-k * t)) / k;
  float ahead = (50.0 + aS.z * 30.0) * (1.0 - exp(-(5.5 + aS.w * 2.0) * t));
  vec3 p = uBurstPos + vec3(dir * (1.2 + aS.y * 2.5 + (6.0 + aS.y * 22.0) * e), -ahead);
  p.y -= 4.0 * t * t;
  p.y = max(p.y, uFloorY + 0.1);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float life = (1.0 - smoothstep(0.4, 2.6, t)) * step(0.0, t);
  gl_PointSize = min(uSize * (0.5 + aS.w) * (0.6 + life) / max(0.5, -mv.z), uSize * 0.8);   // no blot as the camera passes one
  vCol = mix(mix(uColA, vec3(1.0), 0.6), uColB, smoothstep(0.0, 1.6, t + aS.w * 0.5)) * life * (1.4 + aS.z) * uBurstGain;
}`;

const DUST_FS = SAFE + /* glsl */ `
varying vec3 vCol;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d);
  if (r > 0.25) discard;
  gl_FragColor = vec4(safe(vCol * exp(-r * 16.0)), 1.0);
}`;

// ---------------------------------------------------------------------------
type Uni = { [k: string]: THREE.IUniform };

/** Flying down an endless corridor of logo frames and through a gate every two bars. */
export class Flythrough extends Base {
  name = 'Flythrough';
  kind: Kind = 'peak';
  bloom = 0.85;
  camera = persp(74);
  /**
   * Its own exit and entrance (transitions-interface.md) are the corridor's lights. LIGHTS OUT, leaving at a
   * breakdown: they go out from under the camera to the far end, portal by portal, the floor's seams and the
   * monoliths' trims with them; each gate sinks into its reflection and each monolith into the floor as its lights
   * die, and the light gathers into the core, until only the far logo is left over the open mirror, grown, in
   * eclipse, its corona flared: a calm picture for the fade. IGNITION, coming in: from that picture they come on
   * again from under the camera to the core, a stretch on each beat of the move, each portal flaring and each gate
   * rising as it catches (on a drop all within its beat, from the kick). At a phrase it leaves through the shared
   * zoom-through (it flies on, through the logo).
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  };

  // Uniforms every material here shares (plus the page's U)
  private u = {
    uLight: { value: new THREE.Vector3(0, 0, -340) },
    uGateA: { value: new THREE.Vector4() },
    uGateB: { value: new THREE.Vector4() },
    uFloorY: { value: FLOOR_Y },
    uZoff: { value: 0 },
    uPass: { value: 0 },
    uGlow: { value: 1 },
    uRun: { value: 0 },
    uLights: { value: new THREE.Vector4(-LIT_REST, LIT_REST, 0, 0) },
    uLitW: { value: new THREE.Vector2(0.04, 0.04) },
  };
  private bgU = {
    uCamWorld: { value: new THREE.Matrix4() },
    uInvProj: { value: new THREE.Matrix4() },
    uLightScr: { value: new THREE.Vector3() },
  };
  private streakU = { uLen: { value: 1 }, uCamXY: { value: new THREE.Vector2() }, uStreakGain: { value: 1 } };
  private dustU = { uSize: { value: 40 } };
  private sparkU = { uBurstT: { value: 99 }, uBurstPos: { value: new THREE.Vector3() }, uBurstGain: { value: 1 } };
  private floorU = { uRing: { value: new THREE.Vector4() } };
  private burstK = 0;
  private burstT = 99;
  private burstGain = 1;
  // The ignition's direction: shaped on the music's beats while arrive advances; once it falls (a called-off or
  // interrupted entrance) a plain function of arrive through where it turned (a1, p1), its flare dying away. Kept only
  // inside an own entrance, and reset whenever arrive is 0 or 1 or no entrance plays (never touched at rest).
  private ign = { prev: 0, plain: false, a1: 0, p1: 0, z1: 0, amin: 1, lastP: 0, lastZ: 0 };

  private fOff: THREE.InstancedBufferAttribute;
  private fInfo: THREE.InstancedBufferAttribute;
  private rOff: THREE.InstancedBufferAttribute;
  private rInfo: THREE.InstancedBufferAttribute;
  private gates: THREE.Mesh[] = [];
  private gateU: Uni[] = [];
  private floor: THREE.Mesh;
  private sparks: THREE.Points;

  private dist = 0;          // frames travelled: in a groove the music's clock (base + the phrase's beat)
  private mode: 'locked' | 'drift' | 'glide' = 'locked';
  private base = 0;          // locked: dist = base + the phrase's beat (base is whole gates)
  private prevLive = 0;      // the phrase's beat last frame (to see the clock step)
  // A glide segment: dist = d0 + v * (live - l0) until live reaches the beat L, where dist is the gate G
  private seg = { d0: 0, l0: 0, v: 1, L: 0, G: 0 };
  private started = false;
  private lastGate = 0;
  private passBeats = 99;    // beats since the camera last went through a gate
  private lastVis = 0;
  private shoveA = 0;        // the depth of the kick's shove (frames), at most the travel's rate
  private prevDist = 0;      // the travel last frame
  private shoveBeat = NaN;   // the beat it was last set on
  private speed = 0;         // frames per second, smoothed
  private slotK = new Float64Array(64);
  private slotStyle = new Float32Array(64);
  private slotCol = new Float32Array(64);
  // Camera look per variant, eased toward its target
  private cam = { sway: 0, la: 3, fov: 74, pitch: 0 };
  private tmp = new THREE.Vector3();
  private look = new THREE.Vector3();

  constructor() {
    super();
    // The far plane past everything drawn: the monoliths rise out of the haze up to 790 units ahead and the floor
    // runs to 690 (the class test checks every stream against it)
    this.camera.far = FAR;
    this.camera.updateProjectionMatrix();
    const shared = (extra: Uni): Uni => Object.assign({}, U, this.u, extra);

    // Far layer
    const bg = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      uniforms: shared(this.bgU), vertexShader: BG_VS, fragmentShader: BG_FS,
      depthTest: false, depthWrite: false,
    }));
    bg.frustumCulled = false;
    bg.renderOrder = -100;
    this.scene.add(bg);

    // Frames (and their reflections)
    const plane = new THREE.PlaneGeometry(11.0, 3.0);
    const fg = new THREE.InstancedBufferGeometry();
    fg.index = plane.index;
    fg.setAttribute('position', plane.getAttribute('position'));
    this.fOff = new THREE.InstancedBufferAttribute(new Float32Array(NL * 3 + 3 * NG), 3);
    this.fInfo = new THREE.InstancedBufferAttribute(new Float32Array(NL * 4 + 4 * NG), 4);
    this.fOff.setUsage(THREE.DynamicDrawUsage);
    this.fInfo.setUsage(THREE.DynamicDrawUsage);
    fg.setAttribute('aOff', this.fOff);
    fg.setAttribute('aInfo', this.fInfo);
    fg.instanceCount = NL + NG;
    [1, 0].forEach((mirror) => {
      const m = new THREE.Mesh(fg, new THREE.ShaderMaterial({
        uniforms: shared({ uMirror: { value: mirror } }), vertexShader: FRAME_VS, fragmentShader: FRAME_FS,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        // mirrored in the shader, so its faces turn inside out (as the gates')
        side: mirror ? THREE.BackSide : THREE.FrontSide,
      }));
      m.frustumCulled = false;
      m.renderOrder = mirror ? -4 : 5;
      this.scene.add(m);
    });

    // Ribs (and their reflections): five quads a rib, one per straight piece (x along it, y across, z its index)
    const rpos: number[] = [];
    const ridx: number[] = [];
    for (let i = 0; i < 5; i++) {
      rpos.push(0, -1, i, 1, -1, i, 1, 1, i, 0, 1, i);
      ridx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    const rg = new THREE.InstancedBufferGeometry();
    rg.setIndex(ridx);
    rg.setAttribute('position', new THREE.Float32BufferAttribute(rpos, 3));
    this.rOff = new THREE.InstancedBufferAttribute(new Float32Array(NR * 3), 3);
    this.rInfo = new THREE.InstancedBufferAttribute(new Float32Array(NR * 4), 4);
    this.rOff.setUsage(THREE.DynamicDrawUsage);
    this.rInfo.setUsage(THREE.DynamicDrawUsage);
    rg.setAttribute('aOff', this.rOff);
    rg.setAttribute('aInfo', this.rInfo);
    rg.instanceCount = NR;
    [1, 0].forEach((mirror) => {
      const m = new THREE.Mesh(rg, new THREE.ShaderMaterial({
        uniforms: shared({ uMirror: { value: mirror } }), vertexShader: RIB_VS, fragmentShader: RIB_FS,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
        side: mirror ? THREE.BackSide : THREE.FrontSide,
      }));
      m.frustumCulled = false;
      m.renderOrder = mirror ? -4 : 4;
      this.scene.add(m);
    });

    // Gates (and their reflections: mirrored in the shader, so the faces turn inside out)
    const gg = logoGeometry({ depth: 1.0, bevel: 0.025 });
    // Zero-area triangles leave zero normals, and normalize(0) is NaN on the GPU: give them a real one
    const nrm = gg.getAttribute('normal') as THREE.BufferAttribute;
    for (let i = 0; i < nrm.count; i++) {
      if (Math.abs(nrm.getX(i)) + Math.abs(nrm.getY(i)) + Math.abs(nrm.getZ(i)) < 1e-4) nrm.setXYZ(i, 0, 0, 1);
    }
    for (let i = 0; i < NG * 2; i++) {
      const mirror = i >= NG ? 1 : 0;
      const gu: Uni = { uOff: { value: new THREE.Vector3() }, uMirror: { value: mirror }, uCharge: { value: 0 }, uFlashG: { value: 0 }, uSeedG: { value: 0 }, uOn: { value: 1 }, uSink: { value: 0 } };
      const m = new THREE.Mesh(gg, new THREE.ShaderMaterial({
        uniforms: shared(gu), vertexShader: GATE_VS, fragmentShader: GATE_FS,
        side: mirror ? THREE.BackSide : THREE.FrontSide,
      }));
      m.frustumCulled = false;
      m.renderOrder = mirror ? -5 : 0;
      this.gates.push(m);
      this.gateU.push(gu);
      this.scene.add(m);
    }

    // Monoliths (and their reflections), placed once: half each side, spread evenly down the span
    const tg = new THREE.InstancedBufferGeometry();
    const box = new THREE.BoxGeometry(1, 1, 1);
    box.translate(0, 0.5, 0);
    tg.index = box.index;
    tg.setAttribute('position', box.getAttribute('position'));
    tg.setAttribute('normal', box.getAttribute('normal'));
    const ta = new Float32Array(TOWERS * 4);
    const tb = new Float32Array(TOWERS * 4);
    for (let i = 0; i < TOWERS; i++) {
      const side = i % 2 ? 1 : -1;
      const out = Math.pow(hash(i * 3.1 + 0.2), 1.3);
      ta[i * 4] = side * (125 + out * 260);
      ta[i * 4 + 1] = (Math.floor(i / 2) + hash(i * 5.7 + 1.3) * 0.7) / (TOWERS / 2);
      ta[i * 4 + 2] = 14 + hash(i * 2.3 + 4.1) * 26;
      ta[i * 4 + 3] = 14 + hash(i * 7.9 + 2.2) * 26;
      tb[i * 4] = 24 + out * 150 + hash(i * 4.4 + 0.9) * 60;
      tb[i * 4 + 1] = hash(i * 9.1 + 5.5);
    }
    tg.setAttribute('aT', new THREE.InstancedBufferAttribute(ta, 4));
    tg.setAttribute('aU', new THREE.InstancedBufferAttribute(tb, 4));
    tg.instanceCount = TOWERS;
    [1, 0].forEach((mirror) => {
      const m = new THREE.Mesh(tg, new THREE.ShaderMaterial({
        uniforms: shared({ uMirror: { value: mirror } }), vertexShader: TOWER_VS, fragmentShader: TOWER_FS,
        side: mirror ? THREE.BackSide : THREE.FrontSide,
      }));
      m.frustumCulled = false;
      m.renderOrder = mirror ? -5 : 0;
      this.scene.add(m);
    });

    // Floor
    const flg = new THREE.PlaneGeometry(1400, 720);
    flg.rotateX(-Math.PI / 2);
    this.floor = new THREE.Mesh(flg, new THREE.ShaderMaterial({
      uniforms: shared(this.floorU), vertexShader: FLOOR_VS, fragmentShader: FLOOR_FS,
      transparent: true, depthWrite: false,
    }));
    this.floor.frustumCulled = false;
    this.floor.renderOrder = -3;
    this.scene.add(this.floor);

    // Speed lines
    const sq = new THREE.BufferGeometry();
    sq.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
    sq.setIndex([0, 1, 2, 0, 2, 3]);
    const sg = new THREE.InstancedBufferGeometry();
    sg.index = sq.index;
    sg.setAttribute('position', sq.getAttribute('position'));
    const sa = new Float32Array(STREAKS * 4);
    for (let i = 0; i < STREAKS; i++) {
      sa[i * 4] = Math.random() * Math.PI * 2;
      sa[i * 4 + 1] = 2.5 + Math.pow(Math.random(), 0.7) * 30;
      sa[i * 4 + 2] = Math.random();
      sa[i * 4 + 3] = Math.random();
    }
    sg.setAttribute('aS', new THREE.InstancedBufferAttribute(sa, 4));
    sg.instanceCount = STREAKS;
    const streaks = new THREE.Mesh(sg, new THREE.ShaderMaterial({
      uniforms: shared(this.streakU), vertexShader: STREAK_VS, fragmentShader: STREAK_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    streaks.frustumCulled = false;
    streaks.renderOrder = 6;
    this.scene.add(streaks);

    // Dust
    const dg = new THREE.BufferGeometry();
    const da = new Float32Array(DUST * 4);
    for (let i = 0; i < da.length; i++) da[i] = Math.random();
    dg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3));
    dg.setAttribute('aS', new THREE.BufferAttribute(da, 4));
    const dust = new THREE.Points(dg, new THREE.ShaderMaterial({
      uniforms: shared(this.dustU), vertexShader: DUST_VS, fragmentShader: DUST_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    dust.frustumCulled = false;
    dust.renderOrder = 7;
    this.scene.add(dust);

    // Sparks
    const kg = new THREE.BufferGeometry();
    const ka = new Float32Array(SPARKS * 4);
    for (let i = 0; i < ka.length; i++) ka[i] = Math.random();
    kg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    kg.setAttribute('aS', new THREE.BufferAttribute(ka, 4));
    const sparks = this.sparks = new THREE.Points(kg, new THREE.ShaderMaterial({
      uniforms: shared(Object.assign({}, this.dustU, this.sparkU)), vertexShader: SPARK_VS, fragmentShader: DUST_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    sparks.frustumCulled = false;
    sparks.renderOrder = 8;
    this.scene.add(sparks);
  }

  enter(): void {
    this.started = false;
    this.shoveBeat = NaN;
    this.burstT = 99;
    this.passBeats = 99;
    this.speed = 0;
    this.slotK.fill(-1e9);
    this.resetIgn();   // nothing an earlier entrance left (one cut short as the show left the screen) reaches this one
  }

  /** The ignition's direction state, as at rest. */
  private resetIgn(): void {
    const ig = this.ign;
    ig.prev = 0; ig.plain = false; ig.amin = 1; ig.lastP = 0; ig.lastZ = 0;
  }

  resize(w: number, h: number): void {
    super.resize(w, h);
    this.dustU.uSize.value = 46 * Math.max(1, h) / 1080;
  }

  /**
   * Rejoin the clock from travel d at the phrase's beat l: on the clock already, lock; else glide to the next
   * gate and land it exactly on a beat, at a speed (frames a beat) of at most GLIDE_MAX, as near 1 as the beats
   * allow, a downbeat of the phrase preferred (it hands over to the lock).
   */
  private plan(d: number, l: number): void {
    const off = mod(l - d, GATE);
    if (off < 1e-6 || off > GATE - 1e-6) { this.mode = 'locked'; this.base = d - l; return; }
    this.mode = 'glide';
    this.segment(d, l, 1, true);
  }

  /**
   * The next segment from travel d at the phrase's beat l: reach the next gate exactly on a beat, at a speed
   * (frames a beat) of at most GLIDE_MAX and as near `speed` as the beats allow; `downbeat` prefers landing on
   * a downbeat of the phrase. Used by the glide back to the clock (speed 1) and by a breakdown's slow drift.
   */
  private segment(d: number, l: number, speed: number, downbeat: boolean): void {
    const G = GATE * Math.floor(d / GATE + 1e-9) + GATE;
    const D = G - d;
    let bestL = Math.floor(l) + 1, best = Infinity;
    for (let L = Math.floor(l) + 1; L <= Math.floor(l) + 6 * GATE; L++) {
      const v = D / (L - l);
      if (v > GLIDE_MAX) continue;
      // a downbeat is preferred only at a sensible speed (else a gate just ahead would wait two beats for one)
      const score = Math.abs(Math.log(v / speed)) - (downbeat && mod(L, GATE) === 0 && v >= 0.4 ? 0.9 : 0);
      if (score < best) { best = score; bestL = L; }
    }
    this.seg.d0 = d; this.seg.l0 = l; this.seg.L = bestL; this.seg.G = G;
    this.seg.v = D / (bestL - l);
  }

  /** The camera's look for a variant (sway, look-ahead, FOV, pitch), eased by k (1 = at once). */
  private camLook(vt: number, k: number): void {
    const c = this.cam;
    c.sway += ((vt === 1 ? 0.06 : vt === 2 ? 0.1 : 0.02) - c.sway) * k;
    c.la += ((vt === 2 ? 4.5 : vt === 1 ? 2.2 : 3.2) - c.la) * k;
    c.fov += ((vt === 1 ? 80 : vt === 3 ? 70 : 75) - c.fov) * k;
    c.pitch += ((vt === 3 ? 0.035 : vt === 2 ? -0.02 : 0) - c.pitch) * k;
  }

  /** Style (0 line, 1 double line, 2 hologram) and colour of a frame, fixed when it first comes into view. */
  private assign(slot: number, k: number, variant: number): void {
    const h = hash(k * 1.37 + 0.5);
    const sv = mod(variant, 3);
    this.slotStyle[slot] = sv === 0 ? (h < 0.85 ? 0 : 2) : sv === 1 ? (h < 0.6 ? 0 : h < 0.85 ? 1 : 2) : (h < 0.5 ? 2 : 0);
    const cv = mod(variant, 4);
    const kk = mod(k, 240);
    // Palette positions: 0 = A (often near white: accents only), 1 = B, 2 = C, between = a mix
    this.slotCol[slot] = cv === 0 ? (mod(kk, 2) ? 1.0 : 1.45)
      : cv === 1 ? 1.0 + 0.6 * (0.5 + 0.5 * Math.sin(kk * 0.39))
      : cv === 2 ? (mod(Math.floor(kk / 4), 2) ? 1.55 : 1.0)
      : (mod(kk, 4) === 0 ? 0.35 : 1.0 + 0.2 * h);
  }

  update(f: Frame): void {
    const a = f.audio;
    if (!a) return; // no audio frame yet: keep the last picture rather than throw
    const dt = clamp(f.dt || 0, 0, 0.25);
    const bpm = isFinite(a.bpm) && a.bpm > 0 ? a.bpm : 0;
    const inten = clamp(isFinite(a.intensity) ? a.intensity : 0.5, 0, 1.2);
    const kin = Math.min(1, inten);
    const fb = clamp(a.beatPhase || 0, 0, 1);
    const pulse = (a.beat || 0) * kin;
    const kick = (a.kick || 0) * kin;
    const drop = a.dropFlash || 0;
    const v = f.variant || 0;
    const live = (isFinite(a.beatIndex) ? a.beatIndex : 0) + fb;   // the music's running beat

    // ---- Its own exit and entrance: the corridor's lights ----
    // Pure functions of exit and arrive (a change that runs backwards undoes them; nothing here is stepped or
    // kept), exactly the usual picture at exit 0 and arrive 1, and nothing at all while no own move plays.
    const Lt = this.u.uLights.value, Lw = this.u.uLitW.value;
    Lt.set(-LIT_REST, LIT_REST, 0, 0);
    Lw.set(0.04, 0.04);
    let gather = 0;   // the corridor's light gathered into the core (0 while it simply plays)
    if (f.own) {
      const ex = clamp(isFinite(f.exit) ? f.exit : 0, 0, 1);
      const ar = clamp(isFinite(f.arrive) ? f.arrive : 1, 0, 1);
      const B = isFinite(f.moveBeats) && f.moveBeats > 0 ? f.moveBeats : 1;
      if (ex > 0) {
        // Lights out: the front runs from under the camera out past everything (slowly at first), the light
        // gathering into the core
        Lw.x = litEdge(B, 0.14);
        Lt.x = litFront(Math.pow(ex, 1.3), Lw.x);
        gather = ex * ex * (3 - 2 * ex);
      }
      if (ar < 1) {
        // Ignition: a stretch on each beat of the MUSIC (the front leaps on the beat and settles), wherever the move
        // began (after a leaving show's own exit it begins off the beat): the steps are the live beat's, normalised
        // over the move from where arrive began (s0) to where it ends (s1). A pure function of arrive, moveBeats and the
        // live beat: arrive 0 is none of it, arrive 1 all, and a called-off entrance runs back exactly.
        const ig = this.ign;
        if (ar <= 0) ig.plain = false;
        else if (!ig.plain && ar < ig.prev) { ig.plain = true; ig.a1 = ig.prev; ig.p1 = ig.lastP; ig.z1 = ig.lastZ; ig.amin = ig.prev; }
        let P: number;
        if (!ig.plain) {
          const s0 = live - ar * B, den = Math.max(litStep(s0 + B) - litStep(s0), 1e-6);
          P = clamp((litStep(live) - litStep(s0)) / den, 0, 1);
          // each stretch flares as it catches, on the beat: a bump round each whole beat of the music, as strong as the
          // move stands at that beat (none at its start or its end, either side); the strength changes only at
          // half-beats, where the bump is nothing
          const k = Math.round(live), d = live - k;
          const Pk = clamp((litStep(k) - litStep(s0)) / den, 0, 1);
          Lt.z = 0.8 * Math.exp(-(d * d) / 0.0225) * Math.min(1, 8 * Math.min(P, Pk)) * Math.min(1, 8 * Math.min(1 - P, 1 - Pk));
        } else {
          // the retreat (and a resumed advance after it): plain, monotonic in arrive, through where it turned; the flare
          // it had then only dies away
          P = ar <= ig.a1 ? ig.p1 * ar / ig.a1 : ig.p1 + (1 - ig.p1) * (ar - ig.a1) / Math.max(1 - ig.a1, 1e-6);
          ig.amin = Math.min(ig.amin, ar);
          // (never rising again: not on a second reversal either)
          Lt.z = Math.min(ig.lastZ, ig.z1 * (ig.amin / Math.max(ig.a1, 1e-6)) * Math.min(1, (1 - ar) / Math.max(1 - ig.a1, 1e-6)));
        }
        ig.prev = ar; ig.lastP = P; ig.lastZ = Lt.z;
        Lw.y = litEdge(B, 0.6);
        Lt.y = litFront(P + 0.6 * P * (1 - P), Lw.y);   // (a little faster near: a stretch you see on the first beat)
        gather = Math.max(gather, (1 - P) * (1 - P));
      }
      Lt.w = gather;
    }
    if (!f.own || !(f.arrive < 1)) this.resetIgn();

    // ---- Travel: frame k passes on beat k of the phrase, the gates on its beats 0 and 8 ----
    // LOCKED (a groove): the travel IS the music's clock, the phrase's running beat plus whole gates, so a frame
    // passes on every kick at any intensity (the intensity only sets the depth of the shove after it).
    // DRIFT (a breakdown, no kick to land on): it drifts on slowly from where the clock left it, still landing
    // each gate on a beat (segments as below, at the breakdown's slow speed).
    // GLIDE (leaving a drift, or the clock stepped: a hidden page, a re-lock): it rejoins the clock in segments,
    // each landing the next gate exactly on a beat at between 0.4 and 2.5 times the normal speed (slower only
    // right before a gate); a segment that lands on a downbeat of the phrase hands over to the lock. So no gate
    // is passed off the beat and nothing warps. A DROP snaps forward (under one gate) under the page's flash.
    // The clock's step this frame: the page passes a long frame on whole (up to 0.5 s), so a stall is not a clock step
    const step = clamp(f.dt || 0, 0, 0.5) * bpm / 60;
    const vt = mod(v, 4);
    if (!this.started) {
      this.started = true;
      this.mode = 'locked';
      this.base = 0;
      this.dist = live;
      this.prevLive = live;
      this.lastGate = Math.floor(this.dist / GATE);
      this.lastVis = this.dist;
      this.prevDist = this.dist;
      this.camLook(vt, 1); // the variant's look at once: a visit is the same whenever it began
    }
    // the clock stepped (its own phase correction moves it by at most about 0.01 beat a frame)
    const jumped = Math.abs(live - this.prevLive - step) > 0.05;
    this.prevLive = live;
    if (a.breakdown) {
      // The slow drift lands each gate on a beat too
      const cruise = Math.min(1, 0.12 + 0.9 * inten);
      if (this.mode !== 'drift' || jumped) { this.mode = 'drift'; this.segment(this.dist, live, cruise, false); }
      const sg = this.seg;
      for (let guard = 0; guard < 4 && live >= sg.L; guard++) { this.dist = sg.G; this.segment(sg.G, sg.L, cruise, false); }
      this.dist = Math.max(this.dist, sg.d0 + sg.v * (live - sg.l0));
    } else if (a.onDrop) {
      this.base = GATE * Math.ceil((this.dist - live) / GATE - 1e-9);
      this.dist = this.base + live;
      this.mode = 'locked';
    } else if (this.mode === 'locked' && !jumped) {
      this.dist = this.base + live;
    } else {
      if (this.mode !== 'glide' || jumped) this.plan(this.dist, live);
      const sg = this.seg;
      for (let guard = 0; guard < 4 && this.mode === 'glide' && live >= sg.L; guard++) {
        this.dist = sg.G; // the gate, on the beat
        if (mod(sg.L, GATE) === 0) { this.mode = 'locked'; this.base = sg.G - sg.L; } else this.plan(sg.G, sg.L);
      }
      this.dist = this.mode === 'locked' ? this.base + live : Math.max(this.dist, sg.d0 + sg.v * (live - sg.l0));
    }
    // The kick's shove (a surge after each kick that settles by the next) rides on the travel. Its depth is at most the
    // travel's own rate (frames a beat), so what is drawn never runs backwards and reaches a gate no sooner than the
    // travel does (the shove is 0 on every beat, where a rate changes); the clamps hold that through a change of mode
    // inside a beat (a breakdown's onset, a clock step).
    // The depth may fall at once but rises only on a beat (where the shove is 0), so a change of mode inside a beat
    // (the kick back after a breakdown) never pops the picture forward.
    const shoveTo = kin * (this.mode === 'locked' ? 1 : clamp(this.seg.v, 0, 1));
    const beatNow = Math.floor(live);
    this.shoveA = beatNow !== this.shoveBeat ? shoveTo : Math.min(this.shoveA, shoveTo);
    this.shoveBeat = beatNow;
    const gNext = GATE * Math.floor(this.dist / GATE + 1e-9) + GATE;
    const natural = Math.min(this.dist + (1 - Math.pow(1 - fb, 3) - fb) * this.shoveA, gNext);
    let vis = natural;
    if (this.lastVis > natural) {
      // Ahead of its natural place (the shove's depth fell inside a beat): never back and never still while the travel
      // moves: on at half the travel's speed, and closing on the next gate only as fast as the travel does, so the lead
      // is gone when the gate is reached on its beat
      const dd = Math.max(0, this.dist - this.prevDist);
      const room = gNext - this.prevDist;
      vis = Math.max(natural, this.lastVis + Math.min(0.5 * dd, room > 1e-9 ? (gNext - this.lastVis) * dd / room : 0));
    }
    this.prevDist = this.dist;
    // A gate is passed once, going forward, when the travel (not its shove) reaches it: on its downbeat
    const gi = Math.floor(this.dist / GATE);
    if (gi > this.lastGate) {
      this.lastGate = gi; this.passBeats = 0; this.burstK = gi * GATE; this.burstT = 0;
      // a pass in a breakdown (the camera drifting, the sparks hanging ahead) is a gentle shimmer, at a peak a shower
      this.burstGain = 0.3 + 0.7 * kin;
    }
    this.burstT = Math.min(99, this.burstT + dt);
    this.passBeats = Math.min(99, this.passBeats + dt * bpm / 60);
    const pass = Math.exp(-this.passBeats * 2.2);
    const w0 = warp(vis);   // the camera's distance down the corridor; everything is drawn relative to it
    if (dt > 0) this.speed += (clamp((w0 - warp(this.lastVis)) / dt, 0, 30) - this.speed) * (1 - Math.exp(-dt * 10));
    this.lastVis = vis;

    // ---- Camera ----
    this.camLook(vt, 1 - Math.exp(-dt * 0.8));
    const c = this.cam;
    const cx = pathX(vis), cy = pathY(vis);
    const accel = pathX(vis + 1) - 2 * cx + pathX(vis - 1);
    const at = isFinite(a.time) ? a.time : 0; // the page's clock: the slow sway is the same whenever the visit began
    const roll = -accel * 0.35 + c.sway * Math.sin(at * 0.37 + 1.0);
    const cam = this.camera;
    cam.position.set(cx, cy, 0);
    this.look.set(pathX(vis + c.la), pathY(vis + c.la) + c.pitch * c.la * SP, -c.la * SP);
    cam.up.set(Math.sin(roll), Math.cos(roll), 0);
    cam.lookAt(this.look);
    cam.fov = c.fov + 5 * kick + 10 * pass * kin + 14 * drop - 12 * gather;   // (its own move: on the destination)
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.bgU.uCamWorld.value.copy(cam.matrixWorld);
    this.bgU.uInvProj.value.copy(cam.projectionMatrixInverse);

    // ---- The core, far down the path ----
    const L = this.u.uLight.value;
    L.set(pathX(vis + LIGHT_AHEAD * MEAN), pathY(vis + LIGHT_AHEAD * MEAN), -LIGHT_AHEAD * SP);
    cam.getWorldDirection(this.look);
    const front = this.look.dot(this.tmp.set(L.x - cx, L.y - cy, L.z)) > 0 ? 1 : 0;
    this.tmp.copy(L).project(cam);
    this.bgU.uLightScr.value.set(this.tmp.x, this.tmp.y, front);
    this.u.uGlow.value = (0.75 + 0.35 * kin + 0.25 * pulse + 0.6 * pass * kin) * (1 + 0.3 * drop) * (1 + 0.5 * gather);
    this.u.uZoff.value = mod(w0 * SP, 400);
    this.u.uRun.value = mod(w0 * SP, 4800);
    this.u.uPass.value = pass;

    // ---- Logo outlines (beat LOGO_AT of each gate's 8) and ribs (every beat) ----
    const off = this.fOff.array as Float32Array;
    const info = this.fInfo.array as Float32Array;
    const k0 = Math.floor(vis) + 1;
    const ny = NOTCH * G;
    const gateWave = this.passBeats < 3 ? Math.exp(-this.passBeats * 1.4) : 0;
    const bar = (a.beatInBar === 0 ? 0.3 : 0.1) * pulse;
    let k = k0;
    for (let i = 0; i < NL; i++, k++) {
      while (mod(k, GATE) !== LOGO_AT) k++;
      const r = k - vis;
      const slot = mod(k, 64);
      if (this.slotK[slot] !== k) { this.slotK[slot] = k; this.assign(slot, k, v); }
      off[i * 3] = pathX(k);
      off[i * 3 + 1] = pathY(k) - ny;
      off[i * 3 + 2] = -(warp(k) - w0) * SP;
      const chase = Math.exp(-(r - fb * 7) * (r - fb * 7) * 0.45) * Math.pow(1 - fb, 1.5) * kin;
      const wave = gateWave * Math.exp(-(r - this.passBeats * 11) * (r - this.passBeats * 11) * 0.25);
      const near = 0.15 + 0.85 * smooth(0.8, 3.0, r);
      info[i * 4] = near * (0.6 + 0.15 * kin + 1.4 * chase + 2.0 * wave + bar + 0.25 * drop) * lightsOn(Lt, Lw, -off[i * 3 + 2]);
      info[i * 4 + 1] = this.slotCol[slot];
      info[i * 4 + 2] = this.slotStyle[slot];
      info[i * 4 + 3] = hash(k);
    }
    const ro = this.rOff.array as Float32Array;
    const ri = this.rInfo.array as Float32Array;
    const cv = mod(v, 4);
    for (let i = 0; i < NR; i++) {
      const kr = k0 + i;
      const r = kr - vis;
      ro[i * 3] = pathX(kr);
      ro[i * 3 + 1] = 0;
      ro[i * 3 + 2] = -(warp(kr) - w0) * SP;
      const chase = Math.exp(-(r - fb * 7) * (r - fb * 7) * 0.45) * Math.pow(1 - fb, 1.5) * kin;
      const wave = gateWave * Math.exp(-(r - this.passBeats * 11) * (r - this.passBeats * 11) * 0.25);
      const down = mod(kr, 4) === 0;   // a bar's downbeat: a logo passes there too
      const near = 0.45 + 0.55 * smooth(0.2, 1.6, r);
      ri[i * 4] = near * ((down ? 0.6 : 0.36) + 0.12 * kin + 1.1 * chase + 1.6 * wave + 0.2 * drop) * (mod(kr, GATE) === 0 ? 1.25 : 1)
        * lightsOn(Lt, Lw, -ro[i * 3 + 2]);
      // Palette positions: 0 = A (often near white: the downbeats), 1 = B, 2 = C
      ri[i * 4 + 1] = down ? (cv === 2 ? 1.0 : 0.4)
        : cv === 0 ? 1.0 : cv === 1 ? (mod(kr, 2) ? 1.0 : 1.6) : cv === 2 ? 1.25 + 0.35 * Math.sin(kr * 0.7) : 1.45;
      ri[i * 4 + 2] = hash(kr * 0.71 + 3.0);
      ri[i * 4 + 3] = 0;
    }
    this.rOff.needsUpdate = true;
    this.rInfo.needsUpdate = true;

    // ---- Gates: the one just passed (while the camera is still inside it) and the next three ----
    const gBase = Math.floor(vis / GATE);
    for (let j = 0; j < NG; j++) {
      const kg = (gBase + j) * GATE;
      const r = kg - vis;
      const gx = pathX(kg), gy = pathY(kg) - ny, gz = -(warp(kg) - w0) * SP;
      const visible = r > -0.8 && gz > -LIGHT_AHEAD * SP + 40;   // never out past the core
      const charge = smooth(5, 0.3, r) * (0.4 + 0.6 * kin) + gateWave * Math.exp(-(r - this.passBeats * 11) * (r - this.passBeats * 11) * 0.15) * 1.5;
      const through = smooth(0.6, 0, Math.abs(r));   // the slot's walls blaze as the camera goes through (the rush makes it short)
      const on = lightsOn(Lt, Lw, -gz);
      // its own move: a gate sinks into its reflection as its lights go out, and rises as they come on
      const lit = litBase(Lt, Lw, -gz);
      const sink = GATE_SINK * (1 - lit);
      for (let m = 0; m < 2; m++) {
        const gm = this.gates[j + m * NG];
        const gu = this.gateU[j + m * NG];
        gm.visible = visible;
        (gu.uOff.value as THREE.Vector3).set(gx, gy, gz);
        gu.uCharge.value = charge + 0.5 * pulse;
        gu.uFlashG.value = through * kin + drop * 0.5;
        gu.uSeedG.value = mod(kg / GATE, 97);
        gu.uOn.value = on;
        gu.uSink.value = sink;
      }
      // The aura behind the gate, drawn as a frame with style 3
      const ai = NL + j;
      off[ai * 3] = gx;
      off[ai * 3 + 1] = gy - sink;   // (it sinks with its gate: the frames' passes are clipped at the floor)
      off[ai * 3 + 2] = gz - 4.6;
      // (the core's light round the gate: it goes down with its gate, and carries the light gathered into the core)
      info[ai * 4] = visible && r > 0.2 && r < FADE_R ? (0.5 + 0.6 * charge + 0.4 * pulse) * smooth(0.2, 1.5, r) * (1 + 0.6 * gather) * lit : 0;
      info[ai * 4 + 1] = 0.3;
      info[ai * 4 + 2] = 3;
      info[ai * 4 + 3] = 0;
    }
    this.fOff.needsUpdate = true;
    this.fInfo.needsUpdate = true;
    // The two gates ahead cast the shafts (from where they stand: a sunk gate casts none above the floor)
    const n0 = (gBase + 1) * GATE;
    const zA = -(warp(n0) - w0) * SP, zB = -(warp(n0 + GATE) - w0) * SP;
    this.u.uGateA.value.set(pathX(n0), pathY(n0) - ny - GATE_SINK * (1 - litBase(Lt, Lw, -zA)), zA, 1);
    this.u.uGateB.value.set(pathX(n0 + GATE), pathY(n0 + GATE) - ny - GATE_SINK * (1 - litBase(Lt, Lw, -zB)), zB, 1);

    // ---- Floor, streaks ----
    this.floor.position.set(cx, FLOOR_Y, -330);
    this.sparks.visible = this.burstT < 2.6; // drawn only while a burst lives
    this.sparkU.uBurstT.value = this.burstT;
    const bz = -(warp(this.burstK) - w0) * SP;
    this.sparkU.uBurstGain.value = this.burstGain * lightsOn(Lt, Lw, -bz);
    this.sparkU.uBurstPos.value.set(pathX(this.burstK), pathY(this.burstK), bz);
    // The shock ring runs out over the floor from the gate's foot for a few beats after the pass
    const ring = this.passBeats < 4 ? Math.exp(-this.passBeats * 0.7) * smooth(4, 3, this.passBeats) * (0.4 + 0.6 * kin) : 0;
    this.floorU.uRing.value.set(pathX(this.burstK), bz, 3 + 60 * this.passBeats, ring);
    this.streakU.uCamXY.value.set(cx, cy);
    // Longer with the speed (the rush stretches them), but never a curtain over the picture
    this.streakU.uLen.value = 1.5 + Math.min(this.speed, 14) * 1.7 + 4 * pass * kin;
    this.streakU.uStreakGain.value = (0.25 + 0.5 * kin + 0.7 * kick + 0.45 * pass * kin) * (1 + 0.5 * drop);
  }
}
