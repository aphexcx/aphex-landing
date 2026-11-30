// Fractal Pyramid: ported from 'fractal pyramid' by bradjamesgrant,
// shadertoy.com/view/tsXBzS ("Creating multiple shapes with one SDF
// evaluation by repeatedly rotating and folding space").
//
// The port keeps the original's map (eight turns and folds of space, one
// octahedron), its glow-accumulating raymarch and its orbiting camera. What
// is added: the page's beat drives the folding (a turn on every beat, a new
// symmetry every phrase, a burst on the drop), the camera orbit follows the
// journey, the glow takes the live palette, and the Aphex logo hangs solid at
// the centre of the fold, always facing the room, lit by the swarm.

import * as THREE from 'three';
import { Frame, Moves, ShaderScene } from '../scene';

const FRAG = /* glsl */ `
uniform sampler2D uSdf;
uniform vec4 uRot;      // cos, sin of the two turns of every fold (the original's t and t*1.89)
uniform vec3 uSym;      // x fold offset (0.5), y glow gain, z crystal size
uniform vec4 uCam;      // x orbit angle, y distance, z height, w roll
uniform float uPulse;   // eased kick
uniform float uRoute;   // colour routing: 0 = secondary at the heart, 1 = primary at the heart
uniform vec2 uTilt;     // the logo's small turn (yaw, pitch), so its depth shows
// Its own exit and entrance (the fold): how much of each of the eight folds is done (all 1 while it simply
// plays), and how much of the heart's light the crystal has taken in (0 while it simply plays)
uniform float uFoldW[8];
uniform float uHeart;
uniform float uGem;     // the size of the one crystal growing out of the heart (0 while it simply plays)

const float LW = 3.1;   // logo half width, world units
const float LT = 0.09;  // logo half thickness, logo units

// ---- ported: the original's palette, in the live colours ----
vec3 palette(float d) {
  vec3 inner = mix(uColB, mix(uColA, uColB, 0.3), uRoute);
  vec3 outer = mix(mix(uColC, uColA, 0.25), uColC, uRoute);
  return mix(inner, outer, clamp(d, 0.0, 1.0));
}

// ---- ported: rotate and fold space eight times, one octahedron ----
float mapFold(vec3 p) {
  mat2 uR1 = mat2(uRot.x, -uRot.y, uRot.y, uRot.x); // = the original's p * mat2(c, s, -s, c)
  mat2 uR2 = mat2(uRot.z, -uRot.w, uRot.w, uRot.z);
  for (int i = 0; i < 8; ++i) {
    p.xz = uR1 * p.xz;
    p.xy = uR2 * p.xy;
    p.xz = abs(p.xz);
    p.xz -= uSym.x * uFoldW[i];
  }
  return dot(sign(p), p) / 5.0;
}

// The fold and (its own move) the one crystal, for the readers that come to the crystal from outside it (the march
// from the camera, the normal at a hit). The logo's mirror starts inside the crystal: it reads the fold alone.
float mapF(vec3 p) {
  float d = mapFold(p);
  // the crystal: a true bound to its faces, so the march meets its silhouette cleanly
  if (uGem > 0.0) { vec3 q = abs(p); d = min(d, (q.x + q.y + q.z - uGem) * 0.57735); }
  return d;
}

// ---- the logo: a solid slab cut from the shared SDF, drawn exactly ----
float logo2(vec2 q) {
  vec2 b = vec2(1.0, 0.25);
  vec2 c = clamp(q, -b, b);
  return (texture2D(uSdf, vec2(c.x * 0.5 + 0.5, c.y * 2.0 + 0.5)).r - 0.5) * 0.25 + length(q - c);
}

void main() {
  // ported camera: uv by width, a lens 3 units ahead, orbiting the origin
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.x;
  vec3 ro = vec3(0.0, uCam.z, -uCam.y);
  float co = cos(uCam.x), so = sin(uCam.x);
  ro.xz = mat2(co, so, -so, co) * ro.xz;
  vec3 cf = normalize(-ro);
  vec3 up0 = vec3(sin(uCam.w), cos(uCam.w), 0.0);
  vec3 cs = normalize(cross(up0, cf));   // screen right
  vec3 cu = cross(cf, cs);               // screen up
  vec3 rd = normalize(cf * 3.0 + uv.x * cs + uv.y * cu);

  // The logo faces the room from the heart of the fold, turned a little so
  // its depth shows. It is a slab: front face, back face, side walls.
  float cy = cos(uTilt.x), sy = sin(uTilt.x), cp = cos(uTilt.y), sp = sin(uTilt.y);
  vec3 lx = cy * cs + sy * cf;
  vec3 lz = -sy * cs + cy * cf;
  vec3 ly = cp * cu + sp * lz;
  lz = -sp * cu + cp * lz;
  float dz = dot(rd, lz), oz = dot(ro, lz);
  float tf = (-LT * LW - oz) / dz;
  float tb = (LT * LW - oz) / dz;
  vec3 pf = ro + rd * tf;
  vec2 qf = vec2(dot(pf, lx), dot(pf, ly)) / LW;
  vec3 pb = ro + rd * tb;
  vec2 qb = vec2(dot(pb, lx), dot(pb, ly)) / LW;
  float df = logo2(qf), db = logo2(qb);
  float px = (length(ro) / 3.0) / (uRes.x * LW);   // one pixel, in logo units
  // The solid between the caps is the letter's outline swept from qf to qb: its
  // nearest distance (dsw), and how deep along the wall a ray first meets it (s1).
  // Only where the wall can come within two pixels of the ray: the outline moves
  // at most |qv| over the sweep, so the sweep is never nearer than (df + db - |qv|) / 2.
  vec2 qv = qb - qf;
  float dsw = min(df, db);
  float ssw = df <= db ? 0.0 : 1.0;
  float s1 = df < 0.0 ? 0.0 : 2.0;
  if (df > -px && 0.5 * (df + db - length(qv)) < 2.0 * px) {
    float dPrev = df;
    for (int k = 1; k < 7; k++) {
      float sk = float(k) / 7.0;
      float d = logo2(qf + qv * sk);
      if (d < dsw) { dsw = d; ssw = sk; }
      if (d < 0.0 && dPrev >= 0.0 && s1 > 1.5) s1 = sk + (1.0 / 7.0) * d / (dPrev - d);
      dPrev = d;
    }
    if (db < 0.0 && dPrev >= 0.0 && s1 > 1.5) s1 = 1.0 + (1.0 / 7.0) * db / (dPrev - db);
    // close in on the nearest point (half a pixel at the largest tilt)
    float h = 0.5 / 7.0;
    for (int k = 0; k < 2; k++) {
      float sa = clamp(ssw - h, 0.0, 1.0), sb = clamp(ssw + h, 0.0, 1.0);
      float da = logo2(qf + qv * sa), dc = logo2(qf + qv * sb);
      if (da < dsw) { dsw = da; ssw = sa; }
      if (dc < dsw) { dsw = dc; ssw = sb; }
      h *= 0.5;
    }
  }
  float covF = 1.0 - smoothstep(-px, px, df);
  float cov = max(covF, 1.0 - smoothstep(-px, px, dsw));
  float covS = max(cov - covF, 0.0);
  float dmin = dsw;
  float wallS = s1 < 1.5 ? s1 : ssw;   // 0 at the front edge, 1 at the back

  // ---- ported raymarch, with the glow of the original ----
  float t = 0.0;
  vec3 col = vec3(0.0);
  float hit = 0.0;
  float thr = 0.02 * uSym.z;
  if (cov < 0.999) {
    for (int i = 0; i < 64; i++) {
      vec3 p = ro + rd * t;
      float mF = mapF(p) * 0.5;
      // nothing of the fold stands in front of the letters: near them, the crystals in
      // front thin away smoothly to nothing (a margin round the letters)
      float front = step(t, tf);
      float keep = mix(1.0, smoothstep(0.02, 0.09, dmin), front);
      // the one crystal (its own move) is whole: the letters are drawn over it, no margin thins it
      float mG = uGem > 0.0 ? (abs(p.x) + abs(p.y) + abs(p.z) - uGem) * 0.288675 : 1e9;
      if (mF < thr * keep || mG < thr) { hit = 1.0; break; }
      if (mF > 100.0) break;
      float fade = mix(1.0, 0.15 + 0.85 * smoothstep(0.0, 0.07, dmin), front);
      col += palette(length(p) * 0.1) / (400.0 * max(mF, 0.004)) * fade;
      t += max(mF, (1.0 - keep) * (1.0 - keep) * 0.05);
    }
  }
  // the original wrote its glow straight to the screen: bring it to linear light
  col *= uSym.y;
  col = col / (1.0 + 0.3 * col);
  col = col * col * 0.7;

  float gemCov = 0.0;
  if (hit > 0.5) {
    // ---- a crystal: facets lit from the heart of the fold, a glint on the beat ----
    vec3 p = ro + rd * t;
    vec2 e = vec2(0.003, 0.0);
    vec3 n = vec3(
      mapF(p + e.xyy) - mapF(p - e.xyy),
      mapF(p + e.yxy) - mapF(p - e.yxy),
      mapF(p + e.yyx) - mapF(p - e.yyx));
    n *= inversesqrt(max(dot(n, n), 1e-12));
    vec3 toC = -p * inversesqrt(max(dot(p, p), 1e-12));
    float lit = max(dot(n, toC), 0.0);
    float gl = pow(max(dot(reflect(rd, n), toC), 0.0), 16.0);
    vec3 cc = palette(length(p) * 0.1);
    float key = max(dot(n, normalize(cu * 0.7 - cf * 0.7 + cs * 0.2)), 0.0);
    col = col * 0.7 + cc * lit * 0.6 + mix(cc, uColA, 0.5) * key * key * 0.35
        + mix(uColA, vec3(1.0), 0.3) * gl * (0.5 + 1.5 * uBeat + 2.0 * uDrop);
    // the one crystal (its own exit and entrance): polished black like the logo's face, neon on its edges
    if (uGem > 0.0) {
      vec3 qa = abs(p);
      // the march stops on it within thr / 0.29 of its faces: the crystal's own band
      float onGem = 1.0 - smoothstep(uGem + 6.0 * thr, uGem + 12.0 * thr, qa.x + qa.y + qa.z);
      float ed = min(min(qa.x, qa.y), qa.z);
      // its edges glow, and pass behind the logo (they fade out round the logo's box, not along each letter)
      float box = length(max(abs(qf) - vec2(1.0, 0.25), 0.0));
      float edge = (1.0 - smoothstep(0.0, 0.025 * uGem + 0.025, ed)) * smoothstep(0.0, 0.14, box);
      float fr = clamp(1.0 - abs(dot(n, rd)), 0.0, 1.0);
      // the heart's light, held inside: faint through the faces that face the room
      vec3 glass = (uColC * 0.02 + palette(0.35) * (0.01 + 0.25 * fr * fr * fr) + cc * key * key * 0.05
                   + palette(0.15) * (1.0 - fr) * (1.0 - fr) * 0.07 * uHeart) * min(uSym.y, 1.0)
                 + mix(uColA, vec3(1.0), 0.2) * edge * (1.0 + 0.5 * uBeat) * clamp(uSym.y * 1.3, 0.5, 1.0);
      col = mix(col, glass, onGem);
      gemCov = onGem;
    }
  } else if (cov < 0.999) {
    // ---- far behind: a slow nebula and a few stars (not under the solid letters) ----
    vec2 hz = dot(rd.xz, rd.xz) > 1e-12 ? rd.xz : vec2(1.0, 0.0);
    // round the sky with no seam: a whole number of cells per turn, the cells wrapped
    float az = atan(hz.y, hz.x) / TAU + 0.5;
    float el = asin(clamp(rd.y, -1.0, 1.0));
    vec2 np = vec2(az * 32.0 + uTime * 0.01, el * 7.0);
    float per = 32.0;
    float nb = 0.0, amp = 0.55;
    for (int o = 0; o < 3; o++) {
      vec2 i0 = floor(np), f0 = fract(np);
      f0 = f0 * f0 * (3.0 - 2.0 * f0);
      float xa = mod(i0.x, per), xb = mod(i0.x + 1.0, per);
      nb += amp * mix(mix(hash21(vec2(xa, i0.y)), hash21(vec2(xb, i0.y)), f0.x),
                      mix(hash21(vec2(xa, i0.y + 1.0)), hash21(vec2(xb, i0.y + 1.0)), f0.x), f0.y);
      np = np * 2.0 + vec2(0.0, 3.1); per *= 2.0; amp *= 0.5;
    }
    nb = smoothstep(0.35, 0.95, nb);
    col += mix(uColC, uColB, nb) * nb * nb * 0.08 * (0.7 + 0.3 * uBass);
    vec2 sq = vec2(az * 960.0, el * 150.0);
    vec2 id = floor(sq);
    id.x = mod(id.x, 960.0);
    vec2 fs = fract(sq) - 0.5;
    float h = hash21(id);
    vec2 o = vec2(hash21(id + 3.1), hash21(id + 7.7)) - 0.5;
    float star = (1.0 - smoothstep(0.0, 0.12, length(fs - o * 0.6))) * step(0.975, h);
    col += mix(uColA, vec3(1.0), 0.5) * star * (0.12 + 0.1 * sin(uTime * 2.0 + h * 50.0) + 0.25 * uHigh);
  }

  // ---- the heart's light, breaking round the letters (not under the solid letters) ----
  if (cov < 0.999) {
    float occ = 0.0;
    float jit = hash21(gl_FragCoord.xy + fract(uTime) * 7.0);
    for (int k = 0; k < 12; k++) {
      float fk = (float(k) + jit) / 12.0;
      vec2 s2 = uv * (1.0 - fk * 0.9);
      vec3 r2 = normalize(cf * 3.0 + s2.x * cs + s2.y * cu);
      vec3 p2 = ro + r2 * (-oz / dot(r2, lz));
      occ += step(logo2(vec2(dot(p2, lx), dot(p2, ly)) / LW), 0.0);
    }
    float open = 1.0 - occ / 12.0;
    float r = length(uv);
    vec2 au = r > 1e-6 ? uv : vec2(1.0, 0.0);   // the centre pixel at odd sizes: uv is exactly 0
    float ang = atan(au.y, au.x);
    float streak = 0.55 + 0.45 * sin(ang * 31.0 + sin(ang * 5.0 + uTime * 0.4) * 3.0);
    float fall = 0.008 / (0.008 + r * r * 5.0);
    // (its own move: the crystal takes the heart's light in, so it shines less round it, and not through its faces)
    col += mix(uColA, palette(0.15), 0.5) * open * streak * fall * (0.2 + 0.25 * uBeat + 0.2 * uInt)
         * (1.0 - gemCov) * (1.0 - 0.75 * uHeart);
  }

  // a dark aura round the letters keeps them readable on the brightest glow
  col *= mix(0.28, 1.0, smoothstep(0.0, 0.1, dmin));

  // ---- the logo ----
  if (cov > 0.0) {
    // bevel: the face tips outward in the last sliver before each edge
    vec2 e = vec2(0.004, 0.0);
    vec2 g = vec2(logo2(qf + e.xy) - logo2(qf - e.xy), logo2(qf + e.yx) - logo2(qf - e.yx)) / (2.0 * e.x);
    float bev = smoothstep(-0.022, 0.0, df);
    vec3 nl = normalize(vec3(g * bev * 1.8, -1.0));
    vec3 n = normalize(nl.x * lx + nl.y * ly + nl.z * lz);
    float fr = clamp(1.0 - dot(-rd, n), 0.0, 1.0);
    float fres = fr * fr * fr;
    // polished black face: a sheen of the swarm's colour, brighter toward the top
    vec3 face = vec3(0.006) + palette(0.15 + 0.6 * (0.5 - qf.y)) * (0.03 + 0.1 * smoothstep(-0.25, 0.25, qf.y));
    face += palette(0.25) * (bev * 1.3 + fres * 0.6) * (0.7 + 0.5 * uBeat);
    // neon inlay just inside each edge
    float w = 0.008 + px;
    float inl = 1.0 - smoothstep(w * 0.3, w, abs(df + 0.016));
    face += mix(uColA, vec3(1.0), 0.2) * inl * (1.6 + 1.6 * uPulse + 0.6 * uBass);
    // a highlight sweeping across with the bar
    float sweep = fract(uBar) * 3.2 - 1.1;
    float band = 1.0 - smoothstep(0.0, 0.12, abs(qf.x * 0.5 + qf.y * 0.9 - sweep));
    face += mix(uColA, vec3(1.0), 0.4) * band * (0.25 + 0.5 * uInt) * (1.0 - bev * 0.5);
    face += uColB * (0.5 + 0.5 * sin(qf.y * 420.0)) * 0.02;
    // the black face is a mirror: the swarm's glow, seen in it
    if (covF > 0.01) {
      vec3 rr = reflect(rd, n);
      float rt = 0.05;
      vec3 rg = vec3(0.0);
      for (int k = 0; k < 18; k++) {
        vec3 p3 = pf + rr * rt;
        float m3 = mapFold(p3) * 0.5;   // from inside the crystal: the swarm alone (mapF's comment)
        rg += palette(length(p3) * 0.1) / (400.0 * max(m3, 0.01));
        rt += max(m3, 0.03);
        if (rt > 30.0) break;
      }
      rg *= uSym.y;
      rg = rg / (1.0 + 0.3 * rg);
      face += mix(uColC, rg, 0.5) * rg * 0.7 * (0.12 + 0.35 * fres);
    }
    // side walls: lit hard by the swarm behind
    float along = clamp(wallS, 0.0, 1.0);
    vec3 side = palette(0.2 + 0.3 * along) * (0.5 + 0.45 * uBeat + 0.4 * uPulse) * (0.6 + 0.4 * along);
    vec3 lcol = (face * covF + side * covS) / max(cov, 1e-4);
    col = mix(col, lcol, cov);
  }
  // the logo's own soft halo
  col += uColA * logo(qf).y * 0.18 * (1.0 - cov) * (0.6 + 0.6 * uPulse);

  gl_FragColor = vec4(col, 1.0);
}`;

