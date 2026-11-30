// Zoom Through: an endless flight through nested Aphex logos, in real depth.
//
// The nest is one solid logo slab repeated at smaller and smaller scales
// around a fixed point that sits in the logo's own upper gap (the open row
// above the H's crossbar). Each logo is S times the next one in, so the
// camera flies through the gap of one logo straight into the gap of the
// next, for ever, with no seam: moving one layer forward is the same
// picture scaled by S. A light at the fixed point (the core) rim-lights the
// inner walls and pours through the letters as shafts in the haze; because
// the nest is self-similar around that light, every layer casts the very
// same logo-shaped shadow cone, so the shafts cost one lookup per sample.
//
// Music: the zoom surges on every beat (the page's journey: slow drift in
// breakdowns); a pulse of light leaves the core on the off-beat and lands on
// the big logo on the kick; the core flares on the kick; the trims and the
// dust follow the bands; every phrase changes the camera and the colour
// routing; the drop fires a shock front out of the core.

import * as THREE from 'three';
import { Frame, Moves, ShaderScene, U } from '../scene';

/** Layers per beat of travel. 4096 (the director's travel wrap) times this is whole, so the wrap is seamless. */
const RATE = 0.25;
/** How much each layer's cycle lingers (0: not at all), and where: the moment the next logo fills most of the frame. */
const WARP = 0.75;
const WARP_AT = 0.27;
/**
 * Its own move (transitions-interface.md): the light's front, in log-depth (layers from the camera), from where
 * the whole nest is lit (OUT_FROM: nearer than the passing layer) to where all of it is dark, the nebula too
 * (OUT_TO: past the deepest layer drawn, NL = 5, and the nebula behind it at 6); its softness; the flare riding it;
 * and how much wider the lens is when an entrance begins (it closes to the usual one as the light pours out: a push
 * into the nest on top of the flight; an exit leaves the lens alone, so the flight never runs backwards on screen).
 */
export const OUT_FROM = -1.2;
export const OUT_TO = 7.5;
export const OUT_SOFT = 0.7;
export const OUT_FLARE = 1.3;
export const OUT_LENS = 0.2;
/**
 * Where the front is when the move is at g (0..1): it spends the move on the logos one can see (a logo three
 * layers in is a sixteenth of the first one's size), then runs through the deep ones into the core at the end.
 * Rises all the way (its slope is never below 4.2), so the front never steps back while the move goes on.
 */
export function outFront(g: number): number {
  const g3 = g * g * g;
  return OUT_FROM + 4.2 * g + (OUT_TO - OUT_FROM - 4.2) * g3 * g3;
}

