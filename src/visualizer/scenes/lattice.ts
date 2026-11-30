// Lattice: flying down a tunnel bored through an endless crystal of solid
// Aphex logos, toward a giant glowing logo that leads the way. The logos in
// the walls are polished black slabs with a neon inlay round their letters;
// rails run the length of the tunnel carrying pulses of light toward us;
// coloured fog fills the bore. On every bar a sheet of light leaves the big
// logo and sweeps down the tunnel through the grid, lighting each layer as
// it passes; on every kick the walls shove outward and the highlights on
// every logo swing round. Each phrase the lattice reshapes itself (round
// bore, avenue, canyon, drift) and the camera and colours glide to the new
// look.
//
// Cost: one raymarch of up to 120 steps (one SDF texture read each), a 4-tap
// normal and one ambient-occlusion tap, and a handful of analytic plane hits
// for the big logo, its echoes, the light sheet, reflections and dust. The
// bore has an analytic distance bound, so rays down the tunnel take long
// strides.
//
// Its own exit and entrance (moves, below; transitions-interface.md): the
// crystal has a front. Leaving at a breakdown, the lattice falls away layer by
// layer from us toward the big logo, each logo burning down to nothing as the
// front passes, until the big logo hangs alone in its haze. Coming in, the
// crystal builds out of that haze toward us (the exit played backwards); on a
// drop it slams into being within the beat while the camera is hurled down the
// forming tunnel and its walls close in on the next kick.

import * as THREE from 'three';
import { Frame, Moves, ShaderScene } from '../scene';

/** Lattice scale: world units per lattice unit. */
const LS = 1.4;
const CELL_Z = 3.0 * LS;
/** The world repeats every 64 layers, so the camera's z can wrap without a seam. */
const PERIOD_Z = CELL_Z * 64;
/** Units per beat of journey. 4096 beats (the director's travel wrap) x 0.75 layers is 48 periods. */
const SPEED = CELL_Z * 0.75;

// Its own move: the crystal's front, how far ahead of the camera nothing of the lattice is left (world units).
/** Past the far plane (75) and the farthest slab's reach toward us: the front here has taken everything. */
const FRONT_FAR = 90;
/** How much sooner than its layer one logo may go (by its cell's hash): the layers fray instead of going as walls. */
const FRONT_JIT = 4;
/** Over this far beyond the front a logo grows back to its size (a rail too: its taper stays under the bound's budget). */
const FRONT_BAND = 12;
/**
 * Where the front is while the show simply plays, and where every move starts and ends: behind us by more than its
 * band, a logo's lateness and a slab's reach (EXT.z * LS = 1.61), so nothing in front of the camera has gone.
 */
const FRONT_REST = -(FRONT_BAND + FRONT_JIT + 2);
/** How sharply the front's path bends from slow (near) to fast (far). */
const FRONT_K = 2.5;
/** On a drop the front sets out from deep in the fog behind the big logo (about 60 ahead), not from beyond the far
 * plane: no dead time in its one beat. */
const DROP_FROM = 0.72;
/** On a drop the camera starts this far back down the tunnel and is hurled to its place within the beat... */
const HURL = 30;
/** ...and the bore's walls start this much further out and close in on the next kick. */
const SLAM = 3;

