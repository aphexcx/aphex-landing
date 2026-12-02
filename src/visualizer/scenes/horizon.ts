// Horizon: the APHEX monument stands on the horizon line of an endless
// valley, backlit by a setting sun. Light pours through the slits of its
// letters; the road down the middle of the valley is a mirror that holds the
// sun and the monument upside down; every kick sends a shock ring out from
// the monument's foot across the ground, lifting the mountains as it passes.
// Searchlights sweep the sky behind it, meteors cross it, and some phrases
// bring an eclipse or a ringed planet. One full-screen shader, all analytic.
//
// The eclipse's lensed ring and the bright disc band across the covered sun
// are after the look of 'Kerr Newman Black Hole' by baopinsui,
// shadertoy.com/view/wXdfzj (the look only; no code from it).

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, Scene, U } from '../scene';

/** World units travelled per beat (16384 per director wrap of 4096 beats: see WZ in the shader). */
const SPEED = 4;
/** Distance to the monument (it keeps its distance: it is the horizon). */
const DIST = 150;
/** Where the sun has gone at the end of its sunset: under the horizon (its radius is 0.15 radians). */
const SET_EL = -0.17;
/** How deep the monument stands in the ground when it erupts (its top is 20 over its centre, which is 16 up). */
const SUNK = -40;
/** The eruption's overshoot (a back-out ease): the monument rises 2.1 past its place and settles into it. */
const BACK = 1.2;

/**
 * The looks the scene moves through, one per two phrases (Frame.variant);
 * the camera crosses the road between the two. It glides from one to the next.
 * h/x: camera height and side offset; roll: bank; pitch: look up (+) or down;
 * sun: its height above the horizon; eclipse: a moon covers it; terrain:
 * mountain height; lit: the monument's face glows instead of standing dark
 * against the light; arc: the ringed planet; slats: the sun's bands; beams:
 * the searchlights behind the monument.
 */
interface Look {
  h: number; x: number; roll: number; pitch: number; sun: number;
  eclipse: number; terrain: number; lit: number; arc: number; slats: number; beams: number;
}
const LOOKS: Look[] = [
  // Sunset: low over the mirror road, the banded sun behind the letters
  { h: 1.7, x: 0.0, roll: 0.0, pitch: 0.0, sun: 0.14, eclipse: 0, terrain: 1.0, lit: 0.0, arc: 0, slats: 1, beams: 1 },
  // Eclipse: higher, a moon over the sun, the letters glow
  { h: 7.5, x: -3.0, roll: 0.05, pitch: -0.035, sun: 0.11, eclipse: 1, terrain: 1.25, lit: 1.0, arc: 0, slats: 0, beams: 0.6 },
  // A ringed planet in the sky, the camera off to one side
  { h: 3.0, x: 3.5, roll: -0.06, pitch: 0.01, sun: 0.15, eclipse: 0, terrain: 0.8, lit: 0, arc: 1, slats: 0.5, beams: 1 },
  // High over the valley
  { h: 14.0, x: 0.0, roll: 0.0, pitch: -0.06, sun: 0.13, eclipse: 0, terrain: 1.4, lit: 1, arc: 0, slats: 1, beams: 0.8 },
  // Dusk: the sun half under the horizon, the planet overhead
  { h: 2.4, x: -2.5, roll: 0.03, pitch: -0.01, sun: 0.015, eclipse: 0, terrain: 0.9, lit: 0, arc: 1, slats: 1, beams: 1 },
];

