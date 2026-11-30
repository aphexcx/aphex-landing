// Dancing Cubes: flying through an endless lattice of glossy rounded cubes with real reflections and soft
// shadows, the Aphex logo leading the way, built from the same cubes.
//
// Ported from 'dancing cubes' by sclavel, shadertoy.com/view/MsdBR8, which is built on 'Raymarched
// Reflections' by Shane, shadertoy.com/view/4dt3zn. The lattice, its distance function, the first trace,
// the reflected trace, the soft shadow, the tetrahedral normal, the colouring and the camera's tumble are
// theirs. Changed for the live page: each cube's size follows the page's beat in place of the microphone's
// spectrum (Buf A, which only smoothed that spectrum, is not needed); three families of cubes for the three
// bands in the palette's three colours; the logo as voxels of the same cubes, in a clearing that moves with
// the camera; glowing edges, a halo, a light behind the logo, coloured haze and drifting sparks.

import * as THREE from 'three';
import { Frame, Moves, ShaderScene } from '../scene';

const FRAG = /* glsl */ `
uniform sampler2D uSdf;
uniform vec3 uCamPos, uCamR, uCamU, uCamF;
uniform float uFocal;
uniform vec3 uLogoPos, uLogoX, uLogoY, uLogoZ;
uniform vec3 uLightPos, uBackPos;
uniform float uRound, uPhrase, uRoute, uClear, uWave, uGain;
uniform vec4 uMove;   // its own exit and entrance: the front's progress, its soft width, the mode, a safe radius

#define FAR 30.
#define VOX 15.0
#define WRAP 960.0   // the lattice repeats every 960 cells: a multiple of 3 (the families) and of the sparks' cell

// ---- its own exit and entrance: a front out of the logo through the lattice -----------------------
// A cell's turn comes at its share of the move: a cell MOVE_R0 from the logo (where the clearing's walls show)
// at 0, one e^MOVE_LN times further (24, deep in the haze) at 1 - the width, spaced as the perspective shows them;
// each cell takes the width (uMove.y, a share of the move) to go or to come, so none does in one frame.
#define MOVE_R0 3.0
#define MOVE_LN 2.0794415
// How far the cell whose centre is dl from the logo is gone: 0 as usual, 1 gone. Mode 1 (uMove.z): the front
// takes the cubes away as it passes (its exit; its gathering is that exit run back). Mode 2: the front brings
// them out of the logo (its burst on a drop). Mode 0 while it simply plays: nothing of this runs.
float moveGone(float dl) {
  float ec = (1.0 - uMove.y) * clamp(log(max(dl, MOVE_R0) / MOVE_R0) / MOVE_LN, 0.0, 1.0);
  float s = smoothstep(ec, ec + uMove.y, uMove.x);
  return uMove.z < 1.5 ? s : 1.0 - s;
}
// No cube is nearer than this to a point r from the logo, for the march's step: every cube lies in its own cell
// (within 0.87 of its centre), and no cell is left inside the sphere the exit has emptied (uMove.w), nor outside
// the one the burst has filled.
float moveSafe(float r) { return uMove.z < 1.5 ? uMove.w - 1.0 - r : r - uMove.w - 1.0; }


// ---- the beat in place of the spectrum ----------------------------------------------------------
// The original reads a smoothed FFT bin per cube. Here the cube's bin picks its size within its family,
// and the family (a 3-colouring of the lattice) picks its band: bass and the kick, mids, highs.
vec3 logoLocal(vec3 p) {
  vec3 d = p - uLogoPos;
  return vec3(dot(d, uLogoX), dot(d, uLogoY), dot(d, uLogoZ));
}
float sq(float x) { return x * x; }
// a cheap bell, close to exp(-x*x): 1 at 0, 0 beyond |x| = 1.6
float bump(float x) { float b = max(1.0 - x * x * 0.39, 0.0); return b * b; }
float beatEq(vec3 fp, float n) {
  float bin = fract(n);
  float fam = mod(fp.x + fp.y + fp.z, 3.0);
  float lvl = fam < 0.5 ? uBass : (fam < 1.5 ? uMid : uHigh);
  float dance = 0.3 + 0.7 * clamp(uInt, 0.0, 1.0);
  vec3 c = fp + 0.5;
  float dl = length(c - uLogoPos);
  // a shell out of the logo on every bar, a bigger one on the phrase (each fades in from the downbeat and out
  // by the next, so nothing jumps where the bar's and the phrase's positions wrap)
  float shell = bump((dl - uBar * 26.0) / 1.6) * (1.0 - uBar) * smoothstep(0.0, 0.06, uBar);
  float big = bump((dl - uPhrase * 34.0) / 2.4) * (1.0 - uPhrase) * smoothstep(0.0, 0.03, uPhrase);
  float e = 0.06 + 0.44 * lvl * bin * bin * dance
          + (fam < 0.5 ? 0.3 * uKick * (0.4 + 0.6 * bin) * dance : 0.0)
          + (0.24 * shell + 0.3 * big) * dance
          + 0.07 * sin(uTime * 0.8 + bin * TAU) * (1.1 - dance)
          + 0.22 * uDrop;
  // the clearing the logo flies in
  vec3 q = logoLocal(c);
  float behind = clamp(-q.z / 16.0, 0.0, 1.0);
  vec2 hw = mix(vec2(3.7, 1.9), vec2(2.6, 2.1), behind);
  vec3 cq = max(vec3(abs(q.x) - hw.x, abs(q.y) - hw.y, max(-18.0 - q.z, q.z - uClear)), 0.0);
  float clear = smoothstep(0.0, 2.4, length(cq));
  // its own exit and entrance: as the front reaches it a cube swells (its edges flare, in emission()), then it
  // is gone; coming, it swells out of nothing and settles
  if (uMove.z > 0.5) {
    float g = moveGone(dl);
    e += 1.4 * g * (1.0 - g);
    clear *= 1.0 - g * g;
  }
  return mix(-0.35, e, clear);
}

// ---- the lattice (Shane's map, the box size from the beat) --------------------------------------
// The last cell's offset and size, kept per pixel: most march steps (and all four normal samples) stay in
// the cell of the step before, and its sizing is most of a step's cost. The same numbers either way.
vec3 gCell = vec3(1e9);
vec3 gRnd;
float gBox;
float mapLattice(vec3 p) {
  vec3 fp = floor(p);
  if (any(notEqual(fp, gCell))) {
    gCell = fp;
    float n = sin(dot(mod(fp, WRAP), vec3(7, 157, 113)));
    gRnd = fract(vec3(2097152, 262144, 32768) * n) * .16 - .08;
    // capped so every box stays inside its own cell (face <= 0.42 at the lowest roundness, plus the 0.08
    // offset): a bigger box is cut by the cell walls and the march can oscillate on the cut
    gBox = min(0.1 + beatEq(fp, n) * 0.6, 0.48);
  }
  p = fract(p + gRnd) - .5;
  p = abs(p);
  return max(p.x, max(p.y, p.z)) - gBox + dot(p, p) * uRound;
}

// ---- the logo: voxels of the same rounded cubes. Its 48px rows land on exactly 3 voxels. ----------
float logoSd(vec2 lp) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(lp, -b, b);
  return (textureLod(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5), 0.0).r - 0.5) * 0.25 + length(lp - q);
}
float voxSize(vec3 id) {
  float hs = hash21(id.xy + id.z * 7.7);
  float wv = exp(-sq((id.x / VOX - uWave) * 1.6));
  return 0.455 + 0.03 * uKick * hs + 0.025 * wv;
}
float mapLogoQ(vec3 q) {
  vec3 bq = abs(q) - vec3(2.52, 0.52, 0.12);
  float bd = length(max(bq, 0.0)) + min(max(bq.x, max(bq.y, bq.z)), 0.0);
  if (bd > 0.08) return bd;
  vec3 g = q * VOX + vec3(0.0, 0.5, 0.5);
  vec3 id = floor(g);
  vec3 f = g - id - 0.5;
  vec3 af = abs(f);
  // Out of an empty voxel column (the letters are the same in all three layers, so the nearest cube is in
  // another column): at least to its side walls and a little beyond (a ray that grazes a wall plane must not
  // crawl along it), and in the gaps between letters a long step, as far as the letters allow.
  float sd = logoSd(vec2(id.x + 0.5, id.y) / (VOX * 2.5)) * 37.5;
  if (sd > 0.0 || abs(id.z) > 1.0) {
    float side = (0.5 - max(af.x, af.y) + 0.15) / VOX;
    return max(bd, max(side, (sd - 1.4) / VOX));
  }
  float wall = (0.5 - max(af.x, max(af.y, af.z)) + 0.15) / VOX;
  float cube = (max(af.x, max(af.y, af.z)) - voxSize(id) + dot(f, f) * 0.22) / VOX;
  return min(cube, wall);
}

// Inside the clearing no cube can be nearer than its walls (cubes grow only from cells whose centres lie
// beyond them): a safe step there, so rays across the clearing and down the tunnel do not creep cell by cell.
float clearSafe(vec3 q) {
  float behind = clamp(-q.z / 16.0, 0.0, 1.0);
  vec2 hw = mix(vec2(3.7, 1.9), vec2(2.6, 2.1), behind);
  return min(min(hw.x - abs(q.x), hw.y - abs(q.y)), min(q.z + 18.0, uClear - q.z)) - 0.4;
}
float mapLogo(vec3 p) { return mapLogoQ(logoLocal(p)); }
float map(vec3 p) {
  vec3 q = logoLocal(p);
  float dl = mapLogoQ(q), dc = clearSafe(q);
  if (uMove.z > 0.5) dc = max(dc, moveSafe(length(q)));   // its own move empties more of the lattice
  if (dl <= dc) return dl;   // no cube can be nearer than the clearing's wall: the lattice need not be asked
  return min(max(mapLattice(p), dc), dl);
}

// ---- Shane's traces ------------------------------------------------------------------------------
float trace(vec3 ro, vec3 rd) {
  float t = 0., d;
  for (int i = 0; i < 96; i++) {
    d = map(ro + rd * t);
    if (abs(d) < .002 || t > FAR * .95) break;   // (past 0.95 FAR the haze hides everything)
    t += d * .75;
  }
  return t;
}
float traceRef(vec3 ro, vec3 rd) {
  float t = 0., d;
  for (int i = 0; i < 32; i++) {   // Shane's 48: the reflection is a third of the colour, and fogged
    d = map(ro + rd * t);
    if (abs(d) < .006 || t > FAR * .95) break;
    t += d;
  }
  return t;
}
float softShadow(vec3 ro, vec3 lp, float k) {
  const int maxIterationsShad = 16;   // Shane's 24, at his 0.2 stride; 16 at the 0.5 stride below reach further
  vec3 rd = (lp - ro);
  float shade = 1.;
  float dist = .005;
  float end = max(length(rd), 0.001);
  rd /= end;
  for (int i = 0; i < maxIterationsShad; i++) {
    float h = map(ro + rd * dist);
    shade = min(shade, smoothstep(0.0, 1.0, k * h / dist));
    dist += clamp(h, .02, .5);   // Shane's stride cap was 0.2; a step never passes the nearest surface either way
    if (h < 0.0 || dist > end || shade < 0.02) break;
  }
  return min(max(shade, 0.) + 0.25, 1.0);
}
vec3 getNormal(in vec3 p) {
  vec2 e = vec2(0.0035, -0.0035);
  vec3 g = e.xyy * map(p + e.xyy) + e.yyx * map(p + e.yyx) + e.yxy * map(p + e.yxy) + e.xxx * map(p + e.xxx);
  return g / max(length(g), 1e-7);   // four equal samples (the exact centre of an empty cell) give a zero vector
}

// ---- colour: Shane's diffuse, specular and falloff, in the palette, plus emission ----------------
bool isLogo(vec3 p) { return mapLogo(p) < mapLattice(p); }

vec3 getObjectColor(vec3 p) {
  // the original's 3D checker of two colours, made a 3-colouring in the palette's three colours
  vec3 fp = floor(p);
  float fam = mod(fp.x + fp.y + fp.z, 3.0);
  return pal((fam + uRoute) / 3.0) * 0.7 + 0.04;
}

vec3 doColor(in vec3 sp, in vec3 rd, in vec3 sn, in vec3 lp, bool onLogo) {
  vec3 ld = lp - sp;
  float lDist = max(length(ld), 0.001);
  ld /= lDist;
  float atten = 1. / (1.0 + lDist * 0.2 + lDist * lDist * 0.1);
  float diff = max(dot(sn, ld), 0.);
  float spec = pow(max(dot(reflect(-ld, sn), -rd), 0.0), 8.0);
  vec3 objCol = onLogo ? uColA * 0.15 + 0.02 : getObjectColor(sp);
  vec3 sceneCol = (objCol * (diff + 0.15) + mix(uColA, vec3(1.0), 0.5) * spec * 2.) * atten * uGain;
  // a second light behind the logo: rim on the cubes around the clearing
  vec3 bd = uBackPos - sp;
  float bDist = max(length(bd), 0.001);
  bd /= bDist;
  float bAtt = 1.0 / (1.0 + bDist * bDist * 0.08);
  sceneCol += uColB * (max(dot(sn, bd), 0.0) * 0.5 + pow(max(dot(reflect(-bd, sn), -rd), 0.0), 16.0) * 1.5) * bAtt * (0.6 + 0.8 * uKick);
  return sceneCol;
}

// Emission (not shadowed): the logo's voxels glow, the lattice's edges glow with their band.
vec3 emission(vec3 p, vec3 rd, float t, bool onLogo) {
  float px = t / (uRes.y * uFocal);
  if (onLogo) {
    vec3 q = logoLocal(p);
    vec3 g = q * VOX + vec3(0.0, 0.5, 0.5);
    vec3 id = floor(g);
    vec3 a = abs(g - id - 0.5);
    float m1 = max(a.x, max(a.y, a.z));
    float m3 = min(a.x, min(a.y, a.z));
    float m2 = a.x + a.y + a.z - m1 - m3;
    float edge = 1.0 - smoothstep(0.0, 0.05 + px * VOX * 1.5, m1 - m2);
    float front = smoothstep(0.3, 0.42, a.z) * step(0.0, q.z);
    float wv = exp(-sq((q.x - uWave) * 1.6));
    vec3 c = mix(uColA, mix(uColA, uColB, 0.5), 0.35 + 0.35 * sin(q.x * 1.3 - uTime * 0.7));
    c = mix(c, vec3(1.0), 0.25 * front);
    return c * (0.25 + 0.42 * front - 0.12 * edge * front + 0.22 * uKick + 0.45 * wv);
  }
  vec3 fp = floor(p);
  float n = sin(dot(mod(fp, WRAP), vec3(7, 157, 113)));
  vec3 rnd = fract(vec3(2097152, 262144, 32768) * n) * .16 - .08;
  vec3 a = abs(fract(p + rnd) - .5);
  float m1 = max(a.x, max(a.y, a.z));
  float m3 = min(a.x, min(a.y, a.z));
  float m2 = a.x + a.y + a.z - m1 - m3;
  float edge = (1.0 - smoothstep(0.0, 0.03 + px * 1.5, m1 - m2)) / (1.0 + px * 40.0);
  float fam = mod(fp.x + fp.y + fp.z, 3.0);
  float lvl = fam < 0.5 ? uBass + uKick : (fam < 1.5 ? uMid : uHigh);
  float dl = length(fp + 0.5 - uLogoPos);
  float shell = exp(-sq((dl - uBar * 26.0) / 1.6)) * (1.0 - uBar) * smoothstep(0.0, 0.06, uBar);
  float flare = 0.0;   // its own move's front: the edges of the cubes it passes flare
  if (uMove.z > 0.5) { float g = moveGone(dl); flare = 4.0 * g * (1.0 - g); }
  return pal((fam + uRoute) / 3.0) * edge * (0.08 + 0.5 * lvl * uInt + 1.2 * shell + 1.2 * flare);
}

// Sparks drifting through the lattice: walk the first cells along the ray, at most one spark in each.
vec3 sparks(vec3 ro, vec3 rd, float tMax) {
  const float S = 1.0;
  vec3 col = vec3(0.0);
  vec3 p = ro / S;
  vec3 c = floor(p);
  vec3 sg = vec3(rd.x >= 0.0 ? 1.0 : -1.0, rd.y >= 0.0 ? 1.0 : -1.0, rd.z >= 0.0 ? 1.0 : -1.0);
  vec3 ird = 1.0 / max(abs(rd), vec3(1e-5));
  vec3 tM = (c + max(sg, 0.0) - p) * sg * ird;
  for (int i = 0; i < 8; i++) {
    vec3 hc = mod(c, 960.0);   // WRAP / S: the same sparks after the camera's wrap
    float h = hash21(hc.xy + hc.z * 17.31 + 3.7);
    if (h > 0.45) {
      vec3 o = vec3(hash21(hc.yz + 1.3), hash21(hc.zx + 5.1), hash21(hc.xy + 9.7));
      vec3 sp = (c + 0.15 + 0.7 * o) * S;
      sp.y += sin(uTime * (0.4 + o.x) + o.z * TAU) * 0.15 * S;
      vec3 w = sp - ro;
      float tt = dot(w, rd);
      if (tt > 0.15 && tt < tMax) {
        float d = length(w - rd * tt);
        float r = max(0.012, 1.6 * tt / (uRes.y * uFocal));
        float tw = 0.5 + 0.5 * sin(uTime * (3.0 + 5.0 * o.y) + h * 40.0);
        float e = (0.6 + 1.2 * uHigh * tw + 1.5 * uKick * step(0.85, h)) * (0.012 * 0.012) / (r * r);
        col += mix(uColA, uColB, o.x) * e * exp(-d * d / (r * r)) * (1.0 - smoothstep(3.0, 9.0, tt));
      }
    }
    vec3 m = step(tM, tM.yzx) * step(tM, tM.zxy);
    if (dot(m, vec3(1.0)) < 0.5) m = vec3(1.0, 0.0, 0.0);
    c += m * sg;
    tM += m * ird;
  }
  return col;
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uRes * .5) / uRes.y;
  vec3 rd = normalize(uCamR * uv.x + uCamU * uv.y + uCamF * uFocal);
  vec3 ro = uCamPos;
  vec3 lp = uLightPos;

  // FIRST PASS
  float t = trace(ro, rd);
  float fog = smoothstep(0., .95, t / FAR);
  bool hitLogo = false;
  vec3 sceneColor = vec3(0.0);
  if (fog < 1.0) {   // where the haze below hides the hit completely, nothing under it needs shading
    vec3 sp = ro + rd * t;
    vec3 sn = getNormal(sp);
    hitLogo = isLogo(sp);
    sceneColor = doColor(sp, rd, sn, lp, hitLogo);
    // deep in the haze the shadow and the reflection hardly show: they fade out, and are not traced
    // where they would add nothing
    float sh = fog < 0.8 ? mix(softShadow(sp, lp, 16.), 1.0, smoothstep(0.6, 0.8, fog)) : 1.0;

    // SECOND PASS - REFLECTED RAY
    float rw = 1.0 - smoothstep(0.5, 0.75, fog);
    if (rw > 0.0) {
      vec3 rr = reflect(rd, sn);
      float t2 = traceRef(sp + rr * .01, rr);
      float rfog = smoothstep(0., .95, t2 / FAR);
      if (rfog < 1.0) {   // a reflected ray lost in the haze adds nothing: no normal, no shading for it
        vec3 rp = sp + rr * .01 + rr * t2;
        vec3 rn = getNormal(rp);
        bool rLogo = isLogo(rp);
        vec3 refl = (doColor(rp, rr, rn, lp, rLogo) + emission(rp, rr, t + t2, rLogo)) * (1.0 - rfog);
        sceneColor += refl * (hitLogo ? 0.25 : .35) * rw;
      }
    }

    sceneColor *= sh;
    sceneColor += emission(sp, rd, t, hitLogo);
  }

  // haze in place of black, lit down the tunnel behind the logo
  vec3 toBack = normalize(uBackPos - ro);
  float aura = max(dot(rd, toBack), 0.0);
  vec3 haze = uColC * 0.03 + uColB * (0.01 + 0.065 * pow(aura, 12.0) + 0.22 * pow(aura, 120.0)) * (0.8 + 0.4 * uBass);
  // its burst on a drop is its own bang: the cut lands in the light from down the tunnel (its colour, not the
  // logo's, so the letters read against it), which floods the haze and thins within the beat as the lattice
  // comes out of it (the page's flash keeps only a share on an own entrance)
  if (uMove.z > 1.5) haze = mix(haze, uColB * 0.6, sq(1.0 - uMove.x));
  sceneColor = mix(sceneColor, haze, fog);
  // the logo's halo, shaped like its letters: where the ray crosses the logo's plane
  float den = dot(rd, uLogoZ);
  if (abs(den) > 1e-3) {
    float tp = dot(uLogoPos - ro, uLogoZ) / den;
    if (tp > 0.0) {
      vec3 lq = logoLocal(ro + rd * tp) / 2.5;
      float sd = logoSd(lq.xy);
      float vis = smoothstep(-0.4, 0.1, t - tp);
      // a soft dark backing behind the letters, then the glow on top: they read from the back of the room
      if (!hitLogo) sceneColor *= 1.0 - 0.75 * vis * exp(-max(sd, 0.0) * 11.0);
      sceneColor += uColA * (exp(-max(sd, 0.0) * 45.0) * 0.12 + logo(lq.xy).y * 0.18) * vis * (0.85 + 0.3 * uKick);
      // light streaming out of the letters, longer on the kick
      if (vis > 0.0 && sd > 0.0) {   // (zero where the hit is in front of the logo, or on a letter)
        float len = (0.035 + 0.025 * uKick + 0.02 * uDrop) * 1.5;
        float acc = 0.0, w = 1.5;
        for (int i = 1; i <= 8; i++) {
          vec2 rp = lq.xy * (1.0 - float(i) * len);
          vec2 ruv = vec2(rp.x * 0.5 + 0.5, rp.y * 2.0 + 0.5);
          if (ruv.x > 0.0 && ruv.x < 1.0 && ruv.y > 0.0 && ruv.y < 1.0) acc += textureLod(uLogo, ruv, 2.0).g * w;
          w *= 0.8;
        }
        float rays = acc * smoothstep(0.0, 0.03, sd) * vis;
        sceneColor += mix(uColA, uColB, 0.35) * rays * 0.055 * (0.6 + 0.35 * uKick + 0.25 * uBeat);
      }
    }
  }
  sceneColor += sparks(ro, rd, t);
  sceneColor *= 1.0 - 0.4 * smoothstep(0.45, 1.0, length(uv * vec2(0.75, 1.15)));
  gl_FragColor = vec4(sceneColor, 1.0);
}
`;