/** One look per phrase: a fold symmetry, a camera and a colour routing. */
interface Look {
  ratio: number;  // the second turn per first turn (the original's 1.89)
  offset: number; // how far each fold moves space (the original's 0.5)
  dist: number;   // camera distance (the original's 50)
  height: number; // camera height
  dir: number;    // orbit direction
  route: number;  // colour routing
}

// In turn, one per phrase. The first is the original's.
const LOOKS: Look[] = [
  { ratio: 1.89, offset: 0.5, dist: 50, height: 0, dir: 1, route: 0 },
  { ratio: 1.0, offset: 0.55, dist: 42, height: 13, dir: -1, route: 1 },
  { ratio: 2.62, offset: 0.46, dist: 36, height: -6, dir: 1, route: 0 },
  { ratio: 1.41, offset: 0.6, dist: 46, height: 6, dir: -1, route: 1 },
];

/** 0..1, and 0 for NaN. */
function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }
function luma(c: THREE.Color): number { return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }
function smooth(x: number): number { return x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x); }
function ease3(x: number): number { return 1 - Math.pow(1 - x, 3); }
const TAU = Math.PI * 2;

// Its own exit and entrance (transitions-interface.md): THE FOLD. Leaving, the eight folds come undone, the last
// first, and the swarm falls back into the one crystal it was folded out of: a double pyramid of polished black
// with neon edges, like the logo's own face, grown out of the heart behind the logo. Coming in, the swarm folds
// itself out of that crystal again: slowly at a breakdown, in three beats when the kick is back, and on a drop in
// one beat, all eight folds bursting open together.
const FOLD_SPAN = 0.7;   // the folds come undone over this share of the move
const FOLD_EDGE = 0.6;   // each fold over at least this many beats of the move
const GEM_FROM = 0.1;    // the crystal grows out of the heart from here...
const GEM_TO = 0.85;     // ...to its full size here
const GEM_SIZE = 0.055;  // its size per unit of camera distance (the same size on screen in every look)