const FRAG = /* glsl */ `
uniform sampler2D uSdf, uNoise;
uniform float uSeed, uZ, uPhr;
uniform float uBP;      // the music's running beat position (audio.beatPos), wrapped at 4096
uniform vec4 uCam;      // x height, y side, z roll, w pitch
uniform vec4 uLookA;    // x eclipse, y terrain, z lit face, w ringed planet
uniform vec4 uLookB;    // x sun slats, y searchlights, z sun elevation, w night (its sunset: 0 while it simply plays)
uniform vec4 uRingAge;  // beats since each of the last four kicks
uniform vec4 uRingAmp;
uniform float uLift;    // its eruption on a drop: the monument's height over its place (< 0 still in the ground)

#define D ${DIST.toFixed(1)}
#define MW 80.0          // half width of the monument (logo x -1..1)
#define MY 16.0          // height of its centre: the letters stand on the ground
#define ROAD 6.5         // half width of the mirror road
#define SUN_EL uLookB.z  // the sun's height above the horizon (radians)
#define NIGHT uLookB.w   // its sunset: the light of the day going out of the sky (exactly 0 while it simply plays)
#define SUN_R 0.15
// How much of the sun is over the horizon: exactly 1 while it simply plays (the sun is never under 0.015)
#define SUN_UP smoothstep(-SUN_R, 0.0, SUN_EL)
#define FOCAL 1.25
#define FAR 240.0
#define HMAX 60.0
// One turn per travel wrap: the director wraps travel every 4096 beats (16384 units here), so every
// pattern along z has a period that divides 16384 (grid 4, lamps 8, chase 128, noise 8192/3276.8/1489.45,
// ripples n * WZ, motes 256) and the wrap never shows.
#define WZ 0.000383495197

// The palette at one brightness, so that every palette, from white mono to
// deep red, is exposed the same way. Brightness here is the mean of luminance
// and the strongest channel (luminance alone would push a pure red to 3x).
// Set at the top of main().
vec3 nA, nB, nC;
vec3 atLum(vec3 c) {
  float b = 0.5 * (dot(c, vec3(0.2126, 0.7152, 0.0722)) + max(c.r, max(c.g, c.b)));
  return c * (0.6 / max(b, 0.02));
}

// x * x: pow(x, 2.0) is undefined for x < 0 in GLSL ES
float sq(float x) { return x * x; }

float ign(vec2 f) { return fract(52.9829189 * fract(dot(f, vec2(0.06711056, 0.00583715)))); }

// Smooth value noise, one texture read
float vnoise(vec2 x) {
  vec2 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return textureLod(uNoise, (i + f + 0.5) / 256.0, 0.0).r;
}

float logoCov(vec2 p, float lod) {
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  return textureLod(uLogo, uv, lod).r;
}
// Logo-space signed distance, < 0 inside (shared SDF texture)
float sdLogo(vec2 p) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(p, -b, b);
  float d = (textureLod(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5), 0.0).r - 0.5) * 0.25;
  return d + length(p - q);
}

// Grid lines of a world width (1/N of a cell), box-filtered over the pixel's
// footprint w: crisp up close, fading to their true average far away.
float gridLines(vec2 p, vec2 w) {
  const float N = 48.0;
  w += 1e-3;
  vec2 a = p + 0.5 * w, b = p - 0.5 * w;
  vec2 i = (floor(a) + min(fract(a) * N, 1.0) - floor(b) - min(fract(b) * N, 1.0)) / (N * w);
  return 1.0 - (1.0 - i.x) * (1.0 - i.y);
}

// ---------------------------------------------------------------- kick rings
// Each kick sends a ring out from the monument's foot; it reaches the
// camera two beats later, on a beat.
float ringLift(float dm) {
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    float r = uRingAge[i] * D * 0.5;
    float x = (dm - r) / 9.0;
    s += uRingAmp[i] * exp(-x * x) * (1.0 - smoothstep(D - 10.0, D + 40.0, r));
  }
  return s;
}
float ringLight(float dm, float fw) {
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    float r = uRingAge[i] * D * 0.5;
    float w = 0.25 + fw * 1.2 + r * 0.002;
    float x = (dm - r) / w;
    float x2 = (dm - r) / (w * 6.0);
    s += uRingAmp[i] * (exp(-x * x) * 0.8 + exp(-x2 * x2) * 0.07) / (1.0 + fw * 0.5) * (1.0 - smoothstep(D - 40.0, D + 10.0, r));
  }
  return s;
}

// ---------------------------------------------------------------- terrain
// Mountains on both sides of the valley. They stand only outside the
// monument's outline as the camera sees it (and off the road), so they frame
// it and never cover it; they grow with distance into ranges on the horizon.
float terrain(vec2 xz, float dz) {
  float xr = abs(xz.x - uCam.y * (1.0 - dz / D)) / max(dz, 1.0);
  float v = smoothstep(0.56, 0.9, xr) * smoothstep(ROAD + 1.0, ROAD + 5.0, abs(xz.x));
  if (v <= 0.0) return 0.0;
  vec2 q = xz * 0.03125;
  float n = vnoise(q) * 0.6 + vnoise(q * 2.5 + 13.1) * 0.28 + vnoise(q * 5.5 + 7.7) * 0.12;
  float h = v * n * n * 40.0 * smoothstep(0.0, 140.0, dz) * uLookA.y;
  float dm = length(vec2(xz.x, xz.y - (uZ - D)));
  return h + v * ringLift(dm) * (0.4 + 2.0 * smoothstep(10.0, 90.0, dz));
}

// ---------------------------------------------------------------- sky
// The sun's colour, hot on top, deeper toward its foot (yy -1..1)
vec3 sunCol(float yy) { return mix(mix(nB, nC, 0.3), nA, smoothstep(-0.9, 0.85, yy)); }

// detail: 2 the sky itself, 1 its reflection (no stars or clouds), 0 the haze (no sun)
vec3 sky(vec3 rd, float detail) {
  float el = rd.y;
  float az = atan(rd.x, -rd.z);
  float h = max(el, 0.0);
  float ecl = uLookA.x;
  vec2 sv = vec2(az, el - SUN_EL);
  float sr = length(sv);

  // Gradient: deep zenith, coloured middle, a hot band on the horizon (at night a thin cold line of it is left)
  vec3 col = mix(nC * 0.008, nC * 0.0008, smoothstep(0.03, 0.4, h));
  col += mix(nB, nC, 0.6) * 0.03 * exp(-h * 7.0) * (1.0 - 0.6 * NIGHT);
  col += mix(nB, nA, 0.3) * 0.19 * exp(-h * 45.0) * (1.0 - 0.5 * ecl) * (1.0 - 0.88 * NIGHT);
  col *= 1.0 - 0.45 * ecl;

  // Stars (more of them when the sun is covered or the room is resting; at night they come out one by one)
  if (detail > 1.5) {
    vec2 sg = vec2(az, el) * 85.0;
    vec2 ci = floor(sg);
    vec2 cf = fract(sg) - 0.5;
    float hs = hash21(ci + uSeed);
    vec2 off = vec2(hash21(ci + 7.13), hash21(ci + 3.71)) - 0.5;
    float dd = length(cf - off * 0.7);
    float tw = 0.55 + 0.45 * sin(uTime * (1.5 + hs * 4.0) + hs * 40.0);
    float ssz = max(0.06, 85.0 / (uRes.y * FOCAL));   // never smaller than a pixel (no shimmer at low quality)
    // a star of the night (hash 0.78 to 0.9) fades in as the night passes its own time (exactly 0 by day)
    float born = (0.9 - hs) / 0.12;
    float shown = step(0.9, hs) + step(0.78, hs) * (1.0 - step(0.9, hs)) * smoothstep(born * 0.8, born * 0.8 + 0.2, NIGHT);
    float star = shown * exp(-dd * dd / (2.0 * ssz * ssz)) * (0.0036 / (ssz * ssz)) * tw * (0.5 + uHigh * 0.8);
    col += mix(nA, vec3(0.6), 0.6) * star * smoothstep(0.05, 0.3, el) * (0.5 + 0.8 * ecl + 0.4 * (1.0 - uInt) + 0.7 * NIGHT);
  }

  // Glow around the sun: swells on the kick, the bass, the first beats of a phrase and the drop; it is the
  // afterglow over the horizon while the sun sets, and goes with its last light (every light of the sun: SUN_UP)
  float flare = exp(-uPhr * 16.0 * 0.9) * uInt + uDrop;
  float glow = (0.34 * exp(-sr * 12.0) + 0.05 * exp(-sr * 3.5)) * (1.0 + 0.35 * uBass + 0.3 * uKick * uInt + 0.7 * flare);
  col += mix(nB, nA, 0.35) * glow * (1.0 - 0.65 * ecl) * SUN_UP;

  // A meteor every two bars, high in the sky
  if (detail > 1.5) {
    float id = floor(uBP / 8.0);
    float pr = fract(uBP / 8.0) * 3.0;
    if (pr < 1.0) {
      vec2 m0 = vec2(hash11(id * 3.1 + uSeed) * 1.2 - 0.6, 0.2 + 0.18 * hash11(id * 7.7));
      vec2 md = normalize(vec2(hash11(id * 1.3) > 0.5 ? 1.0 : -1.0, -0.45));
      vec2 hd = m0 + md * pr * 0.35;
      vec2 q = vec2(az, el) - hd;
      float al = dot(q, -md);
      float dd = abs(q.x * md.y - q.y * md.x);
      float tail = (1.0 - smoothstep(0.0, 0.16, al)) * step(-0.003, al);
      col += mix(nA, vec3(0.6), 0.5) * exp(-dd * dd * 4e5) * tail * sin(pr * PI) * 2.0;
    }
  }

  // A ringed planet hangs in the upper sky, lit from the sun's side
  if (uLookA.w > 0.01 && detail > 0.5) {
    vec2 q = vec2(az, el) - vec2(-0.55, 0.33);
    float pr = 0.1;
    float d = length(q) / pr;
    if (d < 2.6) {
      float px = 1.0 / (uRes.y * FOCAL * pr);                 // one pixel, in planet radii
      vec2 rq = mat2(0.94, -0.34, 0.34, 0.94) * q;             // the ring's tilt
      float er = length(vec2(rq.x, rq.y / 0.22)) / pr;         // radius on the ring's plane
      float ring = smoothstep(1.35, 1.42, er) * (1.0 - smoothstep(2.25, 2.35, er));
      ring *= 0.6 + 0.4 * sin(er * 41.0) * sin(er * 13.0 + 1.0);
      ring *= 1.0 - 0.8 * smoothstep(1.86, 1.9, er) * (1.0 - smoothstep(1.95, 1.99, er));
      float front = step(rq.y, 0.0);                           // the near half crosses in front
      float body = (1.0 - smoothstep(1.0 - 2.0 * px, 1.0, d));
      vec3 n3 = vec3(q / pr, sqrt(max(1.0 - d * d, 0.0)));
      vec3 ld = normalize(vec3(0.55 / 0.6, (SUN_EL - 0.33) / 0.6, 0.45));
      float lam = clamp(dot(n3, ld), 0.0, 1.0);
      float bands = 0.7 + 0.3 * vnoise(vec2(rq.y / pr * 7.0, rq.x / pr * 0.8 + uTime * 0.02));
      vec3 pc = mix(nC * 0.004, mix(nB, nA, 0.35) * 0.45 * bands, lam);
      pc += mix(nB, nA, 0.5) * pow(clamp(1.0 - n3.z, 0.0, 1.0), 4.0) * (0.15 + 0.5 * lam);   // its atmosphere
      vec3 rc = mix(nB, nA, 0.55) * 0.32 * ring * (0.35 + 0.65 * smoothstep(-0.6, 0.6, dot(rq, vec2(0.86, -0.5)) / pr));
      vec3 c = col + rc * (1.0 - front) * (1.0 - body);
      c = mix(c, pc, body);
      c += rc * front;
      col = mix(col, c, uLookA.w);
    }
  }

  // Thin clouds, lit from behind near the sun
  if (detail > 1.5 && el > -0.02 && el < 0.42) {
    vec2 cq = vec2(az * 3.0 + uTime * 0.004, el * 30.0);
    float n = vnoise(cq * vec2(1.0, 0.55) + vec2(11.0, 3.0)) * 0.6 + vnoise(cq * vec2(2.7, 1.3) + 5.0) * 0.28 + vnoise(cq * vec2(7.0, 3.1)) * 0.12;
    float cl = smoothstep(0.44, 0.78, n) * (1.0 - smoothstep(0.1, 0.42, el)) * smoothstep(-0.01, 0.04, el);
    vec3 lit = mix(nC * 0.008, mix(nA, nB, 0.5) * 0.7, exp(-sr * 4.0) * (1.0 - 0.6 * ecl) * SUN_UP) * (0.8 + 0.4 * uMid);
    col = mix(col, lit, cl * 0.75);
  }

  // The sun: banded, setting, or covered by a moon. Its disk, corona, disc band and lensed ring go down with it
  // (the ring is wider than the sun is deep when set: without SUN_UP its top stayed on the horizon all night)
  if (detail > 0.5) {
    float yy = (el - SUN_EL) / SUN_R;
    float disk = (1.0 - smoothstep(SUN_R - 0.002, SUN_R, sr));
    float s = yy * 7.0 + uBP * 0.25;
    float gw = clamp((0.25 - yy) * 0.42, 0.0, 0.55) * uLookB.x;
    float aa = 7.0 / SUN_R / (uRes.y * FOCAL) * 1.5;   // one pixel of the band pattern
    float fs = fract(s);
    float gap = smoothstep(-aa, aa, fs) * (1.0 - smoothstep(gw - aa, gw + aa, fs)) + smoothstep(1.0 - aa, 1.0 + aa, fs);
    float slat = 1.0 - clamp(gap * smoothstep(0.0, 2.0 * aa, gw), 0.0, 1.0);   // no gap, no seam
    vec2 mo = vec2((1.0 - ecl) * SUN_R * 2.5, (1.0 - ecl) * SUN_R * 0.7);
    float md = length(sv - mo);
    float moon = (1.0 - smoothstep(SUN_R * 0.985 - 0.002, SUN_R * 0.985, md)) * smoothstep(0.3, 0.6, ecl);
    vec3 sc = sunCol(yy) * (0.95 + 0.3 * uKick * uInt);
    sc += nA * exp(-sr * 30.0) * 0.25;
    sc *= 0.88 + 0.24 * vnoise(sv * 70.0 + vec2(uTime * 0.3, 0.0));
    col = mix(col, sc, disk * slat * (1.0 - moon) * SUN_UP);
    // Corona and a lensed ring of light around the covered sun
    float cor = max(sr - SUN_R, 0.0);
    vec2 dir = sv / max(sr, 1e-4);   // streaks around the circle: no angle, so no branch cut
    float streak = 0.6 + 0.4 * vnoise(dir * 5.0 + vec2(3.0, uTime * 0.05)) + 0.5 * pow(vnoise(dir * 13.0 + vec2(1.0 + uTime * 0.08, 7.0)), 3.0);
    float corona = (exp(-cor * 28.0) * streak * 0.75 + exp(-abs(sr - SUN_R * 1.02) * 260.0) * 1.3) * (1.0 - moon);
    float disc = exp(-sq(sv.y / (0.0035 + 0.02 * abs(sv.x)))) * (1.0 - smoothstep(SUN_R * 0.9, SUN_R * 4.0, abs(sv.x)));
    float lens = exp(-abs(sr - SUN_R * 1.14) * 140.0) * smoothstep(-0.3, 0.5, sv.y / max(sr, 1e-3));
    col += sunCol(yy) * (corona + (disc * 0.9 + lens * 0.75) * (1.0 - moon)) * ecl * SUN_UP * (1.0 + 0.4 * uKick * uInt + 0.5 * flare);
    col = mix(col, nC * 0.001, moon);
  }

  // Far mountains, low on the horizon, clear of the monument
  float ridge = (0.004 + 0.05 * (vnoise(vec2(az * 9.0 + 40.0, 3.0)) * 0.65 + vnoise(vec2(az * 26.0, 7.0)) * 0.35)) * smoothstep(0.14, 0.55, abs(az));
  if (detail > 0.5 && ridge > 0.0 && el < ridge) {
    float edge = exp(-(ridge - el) * 260.0) * SUN_UP;
    vec3 haze = mix(nB, nC, 0.5) * 0.09 * (1.0 - 0.5 * ecl) * (1.0 - 0.6 * NIGHT);
    col = haze * (0.45 + 0.55 * (1.0 - smoothstep(-0.03, 0.0, el - ridge))) + mix(nB, nA, 0.4) * edge * 0.5 * exp(-abs(az) * 1.6);
  }
  return col;
}

// ---------------------------------------------------------------- monument
// Searchlights sweep the sky from behind the monument (drawn on its plane)
vec3 beams(vec2 lp) {
  float amt = uLookB.y * smoothstep(0.3, 0.8, uInt);
  if (amt < 0.01) return vec3(0.0);
  vec3 c = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    float fi = float(i);
    float side = fi < 2.0 ? -1.0 : 1.0;
    float k = mod(fi, 2.0);
    vec2 o = vec2(side * (0.3 + 0.48 * k), -0.19);
    float a = side * (0.12 + 0.3 * k + 0.32 * sin(uBP * TAU / 16.0 + k * 1.7));
    vec2 dir = vec2(sin(a), cos(a));
    vec2 q = lp - o;
    float along = dot(q, dir);
    float dist = abs(q.x * dir.y - q.y * dir.x);
    float on = smoothstep(0.0, 0.05, along);
    float al = max(along, 0.0);   // behind the origin nothing shows; never a division by zero
    float wide = exp(-sq(dist / (0.01 + al * 0.07))) / (1.0 + al * 1.2);
    float core = exp(-sq(dist / (0.0025 + al * 0.012))) / (1.0 + al * 2.5);
    float dust = 0.6 + 0.4 * vnoise(vec2(al * 9.0 - uTime * 0.6, dist * 30.0 + fi * 7.0));
    c += mix(nB, nA, 0.35 + 0.4 * k) * (wide * 0.2 * dust + core * 0.4) * on;
  }
  return c * amt * (0.65 + 0.7 * uKick);
}

// The face of the monument: dark polished stone, or lit from within
vec3 face(vec2 lp) {
  float lit = uLookA.z;
  float gy = clamp((lp.y + 0.2) / 0.4, 0.0, 1.0);
  vec3 dark = nC * 0.002 + mix(nB, nA, 0.4) * 0.026 * (1.0 - gy) * (1.0 - gy);   // the glowing ground lights its foot
  vec3 glow = mix(nC, nB, gy) * 0.85;
  vec3 c = mix(dark, glow, lit);
  // fine horizontal lines, like a screen
  float scan = smoothstep(0.38, 0.5, abs(fract(lp.y * 70.0) - 0.5));
  c *= 1.0 - 0.22 * scan;
  // a glint sweeps across the letters every two bars
  float sw = fract(uBP / 8.0) * 3.4 - 1.7;
  float g = exp(-sq((lp.x + lp.y * 1.4 - sw) * 9.0));
  c += mix(nA, vec3(0.6), 0.4) * g * (0.22 + 0.45 * uInt) * (1.0 - 0.5 * lit);
  // the kick lights the lines
  c += nA * (1.0 - scan) * uKick * uInt * 0.08;
  return c;
}

// The monument over what is behind it: its face, the burning rim where the
// sun is behind it, and a halo
vec3 monument(vec3 bg, vec2 lp, vec2 lpS, float sunRl, float cov) {
  float sdist = sdLogo(lp);
  float back = exp(-max(length(lp - lpS) - sunRl * 0.6, 0.0) * 2.2) * (1.0 - 0.5 * uLookA.x) * SUN_UP;
  float rimIn = smoothstep(-0.0055, 0.0, sdist) * cov;
  float halo = exp(-max(sdist, 0.0) * 60.0) * (1.0 - cov);
  vec3 rimC = mix(nA, sunCol(0.3), 0.4);
  float flare = exp(-uPhr * 16.0 * 0.9) * uInt + uDrop;
  float lit = uLookA.z;
  vec3 col = mix(bg, face(lp), cov);
  col *= 1.0 - 0.8 * lit * exp(-max(sdist, 0.0) * 80.0) * (1.0 - cov);   // lit letters: a dark outline
  col += rimC * rimIn * (0.6 + 0.5 * back) * (1.0 + 1.2 * uKick * uInt + 1.5 * flare) * (1.0 - 0.6 * lit);
  col += rimC * halo * (0.12 + 0.3 * back) * (1.0 + uKick * uInt) * (1.0 - 0.85 * lit);
  return col;
}

// ---------------------------------------------------------------- shafts
// Light from the sun streams through the slits of the letters. Accumulated in
// the monument's plane, from the pixel toward the sun.
float sunSource(vec2 q, vec2 lpS, float R, float lpH) {
  float d = length(q - lpS);
  float ecl = uLookA.x;
  float disk = (1.0 - smoothstep(R * 0.55, R * 0.97, d));
  float ring = exp(-abs(d - R * 1.02) * 30.0 / R) * 1.4 + exp(-max(d - R, 0.0) * 6.0 / R) * 0.5;
  float s = mix(disk, ring, ecl);
  return s * step(lpH, q.y) * SUN_UP;   // the eclipse's ring is wider than the set sun is deep
}
float shafts(vec2 lp0, vec2 lpS, float R, float lpH) {
  vec2 dv = lpS - lp0;
  float j = ign(gl_FragCoord.xy + fract(uTime * 7.0) * 17.0);
  float acc = 0.0, w = 1.0, tot = 0.0;
  for (int i = 0; i < 28; i++) {
    float k = (float(i) + j) / 28.0;
    vec2 q = lp0 + dv * k;
    float occ = logoCov(q, 1.5);
    acc += sunSource(q, lpS, R, lpH) * (1.0 - occ) * w;
    tot += w;
    w *= 0.955;
  }
  return acc / tot;
}

void main() {
  nA = atLum(uColA); nB = atLum(uColB); nC = atLum(uColC);
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;

  // Camera: travels down the valley, always facing the monument
  vec3 ro = vec3(uCam.y, uCam.x, uZ);
  vec3 ta = vec3(uCam.y * 0.4, MY * 0.75 + uCam.w * D, uZ - D);
  vec3 fw = normalize(ta - ro);
  vec3 rt = normalize(cross(fw, vec3(0.0, 1.0, 0.0)));
  vec3 up = cross(rt, fw);
  float cr = cos(uCam.z), sn = sin(uCam.z);
  vec3 rt2 = rt * cr + up * sn;
  vec3 up2 = up * cr - rt * sn;
  vec3 rd = normalize(p.x * rt2 + p.y * up2 + FOCAL * fw);

  // The monument's plane, the sun and the horizon in that plane
  float tm = D / max(-rd.z, 1e-3);
  vec3 pm = ro + rd * tm;
  vec2 lp = vec2(pm.x / MW, (pm.y - MY) / MW);
  vec2 lpS = vec2(ro.x / MW, (ro.y + D * tan(SUN_EL) - MY) / MW);
  float sunRl = D * tan(SUN_R) / MW;
  float lpH = (ro.y - MY) / MW;
  // Its eruption on a drop: the monument rises out of the ground. Everything in its plane is measured from the
  // letters, so the letters move and the sun and the horizon stay (the lift is exactly 0 while it simply plays).
  float lift = uLift / MW;
  lp.y -= lift; lpS.y -= lift; lpH -= lift;

  vec3 col;

  // ---- ground: the valley's mountains, marched; the road between them is flat
  float tFloor = rd.y < -1e-5 ? -ro.y / rd.y : 1e5;
  float tEnd = min(tFloor, FAR);
  if (rd.y > 0.0) tEnd = min(tEnd, (HMAX - ro.y) / rd.y);
  float tg = 1e5;
  float hitT = 0.0;
  float xe = ro.x + rd.x * tEnd;
  if (tEnd > 0.0 && max(abs(ro.x), abs(xe)) > ROAD + 1.0) {
    float t = 0.5;
    for (int i = 0; i < 64; i++) {
      vec3 P = ro + rd * t;
      float dy = P.y - terrain(P.xz, t * -rd.z);
      if (dy < 0.002 * t) { hitT = 1.0; break; }
      t += max(dy * 0.45, 0.02 + t * 0.004);
      if (t > tEnd) break;
    }
    if (hitT > 0.5) tg = t;
  }
  if (hitT < 0.5 && tFloor < FAR) tg = tFloor;

  vec3 P = ro + rd * min(tg, FAR);
  float dz = min(tg, FAR) * -rd.z;
  vec2 g = P.xz / 4.0;
  vec2 gfw = fwidth(g);
  float fwz = fwidth(P.z);
  float fwx = fwidth(P.x);

  // the haze the valley fades into, and what shows below the horizon past the ground's reach
  vec3 fogC = sky(normalize(vec3(rd.x, max(rd.y, 0.0) * 0.3, rd.z)), 0.0) * 0.55;
  if (tg < FAR) {
    vec3 gc;
    float dm = length(vec2(P.x, P.z - (uZ - D)));
    float rl = ringLight(dm, fwz);
    float line = gridLines(g + 0.5 / 48.0, gfw);
    float pulse = 0.45 + 0.55 * uBeat + 2.5 * rl;
    vec3 lineC = mix(nB, nC, 0.3);
    if (P.y > 0.02) {
      // mountains: dark glossy stone, a wire grid, the sun glinting off the slopes
      float e = 0.06 + tg * 0.002;
      float h0 = terrain(P.xz, dz);
      vec3 n = normalize(vec3(h0 - terrain(P.xz + vec2(e, 0.0), dz), e, h0 - terrain(P.xz + vec2(0.0, e), dz)));
      vec3 sd = normalize(vec3(0.0, SUN_EL, -1.0));
      float spec = pow(max(dot(reflect(rd, n), sd), 0.0), 24.0) * SUN_UP;
      float rim = pow(clamp(1.0 - dot(n, -rd), 0.0, 1.0), 4.0);
      float hb = smoothstep(0.05, 1.5, P.y);   // 0 on the valley floor, 1 on a slope
      gc = nC * mix(0.002, 0.003 * (0.4 + 0.6 * n.y), hb);
      gc += mix(nB, nA, 0.4) * (spec * 0.7 + rim * 0.05) * (1.0 - 0.6 * uLookA.x) * hb;
      gc += lineC * line * pulse * mix(0.45, 0.3, hb);
      gc += nA * rl * 0.35;
    } else {
      // valley floor and the mirror road
      float road = 1.0 - smoothstep(ROAD - 0.15, ROAD + 0.15, abs(P.x));
      vec2 rq = P.xz;
      float rf = 1.0 - smoothstep(0.4, 2.0, fwz);   // ripples finer than a pixel would only speckle
      float rx = rf * (0.005 * sin(rq.y * (4433.0 * WZ) + uTime * 1.9) + 0.003 * sin(rq.y * (8084.0 * WZ) - rq.x * 0.8 + uTime * 1.3));
      float rz = rf * (0.008 * sin(rq.y * (2347.0 * WZ) - uTime * 1.1) + 0.005 * sin(rq.y * (5997.0 * WZ) + rq.x * 1.1 + uTime * 2.1));
      vec3 mirror = vec3(0.0);
      if (road > 0.0) {
        vec3 nrm = normalize(vec3(rx, 1.0, rz * (1.0 + uBass)));
        vec3 rr = reflect(rd, nrm);
        rr = normalize(vec3(rr.x, max(rr.y, 0.002), rr.z));   // a ripple never tips it under the horizon
        vec3 refl = sky(rr, 1.0);
        float tmr = (P.z - (uZ - D)) / max(-rr.z, 1e-3);   // < 0: this bit of road lies past the monument
        if (tmr > 0.0) {
          vec3 pr = P + rr * tmr;
          vec2 lpr = vec2(pr.x / MW, (pr.y - MY - uLift) / MW);
          refl = monument(refl + beams(lpr), lpr, lpS, sunRl, logoCov(lpr, 1.0));
        }
        float fres = 0.05 + 0.95 * pow(clamp(1.0 - dot(nrm, -rd), 0.0, 1.0), 5.0);
        mirror = refl * mix(0.25, 0.75, fres);
        // glitter where the road holds the sun: tiny glints that twinkle with the hats
        vec2 gq = P.xz * vec2(2.2, 0.9);
        float gh = hash21(floor(gq) + floor(uTime * 9.0) * 13.0);
        float gdd = length(fract(gq) - 0.5);
        float glit = step(0.93, gh) * (1.0 - smoothstep(0.0, 0.35, gdd)) * (1.0 - smoothstep(0.1, 0.6, fwz));
        mirror += mix(nA, vec3(0.6), 0.5) * glit * smoothstep(0.2, 0.9, dot(refl, vec3(0.33))) * (0.8 + 1.5 * uHigh);
      }
      gc = mix(nC * 0.002, mirror, road);
      gc += lineC * line * pulse * mix(0.45, 0.13, road);
      // road edges and the chase lights beside them
      float ex = abs(abs(P.x) - ROAD) / max(fwx, 1e-4);
      gc += nA * (1.0 - min(ex / 1.5, 1.0)) * (0.32 + 0.32 * uBeat + 0.8 * rl);
      float lz = (fract(P.z / 8.0) - 0.5) * 8.0;
      float lx = abs(P.x) - (ROAD + 1.2);
      float lr = 0.18 + fwz * 1.2;
      float lamp = exp(-(lx * lx + lz * lz) / (lr * lr)) * (0.18 * 0.18) / (lr * lr);
      float chase = exp(-fract(floor(P.z / 8.0) / 16.0 + uBP * 0.5) * 6.0);
      gc += mix(nB, nA, chase) * lamp * (0.6 + 2.2 * chase * uInt);
      gc += nA * rl * mix(0.5, 0.28, road);
    }
    // haze: the valley dissolves into the horizon's glow, all the way at the ground's reach
    float fog = max(1.0 - exp(-tg * 0.0055), smoothstep(FAR * 0.55, FAR, tg));
    col = mix(gc, fogC, fog);
  } else if (rd.y < 0.0) {
    col = fogC;
  } else {
    col = sky(rd, 2.0);
  }

  // ---- the monument, the searchlights behind it, with everything nearer than its plane in front
  float lc = (tm < tg) ? 1.0 : 0.0;
  float covHere = logoCov(lp, 0.0) * lc;
  if (lc > 0.5) col = monument(col + beams(lp), lp, lpS, sunRl, covHere);

  // ---- light shafts through the letters, in the air above the ground
  if (covHere < 1.0 && lp.y > lpH - 0.12) {
    float sh = shafts(lp, lpS, sunRl, lpH) * (1.0 - covHere) * exp(-length(lp - lpS) * 1.2) * (1.0 - 0.5 * uLookA.x);
    sh *= smoothstep(lpH - 0.12, lpH + 0.04, lp.y);
    vec3 shC = mix(sunCol(0.2), nA, 0.3);
    col += shC * sh * (0.26 + 0.13 * uBass + 0.13 * uKick * uInt);
  }

  // ---- dust motes drifting toward the camera, lit by the sun
  // the sun on screen, never under the horizon: while it sets, its streak stays on the horizon and goes with it
  vec3 sun = normalize(vec3(0.0, max(SUN_EL, 0.0), -1.0));
  vec3 sl = vec3(dot(sun, rt2), dot(sun, up2), dot(sun, fw));
  vec2 sp = sl.xy / max(sl.z, 1e-3) * FOCAL;
  float motes = 0.0;
  for (int i = 0; i < 5; i++) {
    float fi = float(i);
    float z = fract(fi / 5.0 - uZ / 256.0 + uSeed * 0.1);
    float depth = mix(9.0, 0.6, z);
    vec2 q = (p - vec2(0.0, -0.05)) * depth + vec2(fi * 7.3, fi * 3.1);
    vec2 ci = floor(q * 3.0);
    vec2 cf = fract(q * 3.0) - 0.5;
    float hs = hash21(ci + fi * 17.0);
    vec2 o = vec2(hash21(ci + 1.3), hash21(ci + 9.1)) - 0.5;
    float d = length(cf - o * 0.6);
    float r = 0.05 + 0.04 * (1.0 - z);
    motes += step(0.85, hs) * (1.0 - smoothstep(r * 0.2, r, d)) * smoothstep(0.0, 0.25, z) * (1.0 - smoothstep(0.75, 1.0, z)) * (0.4 + 0.6 * z);
  }
  float fwd = exp(-length(p - sp) * 2.0) * SUN_UP;
  col += mix(nB, nA, 0.5) * motes * (0.04 + 0.4 * fwd) * (0.7 + 1.0 * uKick * uInt);

  // ---- anamorphic streak through the sun (not across the letters; it sets with the sun)
  float sv = (1.0 - uLookA.x * 0.6) * SUN_UP;
  col += mix(nB, nA, 0.5) * exp(-abs(p.y - sp.y) * 110.0) * exp(-abs(p.x - sp.x) * 1.4) * 0.24 * sv * (1.0 + uKick * uInt * 0.6) * (1.0 - covHere);

  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

/** Value noise source: 256x256 random bytes, the same on every load. */
function noiseTexture(): THREE.DataTexture {
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  let s = 1234567;
  for (let i = 0; i < data.length; i++) {
    s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
    data[i] = (s >> 16) & 255;
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function clamp(x: number, a: number, b: number): number { return x < a ? a : x > b ? b : x; }
/** Smoothstep of x over 0..1 (exactly 0 at and under 0). */
function ease(x: number): number { const c = clamp(x, 0, 1); return c * c * (3 - 2 * c); }

class Horizon implements Scene {
  name = 'Horizon';
  kind: Kind = 'peak';
  bloom = 0.8;
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /**
   * Its own exit and entrance (transitions-interface.md). Leaving at a breakdown, its SUNSET: the sun goes down
   * behind the monument (its last light through the letters), night falls over the valley, the stars come out one
   * by one and the letters light up from within; the fade hands that calm night over. Coming in when the kick is
   * back or the phrase moves on, its SUNRISE: the same, backwards, out of the night. On a drop, its ERUPTION: cut on
   * the kick, the monument bursts up out of the ground in front of the sun and settles in its place within the
   * beat (the page's drop flash is the light). Moving on at a phrase it flies on down the valley (zoom-through).
   */
  moves: Moves = {
    exit: { break: { own: 12, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  };
  private u = {
    uSeed: { value: 0 },
    uZ: { value: 0 },
    uPhr: { value: 0 },
    uBP: { value: 0 },
    uCam: { value: new THREE.Vector4() },
    uLookA: { value: new THREE.Vector4() },
    uLookB: { value: new THREE.Vector4() },
    uRingAge: { value: new THREE.Vector4(99, 99, 99, 99) },
    uRingAmp: { value: new THREE.Vector4() },
    uLift: { value: 0 },
    uNoise: { value: noiseTexture() },
  };
  private look: Look = Object.assign({}, LOOKS[0]);
  private seed = 0;
  private fresh = true;
  private ringAge = [99, 99, 99, 99];
  private ringAmp = [0, 0, 0, 0];
  private ringNext = 0;
  private lastKick = -1;

  constructor() {
    const mat = new THREE.ShaderMaterial({
      uniforms: Object.assign({}, this.u, U),
      vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: GLSL_COMMON + FRAG,
      depthTest: false,
      depthWrite: false,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  enter(): void {
    this.seed = Math.floor(Math.random() * 1000);
    this.u.uSeed.value = this.seed;
    this.fresh = true;
    for (let i = 0; i < 4; i++) { this.ringAge[i] = 99; this.ringAmp[i] = 0; }
    this.lastKick = -1;
  }

  update(f: Frame): void {
    const a = f.audio;
    const dt = Math.max(0, f.dt || 0);
    const bpm = a && a.bpm > 0 ? a.bpm : 120;
    const intensity = a ? a.intensity : 0.6;

    // A look lasts two phrases; the camera crosses the road between them. Glide (snap on entry).
    const v = f.variant + this.seed;
    const target = LOOKS[((Math.floor(v / 2) % LOOKS.length) + LOOKS.length) % LOOKS.length];
    const side = (v & 1) ? -1 : 1;
    const k = this.fresh ? 1 : 1 - Math.exp(-dt / 1.6);
    this.fresh = false;
    const L = this.look;
    L.h += (target.h - L.h) * k; L.x += (target.x * side - L.x) * k; L.sun += (target.sun - L.sun) * k;
    L.roll += (target.roll - L.roll) * k; L.pitch += (target.pitch - L.pitch) * k;
    L.eclipse += (target.eclipse - L.eclipse) * k; L.terrain += (target.terrain - L.terrain) * k;
    L.lit += (target.lit - L.lit) * k; L.arc += (target.arc - L.arc) * k;
    L.slats += (target.slats - L.slats) * k; L.beams += (target.beams - L.beams) * k;

    // Travel, with the same shove on each beat as journey() in the shaders: on the LIVE beat (the music's
    // phase), wherever between two beats this scene began
    const fb = a ? clamp(a.beatPhase, 0, 1) : 0;
    const j = f.travel + (1 - Math.pow(1 - fb, 3) - fb) * clamp(intensity, 0, 1);
    this.u.uZ.value = -j * SPEED;

    const t = f.t;
    this.u.uCam.value.set(
      // a small dip on every kick, as if the ground took the hit
      L.h + Math.sin(t * 0.21) * 0.25 * (0.5 + L.h * 0.1) - (a ? a.kick * clamp(intensity, 0, 1) : 0) * (0.1 + L.h * 0.012),
      L.x + Math.sin(t * 0.093) * 1.6,
      L.roll + Math.sin(t * 0.071) * 0.025,
      L.pitch + Math.sin(t * 0.13) * 0.006,
    );
    // ---- Its own exit and entrance. How far: its exit, or its entrance played backwards; 0 while no own move
    // plays. Everything of it is a pure function of that value over the usual picture, and nothing of it is kept:
    // the picture is exactly the usual one at exit 0 and arrive 1, and a change that runs back leaves nothing.
    const mv = !f.own ? 0 : f.exit > 0 ? f.exit : 1 - f.arrive;
    // the sunset (its sunrise is the same, backwards): the sun is down by three quarters of the way, the night
    // follows it, and the letters light up as the sky goes dark
    const dusk = f.moment === 'drop' ? 0 : mv;
    const sunK = ease(dusk / 0.75), night = ease((dusk - 0.15) / 0.85), litK = ease((dusk - 0.3) / 0.5);
    this.u.uLookA.value.set(L.eclipse, L.terrain, L.lit + (1 - L.lit) * litK, L.arc);
    this.u.uLookB.value.set(L.slats, L.beams, L.sun + (SET_EL - L.sun) * sunK, night);
    // the eruption: how far the monument still has to rise (1 at the kick), back-out eased (+ 0: never -0)
    const sunk = f.moment === 'drop' ? mv : 0;
    this.u.uLift.value = SUNK * sunk * sunk * (1 + (1 + BACK) * (sunk - 1)) + 0;

    // Kick rings: ages in beats, so one reaches the camera on a later beat
    const db = dt * bpm / 60;
    for (let i = 0; i < 4; i++) this.ringAge[i] = Math.min(99, this.ringAge[i] + db);
    if (a && a.onKick && (this.lastKick < 0 || t - this.lastKick > 0.2)) {
      this.lastKick = t;
      this.ringAge[this.ringNext] = 0;
      this.ringAmp[this.ringNext] = clamp(intensity * 1.1, 0, 1.2) * (1 + a.dropFlash);
      this.ringNext = (this.ringNext + 1) % 4;
    }
    this.u.uRingAge.value.set(this.ringAge[0], this.ringAge[1], this.ringAge[2], this.ringAge[3]);
    this.u.uRingAmp.value.set(this.ringAmp[0], this.ringAmp[1], this.ringAmp[2], this.ringAmp[3]);
    this.u.uPhr.value = a ? ((((a.beatIndex % 16) + 16) % 16) + a.beatPhase) / 16 : 0;
    // The music's running beat for the patterns over beats (every period divides 4096, so the wrap is unseen)
    this.u.uBP.value = a && Number.isFinite(a.beatPos) ? ((a.beatPos % 4096) + 4096) % 4096 : 0;
  }

  resize(_w: number, _h: number): void { /* uRes is shared */ }
}

/** A monument on the horizon of an endless valley, backlit by the sun. */
export function horizon(): Scene {
  return new Horizon();
}
