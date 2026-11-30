// Logo Tunnel: an endless machined tunnel flown at speed toward a light, with
// the Aphex logo hanging in front of that light as the destination.
//
// One fullscreen shader, but a 3D world: the tunnel (a polygon shaft with
// ribs and logo gates) is intersected analytically, so it costs a handful of
// dot products per pixel at any resolution; only the solid logo is raymarched,
// and only inside its own box. Everything moves to the beat:
//   kick    a shove down the tunnel, the nearest rings and the logo's neon lift
//   beat    a ring of light runs from the camera to the far end; wall plates light as it passes
//   bar     a light sweeps across the logo's face, the gate emblems flare, the meter panels breathe
//   phrase  a new look (camera: centre, low glide, barrel roll, orbit; colour routing),
//           and the logo turns once about its upright axis
//   bands   bass pumps the light behind the logo, mids the emblems, highs the dust and the seams
//   break   the travel slows (the director's), the light and its shafts open up, the rest calms
//   drop    the shafts and beams burst behind the page's own flash
// Its own exit and entrance (transitions-interface.md): the tunnel's POWER. Leaving at a breakdown, its lights
// go out bank by bank from the camera down to the far end, until the logo hangs alone in its light; coming in,
// they come back on from the far end toward the camera (on a drop in one beat, the camera hurled forward and the
// logo flying in out of its light).
// Original work (no Shadertoy source); look after the logo-in-the-middle tunnels of the
// visuals Scott Pagano made for Gareth Emery, which Afik named as the reference.

import * as THREE from 'three';
import { Colors, Frame, GLSL_COMMON, Kind, Moves, Scene, U } from '../scene';

const SEG = 2.0;      // tunnel segment length (world units); the camera covers one per beat
const GATE = 4;       // a logo gate every GATE segments (once per bar at full speed)
const BLOCK = 64;     // segments per z block (keeps shader z small and precise)
const WRAP = 4096;    // segment hash period (z is continuous for a whole visit, so any period is seamless)
const LOGO_D = 4.4;   // how far ahead of the camera the logo hangs
const LOGO_W = 2.05;  // logo half-width (world): fits inside every gate of every shaft
const SIDES = [8, 8, 6, 10]; // the shaft's cross-section, picked on each visit
// Its own move: the front of the dark runs out from FRONT_NEAR (the screen's corners) to FRONT_FAR ahead of the
// camera (the haze), the logo comes in from FLY further on, a drop hurls the camera LUNGE.
const EDGE = 4.4;          // the depth at which the shaft's walls meet the top and bottom of the frame
const FRONT_NEAR = EDGE / 1.6;
const FRONT_FAR = EDGE / 0.07;
const FLY = 3.5;
const LUNGE = 6;