const TAU = Math.PI * 2;
/** Its own move's front (MOVE_R0 and MOVE_LN in the shader): from the clearing's edge (3) deep into the haze (24). */
export const MOVE_R0 = 3.0;
export const MOVE_LN = Math.log(8);
/** The original moves 1.5 units a second and turns 0.25 rad a second: at 126 BPM, per beat. */
const SPEED = 1.5 * 60 / 126;
const TURN = 0.25 * 60 / 126;

interface Look { spin: number; yaw: number; yawSwing: number; roll: number; pitch: number; dist: number; round: number }

/** One look per phrase: the camera's tumble and the cubes' shape. */
const LOOKS: Look[] = [
  { spin: 1, yaw: 0, yawSwing: 0, roll: 1, pitch: 0, dist: 4.1, round: 0.5 },             // the original's tumble
  { spin: 0, yaw: 0, yawSwing: 0.35, roll: 0.45, pitch: 0, dist: 4.4, round: 0.35 },      // down the travel: a tunnel
  { spin: 0, yaw: 1.35, yawSwing: 0.3, roll: 0.15, pitch: 0, dist: 4.0, round: 0.7 },     // sideways, the lattice streams past
  { spin: 0, yaw: 0, yawSwing: 0.3, roll: 0.7, pitch: 0.55, dist: 4.3, round: 0.45 },     // diving
];

