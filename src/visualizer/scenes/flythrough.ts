// Flythrough: an endless corridor of Aphex logos.
//
// Neon outlines of the logo, one for every beat, curve away down a winding
// path over a mirror floor. Every two bars a solid gate of the logo stands in
// the way, and on the downbeat the camera threads the slot that runs through
// its letters. A light core far down the path shines through the gates, so
// each one throws logo-shaped shafts through the haze and long shadows on
// the floor. Speed lines and dust give the near space depth.
//
// The camera's z is always 0: the world is drawn relative to it, so the
// numbers stay small however long the set runs.

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, U } from '../scene';
import { logoGeometry } from '../logo';
import { Base, persp } from './kit';

const SP = 10;          // world units between logo frames: one beat of travel at full speed
const G = 8;            // logo units to world units: frames and gates are 80 wide
const GATE = 8;         // every 8th frame is a solid gate: one every two bars
const NF = 28;          // frames drawn ahead of the camera
const NG = 4;           // gates drawn (the one just passed, and three ahead)
const NOTCH = 0.42;     // camera height above the logo's centre (logo units): the slot under the top bars
const FLOOR_Y = -NOTCH * G - 9.6;
const LIGHT_AHEAD = 34; // the light core sits this many frames down the path
const STREAKS = 360;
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

// A distance field of the logo four times finer than the shared one (whose corners round
// off when a frame is close), built once from the crisp channel of the shared logo texture.
const SDF_W = 2048, SDF_H = 512, SDF_R = 96; // texels; the field spans +-SDF_R texels
function sharpSdf(): THREE.DataTexture {
  const img = (U.uLogo.value as THREE.Texture).image as HTMLCanvasElement;
  const cv = document.createElement('canvas');
  cv.width = SDF_W; cv.height = SDF_H;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  cx.drawImage(img, 0, 0, SDF_W, SDF_H);
  const src = cx.getImageData(0, 0, SDF_W, SDF_H).data;
  const n = SDF_W * SDF_H;
  const outside = new Float64Array(n), inside = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const on = src[i * 4] >= 128;
    outside[i] = on ? 0 : 1e20;
    inside[i] = on ? 1e20 : 0;
  }
  edt(outside, SDF_W, SDF_H);
  edt(inside, SDF_W, SDF_H);
  const data = new Uint8Array(n);
  for (let y = 0; y < SDF_H; y++) {
    for (let x = 0; x < SDF_W; x++) {
      const i = y * SDF_W + x;
      const d = Math.sqrt(outside[i]) - Math.sqrt(inside[i]);
      data[(SDF_H - 1 - y) * SDF_W + x] = clamp(Math.round((d / SDF_R * 0.5 + 0.5) * 255), 0, 255);
    }
  }
  const tex = new THREE.DataTexture(data, SDF_W, SDF_H, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}
/** Squared Euclidean distance transform in place (Felzenszwalb and Huttenlocher). */
function edt(g: Float64Array, W: number, H: number): void {
  const n = Math.max(W, H);
  const f = new Float64Array(n), d = new Float64Array(n), z = new Float64Array(n + 1);
  const v = new Int32Array(n);
  function pass(len: number): void {
    let k = 0;
    v[0] = 0; z[0] = -1e20; z[1] = 1e20;
    for (let q = 1; q < len; q++) {
      let s = 0;
      do {
        const r = v[k];
        s = (f[q] + q * q - f[r] - r * r) / (2 * q - 2 * r);
      } while (s <= z[k] && --k > -1);
      k++;
      v[k] = q; z[k] = s; z[k + 1] = 1e20;
    }
    k = 0;
    for (let q = 0; q < len; q++) {
      while (z[k + 1] < q) k++;
      const r = v[k];
      d[q] = (q - r) * (q - r) + f[r];
    }
  }
  for (let x = 0; x < W; x++) {
    for (let y = 0; y < H; y++) f[y] = g[y * W + x];
    pass(H);
    for (let y = 0; y < H; y++) g[y * W + x] = d[y];
  }
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) f[x] = g[y * W + x];
    pass(W);
    for (let x = 0; x < W; x++) g[y * W + x] = d[x];
  }
}