class FractalPyramid extends ShaderScene {
  private uRot = { value: new THREE.Vector4(1, 0, 1, 0) };
  private uSym = { value: new THREE.Vector3(0.5, 1, 1) };
  private uCam = { value: new THREE.Vector4(0, 50, 0, 0) };
  private uPulse = { value: 0 };
  private uRoute = { value: 0 };
  private uTilt = { value: new THREE.Vector2() };
  private uFoldW = { value: [1, 1, 1, 1, 1, 1, 1, 1] };
  private uHeart = { value: 0 };
  private uGem = { value: 0 };
  private fold = 0;       // the first turn (the original's iTime * 0.2)
  private ratioPhase = 0; // the second turn (the original's iTime * 0.2 * 1.89)
  private lastStep = NaN;
  private lookFrom = 0;
  private lookTo = 0;
  private lookMix = 1;
  private variant = NaN;
  private pulse = 0;
  private orbit = 0;
  private lastJr = NaN;

  constructor() {
    super('Fractal Pyramid', 'both', 0.8, FRAG);
    Object.assign(this.material.uniforms, {
      uRot: this.uRot, uSym: this.uSym, uCam: this.uCam, uPulse: this.uPulse, uRoute: this.uRoute, uTilt: this.uTilt,
      uFoldW: this.uFoldW, uHeart: this.uHeart, uGem: this.uGem,
    });
    // Its own exit and entrance (transitions-interface.md): the fold. It folds back into its one crystal when it
    // leaves at a breakdown or when the kick comes back; it unfolds out of it when it comes in at a breakdown (slowly),
    // when the kick is back, and on a drop (in the beat, from the kick: the page's own flash is the bang). At a
    // phrase it names the set's rgb-split both ways: a crystal splits the light into its colours.
    const moves: Moves = {
      exit: { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'rgb-split' },
      arrive: { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'rgb-split' },
    };
    this.moves = moves;
  }