export class DancingCubes extends ShaderScene {
  /**
   * Its own exit and entrance (transitions-interface.md): the lattice parts and gathers around the logo.
   * Leaving at a breakdown, one last shell goes out of the logo through the lattice: each cube swells as it
   * comes, its edges flare, and it is gone, out to the haze, until the logo of cubes hangs alone in its light
   * (calm, for the fade). On a drop the lattice bursts back out of the logo inside the beat, every cube swelling
   * out of nothing as the front passes. At a return or a phrase it gathers in again out of the haze, the far
   * cubes first, around the logo (the exit run back). At a phrase it leaves through the shared zoom-through:
   * the flight goes on through the logo.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
  };
  private F = new THREE.Vector3(0, 0, 1);
  private U = new THREE.Vector3(0, 1, 0);
  private R = new THREE.Vector3(1, 0, 0);
  private lX = new THREE.Vector3();
  private lY = new THREE.Vector3();
  private lZ = new THREE.Vector3();
  private logoPos = new THREE.Vector3();
  private lightPos = new THREE.Vector3();
  private backPos = new THREE.Vector3();
  private camPos = new THREE.Vector3();
  private lastTravel = -1;
  private beats = 0;
  private route = 0;
  private fresh = true;
  private look: Look = { ...LOOKS[0] };
  private seed = 0;
  private bar = 0;
  private sPrev = 0;
  private sDrawn = 0;
  private rollAcc = 0;
  private yawAcc = 0;

  constructor() {
    super('Dancing Cubes', 'peak', 0.8, FRAG);
    const u = this.material.uniforms;
    u.uCamPos = { value: this.camPos };
    u.uCamR = { value: this.R };
    u.uCamU = { value: this.U };
    u.uCamF = { value: this.F };
    u.uFocal = { value: 1 };
    u.uLogoPos = { value: this.logoPos };
    u.uLogoX = { value: this.lX };
    u.uLogoY = { value: this.lY };
    u.uLogoZ = { value: this.lZ };
    u.uLightPos = { value: this.lightPos };
    u.uBackPos = { value: this.backPos };
    u.uRound = { value: 0.5 };
    u.uPhrase = { value: 0 };
    u.uRoute = { value: 0 };
    u.uClear = { value: 7 };
    u.uWave = { value: 0 };
    u.uGain = { value: 1 };
    u.uMove = { value: new THREE.Vector4(0, 0.5, 0, 0) };
    this.place(0, 0, 0, 0, 1);
  }

  enter(): void {
    super.enter();
    this.seed = Math.floor(Math.random() * LOOKS.length);
    this.lastTravel = -1;
    this.beats = Math.random() * 64;
    this.rollAcc = Math.random() * TAU;
    this.yawAcc = 0;
    this.fresh = true;
  }

  update(f: Frame): void {
    const a = f.audio;
    const dt = Math.max(0, f.dt || 0);
    // Journey distance in beats, from the director's travel (it slows right down in breakdowns)
    const travel = f.travel || 0;
    let d = this.lastTravel < 0 ? 0 : travel - this.lastTravel;
    if (d < -2048) d += 4096;
    if (!(d >= 0 && d < 4)) d = 0;
    this.lastTravel = travel;
    this.beats += d;
    const inten = a ? Math.min(1, Math.max(0, a.intensity)) : 0.5;
    const fb = a ? a.beatPhase : 0;
    // a shove on every beat; what is drawn never runs backwards, also when the tracker pulls the beat phase back
    const sNow = this.beats + (1 - Math.pow(1 - fb, 3) - fb) * inten;
    if (this.fresh || sNow > this.sDrawn) this.sDrawn = sNow;
    const s = this.sDrawn;

    const variant = f.variant || 0;
    const want = LOOKS[(((variant + this.seed) % LOOKS.length) + LOOKS.length) % LOOKS.length];
    const k = this.fresh ? 1 : 1 - Math.exp(-dt / 1.6);
    const L = this.look;
    L.spin += (want.spin - L.spin) * k;
    L.yaw += (want.yaw - L.yaw) * k;
    L.yawSwing += (want.yawSwing - L.yawSwing) * k;
    L.roll += (want.roll - L.roll) * k;
    L.pitch += (want.pitch - L.pitch) * k;
    L.dist += (want.dist - L.dist) * k;
    L.round += (want.round - L.round) * k;
    const routeWant = variant;
    this.route = this.fresh ? routeWant : this.route + (routeWant - this.route) * (1 - Math.exp(-dt / 1.2));

    const u = this.material.uniforms;
    u.uRound.value = L.round;
    u.uRoute.value = this.route;
    u.uPhrase.value = a ? (((a.beatIndex % 16) + 16) % 16 + a.beatPhase) / 16 : 0;
    u.uWave.value = a ? -4.5 + 9.0 * a.barPhase : 0;   // starts and ends off the letters (|x| <= 2.5): no jump at the wrap
    this.bar = a ? a.barPhase : 0;
    this.place(s, f.t || 0, a ? a.kick * inten : 0, a ? a.dropFlash : 0, k);
    this.fresh = false;

    // Its own move: how far from its usual picture (its exit, or its entrance played backwards). 0 while no own
    // move plays, and then the shader's move does not run at all: exactly the usual picture at exit 0 and
    // arrive 1. Set from the frame alone, so a change that runs back undoes it frame for frame; the camera, the
    // travel and every clock are the move's no business.
    const fall = !f.own ? 0 : f.exit > 0 ? f.exit : 1 - f.arrive;
    setMove(u.uMove.value as THREE.Vector4, fall, f.exit > 0 ? false : f.moment === 'drop', f.moveBeats);
  }

  /** The original's camera: forward along z, the view turning; then the logo ahead in the clearing. */
  private place(s: number, t: number, kick: number, drop: number, k: number): void {
    const L = this.look;
    // the view, as the original rotates its ray: xy (roll) then xz (yaw), at its 0.25 rad a second.
    // The angles are integrated, so a new look changes only how fast they turn (no whip); a look that
    // does not spin eases the turn back to straight down the travel.
    const dAng = (this.fresh ? 0 : Math.max(0, s - this.sPrev)) * TURN;
    this.sPrev = s;
    this.rollAcc = (this.rollAcc + dAng * L.roll) % TAU;
    this.yawAcc = (this.yawAcc + dAng * L.spin) % TAU;
    this.yawAcc += (Math.round(this.yawAcc / TAU) * TAU - this.yawAcc) * k * (1 - L.spin);
    const yaw = this.yawAcc + L.yaw + L.yawSwing * Math.sin(s * TAU / 96);
    const pitch = L.pitch * Math.sin(s * TAU / 128 + 1);
    this.F.set(0, 0, 1);
    this.U.set(0, 1, 0);
    rotView(this.F, this.rollAcc, yaw, pitch);
    rotView(this.U, this.rollAcc, yaw, pitch);
    this.R.crossVectors(this.U, this.F).normalize();
    // forward along z like the original, wrapped where the lattice repeats (WRAP in the shader)
    const z = s * SPEED;
    this.camPos.set(Math.sin(t * 0.17) * 0.2, Math.cos(t * 0.13) * 0.2, z - Math.floor(z / 960) * 960);
    // the logo, ahead of the view, upright on screen, swaying
    const D = L.dist * (1 - 0.03 * kick + 0.12 * drop);
    this.logoPos.copy(this.camPos).addScaledVector(this.F, D);
    this.lX.copy(this.R);
    this.lY.copy(this.U);
    this.lZ.copy(this.F).negate();
    const sw = 0.22 * Math.sin(s * TAU / 32) + 0.05 * Math.sin(t * 0.7);
    const tl = 0.12 * Math.sin(s * TAU / 48 + 2) + 0.15 * kick;
    this.lX.applyAxisAngle(this.lY, sw);
    this.lZ.applyAxisAngle(this.lY, sw);
    this.lY.applyAxisAngle(this.lX, tl);
    this.lZ.applyAxisAngle(this.lX, tl);
    const u = this.material.uniforms;
    u.uClear.value = D + 2.0;
    u.uFocal.value = 1.0 - 0.12 * drop;
    // Shane's light: just above and behind the eye (turning with it), circling once a bar so the
    // speculars sweep across the cubes; brighter on the kick. A second light behind the logo.
    const ba = this.bar * TAU;
    this.lightPos.copy(this.camPos).addScaledVector(this.U, 1 + 0.35 * Math.sin(ba)).addScaledVector(this.F, -0.5)
      .addScaledVector(this.R, 0.9 * Math.cos(ba));
    u.uGain.value = 1 + 0.35 * kick;
    this.backPos.copy(this.logoPos).addScaledVector(this.lZ, -1.2);
  }
}