const FRAG = /* glsl */ `
uniform sampler2D uSdf;
uniform vec3 uCamPos;
uniform mat3 uCamRot;
uniform float uTanHalf, uZOff, uSegBase, uN, uRot0;
uniform vec3 uLogoPos;
uniform mat3 uLogoRot;
uniform float uLogoSize;
uniform vec2 uLogoScr, uSunScr;
uniform vec4 uLogoInv;
uniform vec3 uCRib, uCLine, uCLogo, uCSun, uCHaze;
uniform float uWave, uKickL, uSweep, uGlow, uRingRot, uTrail, uBeatPos;
// Its own exit and entrance. uPow: how dark (x), the flare where the lights come on (y), how far the light behind
// the logo opens (z), the power left beyond the front (w); (0, 0, 0, 1) while it simply plays. uPowFront: the depth
// ahead of the camera where the dark ends, and how soft its edge is. uPowSun: the light's size (1 while it plays).
uniform vec4 uPow;
uniform vec2 uPowFront;
uniform float uPowSun;
varying vec2 vUv;

#define R 3.0
#define SEGL ${SEG.toFixed(1)}
#define GATEN ${GATE.toFixed(1)}
#define WRAPN ${WRAP.toFixed(1)}
#define HT 0.14
#define WT 0.12
#define HG 0.7
#define WG 0.5
#define LTH 0.07
#define LBEV 0.018

float gPx; // world size of one pixel at the point being shaded (antialiasing)

// Smoothstep written out: falling ramps (edges reversed) are undefined for the built-in on some GPUs.
// Every call site has a non-zero edge span.
float ss(float a, float b, float x) { float t = clamp((x - a) / (b - a), 0.0, 1.0); return t * t * (3.0 - 2.0 * t); }
// atan(y, x) is undefined at the origin (an exact centre pixel, a ray down the axis): never ask it there.
float atan2s(float y, float x) { return atan(y, abs(x) + abs(y) < 1e-7 ? 1e-7 : x); }

float hash12(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * 0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }

// A line of half-width w at distance d, antialiased for the pixel size: it keeps its energy
// when it gets thinner than a pixel instead of shimmering.
float aline(float d, float w) {
  float f = w + gPx;
  return ss(f, 0.0, d) * (w / f);
}

float sdLogo(vec2 p) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(p, -b, b);
  float d = (texture2D(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5)).r - 0.5) * 0.25;
  return d + length(p - q);
}

// ---- tunnel ---------------------------------------------------------------
// One pass over the polygon's faces gives the exit from the shaft (apothem R) and, for
// each rib family, the interval the ray spends inside the free core (apothem R - H):
// the ribs live in the shell between the core and the wall. Rays may start anywhere
// inside the shaft (the camera, or a point on a wall for a reflection).
void shaft(vec3 ro, vec3 rd, out float tw, out vec2 nW, out vec2 cT, out vec2 cG) {
  tw = 1e6; nW = vec2(0.0, -1.0);
  cT = vec2(-1e6, 1e6); cG = vec2(-1e6, 1e6);
  float da = TAU / uN;
  vec2 n = vec2(cos(uRot0), sin(uRot0));
  mat2 st = mat2(cos(da), sin(da), -sin(da), cos(da));
  for (int i = 0; i < 12; i++) {
    if (float(i) >= uN) break;
    float den = dot(rd.xy, n);
    float o = dot(ro.xy, n);
    if (den > 1e-5) {
      float t = (R - o) / den;
      if (t < tw) { tw = t; nW = n; }
      cT.y = min(cT.y, (R - HT - o) / den);
      cG.y = min(cG.y, (R - HG - o) / den);
    } else if (den < -1e-5) {
      cT.x = max(cT.x, (R - HT - o) / den);
      cG.x = max(cG.x, (R - HG - o) / den);
    } else {
      if (o > R - HT) cT = vec2(1e6, -1e6);
      if (o > R - HG) cG = vec2(1e6, -1e6);
    }
    n = st * n;
  }
  tw = max(tw, 0.0);
}

// First rib of a family (period P, width W) met while the ray is in the shell during
// [ta, tb], either way along z. Returns t and sets m: 1 = inner face, 2 = end face.
float ribSpan(vec3 ro, vec3 rd, float ta, float tb, float P, float W, out float m) {
  m = 0.0;
  if (tb <= ta) return 1e6;
  float zs = uZOff + ro.z + rd.z * ta;
  float k = floor(zs / P);
  float l = zs - k * P;
  if (l < W) { m = 1.0; return ta; }
  float zf = rd.z > 0.0 ? (k + 1.0) * P : k * P + W;
  float tf = (zf - uZOff - ro.z) / (abs(rd.z) < 1e-5 ? 1e-5 : rd.z);
  if (tf > ta && tf < tb) { m = 2.0; return tf; }
  return 1e6;
}

// The shell is everything outside the core interval c, up to the wall at tw.
float ribs(vec3 ro, vec3 rd, vec2 c, float tw, float P, float W, out float m) {
  float m1;
  bool hitsCore = c.x < c.y && c.y > 0.0;
  if (!hitsCore) return ribSpan(ro, rd, 0.0, tw, P, W, m);
  float t = ribSpan(ro, rd, 0.0, min(c.x, tw), P, W, m);   // before entering the core (if outside it)
  if (t < 1e5) return t;
  t = ribSpan(ro, rd, max(c.y, 0.0), tw, P, W, m1);
  m = m1;
  return t;
}

struct Hit { float t; float m; vec3 p; vec3 n; };
// m: 0 wall, 1 rib inner, 2 rib end, 3 gate inner, 4 gate end
Hit tunnel(vec3 ro, vec3 rd) {
  float tw; vec2 nw, cT, cG;
  shaft(ro, rd, tw, nw, cT, cG);
  Hit h; h.t = tw; h.m = 0.0;
  float m;
  float t1 = ribs(ro, rd, cT, tw, SEGL, WT, m);
  if (t1 < h.t) { h.t = t1; h.m = m; }
  float t2 = ribs(ro, rd, cG, tw, SEGL * GATEN, WG, m);
  if (t2 < h.t) { h.t = t2; h.m = m + 2.0; }
  h.p = ro + rd * h.t;
  h.n = (h.m == 2.0 || h.m == 4.0) ? vec3(0.0, 0.0, -sign(rd.z)) : vec3(-nw, 0.0);
  return h;
}

// Polygon face frame at a point: face normal (outward), tangent, u along the face.
void faceAt(vec2 xy, out vec2 n, out vec2 tg, out float u) {
  float da = TAU / uN;
  float a = atan2s(xy.y, xy.x) - uRot0;
  float an = uRot0 + floor(a / da + 0.5) * da;
  n = vec2(cos(an), sin(an));
  tg = vec2(-n.y, n.x);
  u = dot(xy, tg);
}

float segHash(float s, float salt) { return hash12(vec2(mod(s, WRAPN), salt)); }

// Its own exit and entrance: how much of its power the tunnel's lights have at depth z (the dark runs from the
// camera to uPowFront.x; the lights flare where they come on). Exactly 1 while the show simply plays.
float powerAt(float z) {
  float x = (z - uPowFront.x) / uPowFront.y;
  float y = x - 0.6;
  return 1.0 - uPow.x + uPow.x * ss(0.0, 1.0, x) * uPow.w + uPow.y * exp(-y * y * 4.0);
}

// A ring of light that runs from the camera down the tunnel on every beat.
float waveAt(float z) {
  float front = 3.0 + uWave * 44.0;
  float tail = 1.0 - uWave;
  return exp(-abs(z - front) * 0.5) * tail * sqrt(max(tail, 0.0)) * ss(0.0, 0.08, uWave) * 1.8 * uInt;
}

// What glows by itself at a tunnel hit (used directly and in reflections).
vec3 emissive(Hit h, float zRel) {
  if (h.t > 1e5) return vec3(0.0);                      // no surface: nothing glows
  float zA = uZOff + h.p.z;
  float segF = floor(zA / SEGL);
  float seg = segF + uSegBase;
  float zz = zA - segF * SEGL;
  float wv = waveAt(zRel);
  float kk = uKickL * exp(-abs(zRel) * 0.25) * 0.55;   // the kick lifts the nearest rings
  float tn = tan(PI / uN);
  vec2 fn, tg; float u;
  faceAt(h.p.xy, fn, tg, u);
  float ap = dot(h.p.xy, fn);                           // distance of the point from the axis, per face
  float hw = ap * tn;                                   // half-width of the face there
  vec3 e = vec3(0.0);
  if (h.m == 1.0) {
    // rib inner face: a strip light, broken at the polygon corners
    float strip = aline(abs(zz - WT * 0.5), 0.018);
    float gap = ss(0.02, 0.1, hw - abs(u));
    float on = 0.55 + 0.45 * sin(seg * 1.7 + uTime * 0.8);
    e += uCRib * strip * gap * (0.9 * on + wv * 2.4 + kk * 2.2);
  } else if (h.m == 2.0) {
    // rib end: a lit lip on its inner edge
    e += uCRib * aline(abs(ap - (R - HT)), 0.006) * (0.5 + wv * 1.5 + kk);
  } else if (h.m == 3.0) {
    // gate inner face: two strip lights and a dashed band between them
    float zg = zA - floor(zA / (SEGL * GATEN)) * SEGL * GATEN;
    float s2 = aline(abs(zg - 0.08), 0.014) + aline(abs(zg - (WG - 0.08)), 0.014);
    float dash = step(0.45, fract(u * 1.6 + seg * 0.37)) * aline(abs(zg - WG * 0.5), 0.05);
    float gap = ss(0.02, 0.1, hw - abs(u));
    e += (uCRib * s2 * (1.1 + wv * 2.4 + kk * 2.0) + uCLine * dash * (0.25 + wv * 1.4)) * gap;
  } else if (h.m == 4.0) {
    // gate front: lit inner and outer lips, and the logo emblem on its top beam
    float lips = aline(abs(ap - (R - HG)), 0.009) * (1.0 + wv * 2.0 + kk) + aline(abs(ap - (R - 0.05)), 0.005) * 0.4;
    e += uCLine * lips;
    if (fn.y > 0.9 && h.n.z < 0.0) {
      // upright in the world, centred on the beam
      float sc = R * tn * 0.78;
      vec2 lp = vec2(h.p.x, h.p.y - fn.y * (R - HG * 0.5)) / sc;
      float d = sdLogo(lp);
      float pxl = max(gPx / sc, 1e-5);
      float fill = ss(pxl, -pxl, d);
      float gl = exp(-max(d, 0.0) * 40.0) * 0.18;
      float bar = exp(-uBar * 9.0) * uInt;               // flares on the downbeat of every bar
      e += uCLogo * (fill + gl) * (0.45 + 1.6 * wv + 1.0 * bar + 0.3 * uMid);
    }
  } else {
    // wall: corner light lines, glowing seams, status lights and the odd engraved logo plate
    float pz = (zz - WT) / (SEGL - WT);
    float corner = aline(hw - abs(u), 0.026);
    e += uCLine * corner * (0.5 + wv * 1.6 + kk * 0.5);
    float seamU = aline(abs(abs(u) - hw * 0.5), 0.005);
    float seamZ = aline(abs(pz - 0.5) * (SEGL - WT), 0.005);
    e += uCRib * (seamU + seamZ) * (0.05 + 0.3 * uHigh + 0.8 * wv);
    // a few panels per segment are level meters (3 panels across the face, 2 along the segment)
    float iu = clamp(floor((u + hw * 1.5) / hw), 0.0, 2.0);   // 3 panels across the face
    float iz = step(0.5, pz);                                 // 2 along the segment
    float ph = segHash(seg * 7.0 + iu * 2.0 + iz, floor(fn.x * 5.0 + fn.y * 11.0) + 3.0);
    if (ph > 0.88) {
      // a level meter behind smoked glass: bars that dance with the bass, mids and highs
      float pwid = iu == 1.0 ? hw : hw * 0.5;
      vec2 pc = vec2((u - (iu - 1.0) * hw * 0.75) / pwid, fract(pz * 2.0) - 0.5);
      float inside = step(max(abs(pc.x), abs(pc.y)), 0.42);
      float nb = iu == 1.0 ? 12.0 : 6.0;
      float bi = floor((pc.x + 0.42) / 0.84 * nb);
      float band = bi < nb * 0.34 ? uBass : bi < nb * 0.67 ? uMid : uHigh;
      float lvl = clamp(band * (0.45 + 0.55 * hash12(vec2(bi + ph * 50.0, floor(uBeatPos * 2.0)))) * (0.5 + 0.6 * uInt), 0.0, 1.0);
      float yy = (pc.y + 0.42) / 0.84;                        // 0 at the panel's near end
      float cell = fract(yy * 10.0), colm = fract((pc.x + 0.42) / 0.84 * nb);
      float cellPx = (0.84 * (SEGL - WT) * 0.5 / 10.0) / max(gPx, 1e-4);
      float led = mix(0.45, ss(0.1, 0.3, cell) * ss(0.08, 0.25, colm) * ss(0.92, 0.75, colm), ss(2.0, 5.0, cellPx));
      float on = step(yy, lvl) * led;
      vec3 lc = mix(uCRib, uCLogo, yy);
      e += inside * (lc * on * 0.45 + uCHaze * 0.01) * (1.0 + wv);
    }
    // light trails racing past along the walls
    float tu = hw * (segHash(floor(fn.x * 5.0 + fn.y * 11.0), 77.0) - 0.5) * 1.5;
    float run = fract((zA + uTrail) / 32.0) * 32.0;
    float trail = ss(0.0, 0.15, run) * (exp(-run * 1.2) * 2.0 + ss(8.0, 0.5, run) * 0.4);
    e += mix(uCLine, uCLogo, 0.5) * aline(abs(u - tu), 0.012) * trail * (0.15 + 1.4 * uInt * uInt);
    // status lights: a pair of tiny LEDs at the foot of each panel, blinking on the beat
    vec2 led = vec2(abs(u) - hw * 0.82, zz - (SEGL - 0.12));
    float ledOn = step(0.5, segHash(seg + floor(uBeatPos), floor(fn.x * 7.0 + fn.y * 3.0) + 9.0));
    e += uCLine * aline(length(led), 0.012) * (0.25 + 1.8 * ledOn * uInt);
    float hsh = segHash(seg, floor(fn.x * 5.0 + fn.y * 11.0) + 21.0);
    if (hsh > 0.9) {
      float zc = WT + (SEGL - WT) * 0.5;
      float sc;
      vec2 lp;
      if (abs(fn.x) > 0.6) {
        // side walls: the name runs along the tunnel, upright
        sc = (SEGL - WT) * 0.42;
        float sg = sign(fn.x);
        lp = vec2(-sg * (zz - zc), sg * u) / sc;
      } else {
        // floor and ceiling: across the tunnel, top towards the far end (floor) or the camera (ceiling)
        sc = hw * 0.8;
        float sg = sign(fn.y);
        lp = vec2(-sg * u, -sg * (zz - zc)) / sc;
      }
      float d = sdLogo(lp);
      float pxl = max(gPx / sc, 1e-5);
      float fill = ss(pxl, -pxl, d);
      float rim = ss(pxl + 0.006, 0.0, abs(d - 0.012));
      e += uCLogo * (fill * (0.04 + wv * 2.2 + kk * 0.6) + rim * (0.08 + wv * 0.8));
    }
  }
  return e * powerAt(zRel);
}

// ---- logo -----------------------------------------------------------------
float mapLogo(vec3 q) {
  float d2 = sdLogo(q.xy);
  vec2 w = vec2(d2 + LBEV, abs(q.z) - LTH + LBEV);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - LBEV;
}

vec3 logoNormal(vec3 q) {
  vec2 e = vec2(0.0025, -0.0025);
  vec3 g = e.xyy * mapLogo(q + e.xyy) + e.yyx * mapLogo(q + e.yyx) + e.yxy * mapLogo(q + e.yxy) + e.xxx * mapLogo(q + e.xxx);
  float l = length(g);
  return l > 1e-7 ? g / l : vec3(0.0, 0.0, -1.0);
}

// Ray against the logo's box, then sphere tracing inside it. Returns world t (or 1e6)
// and the closest miss (logo units) for edge antialiasing.
float traceLogo(vec3 ro, vec3 rd, out vec3 qh, out float dmin) {
  dmin = 1e6;
  qh = vec3(0.0);
  mat3 iR = transpose(uLogoRot);
  vec3 qo = iR * (ro - uLogoPos) / uLogoSize;
  vec3 qd = iR * rd;
  qd = mix(qd, vec3(1e-5), vec3(lessThan(abs(qd), vec3(1e-5))));   // no zero divisors in the slab test
  vec3 bmax = vec3(1.02, 0.27, LTH + 0.01);
  vec3 inv = 1.0 / qd;
  vec3 t0 = (-bmax - qo) * inv, t1 = (bmax - qo) * inv;
  vec3 tn = min(t0, t1), tf = max(t0, t1);
  float ta = max(max(tn.x, tn.y), max(tn.z, 0.0));
  float tb = min(min(tf.x, tf.y), tf.z);
  if (ta > tb) return 1e6;
  float t = ta;
  for (int i = 0; i < 48; i++) {
    vec3 q = qo + qd * t;
    float d = mapLogo(q);
    dmin = min(dmin, d);
    if (d < 0.0005) { qh = q; return t * uLogoSize; }
    t += d * 0.9;
    if (t > tb) break;
  }
  return 1e6;
}

// ---- light shafts through the logo ---------------------------------------------
float logoMaskScr(vec2 s) {
  vec2 d = s - uLogoScr;
  vec2 lq = vec2(dot(uLogoInv.xy, d), dot(uLogoInv.zw, d));
  vec2 uv = vec2(lq.x * 0.5 + 0.5, lq.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  // An explicit mip level: inside the jittered shaft loop the implicit derivatives jump from one
  // 2x2 pixel quad to the next, and a biased lookup would pick its mip per quad (a flicker).
  return textureLod(uLogo, uv, 2.0).r;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float pxAng = 2.0 * uTanHalf / uRes.y;       // one pixel, as a slope
  vec3 ro = uCamPos;
  vec3 rd = normalize(uCamRot * vec3(p * 2.0 * uTanHalf, 1.0));

  Hit h = tunnel(ro, rd);
  float zRel = h.p.z;
  vec3 col;

  // --- the tunnel's surface: dark brushed metal, lit by its own lights ---
  col = vec3(0.0);
  if (h.t < 1e5) {
    gPx = h.t * pxAng;
    vec2 fn, tg; float u;
    faceAt(h.p.xy, fn, tg, u);
    float hw = dot(h.p.xy, fn) * tan(PI / uN);
    float zA = uZOff + h.p.z;
    float zz = zA - floor(zA / SEGL) * SEGL;
    vec3 n = (h.m == 2.0 || h.m == 4.0) ? h.n : vec3(-fn, 0.0);
    if (h.m == 0.0) {
      // panel bevels: tilt the normal near the panel borders so they catch the light
      float pz = (zz - WT) / (SEGL - WT);
      float bz = ss(0.05, 0.0, pz) - ss(0.95, 1.0, pz) + 0.6 * (ss(0.47, 0.5, pz) - ss(0.5, 0.53, pz));
      float bu = (ss(hw * 0.95, hw, abs(u)) - 0.6 * ss(0.03, 0.0, abs(abs(u) - hw * 0.5))) * sign(u);
      // some panels are vents: slats that throw the reflections into stripes
      float iu = clamp(floor((u + hw * 1.5) / hw), 0.0, 2.0);
      float iz = step(0.5, pz);
      float seg = floor(zA / SEGL) + uSegBase;
      float vh = segHash(seg * 7.0 + iu * 2.0 + iz, floor(fn.x * 5.0 + fn.y * 11.0) + 3.0);
      if (vh < 0.3 && fn.y > -0.9) {
        float sl = sin(zz * 70.0);
        bz += 0.5 * sl * (1.0 - ss(0.008, 0.025, gPx));   // fade before the slats alias
      }
      n = normalize(n + vec3(tg * bu * 0.7, -bz * 0.7));
    }
    vec3 e = emissive(h, zRel);
    float wv = waveAt(zRel);
    float kk = uKickL * exp(-abs(zRel) * 0.25) * 0.55;
    float pool = exp(-zz * 2.2) + exp(-(SEGL - zz) * 3.0);
    float ndl = 0.3 + 0.7 * clamp(dot(n, -rd), 0.0, 1.0);
    float grain = 0.75 + 0.25 * hash12(floor(vec2(u * 40.0, zA * 6.0)));  // brushed plates
    vec3 base = (vec3(0.006, 0.0065, 0.008) * grain + uCRib * pool * 0.022 * (1.0 + wv * 1.5 + kk) * powerAt(zRel)) * ndl;
    col = base + e;
    // glossy reflection of the tunnel's lights
    vec3 rr = reflect(rd, n);
    Hit h2 = tunnel(h.p + n * 0.01, rr);
    gPx = (h.t + h2.t) * pxAng * 1.5;
    vec3 re = emissive(h2, h2.p.z) * exp(-h2.t * 0.05);
    float fres = 0.04 + 0.96 * pow(1.0 - clamp(dot(n, -rd), 0.0, 1.0), 5.0);
    // the floor is wet and mirror-like; the other plates are satin
    float gloss = h.m == 0.0 ? (fn.y < -0.9 ? 0.55 : 0.3) : 0.18;
    col += re * gloss * (0.2 + 0.8 * fres);
    // glints from the light at the end of the tunnel on edges that face it
    float sp = pow(max(rr.z, 0.0), 90.0);
    col += uCSun * sp * 0.35 * (0.6 + 0.4 * uBass);
  }

  // --- haze, and the light at the end of the tunnel ---
  float toward = clamp(rd.z, 0.0, 1.0);                // cosine to the tunnel's axis
  float fog = 1.0 - exp(-h.t * 0.03);
  float calm = 1.0 - clamp(uInt, 0.0, 1.0);
  vec3 far = uCSun * (pow(toward, 200.0) * 0.5 + pow(toward, 30.0) * 0.06) * (0.85 + 0.3 * uBass + 0.3 * calm);
  vec3 haze = uCHaze * 0.012 + far;
  col = mix(col, haze, fog);

  // --- the portal behind the logo: the destination, a ring of light that never comes closer ---
  {
    float zp = uLogoPos.z + 2.2;
    float tp = (zp - ro.z) / max(rd.z, 1e-4);
    if (tp > 0.0 && tp < h.t) {
      gPx = tp * pxAng;
      vec2 q = ro.xy + rd.xy * tp;
      float rr = length(q);
      float a = atan2s(q.y, q.x) / TAU + 0.5;
      float dash = step(0.42, fract(a * 36.0 + uRingRot));
      float tick = step(0.8, fract(a * 72.0 - uRingRot * 0.5));
      float ring = aline(abs(rr - 2.05), 0.012) * (1.0 + 2.0 * uGlow)
                 + aline(abs(rr - 1.86), 0.03) * dash * (0.55 + 1.2 * uGlow)
                 + aline(abs(rr - 2.2), 0.004) * 0.8
                 + aline(abs(rr - 1.74), 0.006) * tick * 0.7;
      col += mix(uCLine, uCSun, 0.4) * ring;
    }
  }

  // --- the light the logo hangs in front of (drawn before the logo, so the letters cut it) ---
  float rs = length(p - uSunScr) / uPowSun;
  float pump = 1.0 + 0.2 * uBass + 0.3 * uGlow;
  col += uCSun * (exp(-rs * 45.0) * 2.0 + exp(-rs * 11.0) * 0.16 + exp(-rs * 3.0) * 0.025) * pump * uPowSun;

  // --- dust drifting in the light ---
  {
    float DZ = 1.6;                       // divides the 128-unit block: no jump at block changes
    float z0 = floor(uZOff / DZ) * DZ;
    for (int j = 1; j < 10; j++) {
      float zp = z0 + float(j) * DZ;
      float tl = (zp - uZOff - ro.z) / max(rd.z, 1e-4);
      if (tl > h.t || tl <= 0.0) continue;
      vec2 xy = ro.xy + rd.xy * tl;
      float cs = 0.55;
      vec2 cell = floor(xy / cs);
      float layer = mod(floor(zp / DZ + 0.5) + uSegBase * SEGL / DZ, 5120.0);
      float hh = hash12(cell + layer * 17.13);
      if (hh < 0.72) continue;
      vec2 c = (cell + 0.2 + 0.6 * vec2(hash12(cell + layer + 3.1), hash12(cell + layer + 7.7))) * cs;
      float rr = length(xy - c);
      float sz = 0.004 + 0.008 * fract(hh * 13.7);
      float pxl = tl * pxAng;
      float g = ss(sz + pxl, 0.0, rr) * (sz / (sz + pxl));
      float tw = 0.5 + 0.5 * sin(hh * 60.0 + uTime * 4.0);
      col += mix(uCSun, uCRib, fract(hh * 7.3)) * g * (0.35 + 1.2 * uHigh * tw) * exp(-tl * 0.06);
    }
  }

  // --- the logo ---
  vec3 qh; float dmin;
  float tl = traceLogo(ro, rd, qh, dmin);
  if (tl < h.t) {
    vec3 nl = logoNormal(qh);
    vec3 nw = uLogoRot * nl;
    vec3 pw = ro + rd * tl;
    float face = abs(nl.z);
    float fres = pow(1.0 - clamp(dot(nw, -rd), 0.0, 1.0), 4.0);
    vec3 rr = reflect(rd, nw);
    Hit h2 = tunnel(pw, rr);
    gPx = (tl + h2.t) * pxAng;
    vec3 re = emissive(h2, h2.p.z) * exp(-h2.t * 0.04);
    // black chrome face: the tunnel's lights slide across it, with a soft vertical sheen
    float sheen = 0.5 + 0.5 * qh.y * 4.0;
    vec3 lc = vec3(0.004) + uCSun * 0.02 * sheen + re * (0.45 + 0.55 * fres);
    // a dim solid fill, so the letters read as shapes from the back of the room, not as outlines
    lc += uCLogo * face * (0.1 + 0.05 * uMid);
    // a light that sweeps across the face on every bar, and a lift on every beat
    float sw = (qh.x - uSweep) * 2.5;
    lc += uCLogo * face * (exp(-sw * sw) * (0.5 + 0.9 * uInt) + uGlow * 0.12);
    // the rounded bevel is a neon lip; the extruded sides are tinted metal (so a turning logo stays a solid, not a slab of light)
    float lip = ss(0.12, 0.35, face) * (1.0 - ss(0.88, 0.98, face));
    float side = 1.0 - ss(0.08, 0.2, face);
    lc += uCLogo * (lip * (1.1 + 1.4 * uGlow) + side * (0.08 + 0.12 * uGlow));
    // backlight wraps around the rim
    lc += uCSun * fres * 0.6;
    // an iridescent sheen that travels across the face
    float ir = qh.x * 1.7 + fres * 5.0 + uTime * 0.35;
    lc += mix(mix(uColA, uColB, 0.5 + 0.5 * sin(ir)), uColC, 0.5 + 0.5 * sin(ir * 0.7 + 2.0)) * face * 0.045;
    col = lc;
  } else if (dmin < 0.03) {
    // just missed: soft neon spill and an antialiased edge
    float pxl = length(uLogoPos - ro) * pxAng / uLogoSize;
    col += uCLogo * (ss(pxl, 0.0, dmin) * 0.5 + ss(0.03, 0.0, dmin) * 0.12) * (1.0 + uGlow);
  }

  // --- light shafts streaming from behind the logo ---
  {
    vec2 dir = uSunScr - p;
    float jit = hash12(gl_FragCoord.xy + fract(uTime) * 17.0);
    float acc = 0.0, acc0 = 0.0;
    for (int i = 0; i < 24; i++) {
      vec2 s = p + dir * ((float(i) + jit) / 24.0);
      float w = exp(-length(s - uSunScr) * 16.0);
      acc += w * (1.0 - logoMaskScr(s));
      acc0 += w;
    }
    float front = tl < h.t ? 0.25 : 1.0;                 // the logo is nearer than the haze: little light in front of it
    col += uCSun * (acc / 24.0) * (0.22 + 0.12 * uBass + 0.1 * calm + 0.25 * uDrop) * front;
    // volumetric beams fanning out from the light through the haze, cut by the letters
    float vis = acc / max(acc0, 1e-4);
    vec2 db = p - uSunScr;
    float ab = atan2s(db.y, db.x) / TAU * 28.0;
    float i0 = floor(ab), fa = fract(ab);
    float n0 = hash12(vec2(mod(i0, 28.0), 3.0)), n1 = hash12(vec2(mod(i0 + 1.0, 28.0), 3.0));
    float beam = mix(n0, n1, fa * fa * (3.0 - 2.0 * fa));
    beam = beam * beam * beam * (0.6 + 0.4 * sin(uTime * 0.7 + i0));
    float rb = length(db);
    col += uCSun * beam * vis * vis * exp(-rb * 2.6) * ss(0.02, 0.12, rb) * (0.1 + 0.16 * uKickL + 0.06 * calm + 0.35 * uDrop + 0.4 * uPow.z) * front;
    // an anamorphic streak through the light, leaking between the letters
    vec2 d = p - uSunScr;
    float streak = exp(-abs(d.y) * 140.0) * exp(-abs(d.x) * 1.8) * (1.0 - logoMaskScr(p));
    col += mix(uCSun, uCLogo, 0.5) * streak * (0.3 + 0.4 * uGlow);
  }

  // The bloom smears any single wild pixel over the whole frame: every NaN source above is guarded
  // where it arises, and this ceiling keeps one hot pixel from becoming a blot.
  gl_FragColor = vec4(clamp(col, 0.0, 16.0), 1.0);
}
`;

