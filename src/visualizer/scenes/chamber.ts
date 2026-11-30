// Chamber: falling down an endless corridor of heavy octagonal bulkheads with
// neon set into them, towards a glowing portal. The chrome Aphex logo hangs
// in the middle of the corridor, reflecting the rushing neon, backlit by the
// portal; beams fan out of the portal through the haze, sparks stream past.
//
// The corridor, the portal, the logo, the haze and the beams are one raymarched
// pass that also writes depth, so the sparks and dust (ordinary three.js
// geometry) pass in front of and behind the logo and the bulkheads correctly.
// The look follows Scott Pagano's visuals for Gareth Emery (the logo in the
// middle while you zoom into something), as the first Chamber did.

import * as THREE from 'three';
import { Frame, GLSL_COMMON, Kind, Moves, Scene, U } from '../scene';

// Corridor dimensions (world units). The logo is 2 * LOGO_S wide.
const S = 4.5;            // length of one bay (bulkhead to bulkhead)
const CELLS = 32;         // the corridor pattern repeats after this many bays
const PERIOD = S * CELLS; // so the scroll can wrap without a seam
// Everything that moves with the scroll repeats on a length that divides PERIOD (bays, panels, clamps,
// pipe pulses, dust, the portal's rings: 48 per PERIOD), so the wrap from PERIOD back to 0 never shows.
const PANEL_ROWS = PERIOD / 2.25;          // wall panel rows per PERIOD (panels are 2.25 long): 64
const DUST_LEN = PERIOD / 2;               // the dust's depth: 72
const LOGO_S = 4.2;       // half the logo's width
const LOGO_Z = -8.6;      // the logo's distance ahead of the camera
const PORTAL_Z = -27;     // the portal's distance ahead of the camera
const SPARKS = 1400;
const DUST = 2600;

const GEO = /* glsl */ `
#define R 7.2
#define RI 5.2
#define BH 0.55
#define RF 6.0
#define S_ ${S.toFixed(2)}
#define LZH 0.3
#define BEV 0.045
`;

const QUAD_VS = /* glsl */ `
uniform mat4 uInvProj, uCamWorld;
varying vec3 vDir;
void main() {
  vec4 v = uInvProj * vec4(position.xy, 1.0, 1.0);
  vDir = (uCamWorld * vec4(v.xyz / v.w, 0.0)).xyz;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const WORLD_FS = /* glsl */ `
uniform sampler2D uSdf;
uniform float uScroll, uPulse, uKickE, uSweep, uBeamRot, uBeamAmt, uBeamSpread;
uniform float uWave, uChase, uHaze, uPortalZ, uLogoS, uLogoGlow, uFloorGloss, uPix;
uniform vec3 uCamPos, uLogoPos, uFrameCol, uTubeCol, uHazeCol, uPortalCol, uLampCol, uEdgeCol, uLogoTint;
uniform mat3 uLogoRot;
uniform mat4 uCamWorld;
uniform float uFlare, uLampStep;
uniform float uFlood; // its own exit or entrance: the portal's light over the frame (0 while it simply plays)
uniform vec2 uFR; // cos and sin of the frames' turn (spin + twist), once per frame
uniform vec2 uDepthAB;
uniform vec3 uCamFwd;
varying vec3 vDir;

vec2 fold8(vec2 p) {
  p = abs(p);
  if (p.y > p.x) p = p.yx;
  vec2 n = vec2(-0.38268343, 0.92387953);
  float k = dot(p, n);
  if (k > 0.0) p -= 2.0 * k * n;
  return p; // x: distance along the nearest side's normal, y: along that side
}
float sdBox2(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
// Undefined maths gives NaN on some GPUs (and the bloom spreads one NaN pixel into a blot), so every
// normalize, inversesqrt, pow, atan and division here is guarded at its source.
vec3 safeNorm(vec3 v) { return v * inversesqrt(max(dot(v, v), 1e-12)); }
float angle(vec2 p) { return atan(p.y, abs(p.x) + abs(p.y) < 1e-6 ? 1e-6 : p.x); }
float fresnel(vec3 rd, vec3 n, float k) { return pow(1.0 - clamp(dot(-rd, n), 0.0, 1.0), k); }
// The shared logo() at a fixed mip level: it is read inside branches, where derivatives are undefined
vec2 logoLod(vec2 p, float lod) {
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec2(0.0);
  return textureLod(uLogo, uv, lod).rg;
}

float sdLogo2(vec2 p) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(p, -b, b);
  float d = (textureLod(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5), 0.0).r - 0.5) * 0.25;
  return d + length(p - q);
}
float logoD; // 3D distance to the logo at the last map() (world units): its outline and glow follow it
float sdLogo(vec3 p) {
  vec3 q = uLogoRot * (p - uLogoPos);
  vec3 bq = abs(q) - vec3(uLogoS * 1.01 + 0.05, uLogoS * 0.26 + 0.05, LZH + 0.05);
  float bd = length(max(bq, 0.0));
  if (bd > 0.4) return bd;
  float d2 = sdLogo2(q.xy / uLogoS) * uLogoS;
  vec2 w = vec2(d2 + BEV, abs(q.z) - LZH + BEV);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - BEV;
}

// Distances to the two kinds of neon, for the glow in the haze
float gTube, gFrame, gChase;