  enter(): void {
    super.enter();
    this.fold = 1.0 + (this.uSeed.value % 13) * 0.37;
    this.ratioPhase = this.fold * LOOKS[0].ratio % TAU;
    this.orbit = (this.uSeed.value % 17) * 0.37;
    this.lastStep = NaN;
    this.lastJr = NaN;
    this.variant = NaN;
    this.lookMix = 1;
    this.pulse = 0;
  }

  /** One property of the look, part way from the last phrase's to this one's. */
  private look(k: keyof Look): number {
    const A = LOOKS[this.lookFrom], B = LOOKS[this.lookTo];
    return A[k] + (B[k] - A[k]) * smooth(this.lookMix);
  }

  update(f: Frame): void {
    const a = f.audio;
    const dt = Math.max(0, Math.min(f.dt || 0, 0.1));
    const inten = a ? Math.max(0, Math.min(1, a.intensity || 0)) : 0.5;
    const bps = a && a.bpm > 0 ? a.bpm / 60 : 2;

    // Phrase: the next look, eased in over two beats
    const variant = f.variant | 0;
    if (variant !== this.variant) {
      const n = LOOKS.length;
      const next = ((variant % n) + n) % n;
      if (isNaN(this.variant)) { this.lookFrom = next; this.lookTo = next; this.lookMix = 1; }
      else { this.lookFrom = this.lookTo; this.lookTo = next; this.lookMix = 0; }
      this.variant = variant;
    }
    this.lookMix = Math.min(1, this.lookMix + dt * bps / 2);

    // Beat: the fold turns a step on every beat (eased), a slow drift between
    // the beat clock itself (f.beats counts from the scene's entry, part way into a beat)
    const beats = a && isFinite(a.beatPos) ? a.beatPos : f.beats || 0;
    const stepNow = Math.floor(beats) + ease3(beats - Math.floor(beats));
    if (isNaN(this.lastStep)) this.lastStep = stepNow;
    let dStep = stepNow - this.lastStep;
    if (dStep < 0 || dStep > 2) dStep = 0;
    this.lastStep = stepNow;
    const dFold = dStep * 0.07 * inten + dt * 0.03;
    // both turns kept small and exact over hours
    this.fold = (this.fold + dFold) % TAU;
    this.ratioPhase = (this.ratioPhase + dFold * this.look('ratio')) % TAU;
    this.uRot.value.set(Math.cos(this.fold), Math.sin(this.fold), Math.cos(this.ratioPhase), Math.sin(this.ratioPhase));

    this.pulse = Math.max(this.pulse * Math.exp(-dt * 6), a ? (a.kick || 0) * inten : 0);
    this.uPulse.value = this.pulse;

    const drop = a ? a.dropFlash || 0 : 0;
    // the glow is as bright in a dark palette as in a light one
    const route = this.look('route');
    const c = f.colors;
    const inner = luma(c.b) + 0.7 * (luma(c.a) - luma(c.b)) * route;
    const outer = luma(c.c) * (1 - 0.25 * (1 - route)) + luma(c.a) * 0.25 * (1 - route);
    const gain = Math.max(0.45, Math.min(1.6, 0.28 / Math.max(0.15, 0.6 * inner + 0.4 * outer)));
    this.uSym.value.set(this.look('offset') * (1 + 0.25 * drop), gain * (0.9 + 0.5 * this.pulse), 1 + 0.6 * this.pulse);
    this.uRoute.value = route;

    // Camera: the original's orbit, carried by the journey (a shove on each beat)
    const fb = a ? a.beatPhase || 0 : 0;
    const jr = (f.travel || 0) + (1 - Math.pow(1 - fb, 3) - fb) * inten;
    let dj = isNaN(this.lastJr) ? 0 : jr - this.lastJr;
    if (dj < 0 || dj > 4) dj = 0; // the director's journey wraps after 4096 beats
    this.lastJr = jr;
    this.orbit = (this.orbit + dj * (TAU / 64) * this.look('dir')) % TAU;
    const bob = Math.sin(jr * TAU / 128);
    this.uCam.value.set(this.orbit, this.look('dist'), this.look('height') + bob * 3, Math.sin(jr * TAU / 256) * 0.05);
    this.uTilt.value.set(Math.sin(jr * TAU / 64) * 0.22, Math.sin(jr * TAU / 128 + 1.0) * 0.12);

    // Its own exit and entrance: the fold. `undone`: how far it has come undone (its exit, or its entrance played
    // backwards). 0 while no own move plays, so every value below is its usual one at exit 0 and arrive 1; each is
    // a pure function of it, so a change that runs back undoes them frame for frame.
    const coming = !(f.exit > 0);
    let undone = f.own ? clamp01(coming ? 1 - f.arrive : f.exit) : 0;
    // on a drop it bursts from the kick: most of it in the first third of the beat
    if (coming && f.moment === 'drop') undone = undone * undone * undone;
    // The folds come undone the last first, each over a soft edge of at least FOLD_EDGE beats of the move (a share
    // of the move, wider for a short one: a drop's one beat opens all eight almost together). Fold 7 begins on the
    // move's first frame and fold 0 ends at the span's end: fold i over (7 - i) / (7 + soft) to (7 - i + soft) /
    // (7 + soft) of the span (the order of the sums keeps both ends exact: 1 at rest, 0 at the span's end).
    const mb = f.moveBeats > 0 ? f.moveBeats : 1;
    const r = FOLD_EDGE / (mb * FOLD_SPAN);
    const soft = r < 0.97 ? Math.min(32, Math.max(1.5, 7 * r / (1 - r))) : 32;
    const u = clamp01(undone / FOLD_SPAN);
    const w = this.uFoldW.value;
    for (let i = 0; i < 8; i++) w[i] = smooth((7 - i + soft - u * (7 + soft)) / soft);
    // the one crystal grows out of the heart (quickly at first, so it is there before the swarm has gone), as big
    // on screen in every look; and the swarm's light gathers at the heart
    const gx = clamp01((undone - GEM_FROM) / (GEM_TO - GEM_FROM));
    this.uGem.value = GEM_SIZE * this.look('dist') * gx * (2 - gx);
    this.uHeart.value = smooth(undone);
  }
}

export function fractalPyramid(): ShaderScene { return new FractalPyramid(); }