const FRAG = /* glsl */ `
uniform sampler2D uSdf;
uniform vec3 uCamPos;
uniform mat3 uCamM;   // columns: right, up, back
uniform float uFocal;
uniform vec4 uBore;   // half width, half height, corner radius, softness of the wall (world units)
uniform vec4 uHero;   // distance ahead, half width, centre y, echo spacing
uniform vec4 uMat;    // lightbox faces, gloss, fog density, light sheet strength
uniform vec3 uRimCol, uHeroCol, uFogCol, uFaceCol;
uniform float uYaw;   // every logo turned this far round its vertical axis
uniform float uEnvRot;// the studio lights' turn: swings round on every kick
uniform float uB64;   // the music's beat count wrapped to 64 (every beat pattern here repeats within it)
uniform vec3 uGone;   // its own exit and entrance, the crystal's front: x, nothing of the lattice is left nearer
                      // than this ahead of us; y, over this far beyond it the logos grow back to their size;
                      // z, how much sooner one logo may go than its layer. While it simply plays x is behind us.

const float LS = ${LS.toFixed(2)};
const float PZ = ${PERIOD_Z.toFixed(4)};   // the world's period along z
const vec3 CELL = vec3(3.0, 1.5, 3.0);     // lattice units
const vec3 HALF = CELL * 0.5;
const vec3 EXT = vec3(1.01, 0.25, 1.15);   // farthest a cell's logo reaches from its centre (turned: hypot(1, TH) in x)
const float EXTL = 1.56;                   // length(EXT), rounded up
const float TH = 0.13;                     // half thickness of a lattice logo
const float BEV = 0.025;                   // bevel radius
const vec2 RAIL = vec2(3.0, 3.0) * LS;     // rails run along the tunnel, between the rows (world)
const float RAIL_Y0 = 0.75 * LS;
const float RAIL_R = 0.035;
float gCone;                               // pixel footprint per unit of distance

float sq(float x) { return x * x; }

// 2D distance to the logo outline, logo space (x -1..1, y -0.25..0.25).
// Outside the texture's box this stays a lower bound: q is p's projection on
// the (convex) box and the logo lies inside it, so |p-g|^2 >= |p-q|^2 + |q-g|^2.
float sdLogo2(vec2 p) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(p, -b, b);
  float s = (texture2D(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5)).r - 0.5) * 0.25;
  float o = length(p - q);
  return o > 0.0 ? sqrt(o * o + sq(max(s, 0.0))) : s;
}

// The bore: a rounded box round the z axis (world units); the kick shoves its
// walls out, and round the big logo it swells into a chamber, so the logo
// hangs in clear air with the tunnel going on behind it into the fog.
const float CH_A = 3.4;      // how far the chamber widens the bore
const float CH_W = 8.0;      // its half length
const float BORE_L = 1.2;    // >= sqrt(1 + (1.5 CH_A / CH_W)^2): how fast the bore's distance can change along z
float sdBore(vec3 p) {
  float flare = CH_A * (1.0 - smoothstep(0.0, CH_W, abs(p.z - (uCamPos.z - uHero.x - 2.0))));
  vec2 h = uBore.xy + 0.45 * uKick * uInt + flare;
  float r = min(uBore.z + flare, min(h.x, h.y));
  vec2 d = abs(p.xy) - h + r;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}

// How much of the crystal stands dz ahead of the camera (along the tunnel): 0 nearer than the front, 1 from a
// band beyond it. Exactly 1 everywhere we look while the show simply plays (the front is behind us).
float stands(float dz) { return smoothstep(uGone.x, uGone.x + uGone.y, dz); }

float layerShift(float layer) {
  return mod(layer, 2.0) * HALF.x + sin(mod(layer, 64.0) * 1.7 + uTime * 0.21) * 0.45;
}

float cellHash(vec3 id) { return hash21(id.xy * vec2(1.0, 1.31) + mod(id.z, 64.0) * 7.17); }

// Some logos spin once round their vertical axis, in a sweep every two bars.
float flipAngle(vec2 c, float h) {
  if (h > 0.4 || dot(c, c) < 1.0) return 0.0;   // (cells near the axis are in the bore anyway; no atan(0, 0))
  float ang = atan(c.y, c.x) / TAU + 0.5;
  float ph = mod(uB64 - 3.5 - ang * 3.0 - h * 1.5, 8.0);   // wrapped after the delay: a turn never snaps
  return TAU * smoothstep(0.0, 1.6, ph);
}

float sdSlab(vec3 q) {
  float d2 = sdLogo2(q.xy);
  vec2 w = vec2(d2 + BEV, abs(q.z) - TH + BEV);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - BEV;
}

vec2 railCentre(vec2 p) {
  return vec2(floor(p.x / RAIL.x + 0.5) * RAIL.x, floor((p.y - RAIL_Y0) / RAIL.y + 0.5) * RAIL.y + RAIL_Y0);
}

// pw in world units. Returns a lower bound on the distance to anything (for
// stepping). id/ql: the cell and the point in its logo's own space; sc: the
// cell's scale; ds: the distance to a surface that really exists here (for the
// hit test, normals and occlusion); mat: 1 when that surface is a rail; wb: how
// deep in the wall the point is (sdBore).
float map(vec3 pw, out vec3 id, out vec3 ql, out float sc, out float mat, out float ds, out float wb) {
  vec3 p = pw / LS;
  float layer = floor(p.z / CELL.z + 0.5);
  float sh = layerShift(layer);
  vec3 pp = vec3(p.x + sh, p.y, p.z);
  id = floor(pp / CELL + 0.5);
  vec3 q = pp - CELL * id;
  vec2 cw = vec2(CELL.x * id.x - sh, CELL.y * id.y) * LS;
  float h = cellHash(id);
  float zc = id.z * CELL.z * LS;
  // grown out of the bore wall, and standing where the crystal's front has not taken it (a logo there stands
  // only if its centre is beyond the front: the bound at the end of map() counts on that)
  sc = h < 0.08 ? 0.0 : smoothstep(0.0, uBore.w, sdBore(vec3(cw, zc))) * stands(uCamPos.z - zc - h * uGone.z);
  ql = q;
  float dOwn = 1e3;
  if (sc > 0.002) {
    ql = q / sc;
    ql.xz = rot(flipAngle(cw, h) + uYaw) * ql.xz;
    dOwn = sdSlab(ql) * sc;
  }
  dOwn *= LS;
  // nothing in a neighbouring cell is nearer than its box
  vec3 g = (2.0 * HALF - EXT) - abs(q);
  float d = min(dOwn, min(g.x, min(g.y, g.z)) * LS);
  // rails: thin tubes along z, fattened with distance (capped) so they never break up into dots
  vec2 rc = railCentre(pw.xy);
  vec2 rq = pw.xy - rc;
  float lr = length(rq);
  float vb = sdBore(vec3(rc, pw.z));
  // the rail is there exactly where rk > 0: out of the bore, and where the crystal's front has not taken it
  float rk = smoothstep(0.5, 1.6, vb) * stands(uCamPos.z - pw.z);
  float rr = clamp(gCone * length(pw - uCamPos), RAIL_R, 0.12);
  // every other rail is at least as far as the nearest adjacent centre on either axis
  float dNext = min(length(vec2(RAIL.x - abs(rq.x), rq.y)), length(vec2(rq.x, RAIL.y - abs(rq.y)))) - rr;
  // this rail: a tube whose radius rr * rk tapers through the chamber (slope < 0.11) and at the crystal's front
  // (at most 0.12 * 1.5 / uGone.y = 0.015 over its band of 12): under 0.142 in all, hence / 1.01.
  // Where it is absent: no nearer than its axis, and no nearer along z than where it starts
  // (sdBore moves <= 0.64 per unit z). The hit test uses the same surface, so nothing stalls.
  // (nor nearer than the crystal's front: a rail starts there; while the show simply plays this is below 0)
  float dz = max(max(0.0, (0.5 - vb) / 0.64), uGone.x - (uCamPos.z - pw.z));
  float dThis = rk > 0.0 ? (lr - rr * rk) / 1.01 : max(lr / 1.01, sqrt(lr * lr + dz * dz) - rr);
  float railSurf = rk > 0.0 ? lr - rr * rk : 1e3;
  ds = min(dOwn, railSurf);
  mat = railSurf < dOwn ? 1.0 : 0.0;
  d = min(d, min(dThis, dNext));
  // deep in the bore, nothing at all is near: every logo and rail lies where
  // sdBore >= -BORE_L * EXTL * LS, and sdBore changes at most BORE_L per unit
  wb = sdBore(pw);
  // and nothing stands nearer than the crystal's front: a logo's centre is beyond it and its slab reaches at
  // most EXT.z toward us; a rail starts at it. (While the show simply plays this is far below d.)
  float front = uGone.x - EXT.z * LS - (uCamPos.z - pw.z);
  return max(d, max(-wb / BORE_L - EXTL * LS, front));
}

// distance to what really exists (normals, occlusion)
float mapS(vec3 p) { vec3 a, b; float s, m, ds, wb; map(p, a, b, s, m, ds, wb); return ds; }

vec3 calcNormal(vec3 p) {
  vec2 e = vec2(0.003, -0.003);
  return normalize(e.xyy * mapS(p + e.xyy) + e.yyx * mapS(p + e.yyx) + e.yxy * mapS(p + e.yxy) + e.xxx * mapS(p + e.xxx) + vec3(0.0, 0.0, 1e-7));
}

// The light sheet: a plane across the tunnel, drawn as a crisp ring at the
// bore wall plus a laser grid through the lattice.
float sheetPattern(vec2 xy, float zw) {
  float rb = sdBore(vec3(xy, zw));
  float ring = exp(-abs(rb + 0.12) * 14.0) + exp(-abs(rb) * 2.5) * 0.12;
  float layer = floor(zw / (CELL.z * LS) + 0.5);
  vec2 g = abs(fract(vec2((xy.x / LS + layerShift(layer)) / CELL.x, xy.y / (CELL.y * LS)) + 0.5) - 0.5);
  float grid = max(exp(-g.x * 90.0), exp(-g.y * 50.0)) * smoothstep(0.0, 1.5, rb) * exp(-max(rb, 0.0) * 0.2);
  return ring + grid * 0.6;
}

// Studio lights for the polished faces: two soft boxes that swing round on the kick.
vec3 studio(vec3 r) {
  vec2 rr = rot(uEnvRot) * r.xy;
  float a = exp(-sq((rr.x - 0.3) * 4.0)) * smoothstep(-0.3, 0.4, r.z);
  float b = exp(-sq((rr.y + 0.35) * 5.5)) * 0.55;
  float c = exp(-sq((rr.x + rr.y + 0.8) * 7.0)) * 0.35;
  return uRimCol * (a + c) + mix(uRimCol, uHeroCol, 0.5) * b;
}

// Big logo: x = crisp, y = halo, z = neon outline. The halo comes from the
// distance field (it carries on smoothly past the texture's box, so no edge).
vec3 heroAt(vec2 xy, float scale) {
  vec2 lp = (xy - vec2(0.0, uHero.z)) / scale;
  float cover = logo(lp).x;
  float s = sdLogo2(lp);
  float halo = exp(-max(s, 0.0) * 14.0) * (1.0 - cover);
  float outline = exp(-abs(s * scale - 0.02) * 45.0);
  return vec3(cover, halo, outline);
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float inten = clamp(uInt, 0.0, 1.2);
  float drive = 0.3 + 0.7 * smoothstep(0.15, 0.85, inten);   // how much the beat moves things
  vec3 ro = uCamPos;
  float focal = uFocal * (1.0 - 0.05 * uKick * inten);
  vec3 rd = normalize(uCamM * vec3(p, -focal));
  float fp = 1.0 / (uRes.y * focal);             // world size of a pixel at distance 1
  gCone = fp * 0.8;

  // Light sheet: leaves the big logo on the downbeat, reaches us on the next
  float D = uHero.x;
  float sheetDz = (D + 1.0) * (1.0 - uBar);
  float sheetZ = ro.z - sheetDz;
  float sheetI = uMat.w * smoothstep(0.4, 5.0, sheetDz) * drive * (0.8 + 0.5 * uMid + 1.5 * uDrop) * stands(sheetDz);

  // ---- march ----
  float t = 0.05, glow = 0.0, sglow = 0.0;
  vec3 id = vec3(0.0), ql = vec3(0.0);
  float sc = 1.0, mat = 0.0, ds = 1e3, wb = 0.0;
  bool hit = false;
  float tMax = 75.0;
  for (int i = 0; i < 120; i++) {
    vec3 pos = ro + rd * t;
    float d = map(pos, id, ql, sc, mat, ds, wb);
    float nearG = exp(-max(ds, 0.0) * 6.0);
    glow += nearG;
    sglow += nearG * exp(-abs(pos.z - sheetZ) * 0.8);
    if (ds < 0.0008 + 0.6 * fp * t) { hit = true; break; }
    // past this depth in a wall every surface has faded out (depthFade below): stop here, where the crystal
    // stands (nearer than its front the walls are gone: look on through them)
    if (wb > 8.0 && ro.z - pos.z > uGone.x) break;
    t += d * 0.92;
    if (t > tMax) break;
  }
  // a hit, the far plane, or as far as the steps (or the wall's depths) let us see
  float tEnd = min(t, tMax);

  // ---- fog: deep colour in the walls, the big logo's light down the middle ----
  vec3 heroPos = vec3(0.0, uHero.z, ro.z - D);
  vec3 heroDir = normalize(heroPos - ro);
  float lobe = max(dot(rd, heroDir), 0.0);
  vec3 fogC = uFogCol * (0.02 + 0.02 * uBass) * (0.35 + 0.65 * lobe * lobe)
            + uHeroCol * (pow(lobe, 40.0) * 0.05 + pow(lobe, 400.0) * 0.1) * (0.8 + 0.2 * uBeat);
  float sigma = uMat.z * (1.0 + 0.2 * uBass);

  vec3 col = vec3(0.0);
  if (hit) {
    vec3 pos = ro + rd * t;
    float behind = sheetZ - pos.z;           // > 0: the sheet has passed this point
    float sheetLit = (behind > 0.0 ? exp(-behind * 0.5) : exp(behind * 3.0)) * sheetI;
    float wdep = sdBore(pos);
    float wallK = exp(-max(wdep, 0.0) * 0.45);           // the bore's own surface is lit, the depths fall dark
    float depthFade = 1.0 - smoothstep(5.5, 8.0, wdep);  // and by the march's cut-off at 8 nothing is left
    if (mat > 0.5) {
      // a rail: dark metal carrying pulses of light toward us, two to a bar
      vec2 rc = railCentre(pos.xy);
      float hr = hash21(rc * 0.37);
      vec2 rv = pos.xy - rc;
      vec3 n = vec3(dot(rv, rv) > 1e-12 ? normalize(rv) : vec2(0.0, 1.0), 0.0);   // never normalize(0)
      float thin = RAIL_R / max(RAIL_R, gCone * t);
      float u = fract(pos.z / (PZ / 24.0) - uB64 * 0.5 + hr);
      float pulse = pow(u, 16.0) * 3.5 + pow(u, 3.0) * 0.2;
      float spec = pow(max(dot(reflect(rd, n), heroDir), 0.0), 10.0);
      col = uFogCol * 0.03 + uHeroCol * spec * 0.3;
      col += uRimCol * (pulse * drive * (0.7 + 0.6 * uKick * inten) + sheetLit * 1.6 + 0.08) * wallK;
      col *= thin;
    } else {
      vec3 n = calcNormal(pos);
      float h = cellHash(id);
      float fpl = fp * t / (max(sc, 0.05) * LS);   // pixel size in the logo's own units
      float s2 = sdLogo2(ql.xy);
      float face = smoothstep(TH - 0.03, TH - 0.005, abs(ql.z));
      // neon inlay round the letters (anti-aliased, energy kept as it thins)
      float lw = 0.006;
      float dd = abs(s2 + 0.024);
      float aa = max(fpl * 0.7, 1e-4);
      float inlay = exp(-dd * dd / (lw * lw + aa * aa)) * lw / sqrt(lw * lw + aa * aa) * face;
      // logos that flash on the beat, and the ones growing out of the bore wall
      float blink = step(0.955, hash21(id.xy * 1.7 + mod(id.z, 64.0) * 3.1 + floor(uB64))) * uBeat;
      float birth = sc * (1.0 - sc) * 4.0;
      // burning away at the crystal's front (its own exit, or its entrance backwards): 0 while it simply plays
      float st = stands(ro.z - id.z * CELL.z * LS - h * uGone.z);
      float burn = st * (1.0 - st) * 4.0;
      // fine scanlines on the faces, faded out before they alias
      float scan = 0.7 + 0.3 * cos(ql.y * TAU * 30.0) * (1.0 - smoothstep(0.004, 0.012, fpl));
      // polished black: studio lights, the big logo in the sides, the sheet in the faces
      float ndv = clamp(dot(n, -rd), 0.0, 1.0);
      float fres = 0.18 + 0.82 * pow(1.0 - ndv, 5.0);
      vec3 r = reflect(rd, n);
      vec3 refl = studio(r) * (0.2 + 0.8 * wallK) * (0.75 + 0.35 * uBeat);
      float thr = abs(r.z) > 0.05 ? (heroPos.z - pos.z) / r.z : -1.0;
      if (thr > 0.0) {                          // the reflected ray reaches the big logo's plane, from either side
        vec3 H = heroAt(pos.xy + r.xy * thr, uHero.y);
        refl += uHeroCol * (H.x * 1.4 + H.y * 0.4) + uHeroCol * pow(max(dot(r, normalize(heroPos - pos)), 0.0), 20.0) * 0.5;
      }
      if (r.z > 0.05 && behind > 0.0) {
        float ts = behind / r.z;
        refl += uRimCol * sheetPattern(pos.xy + r.xy * ts, sheetZ) * sheetI * 0.7 * exp(-ts * 0.12);
      }
      col = uFaceCol * (0.006 + uMat.x * 0.22 * scan * face * wallK) + refl * fres * mix(0.4, 1.0, uMat.y);
      // the big logo rims every side that faces it
      col += uHeroCol * max(dot(n, normalize(heroPos - pos)), 0.0) * 0.2 * (1.0 - face) * wallK;
      col += mix(uFaceCol, uRimCol, 0.6) * sheetLit * (0.1 + 0.5 * face) * scan * (0.3 + 0.7 * wallK);
      float rimK = (0.6 + 1.0 * uKick * inten + 0.25 * uBeat + 1.2 * uDrop) * drive;
      col += uRimCol * inlay * (2.8 * rimK * (0.1 + 0.9 * wallK) + 2.2 * sheetLit + 2.0 * birth);
      col += uHeroCol * blink * face * 0.8 * scan;
      col += mix(uRimCol, uHeroCol, 0.5) * burn * (0.5 * face * scan + 4.0 * inlay);
      col *= 0.6 + 0.4 * smoothstep(0.0, 0.3, mapS(pos + n * 0.3));
    }
    col *= depthFade;
  }

  // ---- fog over what we hit ----
  float T = exp(-sigma * tEnd);
  col = col * T + fogC * (1.0 - T);

  // ---- the big logo, with echoes behind it that only parallax reveals ----
  float heroCov = 0.0;   // how much of this pixel the big logo covers (it hides what is behind it)
  if (rd.z < -0.02) {
    float th = D / -rd.z;
    if (th < tEnd) {
      float scale = uHero.y * (1.0 + 0.02 * uKick * inten);
      vec3 H = heroAt(ro.xy + rd.xy * th, scale);
      float Th = exp(-sigma * th * 0.5);
      vec2 lp = (ro.xy + rd.xy * th - vec2(0.0, uHero.z)) / scale;
      float shimmer = 0.85 + 0.15 * sin(lp.x * 9.0 - uTime * 1.7 + sin(lp.y * 20.0 + uTime));
      float lines = 0.84 + 0.16 * cos(lp.y * 95.0 + uTime * 2.0);
      float breath = (1.0 - drive) * 0.15 * sin(uTime * 0.9);
      float emit = 0.7 + breath + 0.3 * uKick * inten + 0.15 * uBeat + 0.7 * uDrop + 0.35 * exp(-uBar * 14.0) * drive;
      float hot = 1.0 - smoothstep(0.0, 0.7, length(lp * vec2(0.8, 3.2)));
      vec3 core = (uHeroCol * (0.75 + 0.25 * shimmer) + vec3(0.8) * hot * 0.3) * emit * lines;
      vec3 echo = vec3(0.0);
      for (int k = 1; k <= 5; k++) {
        float dk = D + float(k) * uHero.w * (1.0 + 0.7 * uKick * inten);
        float tk = dk / -rd.z;
        if (tk < tEnd) {
          vec3 E = heroAt(ro.xy + rd.xy * tk, scale * dk / D);
          echo += mix(uHeroCol, uRimCol, float(k) / 5.0) * (E.x * 0.12 + E.z * 0.9) * (1.0 - float(k) / 6.5);
        }
      }
      heroCov = H.x;
      col *= 1.0 - H.x * 0.95;
      col += (core * H.x + mix(uRimCol, uHeroCol, 0.3) * H.z * (1.5 + 0.8 * uKick * inten + 0.4 * uBeat)) * Th;
      col += echo * (1.0 - H.x) * Th * 0.5;
      col += uHeroCol * H.y * (0.2 + 0.15 * uBass + 0.2 * uKick * inten) * Th;
    }
  }

  // ---- light sheet in the air ----
  if (rd.z < -0.02) {
    float ts = sheetDz / -rd.z;
    if (ts < tEnd) col += uRimCol * sheetPattern(ro.xy + rd.xy * ts, sheetZ) * sheetI * 0.5 * exp(-sigma * ts);
  }
  // ---- its own move: the crystal's front is a sheet of light of its own, carrying the crystal off toward the
  // big logo (its exit) or building it on its way to us (its entrance). Behind us while it simply plays ----
  float zF = uGone.x + 0.5 * uGone.y;
  if (zF > 0.0 && rd.z < -0.02) {
    float tf = zF / -rd.z;
    if (tf < tEnd) col += mix(uRimCol, uHeroCol, 0.35) * sheetPattern(ro.xy + rd.xy * tf, ro.z - zF) * (0.8 + 0.8 * drive) * smoothstep(0.0, 6.0, zF)
                        * exp(-sigma * tf) * (zF > D ? 1.0 - heroCov : 1.0);   // behind the big logo: hidden by it
  }
  // a faint haze round the logos, lit up where the sheet is
  col += mix(uFogCol, uRimCol, 0.4) * glow * 0.0005 * drive;
  col += uRimCol * sglow * 0.025 * sheetI;

  // ---- light from the big logo: rays fanning through the chamber, and an anamorphic streak ----
  vec3 hv = transpose(uCamM) * (heroPos - ro);
  if (hv.z < -1.0) {
    vec2 sp = hv.xy * focal / -hv.z;
    vec2 dv = p - sp;
    float rr = length(dv);
    if (rr > 0.05) {                             // the rays start here: atan never sees (0, 0)
      float ang = atan(dv.y, dv.x) / TAU * 56.0 + uTime * 0.25;
      float a0 = floor(ang);
      float ray = mix(hash11(mod(a0, 56.0)), hash11(mod(a0 + 1.0, 56.0)), smoothstep(0.0, 1.0, fract(ang)));
      ray = pow(ray, 3.0) * smoothstep(0.05, 0.18, rr) * exp(-rr * 2.6);
      float open = smoothstep(9.0, 22.0, tEnd);  // the rays only show where we look into the chamber
      col += uHeroCol * ray * open * (0.07 + 0.06 * uBass + 0.08 * uKick * inten);
    }
    float streak = exp(-abs(p.y - sp.y) * 160.0) * exp(-abs(p.x - sp.x) * 1.4);
    col += mix(uHeroCol, uRimCol, 0.4) * streak * (0.12 + 0.3 * uKick * inten + 0.4 * uDrop);
  }

  // ---- dust: specks on planes we fly through ----
  float dustK = 0.5 + 0.9 * uHigh + 0.6 * uBeat;
  float S = PZ / 160.0;
  for (int k = 0; k < 6; k++) {
    float zi = floor(ro.z / S) - float(k);
    float zk = zi * S;
    float tk = (ro.z - zk) / max(-rd.z, 1e-3);
    if (rd.z < -0.02 && tk > 0.3 && tk < tEnd) {
      float zh = mod(zi, 160.0);
      vec2 xy = (ro.xy + rd.xy * tk) * 1.1 + vec2(zh * 17.3, zh * 3.7);
      vec2 cid = floor(xy);
      float hh = hash21(cid + zh * 0.61);
      vec2 pt = cid + vec2(hh, fract(hh * 13.7)) * 0.8 + 0.1;
      float r2 = dot(xy - pt, xy - pt);
      float px = fp * tk * 1.1;
      float sz = 0.0003 + px * px;
      float spark = 0.0003 / sz * exp(-r2 / sz) * step(0.7, hh);
      float tw = 0.5 + 0.5 * sin(hh * 40.0 + uTime * (2.0 + hh * 3.0));
      float fadeFar = 1.0 - smoothstep(4.0, 6.0, (ro.z - zk) / S);   // the farthest plane fades in, never pops
      col += mix(uRimCol, uHeroCol, fract(hh * 7.0)) * spark * tw * dustK * smoothstep(0.3, 1.5, tk) * fadeFar * exp(-sigma * tk);
    }
  }

  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

/** One look of the lattice; the scene glides between them on each phrase. */
interface Look {
  bore: [number, number, number, number]; // half w, half h, corner radius, wall softness (world units)
  cam: [number, number, number, number];  // x, y, drift x, drift y
  roll: [number, number];                 // base, swing (radians)
  focal: number;
  mat: [number, number, number, number];  // lightbox, gloss, fog density, sheet
  hero: [number, number, number, number]; // distance, half width, centre y, echo spacing
  // colour routing: weights of palette a, b, c
  rim: [number, number, number];
  heroC: [number, number, number];
  fog: [number, number, number];
  face: [number, number, number];
  yaw: number;
}

const LOOKS: Look[] = [
  { // round bore, neon in b, the big logo in a
    bore: [3.8, 3.8, 3.8, 2.6], cam: [0, 0, 0.7, 0.5], roll: [0, 0.22], focal: 1.15,
    mat: [0.0, 0.7, 0.042, 1.0], hero: [13, 3.7, 0, 0.9],
    rim: [0, 1, 0], heroC: [1, 0, 0], fog: [0, 0.25, 0.75], face: [0, 0.3, 0.7], yaw: 0.0,
  },
  { // avenue: a wide low slot, the logo ahead like a rising sun
    bore: [10, 2.4, 1.2, 3.0], cam: [0, -0.5, 2.2, 0.25], roll: [0, 0.08], focal: 1.05,
    mat: [0.2, 0.9, 0.036, 1.1], hero: [14, 4.2, 0.4, 1.1],
    rim: [1, 0, 0], heroC: [0.3, 0.7, 0], fog: [0, 0.6, 0.4], face: [0, 0.5, 0.5], yaw: 0.25,
  },
  { // canyon: tall walls left and right, lit faces turned toward us
    bore: [3.9, 10, 1.2, 2.4], cam: [0.5, 0.4, 0.7, 1.8], roll: [0.06, 0.12], focal: 1.2,
    mat: [0.6, 0.5, 0.045, 0.9], hero: [12, 3.4, 0.2, 0.8],
    rim: [0.6, 0.4, 0], heroC: [0.15, 0.85, 0], fog: [0, 0.2, 0.8], face: [0, 0.2, 0.8], yaw: 0.55,
  },
  { // drift: a tighter bore, the camera off the axis and rolling
    bore: [3.4, 3.4, 3.4, 3.0], cam: [0.7, 0.4, 0.8, 0.6], roll: [-0.06, 0.22], focal: 1.0,
    mat: [0.1, 0.8, 0.05, 1.2], hero: [11, 2.9, 0, 1.0],
    rim: [0.3, 0.7, 0], heroC: [1, 0, 0], fog: [0.1, 0.1, 0.8], face: [0.2, 0.2, 0.6], yaw: -0.35,
  },
];

function lookVec(l: Look): number[] {
  return [
    ...l.bore, ...l.cam, ...l.roll, l.focal, ...l.mat, ...l.hero,
    ...l.rim, ...l.heroC, ...l.fog, ...l.face, l.yaw,
  ];
}
const LOOK_VECS = LOOKS.map(lookVec);
const NP = LOOK_VECS[0].length;

/** out = the palette's three live colours, mixed by the weights at c[i..i+2]. */
function route(out: THREE.Color, f: Frame, c: Float32Array, i: number): void {
  const a = f.colors.a, b = f.colors.b, d = f.colors.c;
  out.setRGB(
    a.r * c[i] + b.r * c[i + 1] + d.r * c[i + 2],
    a.g * c[i] + b.g * c[i + 1] + d.g * c[i + 2],
    a.b * c[i] + b.b * c[i + 1] + d.b * c[i + 2],
  );
}

function finite(x: number, fallback: number): number {
  return typeof x === 'number' && isFinite(x) ? x : fallback;
}

function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}

class LatticeScene extends ShaderScene {
  /**
   * Its own exit and entrance (transitions-interface.md), all one move of its own world: the crystal's front.
   * At a breakdown the lattice falls away from us toward the big logo until the logo hangs alone in its haze
   * (calm, for the fade). Coming back with the kick or at a phrase it builds out of that haze toward us; on a
   * drop it slams into being within the beat. Moving on in steady music: into the tunnel's middle and out.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
  };
  private cur = new Float32Array(NP);
  private look = -1;
  private seedLook = 0;
  private envRot = 0;
  private envTarget = 0;
  private uCamPos = { value: new THREE.Vector3() };
  private uCamM = { value: new THREE.Matrix3() };
  private uFocal = { value: 1.1 };
  private uBore = { value: new THREE.Vector4() };
  private uHero = { value: new THREE.Vector4() };
  private uMat = { value: new THREE.Vector4() };
  private uRimCol = { value: new THREE.Color() };
  private uHeroCol = { value: new THREE.Color() };
  private uFogCol = { value: new THREE.Color() };
  private uFaceCol = { value: new THREE.Color() };
  private uYaw = { value: 0 };
  private uEnvRot = { value: 0 };
  private uB64 = { value: 0 };
  private uGone = { value: new THREE.Vector3(FRONT_REST, FRONT_BAND, FRONT_JIT) }; // sound before the first update()
  private fw = new THREE.Vector3();
  private rt = new THREE.Vector3();
  private up = new THREE.Vector3();
  private tmp = new THREE.Vector3();

  constructor() {
    super('Lattice', 'peak', 1.0, FRAG);
    Object.assign(this.material.uniforms, {
      uCamPos: this.uCamPos, uCamM: this.uCamM, uFocal: this.uFocal, uBore: this.uBore, uHero: this.uHero,
      uMat: this.uMat, uRimCol: this.uRimCol, uHeroCol: this.uHeroCol, uFogCol: this.uFogCol, uFaceCol: this.uFaceCol,
      uYaw: this.uYaw, uEnvRot: this.uEnvRot, uB64: this.uB64, uGone: this.uGone,
    });
    this.cur.set(LOOK_VECS[0]);
  }

  enter(): void {
    super.enter();
    this.seedLook = Math.floor(Math.random() * LOOKS.length);
    this.look = -1; // snap to the first look on the next update
  }

  update(f: Frame): void {
    const a = f.audio;
    const dt = Math.max(0, Math.min(0.25, finite(f.dt, 0)));
    const variant = Math.floor(finite(f.variant, 0));
    const look = (((variant + this.seedLook) % LOOKS.length) + LOOKS.length) % LOOKS.length;
    const target = LOOK_VECS[look];
    if (this.look < 0) this.cur.set(target);
    this.look = look;
    // glide to the look over a couple of beats
    const k = 1 - Math.exp(-dt * 1.6);
    for (let i = 0; i < NP; i++) this.cur[i] += (target[i] - this.cur[i]) * k;
    const c = this.cur;

    // Its own move: how much of the crystal has fallen away (its own exit, or its own entrance played
    // backwards). 0 while no own move plays, so the picture is exactly the usual one at exit 0 and arrive 1.
    // Everything it moves is a pure function of it, so a change that runs backwards undoes itself.
    const gone = !f.own ? 0 : clamp01(f.exit > 0 ? finite(f.exit, 0) : 1 - finite(f.arrive, 1));
    const slam = f.own === true && f.moment === 'drop';
    // an exponential path: the walls near us (big on screen) go gently, the far tunnel (small, in the fog) quickly,
    // so the mouth of the tunnel seems to draw away from us at an even pace. On a drop a straight one: the far
    // tunnel forms first and the walls round us slam in at the end of the beat.
    const ge = slam ? gone * DROP_FROM : (Math.exp(FRONT_K * gone) - 1) / (Math.exp(FRONT_K) - 1);
    this.uGone.value.set(FRONT_REST + (FRONT_FAR - FRONT_REST) * ge, FRONT_BAND, FRONT_JIT);
    // on a drop: hurled down the forming tunnel, its walls closing in, both landing on the next kick
    const hurl = slam ? gone * gone : 0;

    // Journey: the shared journey() (live beat phase) in double precision, wrapped to the world's period
    const inten = a ? Math.max(0, Math.min(1, finite(a.intensity, 0.6))) : 0.6;
    // The music's own beat (not the scene's, which starts wherever between two beats the scene began):
    // the shove lands on the kick, and every beat pattern in the shader steps with the music.
    const sceneBeats = finite(f.beats, 0);
    const beats = a ? finite(a.beatPos, sceneBeats) : sceneBeats;
    const fb = a ? Math.max(0, Math.min(1, finite(a.beatPhase, beats - Math.floor(beats)))) : beats - Math.floor(beats);
    const j = finite(f.travel, 0) + (1 - Math.pow(1 - fb, 3) - fb) * inten;
    const z = -((((j * SPEED - HURL * hurl) % PERIOD_Z) + PERIOD_Z) % PERIOD_Z);
    this.uB64.value = ((beats % 64) + 64) % 64; // small, so beat phases stay exact over hours

    const t = finite(f.t, 0);
    const cx = c[4] + c[6] * Math.sin(t * 0.23) + 0.25 * Math.sin(t * 0.71);
    const cy = c[5] + c[7] * Math.sin(t * 0.17 + 1.3) + 0.15 * Math.sin(t * 0.53);
    this.uCamPos.value.set(cx, cy, z);

    // Look at the big logo, with a slow wander; roll on top
    const D = c[15];
    this.fw.set(-cx * 0.55 + 0.6 * Math.sin(t * 0.13), c[17] - cy * 0.55 + 0.35 * Math.sin(t * 0.19), -D).normalize();
    const roll = c[8] + c[9] * Math.sin(t * 0.11 + 0.4);
    this.tmp.set(Math.sin(roll), Math.cos(roll), 0);
    this.rt.crossVectors(this.fw, this.tmp).normalize();
    this.up.crossVectors(this.rt, this.fw).normalize();
    // columns: right, up, back (the camera looks down -back)
    this.uCamM.value.set(
      this.rt.x, this.up.x, -this.fw.x,
      this.rt.y, this.up.y, -this.fw.y,
      this.rt.z, this.up.z, -this.fw.z,
    );
    this.uFocal.value = c[10];
    this.uBore.value.set(c[0] + SLAM * hurl, c[1] + SLAM * hurl, c[2] + SLAM * hurl, c[3]);
    this.uMat.value.set(c[11], c[12], c[13], c[14]);
    this.uHero.value.set(c[15], c[16], c[17], c[18]);

    // The studio lights drift, and swing round on every kick
    if (a && a.onKick) this.envTarget += 0.55 * Math.max(0.3, inten);
    this.envTarget += dt * 0.08;
    this.envRot += (this.envTarget - this.envRot) * (1 - Math.exp(-dt * 7));
    if (this.envTarget > 100) { this.envTarget -= 32 * Math.PI; this.envRot -= 32 * Math.PI; }
    this.uEnvRot.value = this.envRot;

    if (f.colors) {
      route(this.uRimCol.value, f, c, 19);
      route(this.uHeroCol.value, f, c, 22);
      route(this.uFogCol.value, f, c, 25);
      route(this.uFaceCol.value, f, c, 28);
    }
    this.uYaw.value = c[31];
  }
}

/** Raymarched lattice of solid logos with a bore through it and a big logo ahead. */
export function lattice(): ShaderScene {
  return new LatticeScene();
}