// x: distance, y: material
// 0 wall, 1 bulkhead, 2 tube neon, 3 frame, 4 logo, 5 frame neon, 6 pipe, 7 pipe light strip
vec2 map(vec3 p) {
  float zc = p.z - uScroll;
  float id = floor(zc / S_);
  float zl = zc - (id + 0.5) * S_;
  vec2 f = fold8(p.xy);
  float u = f.x, v = f.y;
  vec2 res = vec2(R - u, 0.0);

  // Bulkhead: a heavy octagonal ring with a channel in its inner face
  float dB = sdBox2(vec2(u - (RI + 1.3), zl), vec2(1.3, BH)) - 0.05;
  dB = max(dB, -sdBox2(vec2(u - RI, zl), vec2(0.2, 0.17)));
  // a step on the camera-facing face: an inner collar
  dB = min(dB, sdBox2(vec2(u - (RI + 0.32), zl - BH), vec2(0.12, 0.1)) - 0.02);
  // ribs on the face, out along the octagon's corners
  float perp = abs(dot(f, vec2(-0.38268343, 0.92387953)));
  float along = dot(f, vec2(0.92387953, 0.38268343));
  vec3 rb = abs(vec3(perp, along - (RI + 1.6), zl - (BH + 0.07))) - vec3(0.07, 1.05, 0.07);
  dB = min(dB, length(max(rb, 0.0)) + min(max(rb.x, max(rb.y, rb.z)), 0.0) - 0.015);
  if (dB < res.x) res = vec2(dB, 1.0);
  float dT = length(vec2(u - (RI + 0.06), zl)) - 0.075;
  gTube = dT;
  if (dT < res.x) res = vec2(dT, 2.0);

  // Corner pipes, with clamps every metre and a half
  vec2 pc = vec2(R - 0.34, (R - 0.34) * 0.41421356);
  float rp = length(f - pc);
  float dP = rp - 0.2;
  float cz = mod(zc, 1.5) - 0.75;
  dP = min(dP, max(rp - 0.27, abs(cz) - 0.06));
  if (dP < res.x) res = vec2(dP, 6.0);
  // a light strip along the inner side of each pipe, with pulses racing down it
  float dS = length(f - pc * (1.0 - 0.2 / length(pc))) - 0.04;
  gChase = dS;
  if (dS < res.x) res = vec2(dS, 7.0);

  // Thin neon frames halfway between the bulkheads; they can spin, in turn each way
  float fid = floor(zc / S_ + 0.5);
  float zf = zc - fid * S_;
  float sgn = mod(fid, 2.0) * 2.0 - 1.0;
  vec2 ff = fold8(mat2(uFR.x, -sgn * uFR.y, sgn * uFR.y, uFR.x) * p.xy); // rot(sgn * (spin + twist))
  float dF = sdBox2(vec2(ff.x - RF, zf), vec2(0.13, 0.13)) - 0.025;
  if (dF < res.x) res = vec2(dF, 3.0);
  float dFN = length(vec2(ff.x - (RF - 0.18), zf)) - 0.045;
  gFrame = dFN;
  if (dFN < res.x) res = vec2(dFN, 5.0);

  float dL = sdLogo(p);
  logoD = dL;
  if (dL < res.x) res = vec2(dL, 4.0);
  return res;
}

vec3 calcNormal(vec3 p, float e) {
  vec2 k = vec2(1.0, -1.0);
  return safeNorm(k.xyy * map(p + k.xyy * e).x + k.yyx * map(p + k.yyx * e).x +
                  k.yxy * map(p + k.yxy * e).x + k.xxx * map(p + k.xxx * e).x);
}

// How bright the neon of a bay is: a wave runs away from the camera on every beat
float bayGlow(float worldZ, float id) {
  float ahead = -worldZ;
  float front = uWave * 46.0;
  float w = exp(-abs(ahead - front) * 0.25) * uPulse * 1.0;
  float h = hash11(mod(id, ${CELLS}.0) * 7.31 + 3.0);
  float near = 0.5 + 0.5 * smoothstep(1.0, 12.0, ahead); // the bays right at the camera are dimmer: the eye goes in
  return ((0.7 + 0.3 * h) * (0.8 + 0.4 * uPulse) + w + uDrop * 0.35) * near;
}

// The corridor seen along a reflected ray (no march): the neon rings on the
// tunnel's inner surface, the portal's light far ahead, the logo on its plane.
vec3 env(vec3 p, vec3 r, bool withLogo) {
  float tw = 1e4;
  float rad = max(RI, length(p.xy) * 0.95 + 0.05);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.78539816;
    vec2 n = vec2(cos(a), sin(a));
    float dn = dot(r.xy, n);
    if (dn > 1e-3) tw = min(tw, max(0.0, rad - dot(p.xy, n)) / dn);
  }
  vec3 h = p + r * tw;
  float zc = h.z - uScroll;
  float id = floor(zc / S_);
  float zl = zc - (id + 0.5) * S_;
  float fid = floor(zc / S_ + 0.5);
  float zf = zc - fid * S_;
  vec3 c = uHazeCol * 0.02;
  c += uTubeCol * exp(-zl * zl * 30.0) * 1.6 * bayGlow(h.z, id);
  c += uFrameCol * exp(-zf * zf * 40.0) * 1.3 * bayGlow(h.z, fid);
  c += uTubeCol * 0.08 * step(abs(zl), BH);
  float fog = exp(-tw * 0.045);
  vec3 farc = uPortalCol * (0.35 + 0.4 * uPulse) * pow(max(-r.z, 0.0), 6.0);
  c = c * fog + farc + uHazeCol * (1.0 - fog) * 0.03;
  if (withLogo && r.z * (uLogoPos.z - p.z) > 0.0) {
    float tl = (uLogoPos.z - p.z) / r.z;
    vec3 lp = uLogoRot * (p + r * tl - uLogoPos);
    vec2 L = logoLod(lp.xy / uLogoS, 1.0);
    c += (uLogoTint * L.x * 1.2 + uEdgeCol * L.y * 0.6) * exp(-tl * 0.03);
  }
  return c;
}

// Light pulses racing down the corner strips, away from the camera
float chase(float z) {
  float x = fract((z - uScroll) / 9.0 + uChase);
  return pow(max(0.0, 1.0 - x), 12.0) * (1.0 + 1.5 * uPulse) + 0.05;
}