/**
 * Its own move's front, as the shader's moveGone() reads it: m = (progress p, soft width w, mode, safe radius).
 * `fall` is how far the picture is from the usual one (0..1); `burst` the drop's entrance (the front brings the
 * cubes); else the front takes them (the exit, and the gathering run back). The width is a share of the move,
 * wider for a shorter one. The safe radius: no cell is left inside it (the exit) or outside it (the burst).
 */
export function setMove(m: THREE.Vector4, fall: number, burst: boolean, beats: number): void {
  const x = fall >= 1 ? 1 : fall > 0 ? fall : 0;   // (a NaN is no move)
  if (x === 0) { m.set(0, 0.5, 0, 0); return; }
  const w = Math.min(0.45, Math.max(0.12, 0.4 / Math.sqrt(beats >= 1 ? beats : 1)));
  // the burst comes out of the logo fast from the kick and slows; the exit and the gathering glide
  const p = burst ? 1 - Math.pow(x, 1.5) : x * x * (3 - 2 * x);
  const far = 1e4;
  // the exit: cells whose turn ended by p (ec + w <= p) are gone; the burst: cells whose turn has not come (ec >= p)
  const r = burst
    ? (p >= 1 - w ? far : MOVE_R0 * Math.exp(MOVE_LN * p / (1 - w)))
    : (p >= 1 ? far : p > w ? MOVE_R0 * Math.exp(MOVE_LN * (p - w) / (1 - w)) : 0);
  m.set(p, w, burst ? 2 : 1, r);
}

const AX_Y = new THREE.Vector3(0, 1, 0);
const AX_Z = new THREE.Vector3(0, 0, 1);
const AX_X = new THREE.Vector3(1, 0, 0);

/** The original's view rotation applied to a basis vector: roll in xy, then yaw in xz; then a pitch. */
function rotView(v: THREE.Vector3, roll: number, yaw: number, pitch: number): void {
  v.applyAxisAngle(AX_X, -pitch);
  v.applyAxisAngle(AX_Z, roll);
  v.applyAxisAngle(AX_Y, -yaw);
}