/** Stand-in colours for a frame that comes without any (never from the director). */
const NO_COLORS: Colors = { a: new THREE.Color(1, 1, 1), b: new THREE.Color(0.5, 0.6, 0.7), c: new THREE.Color(0.1, 0.12, 0.15) };

const ZERO_AUDIO = {
  beatPos: 0, beatPhase: 0, barPhase: 0, beat: 0, kick: 0, bass: 0, mid: 0, high: 0, intensity: 0.5, dropFlash: 0,
};

/** Colour routes, one per look: weights of the palette's a, b, c for ribs, corner lines, logo, sun. */
const ROUTES: number[][] = [
  [0, 1, 0, /**/ 0, 0, 1, /**/ 0.8, 0.2, 0, /**/ 0.65, 0.35, 0],
  [0, 0, 1, /**/ 0, 1, 0, /**/ 0.8, 0, 0.2, /**/ 0.65, 0, 0.35],
  [1, 0, 0, /**/ 0, 1, 0, /**/ 0.6, 0.4, 0, /**/ 0.55, 0, 0.45],
];

function capLuma(c: THREE.Color, max: number): THREE.Color {
  const l = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return l > max ? c.multiplyScalar(max / l) : c;
}

function mixColor(out: THREE.Color, c: Colors, w: THREE.Vector3, maxLuma: number): void {
  out.setRGB(
    c.a.r * w.x + c.b.r * w.y + c.c.r * w.z,
    c.a.g * w.x + c.b.g * w.y + c.c.g * w.z,
    c.a.b * w.x + c.b.b * w.y + c.c.b * w.z,
  );
  capLuma(out, maxLuma);
}

