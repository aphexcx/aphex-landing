// Cyber Fuji: ported from 'Cyber Fuji 2020 audio reactive' by Chaotnix, shadertoy.com/view/fd2GRw,
// which is built on 'Cyber Fuji 2020' by kaiware007, shadertoy.com/view/Wt33Wf.
//
// The original's maths (the striped sun, the trapezoid Fuji with its snow line, the pill clouds, the
// perspective grid, the fog and the "battery") are kept; what it read from the microphone texture it
// now reads from the page's beat (see "mic" in main()), and its colours are the live palette's. Added: the
// Aphex logo standing on the horizon in chrome and neon, mirrored in a wet grid floor; a far ridge, stars,
// a milky way and shooting stars, floor glints and a wave of light on every beat, and a camera that moves
// to a new framing on every phrase (with parallax). The battery is the room: the sun sets in a breakdown.

import * as THREE from 'three';
import { Frame, Moves, ShaderScene } from '../scene';

const FRAG = /* glsl */ `
uniform sampler2D uSdf;
uniform float uBat;     // the original's "battery": 1 while the floor is going, near 0 in a breakdown
uniform float uStripe;  // sun stripe scroll (integrated, so a change of speed never jumps)
uniform float uCloudX;  // cloud drift (integrated, wraps at 4)
uniform float uPhr;     // phrase accent: 1 at a new phrase, decays
uniform vec2 uJolt;     // the original's grid offset (0.7 - level^0.7): x jolts on the kick and back, y stays home
uniform vec2 uWave;     // the light wave down the floor: x its depth, y its strength (0 where the beat wraps)
uniform float uCloudBob; // the clouds' bob, out and back on the bar
uniform float uStrafe; // sideways drift of the camera over the floor
uniform vec4 uCam;      // x pan, y horizon lift, z zoom, w roll
uniform vec4 uSunP;     // x, y (sun up), radius scale, y (sun set)
uniform vec3 uFujiP;    // x, y, scale
uniform vec3 uLogoP;    // x, y, half width
uniform float uRoute;   // colour routing, 0..1
uniform vec4 uShoot;    // shooting star: start x, y, angle, progress 0..1
uniform vec2 uBt;       // x: phase in the beat (0 on the beat), y: beat count (wrapped)
// Its own exit and entrance, the day (see day() below). At rest (0, 0, 1.3, 0.1) and (-0.6, 0, 0, 0): every term
// they enter is then exactly the usual one (a factor of 1.0, an addition of 0.0)
uniform vec4 uDusk;     // x: the sun sunk under the horizon, y: the night, z: the floor's light front (below the horizon), w: its soft edge
uniform vec4 uDuskB;    // x: the night's shadow line on Fuji, y: the sun's first (last) light, z: the sun's slats closing, w: the shadow's depth

const float HZ = -0.2;  // the original's horizon
const float SUN_DEEP = -1.3; // where its own night takes the sun: its halo under the horizon too

// smoothstep with its edges reversed (hi, lo) is undefined in GLSL and gives NaN on some GPUs: fall() is
// the same curve written the defined way. The original's own reversed calls go through it too.
float fall(float hi, float lo, float x) { return 1.0 - smoothstep(lo, hi, x); }
vec2 fall(vec2 hi, vec2 lo, vec2 x) { return 1.0 - smoothstep(lo, hi, x); }

// ---------------------------------------------------------------- the original (fd2GRw)
// (its sun() is inlined in sky() below, same maths, so the sun can take the palette and the beat)
// x: the lines, y: their glow (the original sums the two)
vec2 grid(vec2 uv, float battery, vec2 jolt, float travel) {
  vec2 size = vec2(uv.y, uv.y * uv.y * 0.2) * 0.01;
  uv += vec2(0.0, travel);
  uv = abs(fract(uv - jolt + 0.5) - 0.5); // the original's line offset, measured both ways
  vec2 lines = fall(size, vec2(0.0), uv);
  vec2 glow = fall(size * 5.0, vec2(0.0), uv) * 0.4 * battery;
  return vec2(clamp(lines.x + lines.y, 0.0, 1.0), clamp(glow.x + glow.y, 0.0, 2.0));
}

float dot2(in vec2 v) { return dot(v, v); }

float sdTrapezoid(in vec2 p, in float r1, float r2, float he) {
  vec2 k1 = vec2(r2, he);
  vec2 k2 = vec2(r2 - r1, 2.0 * he);
  p.x = abs(p.x);
  vec2 ca = vec2(p.x - min(p.x, (p.y < 0.0) ? r1 : r2), abs(p.y) - he);
  vec2 cb = p - k1 + k2 * clamp(dot(k1 - p, k2) / dot2(k2), 0.0, 1.0);
  float s = (cb.x < 0.0 && ca.y < 0.0) ? -1.0 : 1.0;
  return s * sqrt(min(dot2(ca), dot2(cb)));
}

float sdLine(in vec2 p, in vec2 a, in vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

float sdBox(in vec2 p, in vec2 b) {
  vec2 d = abs(p) - b;
  return length(max(d, vec2(0))) + min(max(d.x, d.y), 0.0);
}

float opSmoothUnion(float d1, float d2, float k) {
  float h = clamp(0.5 + 0.5 * (d2 - d1) / k, 0.0, 1.0);
  return mix(d2, d1, h) - k * h * (1.0 - h);
}

float sdCloud(in vec2 p, in vec2 a1, in vec2 b1, in vec2 a2, in vec2 b2, float w) {
  float lineVal1 = sdLine(p, a1, b1);
  float lineVal2 = sdLine(p, a2, b2);
  vec2 ww = vec2(w * 1.5, 0.0);
  vec2 left = max(a1 + ww, a2 + ww);
  vec2 right = min(b1 - ww, b2 - ww);
  vec2 boxCenter = (left + right) * 0.5;
  float boxH = abs(a2.y - a1.y) * 0.5;
  float boxVal = sdBox(p - boxCenter, vec2(0.04, boxH)) + w;
  float uniVal1 = opSmoothUnion(lineVal1, boxVal, 0.05);
  float uniVal2 = opSmoothUnion(lineVal2, boxVal, 0.05);
  return min(uniVal1, uniVal2);
}

// ---------------------------------------------------------------- additions
float sdLogo(vec2 q) {
  vec2 b = vec2(1.0, 0.25);
  vec2 c = clamp(q, -b, b);
  return (texture2D(uSdf, vec2(c.x * 0.5 + 0.5, c.y * 2.0 + 0.5)).r - 0.5) * 0.25 + length(q - c);
}

// The three live colours (linear), routed per look and brought to a set brightness, so that a white
// palette and a deep one light the scene alike
vec3 cA, cB, cC, cF;
vec3 lumTo(vec3 c, float L) { return c * clamp(L / max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-3), 0.25, 4.0); }
float sat(vec3 c) { return max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); }

float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) { return 0.5 * vnoise(p) + 0.3 * vnoise(p * 2.1 + 5.3) + 0.2 * vnoise(p * 4.3 + 1.7); }

// Two layers of stars: fine dust, and a few bright ones with a cross flare
vec3 stars(vec2 w) {
  vec3 col = vec3(0.0);
  vec2 g = w * 34.0;
  vec2 id = floor(g);
  float h = hash21(id);
  vec2 o = vec2(hash21(id + 7.1), hash21(id + 3.7)) - 0.5;
  float d = length(fract(g) - 0.5 - o * 0.6);
  float tw = 0.6 + 0.4 * sin(uTime * (1.3 + h * 3.0) + h * 40.0);
  col += mix(cA, vec3(1.0), 0.7) * step(0.93, h) * fall(0.14, 0.02, d) * tw * (0.2 + h * 0.4);
  g = w * 7.0 + 31.0;
  id = floor(g);
  h = hash21(id);
  o = vec2(hash21(id + 1.3), hash21(id + 9.7)) - 0.5;
  vec2 f = fract(g) - 0.5 - o * 0.6;
  float tw2 = 0.55 + 0.45 * sin(uTime * (0.7 + h * 1.5) + h * 17.0) + uHigh * 0.4;
  float core = fall(0.035, 0.0, length(f));
  float flare = (exp(-abs(f.x) * 90.0) * exp(-abs(f.y) * 9.0) + exp(-abs(f.y) * 90.0) * exp(-abs(f.x) * 9.0)) * 0.6;
  col += mix(cB, vec3(1.0), 0.6) * step(0.9, h) * (core * 2.0 + flare) * tw2;
  return col;
}

// How near a point is to the logo's box (1 inside, 0 well outside): things behind it give way
float logoZone(vec2 w) {
  vec2 q = (w - uLogoP.xy) / uLogoP.z;
  return fall(1.3, 1.02, abs(q.x)) * fall(0.45, 0.24, abs(q.y));
}

// The logo standing on the horizon: chrome lit by the sky, a hot rim, neon round it.
// Returns colour; a = coverage. shade = a soft shadow round the letters that sets them off.
vec4 logoCol(vec2 w, out float shade) {
  vec2 q = (w - uLogoP.xy) / uLogoP.z;
  shade = 0.0;
  if (abs(q.x) > 1.3 || abs(q.y) > 0.55) return vec4(0.0);
  shade = logo(q * vec2(0.97, 0.9)).y;
  float d = sdLogo(q);
  float px = 2.2 / (uRes.y * uLogoP.z) / uCam.z;
  float cov = fall(px, -px, d);
  float ly = q.y / 0.2; // -1 bottom .. 1 top of the letters
  // chrome: deep sky at the top, bright at the horizon, a hard line, then the ground glowing up. The line
  // sits in the gap between the top and middle bars (it crosses only the A and the X), so every bar of the
  // logo stays one even slab and the letters read as the logo
  const float HL = 0.4;
  vec3 top = mix(mix(cB, cA, 0.5) * 1.25, cC * 0.5, smoothstep(HL, 1.0, ly));
  vec3 bot = mix(mix(cC, cB, 0.6) * 0.75, cB * 1.1, fall(HL, -1.0, ly));
  vec3 col = ly > HL ? top : bot;
  col += mix(cA, vec3(1.0), 0.5) * 1.2 * exp(-abs(ly - HL - 0.015) * 45.0);
  // the inside edge catches the light, more on the kick
  float edge = exp(min(d, 0.0) * 380.0) * cov;
  col += mix(cA, vec3(1.0), 0.4) * edge * (0.9 + 1.2 * uKick * uInt);
  // a glint sweeps across on every bar
  float sw = mix(-1.7, 1.7, uBar);
  float gx = (q.x + q.y * 1.2 - sw) * 12.0;
  float gl = exp(-gx * gx);
  col += mix(cA, vec3(1.0), 0.6) * gl * 0.9 * (0.4 + 0.6 * uInt);
  // neon outside the letters
  float neon = exp(-max(d, 0.0) * 70.0) * (1.0 - cov);
  vec3 ncol = cB * neon * (0.5 + 0.6 * uBeat + 0.8 * uDrop + 0.4 * uDusk.y); // the light of the night
  return vec4(col * cov + ncol, cov);
}

// Everything above the horizon, w in the original's uv space. full = false for the floor's reflection.
vec3 sky(vec2 w, float mic, bool full) {
  // the battery as the sky has it: its own night (uDusk.y) takes it further down
  float bat = uBat * (1.0 - uDusk.y);
  // the original's sky: pink at the horizon to deep blue up high (darker as the sun goes down)
  float gy = w.y - 0.59;
  vec3 horiz = mix(cC * 2.0, cA, 0.3) * (0.12 + 0.14 * bat);
  vec3 night = cC * 0.008 + vec3(0.0005, 0.001, 0.004);
  vec3 col = mix(horiz, night, clamp(gy * 3.5 + 3.0, 0.0, 1.0));
  if (full) {
    float night = 1.0 - bat;
    col += stars(w + vec2(uTravel * 0.0015, 0.0)) * smoothstep(-0.1, 0.5, w.y) * (0.35 + 0.9 * night);
    // the milky way, out when the sun is down
    // the moon and the milky way fade in from nothing as the sun goes down (no step at the guard)
    float nf = smoothstep(0.05, 0.25, night);
    if (nf > 0.0) {
      // a crescent moon rises with the night
      vec2 mp = w - vec2(-1.2 + 0.25 * uFujiP.x, 0.7);
      float md = length(mp);
      float lit = fall(0.072, 0.066, md) * smoothstep(0.058, 0.066, length(mp - vec2(0.03, 0.022)));
      col += mix(cA, vec3(1.0), 0.75) * (lit * 1.3 + exp(-md * 9.0) * 0.06) * night * nf;
      vec2 mw = w + vec2(uTravel * 0.0015, 0.0);
      float band = dot(mw - vec2(0.0, 0.75), normalize(vec2(0.35, 1.0)));
      float n = fbm(mw * vec2(2.5, 4.0) + vec2(uTime * 0.01, 0.0));
      float dust = exp(-band * band * 18.0) * smoothstep(0.35, 0.8, n) * smoothstep(0.0, 0.4, w.y);
      col += mix(cB, cA, n) * dust * 0.07 * night * nf;
      col -= col * exp(-band * band * 60.0) * smoothstep(0.55, 0.75, fbm(mw * 6.0)) * 0.5 * night * nf; // dark lanes
    }
    // a shooting star at the start of each phrase
    if (uShoot.w > 0.0 && uShoot.w < 1.0) {
      vec2 dir = vec2(cos(uShoot.z), sin(uShoot.z));
      vec2 head = uShoot.xy + dir * uShoot.w * 1.6;
      vec2 pa = w - head;
      float along = clamp(-dot(pa, dir), 0.0, 0.5);
      float dl = length(pa + dir * along);
      float fade = sin(uShoot.w * PI);
      col += mix(cA, vec3(1.0), 0.6) * exp(-dl * 320.0) * pow(1.0 - along * 2.0, 2.0) * fade * 2.5;
      col += mix(cA, vec3(1.0), 0.7) * exp(-length(pa) * 70.0) * fade * 1.4;
    }
  }

  // the sun (the original's), its centre sinks with the battery
  vec2 sc = vec2(uSunP.x, mix(uSunP.w, uSunP.y, bat));
  sc.y = mix(sc.y, SUN_DEEP, uDusk.x); // its own nightfall takes it under the horizon; its sunrise brings it up
  vec2 sunUV = (w - sc) / uSunP.z;
  float r = length(sunUV);
  float disc = fall(0.3, 0.29, r);
  // the original's slats (and, as it sets, they climb the sun and close: uDuskB.z)
  float cut = clamp(3.0 * sin((sunUV.y + uStripe) * 100.0) + clamp(sunUV.y * 14.0 + 1.0 - 9.0 * uDuskB.z, -6.0, 6.0), 0.0, 1.0);
  // the original's whole-sky pulse on the kick, gentler and held near the sun
  float lift = max(mic - 0.4, 0.0) * 0.3 * fall(1.1, 0.3, length(w - sc));
  vec3 scol = mix(mix(cC, cB, 0.35), cA, clamp(sunUV.y * 2.2 + 0.55, 0.0, 1.0));
  float scan = 1.0 - 0.12 * clamp(uRes.y * uCam.z / 900.0 - 0.3, 0.0, 1.0) * (0.5 + 0.5 * sin(sunUV.y * 1400.0));
  col += scol * clamp((disc * (0.6 + mic) + lift) * cut, 0.0, 1.0) * (1.45 + 0.8 * uDrop) * scan;
  float halo = fall(0.7, 0.0, r);
  col += scol * halo * halo * (0.12 + 0.06 * uBass);  // the original's sun bloom
  // afterglow along the horizon while the sun is down
  col += mix(cC, cA, 0.4) * exp(-max(w.y - HZ, 0.0) * 7.0) * exp(-abs(w.x - sc.x) * 0.7) * 0.22 * (1.0 - bat);

  // a far range of low peaks along the horizon, in front of the sun, rim-lit by it
  float rx = (w.x - 0.45 * uFujiP.x) * 2.3 + 11.0;
  float rh = 0.055 * abs(fract(rx * 0.5) - 0.5) * 2.0 + 0.035 * abs(fract(rx * 1.13 + 0.3) - 0.5) * 2.0 + 0.012 * abs(fract(rx * 3.7) - 0.5) * 2.0;
  float ry = w.y - (HZ - 0.005 + rh * (0.6 + 0.4 * smoothstep(0.2, 1.2, abs(w.x))));
  float rpx = 2.0 / uRes.y / uCam.z;
  float inR = fall(rpx, -rpx, ry);
  col = mix(col, cC * 0.035 + scol * 0.02 * halo, inR);
  col += mix(scol, cB, 0.5) * exp(-abs(ry) * 700.0) * (0.25 + 0.6 * halo) * 0.8;

  // Fuji (the original's trapezoid, snow line and outline)
  vec2 fq = (w - uFujiP.xy) / uFujiP.z;
  float fujiD = min((fq.y + 0.09) * 4.5 - 0.5, 1.0);
  float fujiVal = sdTrapezoid(fq, 1.75 + pow(mic, 2.1), 0.2, 0.5);
  float fpx = 2.0 / (uRes.y * uFujiP.z) / uCam.z;
  float inF = fall(fpx, -fpx, fujiVal);
  float waveVal = fq.y - 0.3 + sin(fq.x * 20.0 + uTime * 2.0) * 0.05;
  float wave_width = smoothstep(0.0, 0.01, waveVal);
  vec3 fbody = mix(cC * 0.04, cF * 0.75, smoothstep(0.0, 1.0, fujiD));
  // ridges running down from the summit, and the light of the sun on the near slope
  float sl = fq.x / max(0.55 - fq.y * 0.85, 0.05);
  float ridge = 0.5 + 0.5 * sin(sl * 26.0 + sin(sl * 7.0) * 1.5 + vnoise(vec2(sl * 6.0, fq.y * 3.0)) * 2.5);
  ridge *= ridge;
  fbody *= 0.65 + 0.5 * ridge * smoothstep(-0.3, 0.3, fq.y);
  // faint contour lines on the dark foot
  fbody += cF * 0.05 * fall(0.35, 0.0, abs(fract(fq.y * 22.0) - 0.5) * 2.0 - 0.6) * fall(0.1, -0.4, fq.y);
  fbody += scol * 0.08 * fall(0.6, 0.0, length(w - sc)) * bat;
  // its own night: the shadow climbs the mountain from its foot (uDuskB.x), the summit keeping the light last,
  // and the slope above the shadow glows with the sun's last (first) light
  float fup = smoothstep(uDuskB.x - uDusk.w, uDuskB.x + uDusk.w, fq.y);
  float fk = 1.0 - 0.85 * uDuskB.w * (1.0 - fup);
  vec3 alpen = mix(cA, cC, 0.35) * 0.45 * uDuskB.y * fup * exp(-max(fq.y - uDuskB.x, 0.0) * 4.0);
  col = mix(col, fbody * fk + alpen, inF);
  // snow: brightest at the summit, streaks running down from the wavy line
  float streak = smoothstep(0.55, 1.0, ridge) * smoothstep(-0.12, 0.0, waveVal);
  vec3 snow = mix(cA, vec3(0.5), 0.5) * (0.9 + 0.5 * smoothstep(0.3, 0.5, fq.y));
  col = mix(col, snow * fk + alpen, max(wave_width, streak * 0.6) * inF);
  // the outline glows near the summit and fades into the haze at the foot
  col += mix(cA, cF, 0.5) * (1.0 - smoothstep(0.0, 0.012, abs(fujiVal))) * (2.0 + 1.0 * uBeat) * smoothstep(-0.42, 0.2, fq.y) * (1.0 - 0.85 * logoZone(w)) * fk;

  if (full) {
    // clouds (the original's two pills, drifting), above the logo
    vec2 cloudUV = vec2(mod(w.x + uCloudX - 1.15 * uFujiP.x, 4.0) - 2.0, w.y - 0.59 - 0.3);
    float cloudTime = uTime * 0.5;
    float cm = 0.48 + uCloudBob; // the original's pow(level, 0.7) at the resting level, bobbing on the bar
    float cloudY = -0.9 + cm;
    float cloudY1 = cloudY;
    float cloudVal1 = sdCloud(cloudUV,
      vec2(0.1 + sin(cloudTime + 140.5) * 0.1, cloudY),
      vec2(1.05 + cos(cloudTime * 0.9 - 36.56) * 0.1, cloudY),
      vec2(0.2 + cos(cloudTime * 0.867 + 387.165) * 0.1, 0.25 + cloudY),
      vec2(0.5 + cos(cloudTime * 0.9675 - 15.162) * 0.09, 0.25 + cloudY), 0.075);
    cloudY = -1.0 + cm;
    float cloudVal2 = sdCloud(cloudUV,
      vec2(-0.9 + cos(cloudTime * 1.02 + 541.75) * 0.1, cloudY),
      vec2(-0.5 + sin(cloudTime * 0.9 - 316.56) * 0.1, cloudY),
      vec2(-1.5 + cos(cloudTime * 0.867 + 37.165) * 0.1, 0.25 + cloudY),
      vec2(-0.6 + sin(cloudTime * 0.9675 + 665.162) * 0.09, 0.25 + cloudY), 0.075);
    float cloudVal = min(cloudVal1, cloudVal2);
    float cpx = 2.0 / uRes.y / uCam.z;
    float inC = fall(0.075 + cpx, 0.075 - cpx, cloudVal);
    // a dark body that the sun lights from below
    float cy = cloudVal1 < cloudVal2 ? cloudY1 : cloudY; // each cloud's own base
    float under = fall(cy + 0.33, cy - 0.08, cloudUV.y); // lighter towards the bottom
    vec3 cbody = mix(cC, cB, 0.3) * (0.06 + 0.08 * under) + scol * 0.1 * fall(0.9, 0.0, length(w - sc));
    col = mix(col, cbody, inC);
    vec3 cl = mix(cA, cB, 0.5 + 0.5 * uRoute);
    col += cl * (1.0 - smoothstep(0.0, 0.012, abs(cloudVal - 0.075))) * 0.6;
  }

  // the logo on the horizon
  float shade;
  vec4 L = logoCol(w, shade);
  col = col * (1.0 - L.a) * (1.0 - 0.72 * shade) + L.rgb;
  return col;
}

void main() {
  vec2 uv0 = (2.0 * gl_FragCoord.xy - uRes) / uRes.y;
  cA = lumTo(uColA, 0.45);
  cB = lumTo(mix(uColB, uColC, uRoute * 0.35), 0.32);
  cC = lumTo(mix(uColC, uColB, uRoute * 0.35), 0.1);
  // Fuji takes the more saturated of the two bright colours
  float sa = sat(uColA), sb = sat(uColB);
  cF = lumTo(mix(uColA, uColB, smoothstep(-0.15, 0.15, sb - sa) * (1.0 - uRoute * 0.5)), 0.32);
  // the stand-in for the original's microphone level: lifted by the kick
  float mic = clamp(0.32 + 0.24 * uKick * clamp(uInt, 0.0, 1.0), 0.0, 1.0);
  // camera
  vec2 w = rot(uCam.w) * uv0 / uCam.z;
  w.x += uCam.x;
  w.y -= uCam.y;

  vec3 col;
  float fog = fall(0.1, -0.02, abs(w.y - HZ));
  if (w.y < HZ) {
    // the original's grid floor, with the camera strafing over it
    vec2 g = w;
    g.y = 3.0 / (abs(w.y - HZ) + 0.05);
    g.x = g.x * g.y + uStrafe;
    float tr = journey() * 2.0;
    vec2 gridVal = grid(g, uBat, uJolt, tr);
    // a wave of light runs down the grid on every beat
    float wave = exp(-abs(g.y - uWave.x) * 0.3) * uWave.y;
    // wet floor: the sky mirrored, rippled
    vec2 rq = vec2(w.x + sin(g.y * 1.7 + tr * 1.3) * 0.004 * (1.0 + g.y * 0.04), 2.0 * HZ - w.y);
    float fres = 0.25 + 0.75 * exp(-(HZ - w.y) * 3.0);
    col = cC * 0.012 + sky(rq, mic, false) * fres * 0.5;
    vec3 lc = mix(cB, cA, 0.15 + 0.4 * uRoute) * 1.4;
    float near = exp(-g.y * 0.03);
    vec3 lit = mix(lc, cA * 1.4, wave * 0.7) * (1.0 + 1.4 * wave + 0.35 * uKick * uInt);
    // its own night: the floor's light goes out from the camera to the horizon, and comes back on from the
    // horizon to the camera (the front uDusk.z, as a distance below the horizon), a bright crest at its front
    float dh = HZ - w.y;
    float sunL = 1.0 - 0.92 * smoothstep(uDusk.z - uDusk.w, uDusk.z + uDusk.w, dh);
    float cr = (dh - uDusk.z) / (0.6 * uDusk.w);
    float crest = uDuskB.y * exp(-cr * cr);
    col = mix(col, lit * (0.15 + 0.85 * near), gridVal.x * mix(0.5, 1.0, near) * sunL);
    col += lit * gridVal.y * (0.03 + 0.12 * near) * sunL;
    col += mix(lc, cA, 0.5) * 1.5 * crest * (gridVal.x + 0.4 * gridVal.y) * (0.3 + 0.7 * near);
    // finer lines between the big ones, near the camera only
    vec2 gm = abs(fract((vec2(g.x, g.y + tr) - uJolt) * 4.0) - 0.5);
    vec2 msz = vec2(g.y, g.y * g.y * 0.2) * 0.025;
    vec2 ml = fall(msz, vec2(0.0), 0.5 - gm);
    col += lc * clamp(ml.x + ml.y, 0.0, 1.0) * 0.18 * near * near * sunL;
    // glints at the crossings, a new set on each beat
    vec2 gq = vec2(g.x, g.y + tr) - uJolt + 0.5;
    float gh = hash21(floor(gq) + uBt.y * 13.1);
    vec2 gf = fract(gq) - 0.5;
    col += mix(cA, vec3(1.0), 0.5) * step(0.94, gh) * exp(-dot(gf, gf) * 300.0 / (1.0 + g.y * 0.15)) * 2.0 * uBeat * near * sunL;
  } else {
    col = sky(w, mic, true);
  }
  // the original's horizon fog, and a hot line where the floor meets the sky
  vec3 haze = mix(cA, cB, 0.3);
  col += haze * fog * fog * fog * (0.2 + 0.1 * uBeat) * (1.0 - 0.6 * uDusk.y);
  col += mix(cA, vec3(1.0), 0.3) * exp(-abs(w.y - HZ) * 160.0) * ((0.45 + 0.4 * uBeat + 1.2 * uPhr + uDrop) * (1.0 - 0.5 * uDusk.y) + 0.9 * uDuskB.y);
  // the original's battery fade
  float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(l) * 0.6, col, 0.82 + 0.18 * uBat);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

/** The original's grid offset at its resting level: 0.7 - 0.32^0.7. */
const JOLT_HOME = 0.7 - Math.pow(0.32, 0.7);
function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------- its own exit and entrance: the day
/** The floor's light front at rest: past the nearest floor any look shows (that ends about 1.1 below the horizon,
 *  1.17 on a 32:9 screen), so the whole floor is lit. */
const FRONT_FAR = 1.2;
/** The night's shadow line on Fuji, in the mountain's own units: under its foot (no look shows Fuji's slope below
 *  -0.4) and over its summit (0.5). */
const FUJI_FOOT = -0.6;
const FUJI_TOP = 0.75;
function ramp(x: number, a: number, b: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Its own move (transitions-interface.md): the day. Leaving at a breakdown, nightfall: the sun sinks into the
 * horizon, its slats climbing it and closing, the horizon flaring as it goes; the floor's light goes out from the
 * camera to the horizon; the shadow climbs Fuji, the summit glowing last; the night comes out (the stars, the milky
 * way, the moon), the logo's neon the light that is left. Coming in, the sunrise: the same backwards (the sky first,
 * then the summit, the light down the floor from the horizon, the sun last); on a drop all of it inside the beat,
 * from the kick, the sun bursting up and its light hurled down the floor at the camera.
 * `n` is how far into the night: its exit, or its entrance played backwards; 0 while no own move plays, and then
 * every value is its rest. Every value is a pure function of the frame's change fields (nothing kept, nothing
 * counted), so a change that runs back undoes it frame for frame.
 */
function day(f: Frame, dusk: THREE.Vector4, duskB: THREE.Vector4): void {
  const raw = f.own ? (f.exit > 0 ? f.exit : 1 - f.arrive) : 0;
  const n = raw > 0 ? Math.min(1, raw) : 0; // NaN: 0
  if (!(n > 0)) {
    dusk.set(0, 0, FRONT_FAR + 0.1, 0.1);
    duskB.set(FUJI_FOOT, 0, 0, 0);
    return;
  }
  // the soft edge of the light's fronts: a share of the move, wider for a shorter one, so that no stretch of the
  // floor or the mountain lights up or goes dark in one frame at any tempo
  const mb = f.moveBeats > 0 && f.moveBeats < 64 ? f.moveBeats : 1;
  const edge = Math.min(0.3, Math.max(0.07, 0.25 / Math.sqrt(mb)));
  // the floor's front from past the camera (all lit, its soft edge too) to the horizon (all out)
  const front = (k: number): number => FRONT_FAR + edge - (FRONT_FAR + 2 * edge) * k;
  if (f.moment === 'drop') {
    // the sunrise inside the beat, from the kick: q is 1 on the kick and 0 at the end of the beat. The sun
    // bursts up (fast first); its light runs down the floor and down the mountain at an even pace
    const q = n;
    const q2 = q * q;
    dusk.set(q2 * q2, q2, front(q), edge);
    duskB.set(FUJI_FOOT + (FUJI_TOP - FUJI_FOOT) * q, 1.1 * q2, q2, q);
  } else {
    // nightfall (and the dawn, the same backwards). Leaving at a breakdown the battery sets the sun as it always
    // does there (in about two seconds): the slats close on it as it goes (by 0.35), and the move takes it and its
    // halo deep under the horizon (by 0.7; eased in, so that coming in at a dawn the sun is up over the logo for
    // the last 40% of the move). The floor's light runs back to the horizon (out by 0.75), the shadow climbs Fuji
    // (over the summit by 0.85), the night is full at 1; the last light flares as it goes
    const sun = ramp(n, 0.1, 0.7);
    dusk.set(sun * sun, ramp(n, 0.25, 1), front(ramp(n, 0.05, 0.75)), edge);
    duskB.set(FUJI_FOOT + (FUJI_TOP - FUJI_FOOT) * ramp(n, 0.15, 0.85), 0.55 * Math.sin(Math.PI * ramp(n, 0.05, 0.85)), ramp(n, 0, 0.35), ramp(n, 0.05, 0.4));
  }
}

/** One framing per phrase: the camera (pan, horizon lift, zoom, roll sway), where Fuji stands, the colour routing. */
interface Look { cam: [number, number, number, number]; fuji: [number, number, number]; sun: number; route: number }
const LOOKS: Look[] = [
  { cam: [0, 0.0, 1.0, 0.0], fuji: [1.05, 0.05, 0.9], sun: 0.36, route: 0 },       // the original's two-shot, the sun in the middle
  { cam: [0, 0.05, 1.08, 0.0], fuji: [-1.1, 0.05, 0.95], sun: 0.38, route: 1 },    // Fuji on the left
  { cam: [0, -0.06, 0.98, 0.0], fuji: [0, 0.12, 0.85], sun: 0.6, route: 0.5 },      // Diamond Fuji: the sun on the summit
  { cam: [0, 0.12, 0.9, 0.02], fuji: [1.3, 0.1, 1.05], sun: 0.34, route: 0.25 },   // low and wide, banking
];

export class CyberFuji extends ShaderScene {
  /**
   * Its own day (see day()): it leaves at a breakdown into the night (8 beats, then a fade); it comes in with the
   * sunrise, inside the beat on a drop (after the cut), as a dawn at a return (3 beats) or a phrase (6). Leaving
   * when the kick is back, or at a phrase, it drives on into its sun: the shared zoom through the middle. Coming
   * in at a breakdown it rises slowly behind the rest show: the shared drift.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, return: 'zoom-through', phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, break: 'drift', return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  };
  private u: Record<string, THREE.IUniform>;
  private bat = 1;
  private stripe = 0;
  private cloudX = 0;
  private phr = 0;
  private jolt = new THREE.Vector2(JOLT_HOME, JOLT_HOME);
  private wave = new THREE.Vector2(48, 0);
  private cam = new THREE.Vector4(0, 0, 1, 0);
  private camT = new THREE.Vector4(0, 0, 1, 0);
  private camOut = new THREE.Vector4(0, 0, 1, 0);
  private fuji = new THREE.Vector3(1.05, 0.05, 0.9);
  private fujiT = new THREE.Vector3(1.05, 0.05, 0.9);
  private route = 0;
  private routeT = 0;
  private sunY = 0.36;
  private sunYT = 0.36;
  private sunP = new THREE.Vector4(0, 0.36, 1.3, -0.62);
  private shoot = new THREE.Vector4(0, 0, 0, 2);
  private shoots = 0;
  private bt = new THREE.Vector2();
  private dusk = new THREE.Vector4(0, 0, FRONT_FAR + 0.1, 0.1);
  private duskB = new THREE.Vector4(FUJI_FOOT, 0, 0, 0);
  private look = -1;

  constructor() {
    super('Cyber Fuji', 'both', 1.0, FRAG);
    this.u = this.material.uniforms;
    this.u.uBat = { value: 1 };
    this.u.uStripe = { value: 0 };
    this.u.uCloudX = { value: 0 };
    this.u.uPhr = { value: 0 };
    this.u.uJolt = { value: this.jolt };
    this.u.uWave = { value: this.wave };
    this.u.uCloudBob = { value: 0 };
    this.u.uStrafe = { value: 0 };
    this.u.uCam = { value: this.camOut };
    this.u.uSunP = { value: this.sunP };
    this.u.uFujiP = { value: this.fuji };
    this.u.uLogoP = { value: new THREE.Vector3(0, 0.03, 0.8) };
    this.u.uRoute = { value: 0 };
    this.u.uShoot = { value: this.shoot };
    this.u.uBt = { value: this.bt };
    this.u.uDusk = { value: this.dusk };
    this.u.uDuskB = { value: this.duskB };
  }

  enter(): void {
    super.enter();
    this.look = -1;
    this.phr = 0;
    this.shoot.w = 2;
  }

  update(f: Frame): void {
    const a = f.audio;
    const dt = Math.min(Math.max(f.dt || 0, 0), 0.1);
    const t = f.t || 0;
    const inten = a ? a.intensity : 0.65;
    const lvl = Math.min(1, Math.max(0, inten || 0));
    // the original's battery: the sun is up, and it sets when the page says breakdown. Never a level in
    // between: a level that stays (no music sits at 0.65) would park the sun behind the logo
    const batT = a && a.breakdown ? 0 : 1;
    this.bat += (batT - this.bat) * (1 - Math.exp(-dt / (batT > this.bat ? 1.2 : 2.5)));
    this.stripe = (this.stripe + dt * 0.2 * (this.bat + 0.02)) % (Math.PI * 2 / 100);
    this.cloudX = (this.cloudX + dt * 0.1 * (0.4 + 0.6 * this.bat)) % 4;
    this.phr = a && a.onPhrase ? 1 : this.phr * Math.exp(-dt / 0.8);
    if (a && a.onPhrase) {
      // a shooting star across the upper sky, somewhere new each time
      const h = Math.sin(++this.shoots * 12.9898 + this.uSeed.value) * 43758.5453;
      const r = h - Math.floor(h);
      const left = r < 0.5;
      this.shoot.set(left ? -1.5 + r : 0.6 + r, 0.75 + 0.15 * r, left ? -0.32 : Math.PI + 0.32, 0);
    } else if (this.shoot.w < 2) {
      this.shoot.w += dt / 1.1;
    }
    if (this.look < 0) this.bat = batT; // entering: start where the music is
    // the original's level, from the live kick: the grid jolts sideways on the kick and back. Its depth
    // offset stays home, so the drawn floor only ever moves forward (the shared journey())
    const mic = 0.32 + 0.24 * (a ? a.kick || 0 : 0) * lvl;
    this.jolt.set(0.7 - Math.pow(mic, 0.7), JOLT_HOME);
    // the light wave runs from the horizon to the camera once a beat, fading in and out so the beat's
    // wrap shows no cut; the clouds bob once a bar, out and back
    const ph = Math.min(1, Math.max(0, a ? a.beatPhase || 0 : 0));
    this.wave.set(48 - 47 * Math.pow(ph, 0.7), smooth(0, 0.08, ph) * (1 - smooth(0.75, 1, ph)) * lvl);
    this.u.uCloudBob.value = 0.03 * Math.sin(Math.PI * 2 * (a ? a.barPhase || 0 : 0)) * lvl;
    const bp = a ? a.beatPos || 0 : 0;
    this.bt.set(ph, Math.floor(bp) % 4096);
    const v = (f.variant || 0) + this.uSeed.value;
    const look = ((v % LOOKS.length) + LOOKS.length) % LOOKS.length;
    if (look !== this.look) {
      const L = LOOKS[look];
      this.camT.set(L.cam[0], L.cam[1], L.cam[2], L.cam[3]);
      this.fujiT.set(L.fuji[0], L.fuji[1], L.fuji[2]);
      this.routeT = L.route;
      this.sunYT = L.sun;
      if (this.look < 0) { this.cam.copy(this.camT); this.fuji.copy(this.fujiT); this.route = this.routeT; this.sunY = this.sunYT; }
      this.look = look;
    }
    const k = 1 - Math.exp(-dt / 1.4);
    this.cam.lerp(this.camT, k);
    this.fuji.lerp(this.fujiT, k);
    this.route += (this.routeT - this.route) * k;
    this.sunY += (this.sunYT - this.sunY) * k;
    this.sunP.y = this.sunY;
    // the camera never stops: a slow pan and a little bank on top of the framing
    this.camOut.set(
      this.cam.x + 0.05 * Math.sin(t * 0.11),
      this.cam.y + 0.015 * Math.sin(t * 0.07),
      this.cam.z,
      this.cam.w * Math.sin(t * 0.21) + 0.012 * Math.sin(t * 0.17),
    );
    this.u.uBat.value = this.bat;
    this.u.uStripe.value = this.stripe;
    this.u.uCloudX.value = this.cloudX;
    this.u.uPhr.value = this.phr;
    // the grid is nearer than Fuji: when Fuji moves to a new place, the floor slides further (parallax)
    this.u.uStrafe.value = 1.5 * Math.sin(t * 0.06) - 6 * this.fuji.x;
    this.u.uRoute.value = this.route;
    day(f, this.dusk, this.duskB);
  }
}