const FRAG = /* glsl */ `
uniform sampler2D uFine;  // the logo's distance field, fine (see fineSdf)
uniform float uZoom;     // layers travelled (continuous; wraps on a whole layer)
uniform vec3 uRo;        // camera position (the core is the origin, the camera looks down -z)
uniform mat3 uCamM;      // camera basis: right, up, forward
uniform float uFoc;      // focal length
uniform vec4 uWave;      // x: beat wave depth (layers from the camera), y: its strength, z: drop shock depth, w: shock strength
uniform vec4 uFx;        // x: core flare, y: zoom speed (streaks), z: beams, w: beam angle
uniform vec4 uRoute;     // x: trim colour offset, y: core warmth, z: haze colour, w: phrase accent
uniform float uSweep;    // reflection sweep position (bar)
uniform float uCalm;     // 0 with the kick in, 1 deep in a breakdown
// Its own exit and entrance: the nest's light drawn back into the core (and poured back out of it).
// x: the light's front in log-depth (layers from the camera; the nest is dark nearer than it), y: its softness,
// z: the flare riding the front, w: how far the light has gone (exactly 0 while the show simply plays)
uniform vec4 uOut;

const float S = 4.0;
const float LNS = 1.38629436;
const float A = 1.0;              // a layer's face sits at depth A * scale from the core
const float TH = 0.14;            // slab depth, per unit of scale
const vec2 OL = vec2(0.0, 0.086); // the core, in logo units (the upper gap)
#define NL 5
#define NH 24

// Signed distance to the logo, in logo units (exact inside the logo's box, a safe bound outside it)
float sdLogo(vec2 q) {
  vec2 b = vec2(1.0, 0.25);
  vec2 c = clamp(q, -b, b);
  float d = texture2D(uFine, vec2(c.x * 0.5 + 0.5, c.y * 2.0 + 0.5)).r;
  float o = length(q - c);
  return o > 0.0 ? max(o, d - o) : d;
}
vec2 sdGrad(vec2 q) {
  vec2 e = vec2(1.5 / 1024.0, 0.0);
  vec2 g = vec2(sdLogo(q + e.xy) - sdLogo(q - e.xy), sdLogo(q + e.yx) - sdLogo(q - e.yx));
  return g / max(length(g), 1e-6);
}
float boxLine(float x, float w, float fp) {
  return max(0.0, min(x + 0.5 * fp, w) - max(x - 0.5 * fp, -w)) / fp;
}
// A glowing line whose light on screen stays about the same however close it comes:
// past a few pixels wide its body dims and a thin hot core carries it (like a tube seen close)
float glowLine(float x, float w, float fp) {
  float g = clamp(2.5 * fp / w, 0.2, 1.0);
  return boxLine(x, w, fp) * g * (0.3 + 0.7 * g) + boxLine(x, min(w, 1.5 * fp), fp) * (1.0 - g);
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// The colour at full strength: brightest channel at 1 (a pure red or blue stays pure, never blown up)
vec3 neon(vec3 c) { return c / max(max(c.r, max(c.g, c.b)), 0.03); }
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
float sq(float x) { return x * x; }
// The three live colours, rotated by a continuous offset (0..3)
vec3 route(float k) {
  k = mod(k, 3.0);
  return k < 1.0 ? mix(uColA, uColB, k) : k < 2.0 ? mix(uColB, uColC, k - 1.0) : mix(uColC, uColA, k - 2.0);
}
// Is the light from the core reaching this point? (the shared shadow cone of every layer)
float coneLit(vec3 X, float soft) {
  if (X.z <= 1e-4) return 1.0;
  return smoothstep(-soft, soft, sdLogo(OL + A * X.xy / X.z));
}
// Light pulse travelling out of the core: how much of it is at log-depth L (layers from the camera)
float pulseAt(float L) {
  return uWave.y * exp(-sq((L - uWave.x) * 2.2)) + uWave.w * exp(-sq((L - uWave.z) * 1.4));
}
// Its own move: how lit the nest is at log-depth L (exactly 1 while the show simply plays). Behind the front
// a logo keeps an ember, so the nest still reads as dark logos round the core.
float litAt(float L, float ember) {
  return uOut.w > 0.0 ? mix(ember, 1.0, smoothstep(uOut.x - uOut.y, uOut.x + uOut.y, L)) : 1.0;
}
// The flare riding the front: each logo's trim catches the light as it goes past (0 while the show simply plays)
float flareAt(float L) {
  return uOut.z * exp(-sq((L - uOut.x) / max(uOut.y, 0.05)));
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  float pix = 1.0 / uRes.y;
  vec3 ro = uRo;
  vec3 rd = normalize(uCamM * vec3(p, uFoc));
  rd.z = min(rd.z, -1e-3);   // the camera always looks toward the core
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + fract(uTime * 7.31));

  float fz = fract(uZoom);
  float base = floor(uZoom);
  float sgPass = 1.0 / (A - TH);
  float sg0 = sgPass * exp((fz - 1.0) * LNS);

  vec3 coreCol = mix(uColA, neon(uColB) * 0.5, 0.25 + 0.2 * uRoute.y);
  vec3 hazeCol = mix(neon(route(uRoute.z)) * 0.35, coreCol, 0.18);

  vec3 col = vec3(0.0);
  float T = 1.0;
  float tEnd = 6.0;

  for (int j = 0; j < NL; j++) {
    float sg = sg0 * exp(-float(j) * LNS);
    float id = base + float(j);
    float Lj = float(j) + 1.0 - fz;                  // log-depth from the passing plane
    float zf = sg * A, zb = sg * (A - TH);
    float tf = (zf - ro.z) / rd.z;
    float tb = (zb - ro.z) / rd.z;
    if (tb <= 0.0) continue;
    float t0 = max(tf, 0.0);
    vec2 qa = (ro.xy + rd.xy * t0) / sg + OL;
    vec2 qb = (ro.xy + rd.xy * tb) / sg + OL;
    vec2 lo = min(qa, qb), hi = max(qa, qb);
    if (lo.x > 1.02 || hi.x < -1.02 || lo.y > 0.23 || hi.y < -0.23) continue;
    float fp = max(pix * max(t0, 1e-3) / (uFoc * sg), 1e-5);   // one pixel, in logo units
    float d = sdLogo(qa);
    float d0 = d;
    float dmin = d;
    float aF = tf > 0.0 ? clamp(0.5 - d / fp, 0.0, 1.0) : 0.0;
    // Walls: trace the ray's path through the slab in 2D
    vec2 dq = qb - qa;
    float L = length(dq);
    vec2 dir = dq / max(L, 1e-6);
    float s = 0.0, hitS = -1.0;
    if (d < 0.0) hitS = 0.0;
    else {
      for (int i = 0; i < 7; i++) {
        s += max(d, fp * 0.35);
        if (s > L) break;
        d = sdLogo(qa + dir * s);
        dmin = min(dmin, d);
        if (d < 0.0) { hitS = s; break; }
      }
    }
    float aW = hitS >= 0.0 ? 1.0 : clamp(0.5 - dmin / fp, 0.0, 1.0);
    float a0 = max(aF, aW);
    float a = a0;
    // The deepest layers melt into the core glow instead of popping in
    float m = uFoc * sg / max(ro.z - zf, 1e-3);
    a *= smoothstep(0.003, 0.012, m);
    if (a <= 0.0) continue;

    float tw = hitS >= 0.0 ? mix(t0, tb, hitS / max(L, 1e-6)) : t0;
    vec2 qw = hitS >= 0.0 ? qa + dir * hitS : qa;
    vec3 P = ro + rd * tw;
    // the pulse lands on the logos you can read whole; a layer filling the screen only glints,
    // so a beat never flashes the full frame
    float pulse = pulseAt(Lj) * mix(0.25, 1.0, 1.0 - smoothstep(0.7, 2.2, m));
    // its own move: this logo's light, and the flare as the front goes past it
    float on = litAt(Lj, 0.05);
    float fl = flareAt(Lj) * mix(0.35, 1.0, 1.0 - smoothstep(0.7, 2.2, m));
    float lid = mod(id, 8.0);                        // 8 divides the 1024-layer wrap of the travel
    // each layer's trim takes the next colour along; the palette's saturated colour leads
    vec3 trimC = mix(neon(route(uRoute.x + lid * 0.375)), neon(uColB), 0.45);
    trimC *= min(3.0, inversesqrt(max(luma(trimC), 0.05) / 0.45));   // a deep blue reads as bright as a white
    float toCore = length(P) / sg;                    // scale-free distance to the core
    float E = 1.0 / (0.15 + sq(toCore));              // core light reaching this layer

    vec3 c;
    // ---- front face: dark plated metal, a seam, a light strip, the neon trim ----
    vec3 cF = vec3(0.0);
    if (aF > 0.0) {
      vec2 q = qa;
      float ins = -d0;
      vec3 R = reflect(rd, vec3(0.0, 0.0, 1.0));
      // small plates with hairline gaps, each a slightly different tone (only where a plate is a few pixels)
      vec2 pc = q * vec2(34.0, 68.0);
      vec2 pf = fract(pc);
      float tone = hash21(floor(pc) + lid * 7.0);
      float pdet = (1.0 - smoothstep(0.0005, 0.0016, fp)) * step(0.032, ins);
      float gap = max(boxLine(min(pf.x, 1.0 - pf.x) / 34.0, 0.00045, fp), boxLine(min(pf.y, 1.0 - pf.y) / 68.0, 0.00045, fp));
      float brushed = 0.8 + 0.2 * hash11(floor(q.y * 1400.0) + lid * 31.0);
      float band = exp(-sq((R.y - uSweep) * 8.0)) + 0.3 * exp(-sq((R.y + 0.35) * 4.0)) + 0.15 * exp(-sq(R.x * 2.0));
      vec3 env = mix(uColC, uColA, 0.4) * 0.05 * band * brushed * mix(1.0, 0.55 + 0.9 * tone, pdet);
      // glossy dark metal: a soft gradient across the letters, brighter toward the core
      float sheen = 0.5 + 0.5 * clamp(1.0 - length((q - OL) * vec2(0.7, 3.0)), 0.0, 1.0);
      cF = neon(uColC) * (0.006 + 0.012 * sheen) + env + hazeCol * 0.01 * E * sheen;
      // panel grooves: an inset seam, cross seams, and the plates' gaps
      float seam = boxLine(ins - 0.024, 0.0014, fp);
      float cross = boxLine(fract(q.x * 7.0 + lid * 0.37) - 0.5, 0.0035 * 7.0, fp * 7.0) * step(0.03, ins);
      cF *= 1.0 - 0.8 * max(max(seam, cross), gap * pdet * 0.7);
      // a light strip inside the seam: dashes that pick up the hats, lit by the pulse
      float led = step(0.45, fract(q.x * 40.0 + lid)) * (0.35 + 0.65 * uHigh);
      cF += trimC * glowLine(ins - 0.024, 0.0007, fp) * (0.2 + 1.6 * pulse) * led;
      // the neon trim just inside the edge
      // the neon trim just inside the edge, with a bright band running across it once a bar
      float chase = exp(-sq((q.x + uSweep * 1.67) * 5.0)) * (0.4 + 0.6 * uInt);
      // (never thinner than about three pixels, so a logo far down the nest still reads from the back of the room)
      float tw = max(0.0026, 1.5 * fp);
      // a letter bigger than the screen recedes so the eye goes to the logo in its gap;
      // on the drop every trim blazes, bright enough to read through the page's own flash
      float near = mix(1.0, 0.55, smoothstep(1.2, 3.0, m));
      float trimL = glowLine(ins - max(0.007, tw + 0.0008), tw, fp);
      cF += trimC * trimL * ((0.9 + 0.4 * uBeat + 2.4 * pulse + 1.0 * uRoute.w + 1.3 * chase) * near + 6.0 * uDrop * uDrop);
      // a faint glow in the letter's own colour, so the letters read as solid shapes, not outlines
      cF += trimC * 0.03 * (1.0 + 1.5 * pulse) * smoothstep(0.0, 0.02, ins);
      // bevel: the very edge catches the core light
      cF += coreCol * glowLine(ins - 0.0008, 0.0008, fp) * (0.6 + 2.0 * pulse) * E * 0.4;
      // its own move: the logo's light goes out (or comes on) as the front goes past, its trim flaring
      cF = cF * on + trimC * trimL * fl * near;
    }
    // ---- inner walls: lit by the core ----
    vec3 cW = vec3(0.0);
    if (aF < a0) {
      vec3 n = vec3(sdGrad(qw), 0.0);
      vec3 Ld = -P / max(length(P), 1e-6);
      float dif = max(dot(n, Ld), 0.0);
      float k = clamp((zf - P.z) / max(zf - zb, 1e-6), 0.0, 1.0);   // 0 at the front edge, 1 at the back
      vec3 H = (Ld - rd) / max(length(Ld - rd), 1e-6);
      float spec = pow(max(dot(n, H), 0.0), 40.0);
      float lit = coneLit(P - n * 0.002 * sg + Ld * 0.03 * sg, 0.03);
      vec3 wallC = mix(coreCol, neon(route(uRoute.x + lid * 0.375 + 1.0)) * 0.6, 0.45);
      // the core grazes walls that run along the axis: wrap the light so the slot glows toward the core
      float wrap = 0.3 + 0.7 * dif;
      cW = wallC * (wrap * (0.25 + 0.75 * k) + spec * 1.2) * E * 0.45 * (0.35 + 0.65 * lit) * (1.0 + 1.0 * uFx.x);
      cW += neon(uColC) * 0.01;
      // ribs along each wall, and a lit line at its front edge
      cW *= 1.0 - 0.5 * boxLine(fract(k * 4.0) - 0.5, 0.04, max(fp * 4.0 / TH, 0.02));
      float edgeL = glowLine((k - 0.03) * TH, 0.02 * TH, fp);
      cW += trimC * edgeL * (0.5 + 3.0 * pulse);
      cW = cW * on + trimC * edgeL * fl;
    }
    c = mix(cW, cF, aF / max(a0, 1e-4));   // the face/wall split of this pixel; a carries the fade
    col += T * a * c;
    T *= 1.0 - a;
    if (a > 0.5 && tEnd > 5.0) tEnd = tw;
    if (T < 0.01) break;
  }
  float T0 = 1.0;  // the haze and dust are drawn in front of the first solid surface (tEnd)

  // ---- far behind the core: a faint nebula, so no corner is flat black ----
  if (T > 0.0) {
    vec2 dv = rd.xy / -rd.z;
    vec2 nq = rot(uTime * 0.01) * dv * 1.6;
    float nb = 0.0, amp = 0.5;
    for (int o = 0; o < 4; o++) {
      vec2 i = floor(nq), fq = fract(nq);
      fq = fq * fq * (3.0 - 2.0 * fq);
      float n = mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), fq.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + 1.0), fq.x), fq.y);
      nb += amp * n;
      nq = nq * 2.03 + vec2(1.7, 9.2);
      amp *= 0.5;
    }
    nb = smoothstep(0.35, 0.95, nb);
    col += T * mix(neon(uColC), neon(route(uRoute.z + 0.5)), nb) * nb * 0.035 * (0.6 + 0.4 * length(dv)) * litAt(float(NL) + 1.0, 0.3);
  }

  // Its own move: the core gathers the nest's light (it swells as the front reaches it and holds the light when
  // the nest has gone out: a glow at its heart that the dark logos stand against); exactly 1 while it simply plays
  float gather = uOut.w > 0.0 ? smoothstep(4.5, 7.5, uOut.x) : 0.0;
  float coreOn = 1.0 + 0.6 * gather + 0.8 * flareAt(float(NL) + 1.2);

  // ---- light in the haze ----
  {
    // The core's halo: a point light's in-scattering, integrated exactly
    float tc = -dot(ro, rd);
    float h = max(length(ro + rd * tc), 0.004);
    float halo = (atan((tEnd - tc) / h) - atan(-tc / h)) / h;
    // Shafts: the haze between the camera and the core, cut by the logo's shadow cone
    float tS = min(tEnd, ro.z / max(-rd.z, 1e-3));
    vec3 acc = vec3(0.0);
    for (int i = 0; i < NH; i++) {
      float t = tS * (float(i) + jit) / float(NH);
      vec3 X = ro + rd * t;
      float r2 = dot(X, X);
      vec2 qc = OL + A * X.xy / max(X.z, 1e-4);
      float lit = smoothstep(-0.006, 0.006 + 0.02 * r2, sdLogo(qc));
      // The core shines mostly through the logo's own footprint, so the gaps between
      // the letters become shafts and the rest of the room stays dark
      vec2 bq = qc - OL;
      lit *= 0.12 + 0.88 * (1.0 - smoothstep(0.7, 1.7, length(bq * vec2(0.85, 3.6))));
      // club beams from the core (some phrases): spokes turning around the gap
      if (uFx.z > 0.001) {
        float ang = dot(bq, bq) > 1e-12 ? atan(bq.y, bq.x) : 0.0;
        float sp = clamp(0.5 + 0.5 * cos(ang * 5.0 + uFx.w * 2.0), 0.0, 1.0);
        sp *= sp;
        lit *= 1.0 + uFx.z * (2.5 * sp * sp * sp - 0.6);
      }
      float L = log(max(sqrt(r2), 1e-5) / (sgPass * A)) / -LNS;
      // the pulse rings out through the deep haze and fades before it reaches the camera,
      // so a beat lifts the light around the logos and never flips the whole frame
      // its own move: the light in the haze is drawn back into the core with the nest's (the flare at its front
      // rings out deep in the haze only, like the pulse)
      acc += vec3(lit / (r2 + 0.05)) * ((1.0 + 2.5 * pulseAt(L) * smoothstep(0.6, 2.0, L)) * litAt(L, 0.04) + 1.5 * flareAt(L) * smoothstep(0.6, 2.0, L));
    }
    acc *= tS / float(NH);
    col += hazeCol * acc * (0.022 + 0.012 * uBass) * (1.0 + 0.7 * uCalm) * T0;
    col += coreCol * (0.0008 * halo + 0.000004 * halo * halo) * (0.8 + 0.6 * uFx.x) * (coreOn + 2.5 * gather);
  }

  // ---- dust in the gaps: one self-similar shell between each pair of layers ----
  for (int j = 0; j < NL; j++) {
    float sgs = sg0 * exp(-(float(j) - 0.5) * LNS);
    float zs = sgs * (A - 0.5 * TH);
    float t = (zs - ro.z) / rd.z;
    if (t <= 0.0 || t > tEnd) continue;
    vec3 X = ro + rd * t;
    vec2 qd = X.xy / sgs;
    float cs = 0.09;
    float fpw = pix * t / (uFoc * sgs);
    float fade = smoothstep(3.0, 9.0, cs / fpw);       // cells under a few pixels would only sparkle
    if (fade <= 0.0) continue;
    vec2 cell = floor(qd / cs);
    vec2 hh = hash22(cell + mod(base + float(j), 16.0) * 17.31);
    if (hh.y > 0.55) continue;                         // about half the cells hold a mote
    vec2 pos = (cell + 0.25 + 0.5 * hh) * cs;
    vec2 dv = qd - pos;
    vec2 rdir = normalize(pos + 1e-5);
    float rad = cs * 0.025 * (0.4 + hh.x);
    float rr = max(rad, fpw * 0.7);
    float ln = max(rr, min(rr * (1.0 + 7.0 * uFx.y), 0.2 * cs));
    float al = dot(dv, rdir), ac = dot(dv, vec2(-rdir.y, rdir.x));
    float gl = exp(-sq(al / ln) - sq(ac / rr)) * (rad * rad) / (rr * ln);
    if (gl < 0.003) continue;
    float lit = coneLit(X, 0.01);
    float tw = 0.5 + 0.5 * sin(uTime * (2.0 + 5.0 * hh.x) + hh.y * 40.0);
    col += mix(uColA, neon(uColB) * 0.5, hh.x) * gl * fade * (0.08 + lit * (0.7 + 0.8 * tw * uHigh)) * T0 * litAt(float(j) + 0.5 - fz, 0.0);
  }

  // ---- the core itself: a hot point and an anamorphic streak through it ----
  {
    vec3 cv = transpose(uCamM) * (-ro);
    vec2 dp = p - cv.xy * uFoc / cv.z;
    float fl = (0.5 + 1.5 * uFx.x + 0.3 * uBass) * coreOn;
    col += coreCol * fl * exp(-abs(dp.y) * 300.0) * exp(-abs(dp.x) * 3.5) * 0.17 * T0;
    // a slow starburst of thin spikes
    float ra = (dot(dp, dp) > 1e-12 ? atan(dp.y, dp.x) : 0.0) + uFx.w / 3.0;
    float rl = length(dp);
    float spikes = pow(abs(cos(ra * 3.0)), 60.0) + 0.5 * pow(abs(cos(ra * 3.0 + 0.5236)), 90.0);
    col += coreCol * fl * spikes * exp(-rl * 12.0) * 0.06 * T0;
  }

  col += uColA * uDrop * 0.03;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

/**
 * A finer distance field of the logo than the shared uSdf (which is 512x128,
 * 8 bit): here the camera flies close enough to fill the screen with one
 * letter. Built once, from the shared logo texture's own pixels (red =
 * coverage), by an exact Euclidean distance transform; stored in logo units
 * as half floats so it filters linearly everywhere. 2048x512, about 2 MB.
 */
function fineSdf(): THREE.DataTexture {
  const logo = U.uLogo.value;
  const img = logo ? (logo.image as HTMLCanvasElement | null) : null;
  if (!img || !img.width) throw new Error('Zoom Through needs the shared logo texture (a canvas)');
  const W = img.width, H = img.height;
  // Read a copy (one readback, so the browser does not warn about the shared canvas)
  const copy = document.createElement('canvas');
  copy.width = W; copy.height = H;
  const ctx = copy.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Zoom Through: no 2D canvas');
  ctx.drawImage(img, 0, 0);
  const src = ctx.getImageData(0, 0, W, H).data;
  const n = W * H;
  const outside = new Float32Array(n), inside = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const on = src[i * 4] >= 128;
    outside[i] = on ? 0 : 1e20;
    inside[i] = on ? 1e20 : 0;
  }
  edt(outside, W, H);
  edt(inside, W, H);
  const unit = 2 / W; // logo units per pixel (the logo spans -1..1)
  const dist = outside; // reused: signed distance in pixels
  for (let i = 0; i < n; i++) {
    const c = src[i * 4] / 255;
    // Pixels on the edge know where it is from their coverage
    dist[i] = c > 0.02 && c < 0.98 ? 0.5 - c : Math.sqrt(outside[i]) - Math.sqrt(inside[i]) - (outside[i] > 0 ? 0.5 : -0.5);
  }
  // A small binomial blur irons out the pixel staircase on the A's and X's diagonals
  // (a straight edge is a linear field, which the blur leaves exactly where it was)
  blur5(dist, inside, W, H);
  const data = new Uint16Array(n);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      data[(H - 1 - y) * W + x] = THREE.DataUtils.toHalfFloat(dist[y * W + x] * unit); // flip: v points up
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RedFormat, THREE.HalfFloatType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/** In-place [1 4 6 4 1] / 16 blur along x then y (edges clamped); tmp is scratch of the same size. */
function blur5(a: Float32Array, tmp: Float32Array, W: number, H: number): void {
  for (let y = 0; y < H; y++) {
    const r = y * W;
    for (let x = 0; x < W; x++) {
      const x0 = Math.max(x - 2, 0), x1 = Math.max(x - 1, 0), x3 = Math.min(x + 1, W - 1), x4 = Math.min(x + 2, W - 1);
      tmp[r + x] = (a[r + x0] + 4 * a[r + x1] + 6 * a[r + x] + 4 * a[r + x3] + a[r + x4]) / 16;
    }
  }
  for (let y = 0; y < H; y++) {
    const y0 = Math.max(y - 2, 0) * W, y1 = Math.max(y - 1, 0) * W, y2 = y * W, y3 = Math.min(y + 1, H - 1) * W, y4 = Math.min(y + 2, H - 1) * W;
    for (let x = 0; x < W; x++) {
      a[y2 + x] = (tmp[y0 + x] + 4 * tmp[y1 + x] + 6 * tmp[y2 + x] + 4 * tmp[y3 + x] + tmp[y4 + x]) / 16;
    }
  }
}

/** Squared Euclidean distance transform in place (Felzenszwalb and Huttenlocher). */
function edt(g: Float32Array, W: number, H: number): void {
  const len = Math.max(W, H);
  const f = new Float32Array(len), d = new Float32Array(len), z = new Float32Array(len + 1);
  const v = new Int32Array(len);
  function pass(m: number): void {
    let k = 0;
    v[0] = 0; z[0] = -1e20; z[1] = 1e20;
    for (let q = 1; q < m; q++) {
      let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
      while (s <= z[k]) { k--; s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]); }
      k++;
      v[k] = q; z[k] = s; z[k + 1] = 1e20;
    }
    k = 0;
    for (let q = 0; q < m; q++) {
      while (z[k + 1] < q) k++;
      d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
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

class ZoomThrough extends ShaderScene {
  private u = {
    uFine: { value: null as THREE.Texture | null },
    uZoom: { value: 0 },
    uRo: { value: new THREE.Vector3(0, 0, 1) },
    uCamM: { value: new THREE.Matrix3() },
    uFoc: { value: 1.0 },
    uWave: { value: new THREE.Vector4() },
    uFx: { value: new THREE.Vector4() },
    uRoute: { value: new THREE.Vector4() },
    uSweep: { value: 0 },
    uCalm: { value: 0 },
    uOut: { value: new THREE.Vector4(OUT_FROM, OUT_SOFT, 0, 0) },
  };
  private fwd = new THREE.Vector3();
  private right = new THREE.Vector3();
  private up = new THREE.Vector3();
  private sway = 0;
  private swayY = 0;
  private roll = 0;
  private swayAmp = 0;
  private rollAmp = 0;
  private foc = 1;
  private trim = 0;
  private warm = 0;
  private haze = 1;
  private beams = 0;
  private beamAng = 0;
  private calm = 0;
  private accent = 0;
  private lastVariant = 0;
  private fresh = true;

  /**
   * Its own exit and entrance: the light is drawn back down the nest into the core, logo by logo from the camera
   * in, each trim flaring as the front goes past, until the logos are embers round the glowing core; and it pours
   * back out of the core the same way, the lens pushing in as it comes (on a drop in one beat, the page's flash on
   * top). At a phrase it leaves through the set's zoom-through: into its own core and out.
   */
  moves: Moves = {
    exit: { break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
  };

  constructor() {
    super('Zoom Through', 'peak', 1.0, FRAG);
    this.u.uFine.value = fineSdf();
    Object.assign(this.material.uniforms, this.u);
  }

  enter(): void {
    super.enter();
    this.sway = 0; this.swayY = 0; this.roll = 0; this.accent = 0;
    this.fresh = true;
  }

  update(f: Frame): void {
    const a = f.audio;
    const dt = f.dt > 0 && f.dt < 0.25 ? f.dt : 0;
    const phase = a ? a.beatPhase : 0;
    const inten = a ? Math.min(1, Math.max(0, a.intensity)) : 0.6;
    const kick = a ? a.kick : 0;
    const bpm = a && a.bpm > 0 ? a.bpm : 0;

    // Travel: the director's (slow in breakdowns) plus a shove on each beat
    const surge = (1 - Math.pow(1 - phase, 3) - phase) * inten;
    // Within each layer's cycle the zoom lingers while the next logo is big and whole, then
    // rushes through the gap: a smooth periodic warp (same speed at both ends: no seam)
    const z = (f.travel + surge) * RATE;
    const cyc = Math.floor(z), u = z - cyc;
    const w = u - WARP / (2 * Math.PI) * (Math.sin(2 * Math.PI * (u - WARP_AT)) + Math.sin(2 * Math.PI * WARP_AT));
    this.u.uZoom.value = cyc + w;
    const dw = 1 - WARP * Math.cos(2 * Math.PI * (u - WARP_AT));
    const speed = bpm / 60 * RATE * (0.12 + 0.9 * inten) * (1 + 3 * (Math.pow(1 - phase, 2) - 1 / 3) * inten) * dw;

    // Variant (every phrase): camera and colour routing, eased in
    const v = ((f.variant % 4) + 4) % 4;
    if (this.fresh) this.lastVariant = f.variant;
    if (f.variant !== this.lastVariant) { this.lastVariant = f.variant; this.accent = 1; }
    this.accent *= Math.exp(-dt * 1.2);
    // On entry the look starts where this phrase's variant wants it; later changes ease in
    const k = this.fresh ? 1 : 1 - Math.exp(-dt / 1.6);
    const tSwayAmp = v === 1 ? 0.16 : v === 3 ? 0.11 : 0.03;
    const tRollAmp = v === 2 ? 0.32 : v === 1 ? 0.1 : 0.05;
    const tFoc = v === 3 ? 1.2 : 1.05;
    this.swayAmp += (tSwayAmp - this.swayAmp) * k;
    this.rollAmp += (tRollAmp - this.rollAmp) * k;
    this.foc += (tFoc - this.foc) * k;
    this.trim += (v - this.trim) * k;
    this.warm += ((v === 0 || v === 2 ? 1 : 0) - this.warm) * k;
    this.haze += ((v === 1 ? 2.2 : v === 3 ? 0.5 : 1.0) - this.haze) * k;
    // A breakdown is a rest: slow wide beams turn in the haze while the kick is out
    this.calm += (Math.min(1, Math.max(0, (0.55 - inten) / 0.35)) - this.calm) * (this.fresh ? 1 : 1 - Math.exp(-dt / 1.2));
    this.beams += (Math.max(v === 2 ? 1 : 0, 0.85 * this.calm) - this.beams) * k;
    this.beamAng = (this.beamAng + dt * (0.12 + 0.3 * inten)) % (Math.PI * 2);
    this.sway = (this.sway + dt * (0.35 + 0.25 * inten)) % (Math.PI * 2);
    this.swayY = (this.swayY + dt * 1.7 * (0.35 + 0.25 * inten)) % (Math.PI * 2);
    this.roll = (this.roll + dt * 0.21) % (Math.PI * 2);

    const cx = this.swayAmp * Math.sin(this.sway);
    const cy = 0.006 * Math.sin(this.swayY);
    const r = this.rollAmp * Math.sin(this.roll) - 0.6 * cx;
    this.u.uRo.value.set(cx, cy, 1);
    // Look at the core (with a little lead in the sway's direction)
    this.fwd.set(-cx * 0.7, -cy, -1).normalize();
    this.up.set(Math.sin(r), Math.cos(r), 0);
    this.right.crossVectors(this.fwd, this.up).normalize();
    this.up.crossVectors(this.right, this.fwd);
    this.u.uCamM.value.set(
      this.right.x, this.up.x, this.fwd.x,
      this.right.y, this.up.y, this.fwd.y,
      this.right.z, this.up.z, this.fwd.z,
    );
    // Its own move: how far the light has gone into the core (its exit, or its entrance played backwards). 0 while
    // no own move plays, so the picture is the usual one at exit 0 and arrive 1; everything it changes is a pure
    // function of it (no state, no rate), so a change that runs backwards undoes it exactly.
    const g = moveOf(f);
    const ge = g * g * (3 - 2 * g);
    this.u.uOut.value.set(outFront(g), OUT_SOFT, OUT_FLARE * Math.min(1, g * 10), g);
    this.u.uFoc.value = this.foc * (1 - (f.exit > 0 ? 0 : OUT_LENS * ge));

    // A pulse leaves the core on the off-beat and lands on the big logo on the kick
    // (stronger when it lands on the bar's downbeat)
    const wp = (phase + 0.45) % 1;
    const lands = a ? (a.beatInBar + (phase >= 0.55 ? 1 : 0)) % 4 : 1;
    this.u.uWave.value.x = 1.35 + (0.45 - wp) * 9;
    this.u.uWave.value.y = (0.25 + 0.75 * inten) * (bpm > 0 ? 1 : 0) * Math.min(1, wp * 6) * (lands === 0 ? 1.15 : 0.75);
    // The drop: a shock front out of the core over about a second and a half
    const df = a ? a.dropFlash : 0;
    const tDrop = df > 0.002 ? -0.7 * Math.log(df) : 99;
    this.u.uWave.value.z = 5.5 - tDrop * 3.2;
    this.u.uWave.value.w = df > 0.002 ? 2.0 * Math.min(1, df * 2) : 0;
    this.u.uFx.value.set(kick * (0.3 + 0.7 * inten), speed, this.beams, this.beamAng);
    this.u.uRoute.value.set(this.trim * 0.75, this.warm, this.haze, this.accent);
    // from just past one side to just past the other, so the wrap at the bar line is never seen
    this.u.uSweep.value = a ? 0.9 - 1.8 * a.barPhase : 0;
    this.u.uCalm.value = this.calm;
    this.fresh = false;
  }
}

/** How far its own move has gone, 0..1 (0 while no own move plays; a frame's bad value counts as none). */
function moveOf(f: Frame): number {
  if (!f.own) return 0;
  const x = f.exit > 0 ? f.exit : 1 - f.arrive;
  return x > 0 ? (x < 1 ? x : 1) : 0;
}

/** Infinite zoom: logos nested inside logos, flying through each one. */
export function infiniteZoom(): ShaderScene {
  return new ZoomThrough();
}