/** 0..1, and 0 for NaN. */
function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
/** Smoothstep of x over 0..1 (clamped). */
function smooth01(x: number): number { const c = clamp01(x); return c * c * (3 - 2 * c); }

function damp(cur: number, target: number, rate: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

class LogoTunnel implements Scene {
  name = 'Logo Tunnel';
  kind: Kind = 'peak';
  bloom = 0.85;
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /**
   * Its own exit and entrance (transitions-interface.md), the tunnel's power: at a breakdown (or a drop taken
   * back) its lights go out from the camera down to the far end, the logo left hanging in its light; when the kick
   * is back they come back on from the far end toward the camera, and on a drop they slam on in the beat, the
   * camera hurled forward and the logo flying in out of its light. At a phrase it flies on through: the zoom.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: 'zoom-through' },
  };
  private mat: THREE.ShaderMaterial;
  private u = {
    uCamPos: { value: new THREE.Vector3() },
    uCamRot: { value: new THREE.Matrix3() },
    uTanHalf: { value: 0.68 },
    uZOff: { value: 0 },
    uSegBase: { value: 0 },
    uN: { value: 8 },
    uRot0: { value: -Math.PI / 2 },
    uLogoPos: { value: new THREE.Vector3(0, 0, LOGO_D) },
    uLogoRot: { value: new THREE.Matrix3() },
    uLogoSize: { value: LOGO_W },
    uLogoScr: { value: new THREE.Vector2() },
    uLogoInv: { value: new THREE.Vector4(1, 0, 0, 1) },
    uSunScr: { value: new THREE.Vector2() },
    uCRib: { value: new THREE.Color() },
    uCLine: { value: new THREE.Color() },
    uCLogo: { value: new THREE.Color() },
    uCSun: { value: new THREE.Color() },
    uCHaze: { value: new THREE.Color() },
    uWave: { value: 0 },
    uKickL: { value: 0 },
    uSweep: { value: -3 },
    uGlow: { value: 0 },
    uRingRot: { value: 0 },
    uBeatPos: { value: 0 },
    uTrail: { value: 0 },
    uPow: { value: new THREE.Vector4(0, 0, 0, 1) },
    uPowFront: { value: new THREE.Vector2(FRONT_NEAR, 0.5 + 0.25 * FRONT_NEAR) },
    uPowSun: { value: 1 },
  };
  // smoothed state
  private roll = 0;
  private rollDir = 1;
  private amp = 0.3;
  private low = 0;
  private spin = 0;
  private orbit = 0;
  private route = [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0.8, 0.2, 0), new THREE.Vector3(0.65, 0.35, 0)];
  private routeT = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private m4 = new THREE.Matrix4();
  private m4b = new THREE.Matrix4();
  private m4c = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private sx = new THREE.Vector2();
  private sy = new THREE.Vector2();
  private lastVariant = -1;
  private spin360 = 1; // 0..1 progress of the logo's turn at a phrase change (1 = at rest)

  constructor() {
    this.mat = new THREE.ShaderMaterial({
      uniforms: Object.assign({}, this.u, U),
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: GLSL_COMMON + FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  enter(): void {
    this.rollDir = Math.random() < 0.5 ? -1 : 1;
    this.roll = 0;
    this.lastVariant = -1;
    this.spin360 = 1;
    // each visit picks its shaft: mostly the octagon, sometimes a hexagon or a decagon (floor face flat in all)
    this.u.uN.value = SIDES[Math.floor(Math.random() * SIDES.length)];
  }

  resize(_w: number, _h: number): void { /* uRes is shared */ }

  update(f: Frame): void {
    const a = f.audio || ZERO_AUDIO;
    const dt = Math.min(Math.max(f.dt || 0, 0), 0.1);
    const t = f.t || 0;
    const int = Math.min(Math.max(a.intensity || 0, 0), 1.2);
    const fb = a.beatPhase || 0;
    const u = this.u;

    // --- its own exit and entrance: the tunnel's power ---
    // `down`: how far its power is gone (its exit, or its entrance played backwards). 0 while no own move plays,
    // so every value below is its usual one at exit 0 and arrive 1; all are pure functions of it, so a change that
    // runs back undoes them frame for frame. Eased gracefully; on a drop linear in its one beat (the front's
    // rush and the lunge carry their own curves).
    const coming = !(f.exit > 0);
    const down = f.own ? clamp01(coming ? 1 - f.arrive : f.exit) : 0;
    const drop = f.moment === 'drop';
    const e = drop ? down : smooth01(down);
    // the front: leaving (and coming back in at a return), its size on screen closes at an even pace toward the
    // logo; on a drop it rushes down the tunnel at the camera (on screen faster and faster), landing at the end
    const front = drop ? FRONT_NEAR + (FRONT_FAR - FRONT_NEAR) * e * e : EDGE / (1.6 + (0.07 - 1.6) * e);
    u.uPowFront.value.set(front, 0.5 + 0.25 * front);
    u.uPow.value.set(
      Math.min(1, e * 12),                                  // the dark comes in from the camera's own depth
      (coming ? 1.2 : 1.0) * 4 * e * (1 - e),              // the lights flare at the front (no flash: on a drop
                                                            // the page's own flash is the bang)
      coming ? 0 : e,                                       // leaving, the light's beams fan out through the haze
      1 - smooth01((e - 0.8) / 0.2));                       // and at the end the far tunnel goes dark too
    const fly = coming ? FLY * e : 0;               // coming in, the logo flies in out of its light
    u.uPowSun.value = (LOGO_D + 2.5) / (LOGO_D + 2.5 + fly);  // and its light is as far
    const lunge = drop ? LUNGE * e * e : 0;         // on a drop the camera is hurled forward (fast from the kick)

    // --- travel: one segment per beat, with a shove on each beat ---
    const journey = (f.travel || 0) + (1 - Math.pow(1 - fb, 3) - fb) * Math.min(1, int);
    const camZ = journey * SEG - lunge;
    const block = SEG * BLOCK;
    const bi = Math.floor(camZ / block);
    u.uZOff.value = camZ - bi * block;
    u.uSegBase.value = ((bi * BLOCK) % WRAP + WRAP) % WRAP;

    // --- variant: camera mode and colour routing ---
    const v = f.variant || 0;
    const mode = ((v % 4) + 4) % 4;
    const route = ((Math.floor(v / 2) % 3) + 3) % 3;
    this.amp = damp(this.amp, mode === 0 ? 0.45 : 0.3, 0.8, dt);
    this.low = damp(this.low, mode === 1 ? 1 : 0, 0.8, dt);
    this.spin = damp(this.spin, mode === 2 ? 1 : 0, 0.8, dt);
    this.orbit = damp(this.orbit, mode === 3 ? 1 : 0, 0.8, dt);
    // colour routing: which palette colour lights the ribs, the corner lines, the logo and the sun
    const R = ROUTES[route];
    for (let i = 0; i < 4; i++) this.routeT[i].set(R[i * 3], R[i * 3 + 1], R[i * 3 + 2]);
    const k = 1 - Math.exp(-dt * 1.2);
    for (let i = 0; i < 4; i++) this.route[i].lerp(this.routeT[i], k);
    const C = f.colors || NO_COLORS;
    // each role's brightness is capped, so a white palette lights the tunnel no harder than a coloured one
    mixColor(u.uCRib.value, C, this.route[0], 0.32);
    mixColor(u.uCLine.value, C, this.route[1], 0.38);
    mixColor(u.uCLogo.value, C, this.route[2], 0.6);
    mixColor(u.uCSun.value, C, this.route[3], 0.55);
    capLuma(u.uCHaze.value.copy(C.c), 0.12);

    // --- camera ---
    const calm = 0.35 + 0.65 * Math.min(1, int);
    this.roll += dt * (0.05 + this.spin * 0.45 * calm) * this.rollDir;
    if (this.roll > Math.PI * 2) this.roll -= Math.PI * 2;
    if (this.roll < -Math.PI * 2) this.roll += Math.PI * 2;
    const orbA = t * 0.35 * this.rollDir;
    const cx = Math.sin(t * 0.31) * this.amp * (1 - this.orbit) + Math.cos(orbA) * 1.1 * this.orbit;
    const cy = Math.sin(t * 0.23) * this.amp * 0.6 * (1 - this.orbit) + Math.sin(orbA) * 0.9 * this.orbit - this.low * 1.45;
    u.uCamPos.value.set(cx, cy, 0);
    // look toward the logo (which hangs on the axis), with a slow drift
    const yaw = Math.atan2(-cx, LOGO_D) * 0.7 + Math.sin(t * 0.17) * 0.04;
    const pitch = Math.atan2(cy, LOGO_D) * 0.7 + Math.sin(t * 0.13) * 0.03;
    const roll = this.roll + Math.sin(t * 0.21) * 0.18 * (1 - this.spin);
    this.euler.set(pitch, yaw, roll);
    this.m4.makeRotationFromEuler(this.euler);
    u.uCamRot.value.setFromMatrix4(this.m4);
    u.uTanHalf.value = 0.68 * (1 + 0.03 * (a.kick || 0) * int + 0.06 * (a.dropFlash || 0));

    // --- the logo: on the axis ahead, upright on screen, nudged toward us on the beat ---
    // and at every phrase change it turns once about its upright axis (over a beat and a half)
    if (this.lastVariant >= 0 && v !== this.lastVariant) this.spin360 = 0;
    this.lastVariant = v;
    const bpm = Math.max(60, Math.min(200, (a as { bpm?: number }).bpm || 120));
    this.spin360 = Math.min(1, this.spin360 + dt * (bpm / 60) / 1.5);
    const sp = this.spin360;
    const turn = sp * sp * (3 - 2 * sp) * Math.PI * 2 * this.rollDir;
    const beat = (a.beat || 0) * int;
    u.uLogoPos.value.set(0, Math.sin(t * 0.5) * 0.08, LOGO_D - 0.35 * beat + fly);
    this.euler.set(Math.sin(t * 0.37) * 0.1, Math.sin(t * 0.29) * 0.2, roll + Math.sin(t * 0.25) * 0.04);
    this.m4b.makeRotationFromEuler(this.euler);
    // the turn is about the logo's own upright axis (after its roll), so it spins upright on screen
    // whatever the camera's roll
    this.m4b.multiply(this.m4c.makeRotationY(turn));
    u.uLogoRot.value.setFromMatrix4(this.m4b);
    u.uLogoSize.value = LOGO_W;
    u.uGlow.value = beat + 0.6 * (a.dropFlash || 0);
    // a light sweeps across the logo's face on the first beat of each bar
    const bp = a.barPhase || 0;
    u.uSweep.value = bp < 0.25 ? -1.5 + (bp / 0.25) * 3.0 : -4;

    // --- screen positions for the light shafts: the logo (an affine map) and the light ---
    this.project(u.uLogoPos.value, u.uLogoScr.value);
    this.w.set(1, 0, 0).applyMatrix4(this.m4b).multiplyScalar(LOGO_W).add(u.uLogoPos.value);
    this.project(this.w, this.sx);
    this.w.set(0, 1, 0).applyMatrix4(this.m4b).multiplyScalar(LOGO_W).add(u.uLogoPos.value);
    this.project(this.w, this.sy);
    const ls = u.uLogoScr.value;
    const ax = this.sx.x - ls.x, ay = this.sx.y - ls.y;
    const bx = this.sy.x - ls.x, by = this.sy.y - ls.y;
    const det = ax * by - bx * ay;
    // edge-on (mid-turn) the logo casts no shafts: map everything outside its texture
    if (Math.abs(det) > 2e-3) u.uLogoInv.value.set(by / det, -bx / det, -ay / det, ax / det);
    else u.uLogoInv.value.set(1e4, 0, 0, 1e4);
    // the light hangs just behind the logo
    this.w.set(0, 0, LOGO_D + 2.5 + fly);
    this.project(this.w, u.uSunScr.value);

    // --- beat lights ---
    // Everything that keeps time with the beat reads the MUSIC's beat clock (the audio's beatPos and
    // beatPhase), never the scene's own count (f.beats starts wherever the scene came on, mid-beat).
    // beatPos is wrapped to 4096 beats: every pattern below repeats over a period that divides it.
    const bpos = ((a as { beatPos?: number }).beatPos || 0) % 4096;
    u.uBeatPos.value = bpos;
    // the portal's dashes click round one dash on every beat (in its first quarter)
    const bi0 = Math.floor(bpos);
    u.uRingRot.value = (bi0 + Math.min(1, (bpos - bi0) * 4)) * this.rollDir;
    // the wall trails' phase, kept small (it would lose precision if the scene stayed locked for hours)
    u.uTrail.value = (t * 26) % 32;
    u.uWave.value = fb;
    u.uKickL.value = (a.kick || 0) * int;
  }

  /** Tunnel-space point (relative to the camera's z) to screen p units. */
  private project(pt: THREE.Vector3, out: THREE.Vector2): void {
    const v = this.v.copy(pt).sub(this.u.uCamPos.value);
    // the camera basis is orthonormal: its inverse is its transpose
    const e = this.m4.elements;
    const x = v.x * e[0] + v.y * e[1] + v.z * e[2];
    const y = v.x * e[4] + v.y * e[5] + v.z * e[6];
    const z = Math.max(1e-3, v.x * e[8] + v.y * e[9] + v.z * e[10]);
    const s = 1 / (2 * this.u.uTanHalf.value);
    out.set((x / z) * s, (y / z) * s);
  }
}

/** Flying down a machined tunnel toward a light, the logo hanging in front of it. */
export function tunnel(): Scene {
  return new LogoTunnel();
}
