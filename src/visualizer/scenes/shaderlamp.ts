// Shaderlamp: ported from 'Shaderlamp' by lherm, shadertoy.com/view/MdjyRm
// (a straight port, on Afik's word of 2026-11-28). The tunnel is lherm's code:
// map(), distort(), the trace, the trap colouring and the odd but lovely
// reflection term (a second trace from the camera along the reflected ray)
// are his, line for line. What is added: the camera travels round the
// torus, two of his compile-time variants (polar, warp) come and go
// with the phrase, the beat drives the flow and the light in place of the
// microphone, the palette replaces his fixed red and blue, and a solid Aphex
// logo rides in the tube as the lamp itself: lit glass faces, chrome bevels
// that reflect the tunnel, light thrown on the walls, dust and shafts in its
// beam. (His third variant, rings, crossed the logo in every framing and
// read as a glitch, so it is not used.)

import * as THREE from 'three';
import { Frame, Moves, ShaderScene } from '../scene';
import { ease, journey, mod } from './kit';

/** One full lap of the torus, in beats (a power of two, so the travel wrap is seamless). */
const LAP_BEATS = 32;
/** The original's time runs at iTime * 0.25; distort() repeats every 1.0 of it. */
const FLOW_PER_BEAT = 0.125;
/** A camera move between looks lasts this many beats. */
const MOVE_BEATS = 4;

// ---- its own exit and entrance: the lamp goes out, the lamp strikes ----
// The lamp's reach is measured in shares of the walls the camera sees, nearest the lamp first: their distances from
// the logo's bar of light are spread about as a logistic in ln(distance), its median and spread per look (Look.mid,
// Look.spread; measured by artifacts/aphex-landing/shows/shaderlamp/moves/tools/reach.ts), so the dark takes the
// picture at an even pace. The reach's front runs from beyond every wall (share 1) to inside every wall (share 0),
// its soft edge outside both.
/** How long one wall takes to go dark or light, in beats (at the move's fastest): the soft edge is that share of
 *  the move, at least a fifth, so a short move (a drop's one beat, a return squeezed into its 4) never pops. */
const RAMP_BEATS = 0.3;
/** The rim of light at the reach's edge (at its strongest, mid-move), its width a share of the soft edge's. */
const RIM = 0.9, RIM_DROP = 1.0, RIM_W = 0.35;
/** The lamp's own glow at the end of its exit: the logo is the last light, dimmed but readable. */
const EMBER = 0.4;
/** On a drop the camera is hurled forward round the torus: this many beats of travel, made up within the beat. */
const LUNGE = 1.5;

function clamp01(x: number): number { return x <= 0 ? 0 : x >= 1 ? 1 : x; }

interface Look {
  rho: number;   // offset from the tube's core circle, outward (the original sits at +0.2)
  h: number;     // height
  yaw: number;   // 0 = facing the torus's hole (the original), PI/2 = down the tube
  pitch: number;
  roll: number;
  focal: number; // 1 = the original's lens
  dist: number;  // how far ahead the logo rides
  warp: number;  // the original's #define warp
  polar: number; // the original's #define polar
  route: number; // colour routing: 0 = hot B / cold C, 1 = swapped
  mid: number;    // the walls it sees: the median of ln(their distance from the lamp), for its own exit and entrance
  spread: number; // and their spread (a logistic's scale, in ln)
}

const LOOKS: Look[] = [
  // 0: the original framing, the hole's pillar behind the logo
  { rho: 0.2, h: 0.0, yaw: 0.0, pitch: 0.0, roll: 0.0, focal: 1.0, dist: 0.38, warp: 0, polar: 0, route: 0, mid: 0.27, spread: 0.25 },
  // 1: down the tube, the bend ahead
  { rho: 0.0, h: 0.0, yaw: 1.2, pitch: 0.0, roll: 0.0, focal: 1.1, dist: 0.36, warp: 0, polar: 0, route: 0, mid: -0.28, spread: 0.32 },
  // 2: the original framing from a little below, tilted, colours swapped
  { rho: 0.2, h: -0.06, yaw: 0.0, pitch: 0.1, roll: 0.15, focal: 1.0, dist: 0.38, warp: 0, polar: 0, route: 1, mid: 0.27, spread: 0.25 },
  // 3: down the tube, rolled so the bend climbs
  { rho: 0.05, h: 0.05, yaw: 1.25, pitch: 0.0, roll: 1.2, focal: 1.1, dist: 0.36, warp: 0, polar: 0, route: 1, mid: -0.30, spread: 0.35 },
  // 4: his warp: a kaleidoscope round the logo
  { rho: 0.2, h: 0.0, yaw: 0.0, pitch: 0.0, roll: 0.0, focal: 1.0, dist: 0.38, warp: 1, polar: 0, route: 0, mid: -0.15, spread: 0.25 },
  // 5: down the tube, low
  { rho: 0.0, h: -0.15, yaw: 1.15, pitch: 0.12, roll: -0.25, focal: 1.0, dist: 0.34, warp: 0, polar: 0, route: 1, mid: -0.35, spread: 0.31 },
  // 6: his polar twist
  { rho: 0.2, h: 0.0, yaw: 0.0, pitch: 0.0, roll: 0.0, focal: 1.0, dist: 0.38, warp: 0, polar: 1, route: 1, mid: -0.10, spread: 0.26 },
  // 7: wide, from near the outer wall, looking across the hole. Its camera clears his walls by at
  // least 0.088 (17 x his eps) over the whole lap and flow at the strongest bass and kick, and so do
  // every other look and every move between them (checked by evaluating his map at the camera).
  { rho: 0.26, h: 0.06, yaw: 0.25, pitch: -0.1, roll: 0.1, focal: 0.9, dist: 0.48, warp: 0, polar: 0, route: 0, mid: -0.01, spread: 0.25 },
];