// ---------------------------------------------------------------------------
// One NaN or Inf pixel would spread through the bloom and black out the whole screen. Every
// operation GLSL leaves undefined (normalize of zero, a division by what can be zero, pow of
// what can dip under zero, atan(0, 0)) is guarded where it happens; this only keeps every
// output in a range the half-float target holds.
const SAFE = /* glsl */ `
vec3 safe(vec3 c) { return clamp(c, 0.0, 64.0); }
`;

const FLY = GLSL_COMMON + /* glsl */ `
uniform sampler2D uSdfHi;
uniform vec3 uLight;
uniform vec4 uGateA, uGateB;     // the next two gates: xyz = centre, w = 1 when there
uniform float uFloorY, uZoff, uPass, uGlow;
#define GW 8.0
#define SPW 10.0

// normalize() that a zero vector cannot turn into a NaN
vec3 nrm(vec3 v) { return v / max(length(v), 1e-6); }

// Signed distance to the logo's outline in logo units (x -5..5); < 0 inside the letters.
// The field reaches ${(SDF_R * 10 / SDF_W).toFixed(4)} logo units; past the logo's box it grows with the distance to the box.
float logoSd(vec2 q) {
  vec2 uv = vec2(q.x * 0.1 + 0.5, q.y * 0.4 + 0.5);
  vec2 o = max(abs(uv - 0.5) - 0.5, 0.0) * vec2(10.0, 2.5);
  return (texture2D(uSdfHi, clamp(uv, 0.0, 1.0)).r - 0.5) * ${(2 * SDF_R * 10 / SDF_W).toFixed(4)} + length(o);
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
vec2 destL(vec3 rd, vec3 dirL, vec3 rt, vec3 up) {
  float fz = dot(rd, dirL);
  if (fz < 0.85) return vec2(0.0);
  vec2 q = vec2(dot(rd, rt), dot(rd, up)) / fz;
  return logo(q / (DEST * (1.0 + 0.015 * uBeat)) + vec2(0.0, 0.105));
}
vec3 dest(vec3 rd, vec3 dirL, vec3 rt, vec3 up, vec3 col) {
  vec2 L = destL(rd, dirL, rt, up);
  float halo = L.y * (1.0 - L.x);
  float corona = 0.5 + 1.6 * exp(-acos(clamp(dot(rd, dirL), -1.0, 1.0)) * 14.0);
  col *= 1.0 - L.x * 0.94;
  return col + uColC * L.x * 0.025 + mix(uColA, uColB, 0.3) * halo * corona * (0.3 + 0.35 * uBeat);
}
vec3 ndcRay(vec2 q) {
  vec4 v = uInvProj * vec4(q, 1.0, 1.0);
  return nrm(mat3(uCamWorld) * (v.xyz / (abs(v.w) < 1e-6 ? 1e-6 : v.w)));
}
// How much of the core can be seen at screen point q: the two gates ahead and the far logo block it.
float coreVis(vec2 q, vec3 ro, vec3 dirL, vec3 rt, vec3 up) {
  vec3 d = ndcRay(q);
  float vis = 1.0 - destL(d, dirL, rt, up).x;
  if (d.z < -1e-3) {
    float t = (uGateA.z - ro.z) / d.z;
    if (t > 0.0) vis *= 1.0 - logo((ro.xy + d.xy * t - uGateA.xy) / (GW * 5.0)).x;
    t = (uGateB.z - ro.z) / d.z;
    if (t > 0.0) vis *= 1.0 - logo((ro.xy + d.xy * t - uGateB.xy) / (GW * 5.0)).x;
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
  col += uColA * (pow(c, 4000.0) * 4.0 + pow(c, 350.0) * 0.6) + mix(uColA, uColB, 0.5) * pow(c, 80.0) * 0.1;
  col = dest(rd, toL, rt, up, col);
  // An anamorphic streak through the core, flat on the screen
  vec2 sp = gl_FragCoord.xy / uRes * 2.0 - 1.0;
  vec2 asp = vec2(uRes.x / uRes.y, 1.0);
  vec2 dl = (sp - uLightScr.xy) * asp;
  col += mix(uColB, uColA, 0.35) * exp(-abs(dl.y) * 110.0) * exp(-abs(dl.x) * 1.1) * uLightScr.z * (0.5 + 0.5 * uBeat) * 1.0;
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
  col += mix(uColB, uColA, 0.4) * beams * seen * exp(-r * 1.7) * smoothstep(0.02, 0.12, r) * (0.3 + 0.35 * uBeat) * uGlow * uLightScr.z;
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

const FLOOR_FS = FLY_FS + /* glsl */ `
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
  float zw = p.z + uZoff;
  float fz = abs(fract(zw / SPW + 0.5) - 0.5) * SPW;
  float fx = abs(fract(p.x / 5.0 + 0.5) - 0.5) * 5.0;
  float seamZ = line(fz, 0.035);
  float seamX = line(fx, 0.025);
  col += mix(uColC, uColB, 0.5) * (seamZ * 0.6 + seamX * 0.3) * (0.25 + 1.2 * lit * pool + 0.5 * uBeat + 2.0 * uPass);
  col += uColA * exp(-fz * 1.3) * 0.12 * (0.3 + 0.7 * uBeat) * lit;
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
  gl_FragColor = vec4(safe(col), 1.0);
}`;

// ---------------------------------------------------------------------------
// The gates: the extruded logo, chrome with a neon inlay, LED cells and a
// seam of light through the slab.
const GATE_VS = /* glsl */ `
uniform vec3 uOff;
uniform float uFloorY, uMirror;
varying vec3 vL;
varying vec3 vN;
varying vec3 vW;
void main() {
  vL = position;
  vN = normal;
  vec3 w = position * 8.0 + uOff;
  if (uMirror > 0.5) { w.y = 2.0 * uFloorY - w.y; vN.y = -vN.y; }
  vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const GATE_FS = FLY_FS + /* glsl */ `
uniform float uMirror, uCharge, uFlashG, uSeedG;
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
  col += mix(uColB, uColA, 0.5) * sweep * cap * (0.2 + 0.7 * uBeat);
  // From afar the faces glow in the palette so the gate reads as a solid logo; close up they go
  // dark so the neon carries the slot
  col += mix(uColC, uColB, 0.35 + 0.4 * clamp(vL.y + 0.5, 0.0, 1.0)) * cap * smoothstep(14.0, 60.0, dist) * (0.32 + 0.25 * uBeat);
  // Machined grooves along the bars
  col *= mix(1.0, 0.45, cap * smoothstep(0.36, 0.5, abs(fract(vL.y * 55.0) - 0.5)));
  // A neon inlay just inside each letter's edge
  float inl = line(sd + 0.45, 0.05);
  col += mix(uColA, vec3(1.0), 0.3) * inl * cap * (0.8 + 1.0 * uCharge + 2.0 * uFlashG);
  // (min: at an edge-on sliver the interpolated position lands far outside the logo and exp() would overflow)
  col += uColA * exp(min(sd, 0.0) * 3.0) * cap * 0.06 * (0.5 + uCharge);
  // LED cells; a sweep runs across the logo every bar
  vec2 cg = vL.xy * 30.0;
  float h = hash21(floor(cg) + uSeedG * 13.0);
  float sq = 1.0 - smoothstep(0.24, 0.34, max(abs(fract(cg.x) - 0.5), abs(fract(cg.y) - 0.5)));
  float led = step(0.93, h) * step(sd, -0.9) * sq * cap;
  float run = exp(-abs(fract(vL.x * 0.1 + 0.5 - uBar) - 0.5) * 10.0);
  col += mix(uColB, uColC, step(0.97, h)) * led * (0.12 + 1.2 * run * (0.3 + uBeat) + uFlashG);
  // The slab's sides: a seam of light half way through, and bands across the depth
  col += uColB * exp(-abs(vL.z) * 28.0) * side * (0.4 + 0.8 * uCharge + 3.0 * uFlashG);
  col += uColC * line(abs(fract(vL.z * 6.0 + 0.5) - 0.5), 0.04) * side * (0.25 + 1.5 * uFlashG);
  col = mix(col, haze(V), smoothstep(90.0, 230.0, dist) * 0.85);
  if (uMirror > 0.5) col *= 0.55;
  gl_FragColor = vec4(safe(col), 1.0);
}`;

// ---------------------------------------------------------------------------
// Speed lines streaming past, and dust glinting in the shafts.
const STREAK_VS = /* glsl */ `
uniform float uRun, uLen;
uniform vec2 uCamXY;
uniform vec3 uColA, uColB, uColC;
attribute vec4 aS;   // angle, radius, phase, random
varying vec3 vC;
void main() {
  float span = 240.0;
  float speed = (3.0 + floor(aS.w * 4.0)) * 0.25;
  float z = 12.0 - mod(aS.z * span + uRun * speed, span);
  float len = 0.5 + uLen * (0.6 + aS.w * 1.6);
  vec2 dir = vec2(cos(aS.x), sin(aS.x));
  vec2 side = vec2(-dir.y, dir.x);
  float w = 0.02 + 0.03 * aS.w;
  vec3 p = vec3(uCamXY + dir * aS.y + side * position.x * w, z + position.y * len);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  float fade = smoothstep(-230.0, -150.0, z) * (1.0 - smoothstep(4.0, 12.0, z));
  vec3 c = aS.w < 0.33 ? uColA : aS.w < 0.75 ? uColB : uColC;
  vC = mix(c, vec3(1.0), 0.3) * fade * (1.0 - position.y * 0.85);
}`;

const STREAK_FS = SAFE + /* glsl */ `
uniform float uStreakGain;
varying vec3 vC;
void main() { gl_FragColor = vec4(safe(vC * uStreakGain), 1.0); }`;

const DUST_VS = FLY + /* glsl */ `
uniform float uRun, uSize;
attribute vec4 aS;
varying vec3 vCol;
void main() {
  float span = 160.0;
  vec3 p = vec3((aS.x - 0.5) * 80.0, uFloorY + aS.y * 36.0, 6.0 - mod(aS.z * span + uRun, span));
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.35 + aS.w) / max(1.0, -mv.z);
  vec3 dl = uLight - p;
  float shaft = lightAt(p) * 40000.0 / (dot(dl, dl) + 30000.0);
  float tw = 0.6 + 0.4 * sin(uTime * (1.5 + aS.w * 4.0) + aS.w * 50.0);
  float fade = smoothstep(-154.0, -110.0, p.z) * (1.0 - smoothstep(1.0, 6.0, p.z));
  vCol = mix(uColB, uColA, aS.w) * (0.08 + 0.9 * shaft) * tw * fade * (0.7 + 0.6 * uHigh);
}`;

// Sparks thrown off the slot when the camera goes through a gate: they shoot
// ahead, slow, fall toward the floor, and the camera flies through them.
const SPARK_VS = /* glsl */ `
uniform float uBurstT, uSize, uFloorY;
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
  vec3 p = uBurstPos + vec3(dir * (1.2 + aS.y * 2.5), 0.0);
  p += vec3(dir * (6.0 + aS.y * 22.0), -(45.0 + aS.z * 55.0)) * e;
  p.y -= 4.0 * t * t;
  p.y = max(p.y, uFloorY + 0.1);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  float life = (1.0 - smoothstep(0.4, 2.6, t)) * step(0.0, t);
  gl_PointSize = uSize * (0.5 + aS.w) * (0.6 + life) / max(0.5, -mv.z);
  vCol = mix(mix(uColA, vec3(1.0), 0.6), uColB, smoothstep(0.0, 1.6, t + aS.w * 0.5)) * life * (1.4 + aS.z);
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

  // Uniforms every material here shares (plus the page's U)
  private u = {
    uSdfHi: { value: sharpSdf() },
    uLight: { value: new THREE.Vector3(0, 0, -340) },
    uGateA: { value: new THREE.Vector4() },
    uGateB: { value: new THREE.Vector4() },
    uFloorY: { value: FLOOR_Y },
    uZoff: { value: 0 },
    uPass: { value: 0 },
    uGlow: { value: 1 },
    uRun: { value: 0 },
  };
  private bgU = {
    uCamWorld: { value: new THREE.Matrix4() },
    uInvProj: { value: new THREE.Matrix4() },
    uLightScr: { value: new THREE.Vector3() },
  };
  private streakU = { uLen: { value: 1 }, uCamXY: { value: new THREE.Vector2() }, uStreakGain: { value: 1 } };
  private dustU = { uSize: { value: 40 } };
  private sparkU = { uBurstT: { value: 99 }, uBurstPos: { value: new THREE.Vector3() } };
  private burstK = 0;
  private burstT = 99;

  private fOff: THREE.InstancedBufferAttribute;
  private fInfo: THREE.InstancedBufferAttribute;
  private gates: THREE.Mesh[] = [];
  private gateU: Uni[] = [];
  private floor: THREE.Mesh;

  private dist = 0;          // frames travelled (phase-locked to the beat when the kick is in)
  private started = false;
  private lastGate = 0;
  private passBeats = 99;    // beats since the camera last went through a gate
  private lastVis = 0;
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
    this.fOff = new THREE.InstancedBufferAttribute(new Float32Array(NF * 3 + 3 * NG), 3);
    this.fInfo = new THREE.InstancedBufferAttribute(new Float32Array(NF * 4 + 4 * NG), 4);
    this.fOff.setUsage(THREE.DynamicDrawUsage);
    this.fInfo.setUsage(THREE.DynamicDrawUsage);
    fg.setAttribute('aOff', this.fOff);
    fg.setAttribute('aInfo', this.fInfo);
    fg.instanceCount = NF + NG;
    [1, 0].forEach((mirror) => {
      const m = new THREE.Mesh(fg, new THREE.ShaderMaterial({
        uniforms: shared({ uMirror: { value: mirror } }), vertexShader: FRAME_VS, fragmentShader: FRAME_FS,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      m.frustumCulled = false;
      m.renderOrder = mirror ? -4 : 5;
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
      const gu: Uni = { uOff: { value: new THREE.Vector3() }, uMirror: { value: mirror }, uCharge: { value: 0 }, uFlashG: { value: 0 }, uSeedG: { value: 0 } };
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

    // Floor
    const flg = new THREE.PlaneGeometry(1400, 720);
    flg.rotateX(-Math.PI / 2);
    this.floor = new THREE.Mesh(flg, new THREE.ShaderMaterial({
      uniforms: shared({}), vertexShader: FLOOR_VS, fragmentShader: FLOOR_FS,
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
    const sparks = new THREE.Points(kg, new THREE.ShaderMaterial({
      uniforms: shared(Object.assign({}, this.dustU, this.sparkU)), vertexShader: SPARK_VS, fragmentShader: DUST_FS,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    sparks.frustumCulled = false;
    sparks.renderOrder = 8;
    this.scene.add(sparks);
  }

  enter(): void {
    this.started = false;
    this.burstT = 99;
    this.passBeats = 99;
    this.speed = 0;
    this.slotK.fill(-1e9);
  }

  resize(w: number, h: number): void {
    super.resize(w, h);
    this.dustU.uSize.value = 46 * Math.max(1, h) / 1080;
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

    // ---- Travel: a frame a beat, phase-locked so the camera goes through a gate on the downbeat ----
    const target = (a.beatIndex || 0) + fb;
    if (!this.started) {
      this.started = true;
      this.dist = mod(target, GATE);
      this.lastGate = Math.floor(this.dist / GATE);
      this.lastVis = this.dist;
    }
    if (a.onDrop) this.dist += mod(target - this.dist, GATE); // a warp to the next gate, under the drop's flash
    let err = target - this.dist;
    err -= GATE * Math.floor(err / GATE + 0.5);
    const lockW = smooth(0.35, 0.75, inten);
    const cruise = Math.min(1, 0.12 + 0.9 * inten);
    const rate = (bpm / 60) * (cruise + (1 - cruise) * lockW);
    this.dist += dt * rate * (1 + clamp(err * 0.9, -0.6, 1.5) * lockW);
    const vis = this.dist + (1 - Math.pow(1 - fb, 3) - fb) * kin;
    const gi = Math.floor(vis / GATE);
    if (gi > this.lastGate) { this.passBeats = 0; this.burstK = gi * GATE; this.burstT = 0; }
    this.burstT = Math.min(99, this.burstT + dt);
    this.lastGate = gi;
    this.passBeats = Math.min(99, this.passBeats + dt * bpm / 60);
    const pass = Math.exp(-this.passBeats * 2.2);
    if (dt > 0) this.speed += (clamp((vis - this.lastVis) / dt, 0, 12) - this.speed) * (1 - Math.exp(-dt * 10));
    this.lastVis = vis;

    // ---- Camera ----
    const vt = mod(v, 4);
    const c = this.cam;
    const ke = 1 - Math.exp(-dt * 0.8);
    c.sway += ((vt === 1 ? 0.06 : vt === 2 ? 0.1 : 0.02) - c.sway) * ke;
    c.la += ((vt === 2 ? 4.5 : vt === 1 ? 2.2 : 3.2) - c.la) * ke;
    c.fov += ((vt === 1 ? 80 : vt === 3 ? 70 : 75) - c.fov) * ke;
    c.pitch += ((vt === 3 ? 0.035 : vt === 2 ? -0.02 : 0) - c.pitch) * ke;
    const cx = pathX(vis), cy = pathY(vis);
    const accel = pathX(vis + 1) - 2 * cx + pathX(vis - 1);
    const roll = -accel * 0.35 + c.sway * Math.sin(f.t * 0.37 + 1.0);
    const cam = this.camera;
    cam.position.set(cx, cy, 0);
    this.look.set(pathX(vis + c.la), pathY(vis + c.la) + c.pitch * c.la * SP, -c.la * SP);
    cam.up.set(Math.sin(roll), Math.cos(roll), 0);
    cam.lookAt(this.look);
    cam.fov = c.fov + 5 * kick + 10 * pass * kin + 14 * drop;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    this.bgU.uCamWorld.value.copy(cam.matrixWorld);
    this.bgU.uInvProj.value.copy(cam.projectionMatrixInverse);

    // ---- The core, far down the path ----
    const L = this.u.uLight.value;
    L.set(pathX(vis + LIGHT_AHEAD), pathY(vis + LIGHT_AHEAD), -LIGHT_AHEAD * SP);
    cam.getWorldDirection(this.look);
    const front = this.look.dot(this.tmp.set(L.x - cx, L.y - cy, L.z)) > 0 ? 1 : 0;
    this.tmp.copy(L).project(cam);
    this.bgU.uLightScr.value.set(this.tmp.x, this.tmp.y, front);
    this.u.uGlow.value = (0.75 + 0.35 * kin + 0.25 * pulse + 0.6 * pass * kin) * (1 + 0.3 * drop);
    this.u.uZoff.value = mod(vis * SP, 400);
    this.u.uRun.value = mod(vis * SP, 4800);
    this.u.uPass.value = pass;

    // ---- Frames ----
    const off = this.fOff.array as Float32Array;
    const info = this.fInfo.array as Float32Array;
    const k0 = Math.floor(vis) + 1;
    const ny = NOTCH * G;
    const gateWave = this.passBeats < 3 ? Math.exp(-this.passBeats * 1.4) : 0;
    for (let i = 0; i < NF; i++) {
      const k = k0 + i;
      const r = k - vis;
      const slot = mod(k, 64);
      if (this.slotK[slot] !== k) { this.slotK[slot] = k; this.assign(slot, k, v); }
      off[i * 3] = pathX(k);
      off[i * 3 + 1] = pathY(k) - ny;
      off[i * 3 + 2] = -r * SP;
      const isGate = mod(k, GATE) === 0;
      const chase = Math.exp(-(r - fb * 7) * (r - fb * 7) * 0.45) * Math.pow(1 - fb, 1.5) * kin;
      const wave = gateWave * Math.exp(-(r - this.passBeats * 11) * (r - this.passBeats * 11) * 0.25);
      const bar = (a.beatInBar === 0 ? 0.3 : 0.1) * pulse;
      const near = 0.15 + 0.85 * smooth(0.8, 3.0, r);
      info[i * 4] = isGate ? 0 : near * (0.38 + 0.12 * kin + 1.4 * chase + 2.0 * wave + bar + 0.25 * drop);
      info[i * 4 + 1] = this.slotCol[slot];
      info[i * 4 + 2] = this.slotStyle[slot];
      info[i * 4 + 3] = hash(k);
    }

    // ---- Gates: the one just passed (while the camera is still inside it) and the next three ----
    const gBase = Math.floor(vis / GATE);
    for (let j = 0; j < NG; j++) {
      const k = (gBase + j) * GATE;
      const r = k - vis;
      const visible = r > -0.8;
      const gx = pathX(k), gy = pathY(k) - ny, gz = -r * SP;
      const charge = smooth(5, 0.3, r) * (0.4 + 0.6 * kin) + gateWave * Math.exp(-(r - this.passBeats * 11) * (r - this.passBeats * 11) * 0.15) * 1.5;
      const through = smooth(1.2, 0, Math.abs(r));
      for (let m = 0; m < 2; m++) {
        const gm = this.gates[j + m * NG];
        const gu = this.gateU[j + m * NG];
        gm.visible = visible;
        (gu.uOff.value as THREE.Vector3).set(gx, gy, gz);
        gu.uCharge.value = charge + 0.5 * pulse;
        gu.uFlashG.value = through * kin + drop * 0.5;
        gu.uSeedG.value = mod(k / GATE, 97);
      }
      // The aura behind the gate, drawn as a frame with style 3
      const ai = NF + j;
      off[ai * 3] = gx;
      off[ai * 3 + 1] = gy;
      off[ai * 3 + 2] = gz - 4.6;
      info[ai * 4] = visible && r > 0.2 ? (0.5 + 0.6 * charge + 0.4 * pulse) * smooth(0.2, 1.5, r) : 0;
      info[ai * 4 + 1] = 0.3;
      info[ai * 4 + 2] = 3;
      info[ai * 4 + 3] = 0;
    }
    this.fOff.needsUpdate = true;
    this.fInfo.needsUpdate = true;
    // The two gates ahead cast the shafts
    const n0 = (gBase + 1) * GATE;
    this.u.uGateA.value.set(pathX(n0), pathY(n0) - ny, -(n0 - vis) * SP, 1);
    this.u.uGateB.value.set(pathX(n0 + GATE), pathY(n0 + GATE) - ny, -(n0 + GATE - vis) * SP, 1);

    // ---- Floor, streaks ----
    this.floor.position.set(cx, FLOOR_Y, -330);
    this.sparkU.uBurstT.value = this.burstT;
    this.sparkU.uBurstPos.value.set(pathX(this.burstK), pathY(this.burstK), -(this.burstK - vis) * SP);
    this.streakU.uCamXY.value.set(cx, cy);
    this.streakU.uLen.value = 1.5 + this.speed * 2.2 + 10 * pass * kin;
    this.streakU.uStreakGain.value = (0.25 + 0.5 * kin + 0.8 * kick + 1.2 * pass * kin) * (1 + 0.5 * drop);
  }
}