float lineGlow(vec3 ro, vec3 rd, vec3 o, vec3 d, float tHit, out float along) {
  vec3 w = ro - o;
  float b = dot(rd, d);
  float den = max(1e-4, 1.0 - b * b);
  float dw = dot(d, w), rw = dot(rd, w);
  float tr = (b * dw - rw) / den;
  float tb = (dw - b * rw) / den;
  along = tb;
  if (tr < 0.0 || tr > tHit || tb < 0.0) return 1e3;
  return length(ro + rd * tr - (o + d * tb));
}

void main() {
  vec3 ro = uCamPos;
  vec3 rd = normalize(vDir);

  // The portal: a disc of light across the corridor's opening, far ahead
  float tMax = 70.0;
  float tPortal = 1e4;
  vec2 pxy = vec2(0.0);
  if (rd.z < -1e-3) {
    float tp = (uPortalZ - ro.z) / rd.z;
    vec2 q = ro.xy + rd.xy * tp;
    if (fold8(q).x < RI - 0.35) { tPortal = tp; pxy = q; tMax = tp; }
  }

  float t = 0.02;
  vec2 h = vec2(1e3, -1.0);
  bool hit = false;
  float gT = 0.0, gF = 0.0, gC = 0.0, gL = 0.0;
  float cT = 1e3, cF = 1e3, minL = 1e3; // nearest approach to the neon, in pixel footprints (anti-aliased thin lines far away)
  float zT = 0.0, zF = 0.0; // where that was
  for (int i = 0; i < 110; i++) {
    vec3 p = ro + rd * t;
    h = map(p);
    float sl = clamp(h.x, 0.02, 0.6);
    float fp = max(t * uPix, 1e-4);
    float rT = max(gTube, 0.0) / fp, rF = max(gFrame, 0.0) / fp;
    if (rT < cT) { cT = rT; zT = p.z; }
    if (rF < cF) { cF = rF; zF = p.z; }
    gT += exp(-max(gTube, 0.0) * 9.0) * sl;
    gF += exp(-max(gFrame, 0.0) * 10.0) * sl;
    if (gChase < 0.8) gC += exp(-max(gChase, 0.0) * 12.0) * sl * chase(p.z);
    gL += exp(-max(logoD, 0.0) * 10.0) * sl;
    minL = min(minL, logoD);
    if (h.x < 0.0012 * t) { hit = true; break; }
    t += h.x * 0.92;
    if (t > tMax) break;
  }
  if (!hit && t < tMax && h.x < 0.3) hit = true; // out of steps at a grazing angle: shade what is there
  if (!hit) t = tMax;

  vec3 col = vec3(0.0);
  vec3 pos = ro + rd * t;
  float pz = pos.z - uScroll;
  if (hit) {
    float m = h.y;
    // the logo's SDF comes from a 512x128 texture (a texel is 0.016 here): sample its normal across two texels,
    // or its sides go stripy
    vec3 n = calcNormal(pos, abs(m - 4.0) < 0.5 ? 0.03 : 0.0015 * max(1.0, t * 0.5));
    vec2 f = fold8(pos.xy);
    float u = f.x, v = f.y;
    float id = floor(pz / S_);
    float zl = pz - (id + 0.5) * S_;
    float fid = floor(pz / S_ + 0.5);
    float zf = pz - fid * S_;
    float bg = bayGlow(pos.z, id);
    float fg = bayGlow(pos.z, fid);

    // Light from the nearest tube rings (this bay's and the next) and the nearest frames
    float tubeU = RI + 0.06;
    vec3 lit = vec3(0.0), spc = vec3(0.0);
    float ao = 1.0;
    if (m < 1.5 || abs(m - 3.0) < 0.5 || abs(m - 6.0) < 0.5) {
    vec3 vv = -rd;
    float sb = zl >= 0.0 ? 1.0 : -1.0, sf = zf >= 0.0 ? 1.0 : -1.0;
    for (int k = 0; k < 2; k++) {
      float dz = k == 0 ? zl : zl - sb * S_;
      vec3 lp = vec3(pos.xy * (tubeU / max(u, 0.1)), pos.z - dz);
      vec3 L = lp - pos;
      float d2 = dot(L, L);
      L *= inversesqrt(max(d2, 1e-6));
      vec3 li = uTubeCol * (k == 0 ? bg : bayGlow(pos.z - dz, id + sb)) / (1.0 + d2 * 0.9);
      lit += li * (max(dot(n, L), 0.0) * 0.8 + 0.2) * 1.6;
      spc += li * pow(clamp(dot(n, safeNorm(L + vv)), 0.0, 1.0), 48.0) * 6.0;
      float dzf = k == 0 ? zf : zf - sf * S_;
      vec3 lf = vec3(pos.xy * ((RF - 0.19) / max(u, 0.1)), pos.z - dzf);
      vec3 Lf = lf - pos;
      float d2f = dot(Lf, Lf);
      Lf *= inversesqrt(max(d2f, 1e-6));
      vec3 lfi = uFrameCol * (k == 0 ? fg : bayGlow(pos.z - dzf, fid + sf)) / (1.0 + d2f * 0.45);
      lit += lfi * (max(dot(n, Lf), 0.0) * 0.8 + 0.2) * 1.4;
      spc += lfi * pow(clamp(dot(n, safeNorm(Lf + vv)), 0.0, 1.0), 48.0) * 6.0;
    }
    // light bouncing around a corridor full of neon
    lit += (uTubeCol + uFrameCol) * 0.025 * (0.8 + 0.4 * uPulse);
    // The logo lights the bays as they pass it
    vec3 Lg = uLogoPos - pos;
    float dLg = dot(Lg, Lg);
    lit += uEdgeCol * uLogoGlow * 1.2 * (max(dot(n, Lg * inversesqrt(dLg + 1e-4)), 0.0) * 0.7 + 0.3) / (1.0 + dLg * 0.08);
    // Portal light from ahead, and a dim fill from the camera so faces read
    lit += uPortalCol * 0.25 * max(dot(n, vec3(0.0, 0.0, -1.0)), 0.0) * (0.6 + 0.6 * uPulse);
    lit += uHazeCol * 0.05 * (0.5 + 0.5 * max(dot(n, -rd), 0.0));

    ao = clamp(map(pos + n * 0.35).x / 0.35, 0.0, 1.0);
    ao = 0.35 + 0.65 * ao;
    }

    if (m < 0.5) {
      // Wall plates: panel seams, rivets, some glowing vents
      vec2 pg = vec2(v / 2.48, pz / 2.25);
      vec2 cell = floor(pg);
      vec2 g = fract(pg) - 0.5;
      float seam = smoothstep(0.485, 0.5, max(abs(g.x), abs(g.y)));
      float ph = hash21(mod(cell, vec2(64.0, ${PANEL_ROWS}.0)) + floor(u * 0.1));
      vec3 alb = vec3(0.02 + 0.05 * ph) * (1.0 - seam * 0.5);
      col = alb * lit * ao;
      float vent = step(0.82, ph) * (1.0 - smoothstep(0.0, 0.08, abs(g.y))) * step(abs(g.x), 0.3);
      col += uLampCol * vent * (0.15 + 0.35 * uPulse);
      float rough = 0.25 + 0.5 * ph;
      col += spc * 0.05 * (1.0 - rough) * (1.0 - seam) * ao;
      vec3 rr = reflect(rd, n);
      float fr = 0.03 + 0.3 * fresnel(rd, n, 5.0);
      col += env(pos, rr, true) * fr * (1.0 - rough) * (1.0 - seam) * ao * (0.5 + uFloorGloss * step(0.5, n.y));
    } else if (m < 1.5) {
      // Bulkheads: dark painted metal, seams, bolts; lamps on the faces that look at the camera
      vec3 alb = vec3(0.045);
      float face = step(0.7, n.z);
      float seam = smoothstep(0.47, 0.5, abs(fract(v) - 0.5)) * face;
      float bolt = face * (1.0 - smoothstep(0.04, 0.07, length(vec2(fract(v / 0.62) - 0.5, (u - (RI + 1.72)) / 0.62))));
      col = alb * (1.0 - seam * 0.6) * lit * ao;
      col += lit * bolt * 0.12;
      col += spc * 0.035 * (1.0 - seam * 0.8) * ao;
      // lamps: one per side, chasing around the octagon on the beat
      vec2 ap = pos.xy;
      float sector = floor(mod(angle(ap) / 0.78539816 + 0.5, 8.0));
      float on = step(mod(sector + id + uLampStep, 4.0), 0.5);
      float lamp = face * step(abs(v), 0.8) * step(abs(u - (RI + 1.2)), 0.16);
      col += uLampCol * lamp * (0.12 + on * (0.5 + 0.7 * uPulse));
      // a fine light line on the collar's lip, tracing the bulkhead's opening
      float lip = face * (1.0 - smoothstep(0.0, 0.035, abs(u - (RI + 0.22))));
      col += mix(uFrameCol, uTubeCol, 0.5) * lip * (0.35 + 0.5 * bg);
      vec3 rr = reflect(rd, n);
      float fr = 0.06 + 0.6 * fresnel(rd, n, 5.0);
      col += env(pos, rr, true) * fr * 0.7 * ao;
    } else if (m < 2.5) {
      col = (uTubeCol * 1.2 + 0.25) * bg;
    } else if (m < 3.5) {
      vec3 alb = vec3(0.06);
      col = alb * lit * ao + spc * 0.12 * ao;
      vec3 rr = reflect(rd, n);
      col += env(pos, rr, true) * (0.1 + 0.5 * fresnel(rd, n, 4.0));
    } else if (m < 4.5) {
      // The logo: chrome, reflecting the corridor, with a glowing edge and a glint that sweeps on the bar
      vec3 q = uLogoRot * (pos - uLogoPos);
      vec3 nl = uLogoRot * n;
      vec3 rr = reflect(rd, n);
      vec3 refl = env(pos, rr, false);
      float fres = fresnel(rd, n, 3.0);
      vec3 rl = uLogoRot * rr;
      float sky = smoothstep(-0.35, 0.55, rl.y);
      vec3 grad = mix(uHazeCol * 0.04, mix(vec3(1.0), uLogoTint, 0.5) * 1.15, sky);
      float hy = (rl.y - 0.12) * 9.0;
      grad += uLogoTint * 1.1 * exp(-hy * hy); // a bright horizon line across the letters
      vec3 chrome = (refl * 0.8 + grad * 0.8) * mix(vec3(0.9), uLogoTint, 0.25) * (0.85 + 0.5 * fres);
      float front = smoothstep(0.6, 0.9, nl.z);
      float sweepX = (q.x / uLogoS) * 0.8 + (q.y / uLogoS) * 1.5;
      float gx = (sweepX - uSweep) * 3.2;
      float glint = exp(-gx * gx) * front;
      col = chrome * mix(0.3, 1.0, front) + uLogoTint * 0.06 * front;
      col += uEdgeCol * (1.0 - front) * (0.9 + 1.2 * uPulse);
      col += mix(vec3(1.0), uLogoTint, 0.4) * glint * (0.25 + 0.6 * uPulse);
      col += uPortalCol * fres * 0.5;
    } else if (m < 5.5) {
      col = (uFrameCol * 1.3 + 0.25) * fg;
    } else if (m < 6.5) {
      vec3 alb = vec3(0.04);
      col = alb * lit * ao + spc * 0.12 * ao;
      vec3 rr = reflect(rd, n);
      col += env(pos, rr, false) * (0.12 + 0.6 * fresnel(rd, n, 5.0));
    } else {
      col = (uLampCol * 1.2 + 0.2) * chase(pos.z);
    }
  } else if (tPortal < 1e3) {
    // The portal: an endless octagonal zoom, falling in at the speed of the journey
    vec2 q = pxy;
    float oc = fold8(q).x;
    float rr = max(oc, 0.02);
    float lz = log(rr);
    float z = lz * 1.4 - uScroll * 48.0 / ${PERIOD}.0;
    float rings = pow(max(0.0, 0.5 + 0.5 * cos(z * TAU)), 8.0);
    float ang = angle(q);
    float swirl = pow(max(0.0, 0.5 + 0.5 * sin(ang * 3.0 + lz * 4.0 - uTime * 0.8)), 3.0);
    float edge = (1.0 - smoothstep(RI - 1.2, RI - 0.35, oc));
    float core = exp(-rr * 2.2);
    float depth = smoothstep(0.0, 3.5, rr);
    col = uPortalCol * (0.06 + 0.9 * rings * depth) * edge * (0.6 + 0.8 * uPulse);
    col += uFrameCol * swirl * 0.35 * edge * depth * (0.5 + uKickE);
    col += mix(uPortalCol, vec3(1.0), 0.3) * core * (0.6 + 0.5 * uPulse);
    col += uFrameCol * (1.0 - smoothstep(0.0, 0.2, abs(oc - (RI - 0.55)))) * (0.9 + 0.8 * uPulse);
  }

  // Haze: fog towards the portal's colour, neon halos, beams
  float fog = exp(-t * 0.04);
  vec3 hz = uHazeCol * (0.015 + 0.025 * uKickE) + uPortalCol * pow(max(-rd.z, 0.0), 12.0) * (0.07 + 0.05 * uKickE);
  col = col * fog + hz * (1.0 - fog) * uHaze;
  // a thin shadow just around the letters: the logo stands out of the light behind it
  bool onLogoHit = hit && abs(h.y - 4.0) < 0.5;
  float halo = onLogoHit ? 1.0 : mix(0.15, 1.0, smoothstep(0.0, 0.2, minL));
  // far neon that the march stepped over: an anti-aliased line from the nearest approach
  {
    float zcT = zT - uScroll;
    float zcF = zF - uScroll;
    float notT = (hit && abs(h.y - 2.0) < 0.5) ? 0.0 : 1.0;
    float notF = (hit && abs(h.y - 5.0) < 0.5) ? 0.0 : 1.0;
    col += (uTubeCol * 1.2 + 0.25) * (1.0 - smoothstep(0.2, 1.5, cT)) * bayGlow(zT, floor(zcT / S_)) * 0.45 * notT * exp(-max(0.0, -zT) * 0.04);
    col += (uFrameCol * 1.3 + 0.25) * (1.0 - smoothstep(0.2, 1.5, cF)) * bayGlow(zF, floor(zcF / S_ + 0.5)) * 0.45 * notF * exp(-max(0.0, -zF) * 0.04);
  }
  col += uTubeCol * gT * 0.0035 * (0.6 + 1.2 * uKickE) * uHaze;
  col += uFrameCol * gF * 0.003 * (0.6 + 1.2 * uKickE) * uHaze;
  col += uLampCol * gC * 0.03 * (0.5 + 1.0 * uPulse);
  col += uEdgeCol * gL * 0.0009 * uLogoGlow;

  float tHit = hit ? t : 1e3;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.78539816 + uBeamRot + 0.3927;
    vec3 d = normalize(vec3(cos(a) * uBeamSpread, sin(a) * uBeamSpread, 1.0));
    float along;
    float dist = lineGlow(ro, rd, vec3(0.0, 0.0, uPortalZ), d, tHit, along);
    float wdt = 0.035 + max(along, 0.0) * 0.007;
    float b = exp(-dist * dist / (wdt * wdt)) * smoothstep(1.0, 7.0, along) * (1.0 - smoothstep(-uPortalZ - 14.0, -uPortalZ - 2.0, along));
    col += mix(uPortalCol, uFrameCol, mod(float(i), 2.0)) * b * uBeamAmt * 0.22;
  }
  // An anamorphic streak through the portal's core (dimmed where the logo hides the core, and on the logo)
  {
    vec3 cx = uCamWorld[0].xyz, cy = uCamWorld[1].xyz, cf = -uCamWorld[2].xyz;
    vec3 pc = vec3(0.0, 0.0, uPortalZ) - ro;
    vec2 sp = vec2(dot(rd, cx), dot(rd, cy)) / max(dot(rd, cf), 1e-3);
    vec2 sc = vec2(dot(pc, cx), dot(pc, cy)) / max(dot(pc, cf), 1e-3);
    vec2 dd = sp - sc;
    float tl = (uLogoPos.z - ro.z) / pc.z;
    vec3 lq = uLogoRot * (ro + pc * tl - uLogoPos);
    float vis = 1.0 - 0.75 * logoLod(lq.xy / uLogoS, 0.0).x;
    float onLogo = (hit && h.y > 3.5 && h.y < 4.5) ? 0.25 : 1.0;
    float streak = exp(-abs(dd.y) * 70.0) * exp(-abs(dd.x) * 1.1) * smoothstep(0.02, 0.25, abs(dd.x));
    col += mix(uPortalCol, uFrameCol, 0.4) * streak * uFlare * vis * onLogo;
  }

  // Its own exit and entrance: fallen into the portal, the frame is the portal's light and the logo hangs dark
  // against it (a silhouette that stays readable)
  if (uFlood > 0.0) {
    float onL = onLogoHit ? 1.0 : 0.0;
    vec3 light = mix(uPortalCol, vec3(1.0), 0.2) * 0.72;
    col = mix(col, light * (1.0 - 0.92 * onL), uFlood);
  }
  col *= halo;
  gl_FragColor = vec4(col, 1.0);
  float vz = -dot(pos - ro, uCamFwd);
  float nd = (uDepthAB.x * vz + uDepthAB.y) / max(-vz, 1e-4);
  gl_FragDepth = (hit || tPortal < 1e3) ? clamp(nd * 0.5 + 0.5, 0.0, 1.0) : 1.0;
}`;

// Sparks: embers in the corridor's air that rush past the camera faster than the walls do;
// their streaks stretch with the shove of every beat and flare on the kick.
const SPARK_VS = /* glsl */ `
uniform float uTime, uSparkZ, uStreak, uSparkAmt, uAspect;
uniform vec3 uColA, uColB;
attribute vec4 aRand;
attribute vec2 aCorner;
varying vec3 vCol;
varying vec2 vC;
vec3 sparkPos(float back) {
  float a = aRand.x * 6.2831853 + uTime * (aRand.w - 0.5) * 0.25;
  float r = 0.7 + aRand.y * 4.2;
  float z = -mod(aRand.z * 60.0 - uSparkZ * (0.7 + 0.1 * floor(aRand.w * 7.0)), 60.0) + 0.5 - back;
  return vec3(cos(a) * r, sin(a) * r, z);
}
void main() {
  vec3 hp = sparkPos(0.0);
  float s = clamp((hp.z + 59.5) / 59.0, 0.0, 1.0); // 0 far away, 1 at the camera
  float tail = uStreak * (0.5 + aRand.w);
  vec4 h = projectionMatrix * viewMatrix * vec4(hp, 1.0);
  vec4 t = projectionMatrix * viewMatrix * vec4(sparkPos(tail), 1.0);
  vec2 hs = h.xy / max(h.w, 1e-3), ts = t.xy / max(t.w, 1e-3);
  vec2 dir = (hs - ts) * vec2(uAspect, 1.0);
  float len = length(dir);
  dir = len > 1e-5 ? dir / len : vec2(0.0, 1.0);
  vec2 perp = vec2(-dir.y, dir.x) / vec2(uAspect, 1.0);
  vec4 pos = mix(h, t, aCorner.x);
  float wpx = (1.0 + aRand.y * 1.6) * 2.0 / 1080.0;
  pos.xy += perp * aCorner.y * wpx * pos.w;
  // keep the streak at least a dot long
  pos.xy += dir / vec2(uAspect, 1.0) * (aCorner.x - 0.5) * -wpx * pos.w;
  gl_Position = (h.w < 0.2 || t.w < 0.2) ? vec4(2.0, 2.0, 2.0, 1.0) : pos;
  float fade = smoothstep(0.0, 0.35, s) * (1.0 - smoothstep(0.97, 1.0, s));
  float flick = 0.6 + 0.4 * sin(aRand.x * 80.0 + uTime * 25.0 * aRand.y);
  vCol = mix(uColA, uColB, aRand.y) * fade * flick * uSparkAmt * (1.0 - aCorner.x * 0.9);
  vC = aCorner;
}`;

const SPARK_FS = /* glsl */ `
varying vec3 vCol;
varying vec2 vC;
void main() {
  float a = exp(-vC.y * vC.y * 3.0);
  gl_FragColor = vec4(vCol * a, 1.0);
}`;

// Dust: motes hanging in the air of the corridor, glinting with the hats.
const DUST_VS = /* glsl */ `
uniform float uTime, uScroll, uSize, uHigh2;
uniform vec3 uColA, uColB;
attribute vec4 aRand;
varying vec3 vCol;
void main() {
  vec3 p = position;
  p.z = -mod(-position.z - uScroll, ${DUST_LEN}.0) + 3.0;
  p.xy += vec2(sin(uTime * 0.3 + aRand.x * 6.28), cos(uTime * 0.25 + aRand.y * 6.28)) * 0.15;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.5 + aRand.z) / max(0.6, -mv.z);
  float tw = 0.4 + 0.6 * step(0.7, fract(aRand.w * 13.0 + uTime * (0.5 + aRand.x)));
  vCol = mix(uColA, uColB, aRand.y) * (0.12 + 0.45 * uHigh2 * tw) * (1.0 - smoothstep(30.0, ${DUST_LEN - 6}.0, -mv.z)) * smoothstep(0.6, 2.0, -mv.z);
}`;

const DUST_FS = /* glsl */ `
varying vec3 vCol;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d);
  if (r > 0.25) discard;
  gl_FragColor = vec4(vCol * exp(-r * 16.0), 1.0);
}`;

/**
 * A palette colour as neon: the hue at full strength, then evened out by luminance so that a white
 * (mono, ice, inferno) does not outshine a saturated blue or violet by five times.
 */
function neon(out: THREE.Color, c: THREE.Color, k: number): THREE.Color {
  const m = Math.max(c.r, c.g, c.b, 1e-4);
  const r = c.r / m, g = c.g / m, b = c.b / m;
  const lum = Math.max(0.05, 0.2126 * r + 0.7152 * g + 0.0722 * b);
  const s = Math.min(1.8, Math.max(0.6, Math.sqrt(0.45 / lum))) * k;
  return out.setRGB(r * s, g * s, b * s);
}

function approach(cur: number, target: number, rate: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-rate * dt));
}

export class Chamber implements Scene {
  name = 'Chamber';
  kind: Kind = 'peak';
  bloom = 0.65;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
  /**
   * Its own exit and entrance (transitions-interface.md): at a breakdown it falls into its portal (the corridor
   * rushes, the portal comes up to the logo and floods the frame with its light); it comes in out of that light
   * (on a drop in one beat: its own bang, the page's flash keeping only a share).
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  };

  private world: THREE.ShaderMaterial;
  private sparkMat: THREE.ShaderMaterial;
  private dustMat: THREE.ShaderMaterial;
  private u = {
    uScroll: { value: 0 }, uPulse: { value: 0 }, uKickE: { value: 0 },
    uSweep: { value: 0 }, uBeamRot: { value: 0 }, uBeamAmt: { value: 0 }, uBeamSpread: { value: 0.12 },
    uWave: { value: 0 }, uChase: { value: 0 }, uHaze: { value: 1 },
    uPortalZ: { value: PORTAL_Z }, uLogoS: { value: LOGO_S }, uLogoGlow: { value: 1 }, uFloorGloss: { value: 0.6 }, uPix: { value: 0.001 }, uFlare: { value: 0.3 }, uLampStep: { value: 0 }, uFR: { value: new THREE.Vector2(1, 0) },
    uCamPos: { value: new THREE.Vector3() }, uCamFwd: { value: new THREE.Vector3(0, 0, -1) },
    uLogoPos: { value: new THREE.Vector3(0, 0, LOGO_Z) }, uLogoRot: { value: new THREE.Matrix3() },
    uFrameCol: { value: new THREE.Color() }, uTubeCol: { value: new THREE.Color() }, uHazeCol: { value: new THREE.Color() },
    uPortalCol: { value: new THREE.Color() }, uLampCol: { value: new THREE.Color() }, uEdgeCol: { value: new THREE.Color() },
    uLogoTint: { value: new THREE.Color() }, uFlood: { value: 0 },
    uDepthAB: { value: new THREE.Vector2() },
    uInvProj: { value: this.camera.projectionMatrixInverse }, uCamWorld: { value: this.camera.matrixWorld },
  };
  private su = {
    uSparkZ: { value: 0 }, uStreak: { value: 0.3 }, uSparkAmt: { value: 1 }, uAspect: { value: 16 / 9 },
    uSize: { value: 40 }, uHigh2: { value: 0 },
  };

  private h = 1080;
  private scroll = 0;
  private lastJ = NaN;
  private spin = 0;
  private spinRate = 0;
  private twist = 0;
  private sparkZ = 0;
  private kickE = 0;
  private sway = 0;
  private roll = 0;
  private camY = 0;
  private beamRot = 0;
  private route = 0;
  private tmpA = new THREE.Color();
  private tmpB = new THREE.Color();
  private euler = new THREE.Euler();
  private m4 = new THREE.Matrix4();

  constructor() {
    this.world = new THREE.ShaderMaterial({
      uniforms: Object.assign({}, U, this.u),
      vertexShader: QUAD_VS,
      fragmentShader: GLSL_COMMON + GEO + WORLD_FS,
      depthTest: true,
      depthWrite: true,
      depthFunc: THREE.AlwaysDepth,
    });
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.world);
    quad.frustumCulled = false;
    quad.renderOrder = -1;
    this.scene.add(quad);

    // Sparks: one streak quad per spark, instanced
    const sg = new THREE.InstancedBufferGeometry();
    sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
    sg.setAttribute('aCorner', new THREE.BufferAttribute(new Float32Array([0, -1, 1, -1, 1, 1, 0, 1]), 2));
    sg.setIndex([0, 1, 2, 0, 2, 3]);
    const sr = new Float32Array(SPARKS * 4);
    for (let i = 0; i < sr.length; i++) sr[i] = Math.random();
    sg.setAttribute('aRand', new THREE.InstancedBufferAttribute(sr, 4));
    sg.instanceCount = SPARKS;
    this.sparkMat = new THREE.ShaderMaterial({
      uniforms: Object.assign({}, U, this.su),
      vertexShader: SPARK_VS, fragmentShader: SPARK_FS,
      side: THREE.DoubleSide, // the streak quads are built in screen space and wind clockwise
      transparent: true, depthTest: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const sparks = new THREE.Mesh(sg, this.sparkMat);
    sparks.frustumCulled = false;
    this.scene.add(sparks);

    // Dust
    const dp = new Float32Array(DUST * 3), dr = new Float32Array(DUST * 4);
    for (let i = 0; i < DUST; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 6.2;
      dp[i * 3] = Math.cos(a) * r; dp[i * 3 + 1] = Math.sin(a) * r; dp[i * 3 + 2] = -Math.random() * DUST_LEN;
      for (let k = 0; k < 4; k++) dr[i * 4 + k] = Math.random();
    }
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dp, 3));
    dg.setAttribute('aRand', new THREE.BufferAttribute(dr, 4));
    this.dustMat = new THREE.ShaderMaterial({
      uniforms: Object.assign({}, U, this.su, { uScroll: this.u.uScroll }),
      vertexShader: DUST_VS, fragmentShader: DUST_FS,
      transparent: true, depthTest: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const dust = new THREE.Points(dg, this.dustMat);
    dust.frustumCulled = false;
    this.scene.add(dust);
  }

  enter(): void {
    this.lastJ = NaN;
    this.route = Math.floor(Math.random() * 4);
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    this.su.uAspect.value = this.camera.aspect;
    this.su.uSize.value = 26 * Math.max(1, h) / 1080;
    this.h = Math.max(1, h);
  }

  update(f: Frame): void {
    const a = f.audio;
    const dt = Math.min(Math.max(f.dt, 0), 0.1);
    const inten = Math.min(1, Math.max(0, a.intensity));
    const pulse = a.beat * inten;
    const u = this.u;
    const v = (f.variant + this.route) % 4;

    // Its own move: how far into the portal (its exit, or its entrance played backwards). 0 while no own move
    // plays, so the picture is the usual one at exit 0 and arrive 1; a pure function of the value, so a change
    // that runs backwards undoes it, and what moves with it moves by rates.
    const fall = !f.own ? 0 : f.exit > 0 ? f.exit : 1 - f.arrive;
    const fk = fall * fall * (3 - 2 * fall);
    u.uPortalZ.value = PORTAL_Z + (LOGO_Z - 2 - PORTAL_Z) * fk;
    u.uFlood.value = fk * fk * fk; // its portal's light (on a drop too: the page's flash keeps only a share there)

    // Journey: steady travel plus a shove on each beat; the scroll wraps every PERIOD
    const j = f.travel + (1 - Math.pow(1 - a.beatPhase, 3) - a.beatPhase) * inten;
    let dj = isNaN(this.lastJ) ? 0 : j - this.lastJ;
    if (dj < 0 || dj > 8) dj = 0; // the director's travel wrapped
    dj *= 1 + 5 * fk;             // falling: the corridor rushes past
    this.lastJ = j;
    this.scroll = (this.scroll + dj * 2.6) % PERIOD;
    u.uScroll.value = this.scroll;

    this.kickE = Math.max(this.kickE * Math.exp(-dt * 6), a.kick * inten);
    u.uPulse.value = pulse;
    u.uKickE.value = this.kickE;
    u.uWave.value = a.beatPhase;
    // Beat clock: what steps or pulses with the beat follows the music's beat position, not the scene's own count
    const bp = a.beatPos;
    u.uChase.value = ((bp * 0.5) % 1 + 1) % 1;
    u.uLampStep.value = ((Math.floor(bp) % 4) + 4) % 4;
    u.uSweep.value = -2.2 + a.barPhase * 4.4;

    // Frames spin in some phrases (alternate bays each way), stand still in others
    this.spinRate = approach(this.spinRate, v === 1 || v === 3 ? (v === 1 ? 0.35 : -0.22) : 0.0, 1.5, dt);
    this.spin = (this.spin + dt * (this.spinRate * (0.4 + 1.2 * pulse) + 1.6 * fk)) % (Math.PI / 4);
    this.twist = approach(this.twist, v === 2 ? Math.PI / 16 : 0, 1.2, dt);
    u.uFR.value.set(Math.cos(this.spin + this.twist), Math.sin(this.spin + this.twist));

    // Beams out of the portal
    this.beamRot += dt * (0.08 + 0.25 * inten) * (v % 2 === 0 ? 1 : -1);
    if (this.beamRot > 100) this.beamRot -= Math.PI * 2 * 16;
    if (this.beamRot < -100) this.beamRot += Math.PI * 2 * 16;
    u.uBeamRot.value = this.beamRot;
    u.uBeamAmt.value = (0.25 + 0.75 * inten) * (0.4 + 1.2 * this.kickE) + a.dropFlash * 0.8;
    u.uBeamSpread.value = approach(u.uBeamSpread.value, v === 3 ? 0.2 : 0.12, 1.0, dt);
    u.uHaze.value = 0.9 + 0.3 * (1 - inten);
    u.uLogoGlow.value = 0.8 + 0.8 * pulse + a.dropFlash * 0.5;
    u.uFlare.value = (0.12 + 0.3 * this.kickE) * (0.4 + 0.6 * inten) + a.dropFlash * 0.3;

    // Sparks: they ride the journey, and burst faster on every kick
    this.sparkZ = (this.sparkZ + dj * 2.6 * 1.6 + dt * (0.6 + 2.0 * inten)) % 600;
    this.su.uSparkZ.value = this.sparkZ;
    this.su.uStreak.value = 0.25 + Math.min(4, dj / Math.max(dt, 1e-3) * 0.25) * inten + 1.5 * this.kickE;
    this.su.uSparkAmt.value = (0.25 + 0.75 * inten) * (0.8 + 0.8 * this.kickE) + a.dropFlash;
    this.su.uHigh2.value = Math.min(1.5, 0.3 + a.high);

    // Colour routing: which palette colour lights what, changing with the phrase
    const c = f.colors;
    const r = v;
    const A = c.a, B = c.b, C = c.c;
    neon(u.uFrameCol.value, r === 0 ? A : r === 1 ? B : r === 2 ? C : A, 1);
    neon(u.uTubeCol.value, r === 0 ? B : r === 1 ? A : r === 2 ? A : C, 1);
    neon(u.uLampCol.value, r === 0 ? C : r === 1 ? B : r === 2 ? B : B, 1);
    neon(u.uEdgeCol.value, r === 1 ? A : B, 1);
    neon(this.tmpA, C, 1);
    u.uHazeCol.value.copy(this.tmpA).lerp(neon(this.tmpB, B, 1), r === 1 ? 0.6 : 0.25);
    neon(u.uPortalCol.value, r === 2 ? C : r === 3 ? B : A, 1).lerp(this.tmpB.setRGB(1, 1, 1), 0.15);
    u.uLogoTint.value.copy(A).lerp(this.tmpB.setRGB(1, 1, 1), 0.4);
    u.uFloorGloss.value = v === 2 ? 1.0 : 0.6;

    // Camera: drifts and rolls; some phrases fly low over the floor
    const t = f.t;
    this.camY = approach(this.camY, v === 2 ? -1.6 : 0, 0.8, dt);
    this.roll = approach(this.roll, v === 1 ? 0.25 : v === 3 ? -0.18 : 0, 0.6, dt);
    this.sway = Math.sin(t * 0.21) * 0.9;
    const cam = this.camera;
    cam.position.set(this.sway, this.camY + Math.cos(t * 0.17) * 0.5, 0);
    cam.rotation.set(Math.sin(t * 0.13) * 0.04 + 0.04 * Math.min(1, Math.max(0, -this.camY / 1.6)), Math.sin(t * 0.11) * 0.06 - this.sway * 0.03,
      Math.sin(t * 0.09) * 0.25 + this.roll);
    cam.fov = 62 + 3 * pulse + 10 * a.dropFlash + 16 * fk;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    u.uPix.value = 2 * Math.tan(cam.fov * Math.PI / 360) / this.h;
    u.uCamPos.value.copy(cam.position);
    u.uCamFwd.value.set(0, 0, -1).applyQuaternion(cam.quaternion);
    const pe = cam.projectionMatrix.elements;
    u.uDepthAB.value.set(pe[10], pe[14]);

    // The logo hangs ahead, swaying like a sign; a shove towards the camera on the beat
    u.uLogoPos.value.set(0, 0, LOGO_Z + pulse * 0.5);
    this.euler.set(Math.sin(t * 0.33) * 0.12 - 0.04, Math.sin(t * 0.27) * 0.28, Math.sin(t * 0.09) * 0.25 + this.roll * 0.8);
    this.m4.makeRotationFromEuler(this.euler);
    u.uLogoRot.value.setFromMatrix4(this.m4).transpose();
  }
}