const KEYS: Array<keyof Look> = ['rho', 'h', 'yaw', 'pitch', 'roll', 'focal', 'dist', 'warp', 'polar', 'route', 'mid', 'spread'];

const FRAG = /* glsl */ `
uniform sampler2D uSdf;
uniform vec3 uCamPos;
uniform mat3 uCamRot;     // camera to world: right, up, back
uniform float uFocal;
uniform float uFlow;      // the original's time, 0..1 (distort repeats every 1)
uniform float uCamAng;    // where the camera is round the torus (radians)
uniform float uLogoAng;
uniform vec3 uLogoPos;
uniform mat3 uLogoRot;    // logo to world: right, up, out of its face
uniform float uLogoScale; // world units per logo unit (the logo spans x -1..1)
uniform float uWarp, uPolar, uRoute;
uniform float uBP;        // live beat phase 0..1
uniform float uKickE;     // kick, smoothed
uniform float uSweep;     // a light that swings across the logo and back every two bars
// Its own exit and entrance (the lamp goes out, the lamp strikes): uMove is 0 while it simply plays
uniform float uMove;
uniform float uReach;     // how far the lamp's light reaches, in shares of the walls seen (dark beyond)
uniform vec3 uEdge;       // the reach's soft edge (half width), its rim's sharpness, the rim's strength
uniform vec2 uShare;      // the walls seen: the median of ln(their distance from the lamp), and their spread
uniform float uEmber;     // the lamp's own glow (1 while it simply plays)

// ---------------- lherm's Shaderlamp (MdjyRm) ----------------
#define eps 0.005
#define far 40.

vec2 rotate(vec2 p, float a) {
  float t = atan(p.y, p.x) + a;
  float l = length(p);
  return vec2(l * cos(t), l * sin(t));
}
float sdTorus(vec3 p, vec2 t) {
  vec2 q = vec2(length(p.xz) - t.x, p.y);
  return length(q) - t.y;
}
vec3 tri(in vec3 x) { return abs(x - floor(x) - .5); } // Triangle function.
float distort(vec3 p) {
  return dot(tri(p + uFlow) + sin(tri(p + uFlow)), vec3(.666));
}
float trap;
float gAmp;
float map(vec3 p) {
  p.z += .2;
  p += distort(p * distort(p)) * gAmp;
  trap = dot(sin(p), 1. - abs(p)) * 1.2;
  float d = -sdTorus(p, vec2(1., .7)) + distort(p) * .05;
  return d;
}
vec3 calcNormal(vec3 p) {
  vec2 e = vec2(eps, 0);
  return normalize(vec3(
    map(p + e.xyy) - map(p - e.xyy),
    map(p + e.yxy) - map(p - e.yxy),
    map(p + e.yyx) - map(p - e.yyx)));
}
float trace(vec3 r, vec3 d, float start) {
  float m, t = start;
  for (int i = 0; i < 100; i++) {
    m = map(r + d * t);
    t += m;
    if (m < eps || t > far) break;
  }
  return t;
}
// ---------------- end of lherm's code ----------------

// His colours through the live palette: his red, green and blue become the palette's
// b, a and c (b and c swap on alternate looks). Deep colours stay deep, but never black.
vec3 lift(vec3 c, float m) { return c / max(max(c.r, max(c.g, c.b)), m); }
mat3 palM() {
  vec3 A = lift(uColA, 0.5), B = lift(uColB, 0.45), C = lift(uColC, 0.3);
  return mat3(mix(B, C, uRoute), A * 0.5, mix(C, B, uRoute));
}
vec3 objColor(float tr) { return vec3(tr / max(abs(1. - tr), 1e-4), tr * tr, 1. - tr); }   // his (divide guarded)

// ---------------- the solid logo: the lamp of Shaderlamp ----------------
const float LH = 0.08;   // half depth (logo units)
const float LB = 0.02;   // bevel
float sdLogo2(vec2 p) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(p, -b, b);
  float d = (textureLod(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5), 0.0).r - 0.5) * 0.25;
  return d + length(p - q);
}
float sdLogo3(vec3 q) {
  float d2 = sdLogo2(q.xy);
  vec2 w = vec2(d2 + LB, abs(q.z) - LH + LB);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - LB;
}
// The logo's normal from its 2D field, differenced over 1.5 texels (smooth on the diagonals)
vec3 logoNormal(vec3 q, float d2) {
  const float h = 0.006;
  vec2 g = vec2(sdLogo2(q.xy + vec2(h, 0.0)) - sdLogo2(q.xy - vec2(h, 0.0)),
                sdLogo2(q.xy + vec2(0.0, h)) - sdLogo2(q.xy - vec2(0.0, h)));
  g /= max(length(g), 1e-6);
  vec2 w = vec2(d2 + LB, abs(q.z) - LH + LB);
  float sz = q.z >= 0.0 ? 1.0 : -1.0;
  if (w.x > 0.0 && w.y > 0.0) return normalize(vec3(g * w.x, sz * w.y));
  return w.x > w.y ? vec3(g, 0.0) : vec3(0.0, 0.0, sz);
}
// March the logo inside its box (logo units). x: distance of the hit or of the closest
// approach, y: the miss distance (0 on a hit); x < 0 when the box is missed.
vec2 traceLogo(vec3 lo, vec3 ld) {
  vec3 bmax = vec3(1.03, 0.28, LH + 0.03);
  vec3 inv = 1.0 / mix(vec3(1e-6), ld, step(1e-6, abs(ld)));
  vec3 t0 = (-bmax - lo) * inv, t1 = (bmax - lo) * inv;
  vec3 tmn = min(t0, t1), tmx = max(t0, t1);
  float tn = max(max(tmn.x, tmn.y), tmn.z), tf = min(min(tmx.x, tmx.y), tmx.z);
  if (tf < max(tn, 0.0)) return vec2(-1.0, 1e3);
  float t = max(tn, 0.0), best = 1e3, bt = t;
  for (int i = 0; i < 56; i++) {
    float d = sdLogo3(lo + ld * t);
    if (d < best) { best = d; bt = t; }
    if (d < 0.0004) return vec2(t, 0.0);
    t += d;
    if (t > tf) break;
  }
  return vec2(bt, best);
}
// Light from the logo onto a surface: the logo is a bar of light along its own x axis
float lampAt(vec3 p, vec3 n) {
  vec3 lr = uLogoRot[0];
  vec3 c = uLogoPos + lr * clamp(dot(p - uLogoPos, lr), -uLogoScale, uLogoScale);
  vec3 v = c - p;
  float dd = dot(v, v);
  // it shines from its face: walls on the camera's side of it get the light, the far end keeps his
  float front = mix(0.12, 1.0, smoothstep(-0.1, 0.3, dot(p - uLogoPos, uLogoRot[2])));
  return max(dot(n, v * inversesqrt(max(dd, 1e-8))), 0.0) / (1.0 + dd * 18.0) * front;
}
// Its own exit and entrance: how far the lamp's light reaches. x: 1 inside the reach, 0 beyond it (the tunnel is
// dark there); y: the rim of light at its edge. A point's place is its share of the walls the camera sees that are
// nearer the lamp (distances from the logo's bar of light, as lampAt measures), so the dark goes at an even pace.
vec2 reach(vec3 p) {
  vec3 lr = uLogoRot[0];
  vec3 v = p - uLogoPos - lr * clamp(dot(p - uLogoPos, lr), -uLogoScale, uLogoScale);
  float x = 1.0 / (1.0 + exp((uShare.x - 0.5 * log(max(dot(v, v), 1e-8))) / uShare.y)) - uReach;
  return vec2(1.0 - smoothstep(-uEdge.x, uEdge.x, x), exp(-x * x * uEdge.y));
}

// Dust in the lamp's light: one mote in some of the cells of a world grid, found by
// walking the cells the ray crosses, so each mote stays put as the camera flies through.
vec3 hash33(vec3 p) {
  p = fract(p * vec3(.1031, .1030, .0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
vec3 dust(vec3 ro, vec3 rd, float tmax, vec3 lampC, float lampPow) {
  const float CS = 0.11;
  vec3 acc = vec3(0.0);
  vec3 p = ro / CS;
  vec3 cell = floor(p);
  vec3 st = step(0.0, rd) * 2.0 - 1.0;
  vec3 inv = 1.0 / max(abs(rd), vec3(1e-4));
  vec3 tm = (cell + max(st, 0.0) - p) * st * inv;   // cell units
  float pixK = 2.0 / (uRes.y * uFocal);
  for (int i = 0; i < 26; i++) {
    vec3 h = hash33(cell);
    if (h.x < 0.42) {
      vec3 m = (cell + 0.3 + 0.4 * hash33(cell + 17.3)) * CS;
      m += 0.012 * sin(TAU * (h.yzx + uFlow));            // a slow drift, periodic with the flow
      vec3 w = m - ro;
      float al = dot(w, rd);
      if (al > 0.03 && al < tmax) {
        float dd = length(w - rd * al);
        float rad = 0.0014 * (0.5 + h.y) + 0.0022 * (1.0 - smoothstep(0.05, 0.3, al));   // near motes blur into discs
        float s = max(rad, al * pixK);
        float k = rad / s;
        float disc = (1.0 - smoothstep(s * 0.6, s, dd)) * k * k * mix(1.0, 0.45, 1.0 - smoothstep(0.05, 0.2, al));
        float lit = 0.25 + 1.6 / (1.0 + dot(m - uLogoPos, m - uLogoPos) * 10.0);
        if (uMove > 0.0) lit *= reach(m).x;                 // beyond the lamp's reach the dust is dark too
        float tw = 0.55 + 0.45 * sin(h.z * 60.0 + uTime * (2.0 + 6.0 * h.y));
        acc += mix(lampC, vec3(1.0), 0.4 * h.z) * disc * lit * tw * lampPow * (0.5 + 0.8 * uHigh);
      }
    }
    float tn = min(tm.x, min(tm.y, tm.z));
    if (tn * CS > tmax) break;
    vec3 sel = step(tm, vec3(tn));
    cell += sel * st;
    tm += sel * inv;
  }
  return acc;
}

void main() {
  vec2 u = (gl_FragCoord.xy * 2.0 - uRes) / uRes.y;   // the original's u
  vec2 uw = u;
  if (uPolar > 0.001 && dot(uw, uw) > 1e-10) uw = mix(uw, rotate(uw, 2. * atan(uw.y, uw.x) + uCamAng), uPolar);   // #define polar
  if (uWarp > 0.001) uw = mix(uw, abs(uw) / max(dot(uw, uw), 1e-3) - vec2(1.0), uWarp);   // #define warp

  float inten = clamp(uInt, 0.0, 1.0);
  float kick = clamp(uKickE, 0.0, 1.0) * inten;
  gAmp = 0.1 + 0.02 * clamp(uBass, 0.0, 1.0) + 0.015 * kick;
  mat3 PM = palM();
  vec3 lampC = lift(mix(uColA, uColB, 0.3), 0.5);
  // a pale palette (mono) gets a darker tunnel, so the white logo still stands out
  float sat = 1.0 - min(uColB.r, min(uColB.g, uColB.b)) / max(max(uColB.r, max(uColB.g, uColB.b)), 1e-3);
  float gain = mix(0.5, 1.0, smoothstep(0.45, 0.8, sat));
  float lampPow = (0.55 + 0.35 * inten + 0.9 * kick + 0.5 * uDrop) * uEmber;
  float downbeat = 1.0 - step(0.25, uBar);           // the first beat of the bar

  vec3 r = uCamPos;
  vec3 back = uCamRot[2];
  vec3 d = normalize(uCamRot * vec3(uw, -uFocal));
  vec3 dl = normalize(uCamRot * vec3(u, -uFocal));     // the logo is never warped

  // ---- his tunnel ----
  vec3 col = vec3(0.0);
  float t = trace(r, d, 0.);
  vec3 p = r + d * t;
  vec3 n = calcNormal(p);
  map(p);
  float tr = trap;
  float crease = smoothstep(0.12, 0.7, length(fwidth(n)));
  if (t < far) {
    vec3 objcol = objColor(tr);
    vec3 lp = r + uCamRot * vec3(1, 3, 2);
    vec3 ld = lp - p;
    float len = length(ld);
    float atten = max(0., 1. / (len * len));
    ld /= len;
    float amb = .25;
    float diff = max(0., dot(ld, n));
    float spec = pow(max(0., dot(reflect(-ld, n), back)), 8.);
    float ref = trace(r, reflect(d, n), eps * 5.);
    col = objcol * (((diff * .8 + amb * .8) + .1 * spec) + atten * .1) * ref;
    col = PM * pow(clamp(col, 0.0, 1.0), vec3(1.6)) * 0.42 * gain;               // his picture, as Shadertoy shows it, in the palette

    // the logo lights the tunnel
    float lw = lampAt(p, n);
    col += lampC * lw * lampPow * (0.5 + 0.5 * diff) * 0.8 * gain * gain;

    // a ring of light leaves the logo along the tube on every beat
    float ang = atan(p.x, p.z + .2 + 1e-6);    // walls never reach the torus axis
    float da = abs(mod(ang - uLogoAng + PI, TAU) - PI);
    float R = 0.15 + uBP * 2.4;
    float bd = (da - R) * 6.0;
    float band = exp(-bd * bd) * pow(clamp(1.0 - uBP, 0.0, 1.0), 1.6) * (0.15 + 0.85 * inten);
    col += lift(mix(uColB, uColA, downbeat), 0.5) * band * (0.25 + 0.75 * diff) * (0.6 + 0.6 * downbeat);
    // the facets' creases catch the light
    col += lift(mix(uColA, uColB, 0.5), 0.5) * crease * (0.05 + 0.9 * band + 0.25 * uHigh * inten + 0.3 * lw * lampPow);

    // its own exit and entrance: beyond the lamp's reach the tunnel is dark, a rim of its light at the edge
    if (uMove > 0.0) {
      vec2 rc = reach(p);
      col = col * rc.x + lift(mix(uColB, uColA, 0.25), 0.5) * rc.y * uEdge.z * (0.35 + 0.65 * diff) * gain;
    }
  }
  col = max(col, 0.0);

  // ---- the logo ----
  vec3 lo = (r - uLogoPos) * uLogoRot / uLogoScale;
  vec3 ldl = dl * uLogoRot;
  float tp = ldl.z < -1e-4 ? -lo.z / ldl.z : -1.0;
  if (tp > 0.0) {
    vec2 xy = (lo + ldl * tp).xy;
    vec2 g = logo(xy);
    float box = length(max(abs(xy) - vec2(0.95, 0.16), 0.0));
    // a shade round the letters so they read from the back of the room
    col *= 1.0 - 0.7 * smoothstep(0.0, 0.6, g.y) - 0.25 * exp(-box * 5.0);
    // the lamp's glow and its shafts in the haze
    float rays = 0.0, w = 1.0, ws = 0.0;
    for (int i = 0; i < 16; i++) {
      float s = 1.0 - float(i) * 0.045;
      rays += logo(xy * s).x * w;
      ws += w;
      w *= 0.86;
    }
    rays /= ws;
    float a = atan(xy.y * 2.0, abs(xy.x) < 1e-6 ? 1e-6 : xy.x);
    float streak = (0.35 + 0.65 * pow(abs(sin(a * 17.0 + uCamAng * 2.0) * sin(a * 7.0 - uCamAng)), 3.0)) * mix(1.0, 0.5, dot(lampC, vec3(0.2126, 0.7152, 0.0722)));
    col += lampC * ((g.y * g.y) * 0.25 + exp(-box * 9.0) * 0.04) * lampPow * (1.0 - g.x) * gain;
    col += lampC * rays * streak * (0.12 + 0.55 * kick + 0.3 * uDrop) * (1.0 - g.x) * gain * uEmber;   // the shafts flare on the kick (dim with the lamp)
  }
  vec2 lh = traceLogo(lo, ldl);
  if (lh.x >= 0.0) {
    float pix = max(lh.x * 3.0 / (uRes.y * uFocal), 1e-5);
    float cov = lh.y == 0.0 ? 1.0 : 1.0 - smoothstep(0.0, pix, lh.y);
    if (cov > 0.0) {
      vec3 q = lo + ldl * lh.x;
      float d2 = sdLogo2(q.xy);
      vec3 nl = logoNormal(q, d2);
      vec3 nw = uLogoRot * nl;
      float tw = lh.x * uLogoScale;
      vec3 pw = r + dl * tw;
      float ndv = max(dot(nw, -dl), 0.0);
      float fres = pow(clamp(1.0 - ndv, 0.0, 1.0), 3.0);
      // chrome: the tunnel reflected
      vec3 rr = reflect(dl, nw);
      float trf = trace(pw, rr, 0.01);
      map(pw + rr * trf);
      vec3 refl = PM * clamp(objColor(trap) * 0.9, 0.0, 1.0) * 0.6;
      if (uMove > 0.0) refl *= reach(pw + rr * trf).x;     // the chrome reflects the tunnel as lit
      // a key light that swings across with the bar: speculars sweep the bevels
      vec3 kd = normalize(uCamRot * vec3(uSweep * 2.0, 1.2, 1.5));
      float sp = pow(max(dot(reflect(-kd, nw), -dl), 0.0), 36.0);
      float face = smoothstep(0.86, 0.97, nl.z);
      float sw = (q.x - uSweep * 1.4) * 2.4;
      float sweep = exp(-sw * sw);
      // the face is the lamp: lit glass, brighter at the top
      vec3 em = mix(lampC, vec3(1.0), 0.5) * (0.62 + 0.38 * smoothstep(-0.22, 0.2, q.y)) * (0.58 + 0.2 * inten + 0.45 * kick) * uEmber;
      em *= 0.75 + 0.55 * (1.0 - smoothstep(-0.04, -0.02, d2));    // light gathers in the core of each stroke
      vec3 glass = em + refl * (0.2 + 0.6 * fres) + vec3(1.0) * sweep * 0.25;
      // the bevels and sides are chrome
      vec3 chrome = refl * (0.45 + 0.9 * fres) + lampC * pow(clamp(1.0 - abs(nl.z), 0.0, 1.0), 2.0) * 0.35 * lampPow;
      vec3 lcol = mix(chrome, glass, face) + vec3(1.0) * sp * (0.6 + 1.2 * kick);
      col = mix(col, lcol, cov);
    }
  }

  // dust in the lamp's light, in front of whatever the eye ray meets
  float tmax = uWarp + uPolar > 0.01 ? 1.2 : t;
  if (lh.x >= 0.0 && lh.y == 0.0) tmax = min(tmax, lh.x * uLogoScale);
  col += dust(r, dl, min(tmax, 2.5), lampC, lampPow);

  col *= 1.0 + 0.15 * kick;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

/** A finite number, or the fallback: a bad frame never reaches the shader or the state carried on. */
function fin(x: number, d: number): number { return Number.isFinite(x) ? x : d; }

/** lherm's torus tunnel, travelled, with the Aphex logo riding in it. */
export class Shaderlamp extends ShaderScene {
  /**
   * Its own exit and entrance (transitions-interface.md): the logo is the lamp that lights the tunnel. At a
   * breakdown (or a drop taken back) the lamp goes out: its light draws back into it, the dark closing in from the
   * far end along the tube, a rim of light at the edge, until the logo hangs alone as the last light. It strikes
   * up again on the way in: when the kick is back and at a phrase the light spreads out of it along the tube; on a
   * drop it bursts out within the beat and the camera is hurled forward with it. At a phrase it leaves through
   * the logo's iris: the next show seen through the lamp.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'logo-iris' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 4, under: 'fade' } },
  };

  private uCamPos = { value: new THREE.Vector3(0, 0, 1) };
  private uCamRot = { value: new THREE.Matrix3() };
  private uFocal = { value: 1 };
  private uFlow = { value: 0 };
  private uCamAng = { value: 0 };
  private uLogoAng = { value: 0 };
  private uLogoPos = { value: new THREE.Vector3(0, 0, 0.58) };
  private uLogoRot = { value: new THREE.Matrix3() };
  private uLogoScale = { value: 0.37 };
  private uWarp = { value: 0 };
  private uPolar = { value: 0 };
  private uRoute = { value: 0 };
  private uBP = { value: 0 };
  private uKickE = { value: 0 };
  private uSweep = { value: 0 };
  private uMove = { value: 0 };
  private uReach = { value: 1 };
  private uEdge = { value: new THREE.Vector3(0, 0, 0) };
  private uShare = { value: new THREE.Vector2(0, 1) };
  private uEmber = { value: 1 };

  private lookIdx = -1;
  private from: Look = Object.assign({}, LOOKS[0]);
  private to: Look = Object.assign({}, LOOKS[0]);
  private cur: Look = Object.assign({}, LOOKS[0]);
  private move = 1;
  private aspect = 16 / 9;
  // logo nod (a damped spring, kicked on the beat)
  private nod = 0;
  private nodV = 0;
  private kickE = 0;
  // the drawn journey (only ever forward) and the journey() it last saw
  private drawn = 0;
  private lastJ = NaN;
  // the two-bar swing of the light across the logo (glides when a drop re-sets the phrase)
  private swing = 0;
  private swingSet = false;

  // scratch vectors (nothing is allocated per frame)
  private er = new THREE.Vector3();
  private et = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private right = new THREE.Vector3();
  private up = new THREE.Vector3();
  private tmp = new THREE.Vector3();
  private m4 = new THREE.Matrix4();
  private lr = new THREE.Vector3();
  private lu = new THREE.Vector3();
  private lf = new THREE.Vector3();

  constructor() {
    super('Shaderlamp', 'peak', 1.0, FRAG);
    Object.assign(this.material.uniforms, {
      uCamPos: this.uCamPos, uCamRot: this.uCamRot, uFocal: this.uFocal, uFlow: this.uFlow,
      uCamAng: this.uCamAng, uLogoAng: this.uLogoAng, uLogoPos: this.uLogoPos, uLogoRot: this.uLogoRot,
      uLogoScale: this.uLogoScale, uWarp: this.uWarp, uPolar: this.uPolar,
      uRoute: this.uRoute, uBP: this.uBP, uKickE: this.uKickE, uSweep: this.uSweep,
      uMove: this.uMove, uReach: this.uReach, uEdge: this.uEdge, uShare: this.uShare, uEmber: this.uEmber,
    });
  }

  enter(): void {
    super.enter();
    this.lookIdx = -1;
    this.move = 1;
    this.nod = 0;
    this.nodV = 0;
    this.kickE = 0;
    this.lastJ = NaN;
    this.swingSet = false;
  }

  resize(w: number, h: number): void {
    if (w > 0 && h > 0) this.aspect = w / h;
  }

  update(f: Frame): void {
    const a = f.audio;
    if (!a) return;
    const dt = Math.min(Math.max(f.dt || 0, 0), 0.1);
    const bps = Math.max(a.bpm || 0, 60) / 60;
    const t = fin(f.t, 0);
    const phase = fin(a.beatPhase, 0);

    // ---- the look for this phrase, eased in over a few beats ----
    const li = mod(f.variant | 0, LOOKS.length);
    if (li !== this.lookIdx) {
      if (this.lookIdx < 0) {
        Object.assign(this.from, LOOKS[li]);
        Object.assign(this.cur, LOOKS[li]);
        this.move = 1;
      } else {
        Object.assign(this.from, this.cur);
        this.move = 0;
      }
      Object.assign(this.to, LOOKS[li]);
      this.lookIdx = li;
    }
    this.move = Math.min(1, this.move + dt * bps / MOVE_BEATS);
    const k = ease(this.move);
    for (let i = 0; i < KEYS.length; i++) {
      const key = KEYS[i];
      this.cur[key] = this.from[key] + (this.to[key] - this.from[key]) * k;
    }
    const L = this.cur;

    // ---- its own exit and entrance: the lamp goes out, the lamp strikes ----
    // `out`: how far the lamp is out (its exit, or its entrance played backwards). 0 while no own move plays, and
    // then every value below is exactly its usual one; all are pure functions of it, so a change that runs back
    // undoes them frame for frame. Eased gracefully; on a drop linear in its one beat (the burst at a steady pace).
    const coming = !(f.exit > 0);
    const out = f.own ? clamp01(fin(coming ? 1 - f.arrive : f.exit, 0)) : 0;
    const drop = out > 0 && f.moment === 'drop';
    const e = drop ? out : out * out * (3 - 2 * out);
    // the soft edge: each wall goes dark (or light) over RAMP_BEATS at the move's fastest (an eased move's is 1.5
    // times its mean), a share of the move; at rest it is 0 and the reach is past every wall (share 1)
    const q = out > 0 ? Math.min(0.6, Math.max(0.2, RAMP_BEATS * (drop ? 1 : 1.5) / Math.max(fin(f.moveBeats, 1), 0.25))) : 0;
    const edge = q / (2 * (1 - q));
    this.uMove.value = out > 0 ? 1 : 0;
    this.uReach.value = 1 + edge - (1 + 2 * edge) * e;
    this.uEdge.value.set(edge, out > 0 ? 1 / ((RIM_W * edge) * (RIM_W * edge)) : 0, (drop ? RIM_DROP : RIM) * 4 * e * (1 - e));
    this.uShare.value.set(L.mid, L.spread);
    // the lamp dims at the end of its exit (on a drop it blazes from the kick)
    const dim = drop ? 0 : clamp01((e - 0.7) / 0.3);
    this.uEmber.value = 1 - EMBER * dim * dim * (3 - 2 * dim);
    // on a drop the camera is hurled forward with the burst: fastest at the kick, at its usual place by the beat's end
    const lunge = drop ? LUNGE * out * out : 0;

    // ---- travel round the torus: the DRAWN journey only ever moves forward ----
    // journey() is the travel plus the beat's shove; when a drop re-sets the music's beat clock mid-beat
    // the shove falls back to nothing and journey() steps back: the drawn journey waits for it instead.
    const jr = journey(f);
    if (Number.isFinite(jr)) {
      if (!Number.isFinite(this.lastJ)) this.drawn = jr;
      else if (jr > this.lastJ) this.drawn += jr - this.lastJ;
      this.lastJ = jr;
    }
    const j = this.drawn - lunge;
    const ang = (mod(j, LAP_BEATS) / LAP_BEATS) * Math.PI * 2;
    this.uCamAng.value = ang;
    this.uFlow.value = mod(j * FLOW_PER_BEAT, 1);

    const s = Math.sin(ang), c = Math.cos(ang);
    this.er.set(s, 0, c);
    this.et.set(c, 0, -s);
    const cp = Math.cos(L.pitch);
    this.fwd.copy(this.er).multiplyScalar(-Math.cos(L.yaw) * cp).addScaledVector(this.et, Math.sin(L.yaw) * cp);
    this.fwd.y += Math.sin(L.pitch);
    this.fwd.normalize();
    this.right.crossVectors(this.fwd, this.tmp.set(0, 1, 0)).normalize();
    this.up.crossVectors(this.right, this.fwd);
    const cr = Math.cos(L.roll), sr = Math.sin(L.roll);
    this.tmp.copy(this.right).multiplyScalar(cr).addScaledVector(this.up, sr);
    this.up.multiplyScalar(cr).addScaledVector(this.right, -sr);
    this.right.copy(this.tmp);
    const pos = this.uCamPos.value;
    pos.set(0, 0, -0.2).addScaledVector(this.er, 1 + L.rho);
    pos.y += L.h + 0.015 * Math.sin(t * 0.7);
    this.tmp.copy(this.fwd).negate();
    this.m4.makeBasis(this.right, this.up, this.tmp);
    this.uCamRot.value.setFromMatrix4(this.m4);
    this.uFocal.value = L.focal;

    // ---- beat ----
    const kick = Math.max(0, Math.min(1, a.kick || 0));
    this.kickE = Math.max(kick, this.kickE - dt * 4);
    this.uKickE.value = this.kickE;
    this.uBP.value = phase;
    // a light swings across the logo and back every two bars, on the music's bars; when a drop re-sets
    // the phrase it glides to its new place instead of jumping
    const target = (mod(fin(a.beatIndex, 0), 8) + phase) / 8;
    if (!this.swingSet) { this.swing = target; this.swingSet = true; }
    let off = target - this.swing;
    off -= Math.round(off);
    this.swing = mod(this.swing + dt * bps / 8 + off * Math.min(1, dt), 1);
    this.uSweep.value = -1.2 * Math.cos(this.swing * Math.PI * 2);

    // the logo nods on each kick and springs back
    if (a.onKick) this.nodV += 0.9 * Math.min(1, 0.3 + (a.intensity || 0));
    this.nodV += (-70 * this.nod - 10 * this.nodV) * dt;
    this.nod += this.nodV * dt;

    // ---- the logo rides ahead of the camera ----
    const lp = this.uLogoPos.value;
    lp.copy(pos).addScaledVector(this.fwd, L.dist);
    lp.addScaledVector(this.up, 0.01 * Math.sin(t * 0.9));
    const sc = Math.min(0.56 * this.aspect, 1.6) * L.dist / L.focal;
    this.uLogoScale.value = sc * (1 + 0.03 * this.kickE * Math.min(1, a.intensity || 0));
    this.uLogoAng.value = Math.atan2(lp.x, lp.z + 0.2);
    // orientation: facing the camera, with a slow sway, a sway on the bar (from the swing) and the nod
    const yaw = 0.16 * Math.sin(t * 0.37) + 0.06 * Math.sin(this.swing * Math.PI * 4);
    const pitch = 0.08 * Math.sin(t * 0.29) - this.nod;
    this.lf.copy(this.fwd).negate();
    this.lr.copy(this.right).multiplyScalar(Math.cos(yaw)).addScaledVector(this.lf, Math.sin(yaw));
    this.lf.crossVectors(this.lr, this.up).normalize();
    this.lu.copy(this.up).multiplyScalar(Math.cos(pitch)).addScaledVector(this.lf, -Math.sin(pitch));
    this.lf.crossVectors(this.lr, this.lu).normalize();
    this.m4.makeBasis(this.lr, this.lu, this.lf);
    this.uLogoRot.value.setFromMatrix4(this.m4);

    this.uWarp.value = L.warp;
    this.uPolar.value = L.polar;
    this.uRoute.value = L.route;
  }
}
