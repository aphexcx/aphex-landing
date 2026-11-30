// Iso City: ported from 'Genuary 2025 day 5' by Kali, shadertoy.com/view/X3KcWR
// His isometric fractal city: cir1, cir2, struc, de, the march, its lighting and its shadow are his
// maths, unchanged. Added here: the page's beat in place of his clock, a journey across the city, the
// palette, and the Aphex logo as a block of letters that hovers over the city and, in breakdowns,
// comes down onto a plaza the city clears for it.
//
// Cost: his 3x3 supersampling (nine marches a pixel) is one march here, the march starts at the top
// of the city instead of in the sky with 80 steps (his 100), and the shadow ray (24 steps, his 30) stops
// once it is above everything that can cast. The logo's edges and his two hard-edged patterns are
// smoothed analytically instead. About 6 ms a frame at 1920x1080 on an M2 Max (his: ~45 ms).

import * as THREE from 'three';
import { Frame, Moves, ShaderScene } from '../scene';
import { journey } from './kit';

const FRAG = /* glsl */ `
uniform sampler2D uSdf;
uniform mat3 uRot;      // view -> world: his two rotations (the second one turns on some phrases)
uniform vec3 uPan;      // world position of the view's origin, 20 units back along the view from the ground point under the screen's centre
uniform vec3 uLight;    // his key light, view-space (-1, 1, -1), in world
uniform vec3 uAnchor;   // the logo's centre, in world
uniform vec4 uCam;      // zoom, logo scale, logo half thickness, night (0 day .. 1 night)
uniform vec4 uWave;     // kick ring radius, ring strength, stripe phase, light pulse
uniform vec2 uRing2;    // the ring before it (radius, strength): it runs out and fades while a new one starts
uniform vec4 uLand;     // plaza (0 none .. 1 the city cleared under the logo), sweep position, drop, the music's beat position mod 64
uniform vec4 uFront;    // its own exit and entrance: the front's centre (x, z), its radius and its width; all 0 while it simply plays
uniform vec4 uMove;     // its own exit and entrance: the front's glow, the light the sunk ground keeps, its lift

// 1 below lo, 0 above hi (smoothstep with edge0 > edge1 is undefined in GLSL ES, so never write it that way)
float sdown(float lo, float hi, float x) { return 1.0 - smoothstep(lo, hi, x); }

// Its own exit and entrance (only while one plays: uFront.w > 0). The city stands inside a front round the ground
// seen behind the logo and lies sunk into the ground outside it: the front runs in to the logo as the city sinks,
// out from it as the city rises. x: how much of the city stands at a ground point; y: how far the front lifts the
// terraces past their height there (behind its edge); z: its glow (a rim near the edge, where the city breaks
// ground; smooth at both ends, so no hard leading edge). Both profiles peak at 1.
vec3 cityRise(vec2 w) {
  float s = clamp((uFront.z - length(w - uFront.xy)) / uFront.w, 0.0, 1.0);
  float r = 1.0 - s;
  return vec3(s * s * (3.0 - 2.0 * s), 6.75 * s * s * r * uMove.z, 28.94 * s * s * r * r * r * uMove.x);
}
// a normal from a gradient, with a finite answer where the field is flat (normalize(0) is NaN)
vec3 safeNormal(vec3 g, vec3 fallback) { float l2 = dot(g, g); return l2 > 1e-14 ? g * inversesqrt(l2) : fallback; }

// ---------------- Kali's city (his maths; the x, y orbit traps renamed kx, ky) ----------------
float kx, ky;
float cir1(vec2 p) {
  kx = 1000.; ky = 1000.;
  for (float i = 0.; i < 7.; i++) {
    p = abs(p) / clamp(p.x * p.y, .3, 5.) - 1.;
    kx = min(kx, abs(p.x));
    ky = min(ky, abs(p.y));
  }
  kx = exp(-.5 * kx);
  ky = exp(-1. * ky);
  return kx - ky * .1;
}
float cir2(vec2 p) {
  p.x -= 1.5;
  float x = 1000., y = 1000.;
  for (float i = 0.; i < 5.; i++) {
    p = abs(p) / clamp(abs(p.x * p.y), .2, 2.) - 1.;
    x = min(x, abs(p.x));
    y = min(y, abs(p.y));
  }
  y = exp(-.7 * y) - x * .1;
  return y;
}
float struc(vec3 p) {
  float d = length(p + vec3(0., -3., 0.)) + .6;
  d = min(d, length(p.xy + vec2(0., -3.)) + 1.3);
  d = min(d, length(p.zy + vec2(0., -3.)) + 1.5);
  vec2 s = sign(p.xz);
  p.xz = abs(p.xz);
  d = min(d, max(length(p.xz - 5. - s * .5) + .5 + p.y * .2, p.y - 2.));
  return d;
}

// ---------------- The logo's plan ----------------
const float ELEV_S = 0.5646;   // sin(0.6): how much the floor is squashed on screen
// Plan coordinates of a world point in logo space (x -1..1, y -0.25..0.25), stretched in depth so the
// roof reads true on screen
vec2 logoPlan(vec2 w) {
  vec2 r = w - uAnchor.xz;
  vec2 u = vec2(uRot[0].x, uRot[0].z);           // screen-right along the floor
  return vec2(dot(r, u), dot(r, vec2(-u.y, u.x)) * ELEV_S) / uCam.y;
}
float sdLogo2(vec2 q) {
  vec2 b = vec2(1.0, 0.25);
  vec2 c = clamp(q, -b, b);
  float d = (texture2D(uSdf, vec2(c.x * 0.5 + 0.5, c.y * 2.0 + 0.5)).r - 0.5) * 0.25;
  return d + length(q - c);
}
// The plaza: a rounded clearing under the logo, deeper on the viewer's side so nothing in front hides it
float plaza(vec2 q) {
  vec2 c = q - vec2(0.0, -0.55);
  vec2 b = vec2(1.12, 0.95);
  vec2 dd = abs(c) - b;
  float sd = length(max(dd, 0.0)) + min(max(dd.x, dd.y), 0.0);
  return sdown(0.0, 0.35, sd) * uLand.x;
}

float de(vec3 p) {   // p in world: his rotations and pan are already applied
  vec3 w = p;
  p.xz = mod(p.xz, 16.) - 8.;
  float r1 = cir1(p.xz * .1);
  float r2 = cir2(p.yz * .02);
  float pz = uLand.x > 0.001 ? plaza(logoPlan(w.xz)) : 0.0;
  float h = (r1 * .7 + r2 * 1.2) * (1.0 - pz * 0.65);
  // a ring of lift runs out from under the logo on every kick (the ground only: nothing rises past 4.6)
  float ring = 0.0;
  if (uWave.y > 0.01 || uRing2.y > 0.01) {
    float rl = length(w.xz - uAnchor.xz);
    float r1 = (rl - uWave.x) * 0.9, r2 = (rl - uRing2.x) * 0.9;
    ring = min(exp(-r1 * r1) * uWave.y + exp(-r2 * r2) * uRing2.y, 1.0);
  }
  if (uFront.w > 0.0) {   // its own exit and entrance: the city sinks into the ground, the front lifts it past its height
    vec3 m = cityRise(w.xz);
    h *= m.x;
    ring = min(ring + m.y, 1.0);
  }
  float d = min(p.y - h * (1.0 + ring * 0.45), struc(p) + pz * 6.0 - h);   // his min(p.y, struc) - h
  return d * .5;
}
float det = 0.005;
vec3 normalC(vec3 p) {
  vec2 e = vec2(0.0, det);
  return safeNormal(vec3(de(p + e.yxx), de(p + e.xyx), de(p + e.xxy)) - de(p), vec3(0.0, 1.0, 0.0));
}

float deLogo(vec3 p) {
  float d2 = sdLogo2(logoPlan(p.xz)) * uCam.y;
  float dy = abs(p.y - uAnchor.y) - uCam.z;
  float rr = 0.035 * uCam.y;
  vec2 w = vec2(d2 + rr, dy + rr);
  return min(max(w.x, w.y), 0.0) + length(max(w, 0.0)) - rr;
}

// Lights flying in lanes just over the rooftops, two layers crossing each other
vec3 drones(vec3 from, vec3 dir, float tHit) {
  vec3 acc = vec3(0.0);
  for (int k = 0; k < 2; k++) {
    float fk = float(k);
    float t = (from.y - (4.68 + fk * 0.08)) / -dir.y;
    if (t > tHit) continue;
    vec2 w = (from + dir * t).xz;
    vec2 a = k == 0 ? w : w.yx;
    // nine lanes and six slots per 16 units, so the pattern repeats with the city (no pop when the pan wraps)
    float lane = mod(floor(a.y * (9.0 / 16.0)), 9.0);
    float across = (fract(a.y * (9.0 / 16.0)) - 0.5) * (16.0 / 9.0);
    float sgn = hash11(lane * 3.7 + fk) > 0.5 ? 1.0 : -1.0;
    // speeds of 0.5, 0.75 or 1 unit a beat: over 64 beats each moves a whole number of 16s, so the wrap of uLand.w is seamless
    float s = a.x - sgn * uLand.w * (0.5 + 0.25 * floor(hash11(lane * 1.9 + fk) * 2.999)) + hash11(lane * 1.3) * 10.0;
    float cell = mod(floor(s * (6.0 / 16.0)), 6.0);
    float along = (fract(s * (6.0 / 16.0)) - 0.5) * (16.0 / 6.0);
    float on = step(0.6, hash21(vec2(lane, cell) + fk * 17.0));
    if (uFront.w > 0.0) on *= cityRise(w).x;   // they fly over the city that stands
    float core = exp(-(across * across + along * along) * 700.0);
    float behind = -along * sgn;           // > 0: behind the light (it moves toward +a.x when sgn > 0), where its trail is
    float trail = exp(-across * across * 1600.0) * exp(-behind * 5.0) * step(0.0, behind);
    vec3 c = hash11(lane + cell * 0.37) > 0.45 ? uColA : uColB;
    acc += c * on * (core * 1.6 + trail * 0.3);
  }
  return acc;
}

vec3 hue(vec3 c) { return c / max(max(c.r, c.g), max(c.b, 1e-3)); }
// His picture is display values (Shadertoy shows fragColor as sRGB). The page multiplies by its exposure,
// applies ACES and encodes sRGB after the scene: turn a display value into the scene value that comes out as it.
vec3 toScene(vec3 c) {
  c = clamp(c, 0.0, 0.98);
  vec3 L = mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c));
  vec3 qa = 2.51 - 2.43 * L, qb = 0.03 - 0.59 * L, qc = -0.14 * L;
  return (-qb + sqrt(qb * qb - 4.0 * qa * qc)) / (2.0 * qa) / (0.75 + 0.2 * uInt);
}

void main() {
  vec2 uv = (gl_FragCoord.xy - uRes * 0.5) / uRes.y;
  float zoom = uCam.x;
  vec3 dir = uRot[2];
  vec3 from = uRot * vec3(uv * zoom, 0.) + uPan;   // his from = (uv * 5, -6): an orthographic camera
  vec3 cA = hue(uColA), cB = hue(uColB), cC = hue(uColC);
  float night = uCam.w;
  float px = zoom / uRes.y;          // one pixel, in world units

  // --- the logo: the slab's height band, then a short march inside it ---
  float ty0 = (from.y - (uAnchor.y + uCam.z + 0.02)) / -dir.y;
  float ty1 = (from.y - (uAnchor.y - uCam.z - 0.02)) / -dir.y;
  float tl = ty0, tm = ty0, dm = 1e9;
  float eps = max(0.0004, px * 0.25);
  bool lhit = false;
  for (int i = 0; i < 24; i++) {
    float d = deLogo(from + dir * tl);
    if (d < dm) { dm = d; tm = tl; }
    if (d < eps) { lhit = true; break; }
    tl += d;
    if (tl > ty1) break;
  }
  // coverage: full on a hit, a soft silhouette from the closest approach on a near miss (no stair steps)
  float logoA = lhit ? 1.0 : sdown(0.0, px * 1.3, dm);

  // --- his march, started at the top of the city instead of in the sky ---
  vec3 p = from + dir * max(0.0, (from.y - 4.6) / -dir.y);
  float d = 0.;
  for (int i = 0; i < 80; i++) {
    p += d * dir;
    d = de(p);
    if (d < det) break;
  }
  bool hit = d < det;
  float cx = hit ? kx : 1.0, cy = hit ? ky : 0.5;
  vec3 n = vec3(0.0, 1.0, 0.0);
  float shadow = 1.0;
  if (hit) {
    n = normalC(p);
    vec3 shadowRay = p + n * 0.01;
    float bandLo = uAnchor.y - uCam.z - 0.02, bandHi = uAnchor.y + uCam.z + 0.02;
    for (int i = 0; i < 24; i++) {
      float sd = de(shadowRay);
      if (shadowRay.y < bandLo) sd = min(sd, (bandLo - shadowRay.y) / uLight.y + 0.01);   // land on the slab's band, never jump it
      else if (shadowRay.y < bandHi) sd = min(sd, deLogo(shadowRay));
      if (sd < 0.005) { shadow = 0.0; break; }
      shadowRay += uLight * sd;
      if (shadowRay.y > uAnchor.y + uCam.z + 0.1 && shadowRay.y > 4.6) break;   // above all that can cast
    }
  }
  // his two hard steps, smoothed over a pixel
  float wx = clamp(fwidth(cx), 1e-4, 0.05);
  float lines = sdown(.87 - wx, .87 + wx, cx);
  float sv = cy * 3. - uWave.z;
  float wy = clamp(fwidth(sv), 1e-4, 0.25);
  // his bands (a quarter of each cycle) by day; at night they narrow to neon lines
  float hw = mix(.125, .035, night);
  float stripe = sdown(-wy, wy, abs(fract(sv - hw + .5) - .5) - hw);

  // the ring that runs out on the kick, and the logo's light falling on the city
  float rl = length(p.xz - uAnchor.xz);
  float rd1 = (rl - uWave.x) * 0.9, rd2 = (rl - uRing2.x) * 0.9;
  float ring = min(exp(-rd1 * rd1) * uWave.y + exp(-rd2 * rd2) * uRing2.y, 1.0);
  vec3 mv = vec3(1.0, 0.0, 0.0);   // its own exit and entrance: how much of the city stands here, its lift, its glow
  if (uFront.w > 0.0) { mv = cityRise(p.xz); ring = min(ring + mv.z, 1.0); }
  float under = sdLogo2(logoPlan(p.xz));
  float pool = sdown(-0.03, 0.02, under) * smoothstep(-3.5, 0.0, p.y - uAnchor.y);

  // --- his lighting (display values), the palette's colours, the beat ---
  float dif = smoothstep(.8, 1., max(0., dot(uLight, n)));
  dif += smoothstep(.5, .8, max(0., dot(-dir, n))) * .35;
  // his copper stays the city's own colour (tinted a little by the palette); his teal and orange
  // accents take the palette's B and C
  vec3 key = vec3(1.8, 1., .5) * mix(vec3(1.0), 0.35 + 0.65 * cA, 0.45) * mix(1.0, 0.3, night);
  vec3 col = key * dif;
  col += lines * mix(vec3(0., 1., 1.), cB, 0.42) * (.5 + ring * 0.7 + night * 0.35);
  col *= .3 + shadow * .7;
  col += stripe * mix(vec3(1., 0.3, 0.1), cC, 0.42) * (1.0 + night * 0.4 + ring * 0.5);
  col *= 1.0 - sdown(-0.05, 0.25, under) * 0.3 * (1.0 - night);     // the logo keeps the sky off
  col += cA * pool * (0.12 + 0.3 * uWave.w) * (0.3 + night);
  // windows on the city's walls: a few by day, the whole city at night; the hats make them twinkle
  vec3 pc = vec3(mod(p.x, 16.), p.y, mod(p.z, 16.));   // the city's own tile: no pop when the pan wraps
  vec3 wc = floor(pc * vec3(7.0, 9.0, 7.0));
  float wh = hash21(wc.xz * 0.37 + wc.y * 1.71);
  float wall = sdown(0.2, 0.45, abs(n.y)) * float(hit);
  vec3 wcell = fract(pc * vec3(7.0, 9.0, 7.0));
  float pane = step(0.25, wcell.y) * step(wcell.y, 0.75) * step(0.2, max(wcell.x, wcell.z)) * step(min(wcell.x, wcell.z), 0.8);
  float lit = step(0.8 - 0.25 * night, wh) * pane * wall;
  float twinkle = 0.65 + 0.35 * sin(wh * 60.0 + uLand.w * 3.14159265) * uHigh;
  col += lit * mix(vec3(1.0, 0.75, 0.45), mix(cA, cB, step(0.5, fract(wh * 7.0))), 0.6) * (0.08 + 0.75 * night) * twinkle;
  if (uFront.w > 0.0) col *= uMove.y + (1.0 - uMove.y) * mv.x;   // the sunk city's lights are out
  // depth: the further the ray goes below the rooftops, the more the city falls away into a dark haze
  float below = max(0.0, length(p - from) - (from.y - 4.6) / -dir.y);
  vec3 fogc = mix(vec3(0.015, 0.04, 0.05), cC * 0.06, 0.5);
  col = mix(col, fogc, (1.0 - exp(-below * 0.13)) * (0.6 + 0.2 * night) * float(hit));
  col += .05;
  if (!hit) col = vec3(.05);
  col *= exp(-2. * length(gl_FragCoord.xy / uRes - .5)) * 0.6 + .55;   // his vignette, gentler (the page adds one; the logo sits in the middle)
  // the city stays under the bloom's threshold (his brightest copper shows at ~86 %); only light blooms
  col = min(toScene(col), vec3(0.9));
  col *= min(1.0, 0.68 / max(dot(col, vec3(0.299, 0.587, 0.114)), 1e-4));   // pale highlights too
  // a soft dark halo round the letters, so they never melt into a bright patch of city behind them
  col *= 1.0 - 0.6 * sdown(0.0, 0.14 * uCam.y, dm);
  // and a calm pocket behind the whole word: the city darker and greyer there, full strength at the edges
  vec3 ar = uAnchor - uPan;
  vec2 lc = vec2(dot(ar, uRot[0]), dot(ar, uRot[1])) / zoom;   // the logo's centre on screen
  float scrim = sdown(0.55, 1.05, length((uv - lc) / vec2(0.78, 0.26))) * 0.36;
  col = mix(col, vec3(dot(col, vec3(0.299, 0.587, 0.114))), scrim * 0.6) * (1.0 - scrim);

  // --- light falling from the logo's underside to the city (HDR, the bloom takes it) ---
  float beam = 0.0;
  float jit = hash21(gl_FragCoord.xy + fract(uLand.w * 7.31) * 61.0);
  float tA = ty1, tB = length(p - from);
  vec2 qa = logoPlan((from + dir * tA).xz), qb = logoPlan((from + dir * tB).xz);
  vec2 lo = min(qa, qb), hi = max(qa, qb);
  // only rays whose path under the logo crosses its plan need the samples
  if (tB > tA && hi.x > -1.05 && lo.x < 1.05 && hi.y > -0.3 && lo.y < 0.3) {
    for (int i = 0; i < 8; i++) {
      float tt = mix(tA, tB, (float(i) + jit) / 8.0);
      vec3 q = from + dir * tt;
      float inside = sdown(-0.02, 0.015, sdLogo2(logoPlan(q.xz)));
      beam += inside * exp(-(uAnchor.y - q.y) * 0.5);
    }
    beam *= (tB - tA) / 8.0;
  }
  col += uColA * beam * 0.035 * (0.35 + 1.1 * uWave.w) * (0.15 + night);
  // the drones fly just over the rooftops: under the hovering logo, over it once it has landed
  vec3 dr = drones(from, dir, tB) * (1.0 - uLand.x) * (0.25 + 0.75 * uInt);
  bool droneOver = uAnchor.y + uCam.z < 4.68;
  if (!droneOver) col += dr;

  // --- the logo ---
  if (logoA > 0.0) {
    vec3 lp = from + dir * tm;
    vec2 e = vec2(0.0, 0.002);
    vec3 ln = safeNormal(vec3(deLogo(lp + e.yxx), deLogo(lp + e.xyx), deLogo(lp + e.xxy)) - deLogo(lp), vec3(0.0, 1.0, 0.0));
    vec2 q = logoPlan(lp.xz);
    float edge = -sdLogo2(q) * uCam.y;                // world distance in from the letter's edge
    float top = smoothstep(0.55, 0.9, ln.y);
    float side = (lp.y - uAnchor.y) / uCam.z;          // -1 bottom .. 1 top of the slab
    // roof: dark glass that carries the palette, fine panel lines, a lit rim, a sheen once a bar
    vec3 glass = mix(uColC, uColB, 0.5 + 0.6 * uv.y) * 0.06 + uColA * 0.015;
    vec2 pg = abs(fract(q * vec2(24.0, 24.0)) - 0.5);
    float panel = smoothstep(0.47, 0.5, max(pg.x, pg.y)) * smoothstep(0.03 * uCam.y, 0.08 * uCam.y, edge);
    float sw = (q.x - q.y * 1.5 - uLand.y) * 6.0;
    float sweep = exp(-sw * sw);
    float rim = sdown(0.012 * uCam.y, 0.045 * uCam.y, edge);
    float inner = sdown(0.04 * uCam.y, 0.16 * uCam.y, edge) * (1.0 - rim);
    // the letters are the brightest thing on screen, but kept near 1 so the bloom haloes them, not the city
    vec3 roof = glass + uColB * panel * 0.06 + uColA * sweep * (0.12 + 0.2 * uInt) * (1.0 - rim)
      + uColA * rim * (0.75 + 0.55 * uWave.w + 0.6 * uLand.z) + uColB * inner * 0.1;
    // walls: dark metal in his key light, one lit slit that pulses on the beat, a few windows on the hats
    float slit = sdown(0.04, 0.16, abs(side + 0.15));
    float win = step(0.6, fract(q.x * 90.0)) * step(0.82, hash11(floor(q.x * 90.0) + floor(uLand.w) * 7.1)) * step(abs(side - 0.4), 0.18);
    vec3 wall = uColC * 0.025 + toScene(key * 0.2) * max(dot(ln, uLight), 0.0) * 0.35
      + uColB * slit * (0.6 + 0.9 * uWave.w) + uColA * win * (0.3 + 0.8 * uHigh)
      + uColA * smoothstep(0.8, 1.0, side) * 0.3;
    // glints where the bevels face his light
    vec3 hv = normalize(uLight - dir);
    vec3 glint = uColA * pow(max(dot(ln, hv), 0.0), 40.0) * 0.7 * (1.0 - top * 0.8);
    roof += glint; wall += glint;
    vec3 lc = mix(wall, roof, top);
    col = mix(col, lc, logoA);
  }
  if (droneOver) col += dr;
  gl_FragColor = vec4(col, 1.0);
}`;

const ELEV = 0.6;
const BASE_AZ = 0.6;
const CITY = 16; // the city repeats every 16 units in x and z

// Its own exit and entrance: the front is centred on the ground seen behind the logo, at this height, and reaches
// the ground the camera sees between these heights (the march starts at 4.6: nothing stands above it)
const LIFT_Y = 1.5;
const GROUND_LO = -0.5;
const GROUND_HI = 4.6;

function wrapCity(x: number): number { return x - Math.floor(x / CITY) * CITY; }
function clamp01(x: number): number { return x > 0 ? (x < 1 ? x : 1) : 0; }   // NaN: 0
function approach(cur: number, target: number, rate: number, dt: number): number {
  return cur + (target - cur) * (1 - Math.exp(-dt * rate));
}

/** Kali's isometric fractal city, crossed on the beat, with the logo hovering over it. */
export class IsoCity extends ShaderScene {
  /**
   * Its own exit and entrance (transitions-interface.md): the city itself. Leaving at a breakdown, it sinks into the
   * ground from the edges of the picture in to the logo, its lights going out, until the logo hangs alone over the
   * dark ground in its own light. Coming in, it rises out of the ground round the logo and spreads to the edges, the
   * front lifting the terraces past their height as it passes: on a drop it slams out from the kick, at a breakdown
   * it grows slowly through the night. At a phrase or a return it is pushed on, a step a beat, as its journey goes.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, return: 'push', phrase: 'push' },
    arrive: { drop: { own: 1, under: 'cut' }, break: { own: 12, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  };
  private uRot = { value: new THREE.Matrix3() };
  private uPan = { value: new THREE.Vector3() };
  private uLight = { value: new THREE.Vector3() };
  private uAnchor = { value: new THREE.Vector3() };
  private uCam = { value: new THREE.Vector4() };
  private uWave = { value: new THREE.Vector4() };
  private uRing2 = { value: new THREE.Vector2() };
  private uLand = { value: new THREE.Vector4() };
  private uFront = { value: new THREE.Vector4() };
  private uMove = { value: new THREE.Vector4() };
  private ex = new THREE.Vector3();
  private ey = new THREE.Vector3();
  private ez = new THREE.Vector3();
  private panX = 3;
  private panZ = 5;
  private lastJ = -1;
  private az = BASE_AZ;
  private dirA = Math.PI * 0.25;
  private zoom = 5;
  private night = 0;
  private land = 0;
  private dip = 0;
  private ringAge = 99;
  private ringPow = 0;
  private ring2Age = 99;   // the ring before the current one: a second onset never snaps it away
  private ring2Pow = 0;
  private stripe = 0;
  private aspect = 16 / 9;

  constructor() {
    super('Iso City', 'both', 0.6, FRAG);
    Object.assign(this.material.uniforms, {
      uRot: this.uRot, uPan: this.uPan, uLight: this.uLight, uAnchor: this.uAnchor,
      uCam: this.uCam, uWave: this.uWave, uRing2: this.uRing2, uLand: this.uLand, uFront: this.uFront, uMove: this.uMove,
    });
  }

  resize(w: number, h: number): void { if (w > 0 && h > 0) this.aspect = w / h; }

  enter(): void {
    super.enter();
    // somewhere else in the city each time
    this.panX = Math.random() * CITY;
    this.panZ = Math.random() * CITY;
    this.lastJ = -1;
    this.ringAge = 99;
    this.ring2Age = 99;
    this.dip = 0;
  }

  update(f: Frame): void {
    const a = f.audio;
    const dt = f.dt > 0 ? f.dt : 0;           // the page already caps a stall at 0.5 s
    const v = f.variant;
    const int = Math.min(1, Math.max(0, a.intensity));
    const bps = a.bpm > 0 ? a.bpm / 60 : 2;

    // Journey: the city slides under the camera along a street axis; each phrase turns it a quarter
    const first = this.lastJ < 0;             // first frame since enter(): start in place, no catching up
    const j = journey(f);
    let ds = first ? 0 : j - this.lastJ;
    if (ds < -2048) ds += 4096;               // the director wraps travel at 4096 beats
    if (!(ds >= 0 && ds < 8)) ds = 0;         // a re-sync of the beat clock: hold still for a frame
    this.lastJ = j;
    const dirT = (v % 4) * Math.PI / 2 + Math.PI * 0.25;
    const azT = BASE_AZ + Math.floor(v / 2) * Math.PI / 2;
    const zoomT = (a.breakdown ? 5.9 : 4.7) + ((v >> 1) % 2) * 0.45 - a.dropFlash * 0.5;
    const nightT = a.breakdown ? 1 : 0.12 * (1 - int);
    if (first) {
      this.dirA = dirT; this.az = azT; this.zoom = zoomT; this.night = nightT;
      this.land = a.breakdown ? 0.6 : 0;
    }
    let dd = dirT - this.dirA;
    dd = Math.atan2(Math.sin(dd), Math.cos(dd));
    this.dirA += dd * (1 - Math.exp(-dt * 0.7));
    const speed = 0.4;
    this.panX = wrapCity(this.panX + Math.cos(this.dirA) * ds * speed);
    this.panZ = wrapCity(this.panZ + Math.sin(this.dirA) * ds * speed);

    // Camera: his angle; every other phrase the city turns a quarter under the logo; wide and calm in breakdowns
    this.az = approach(this.az, azT, 1.2, dt);
    this.zoom = approach(this.zoom, zoomT, 0.9, dt);
    this.night = approach(this.night, nightT, 0.5, dt);
    // the logo comes down onto its plaza in a breakdown, and lifts off fast on the drop
    this.land = approach(this.land, a.breakdown ? 1 : 0, a.breakdown ? 0.35 : 1.6, dt);

    // the view's basis: his rot(.6) on yz, then the azimuth on xz
    const sE = Math.sin(ELEV), cE = Math.cos(ELEV), sA = Math.sin(this.az), cA = Math.cos(this.az);
    this.ex.set(cA, 0, sA);
    this.ey.set(-sE * sA, cE, sE * cA);
    this.ez.set(-cE * sA, -sE, cE * cA);
    this.uRot.value.set(this.ex.x, this.ey.x, this.ez.x, this.ex.y, this.ey.y, this.ez.y, this.ex.z, this.ey.z, this.ez.z);
    // the view's origin: back along the view from the ground point (panX, 1, panZ) under the screen's centre,
    // so a turn pivots on what is in the middle of the screen
    this.uPan.value.set(this.panX - 20 * this.ez.x, 1 - 20 * this.ez.y, this.panZ - 20 * this.ez.z);
    this.uLight.value.set(0, 0, 0).addScaledVector(this.ex, -1).addScaledVector(this.ey, 1).addScaledVector(this.ez, -1).normalize();

    // The logo: high over the towers, or low on its plaza; a dip on every kick
    if (a.onKick) this.dip += 0.18 * int;
    this.dip -= this.dip * Math.min(1, dt * 7);
    const s = this.zoom * 0.56;                  // the logo keeps its size on screen
    const half = 0.07 * s;
    const hov = 4.6 + half + 0.25 + (1.75 - 4.6) * this.land + Math.sin(f.t * 0.5) * 0.08 - this.dip;
    const sy = 0.12 - 0.22 * this.land;          // where it sits on screen (fraction of the height)
    // world point on the ray through screen (0, sy) at the logo's height
    const o = this.uPan.value;
    const ox = o.x + this.ey.x * sy * this.zoom;
    const oy = o.y + this.ey.y * sy * this.zoom;
    const oz = o.z + this.ey.z * sy * this.zoom;
    const t = (oy - hov) / -this.ez.y;
    this.uAnchor.value.set(ox + this.ez.x * t, hov, oz + this.ez.z * t);
    this.uCam.value.set(this.zoom, s, half, this.night);

    // --- its own exit and entrance: the city sinks into the ground toward the logo, or rises out of it ---
    // `fall`: how far the city has gone into the ground (its exit, or its entrance played backwards). 0 while no own
    // move plays: then both uniforms are 0 and the shader skips the move, so the picture is exactly the usual one at
    // exit 0 and arrive 1. Every value is a pure function of it and of this frame's camera, so a change that runs
    // back undoes it frame for frame.
    const fall = f.own ? clamp01(f.exit > 0 ? f.exit : 1 - f.arrive) : 0;
    if (fall > 0) {
      const drop = f.moment === 'drop', coming = !(f.exit > 0);
      const rise = 1 - fall;
      // the front's run: out through the ground behind the logo at speed (an entrance soon shows past it), easing
      // to the edges; on a drop all of it inside the kick's beat. Played as an exit, the city sinks from the edges
      // in, gathering pace as it closes on the logo. Finite slopes at both ends: no jump at either.
      const e = rise * (1 + 0.5 * fall);
      // the front's centre: the ground seen behind the logo (on the ray through it, at LIFT_Y)
      const tc = (oy - LIFT_Y) / -this.ez.y;
      const cx = ox + this.ez.x * tc, cz = oz + this.ez.z * tc;
      // how far from it the camera sees ground: the corners of the picture, at the lowest and the highest ground
      let reach = 0;
      for (let k = 0; k < 8; k++) {
        const cu = (k & 1 ? 0.5 : -0.5) * this.aspect * this.zoom, cv = (k & 2 ? 0.5 : -0.5) * this.zoom;
        const px = o.x + this.ex.x * cu + this.ey.x * cv, py = o.y + this.ey.y * cv, pz = o.z + this.ex.z * cu + this.ey.z * cv;
        const tt = (py - (k & 4 ? GROUND_HI : GROUND_LO)) / -this.ez.y;
        reach = Math.max(reach, Math.hypot(px + this.ez.x * tt - cx, pz + this.ez.z * tt - cz));
      }
      // the front's width: a share of its run, wider for a shorter move, so no block of the city stands up in a frame
      const mb = f.moveBeats > 0 ? f.moveBeats : 1;
      const width = reach * Math.min(0.5, 0.15 + 0.3 / Math.max(mb, 0.25));
      // the front runs from the logo (all sunk) to past the corners (all standing: the usual picture)
      this.uFront.value.set(cx, cz, e * (reach + width), width);
      // its glow (the terraces flare where the city breaks ground) and its lift (they overshoot their height behind
      // it): most on a drop, a little as the city sinks
      const glow = !coming ? 0.25 : drop ? 1 : f.moment === 'break' ? 0.4 : 0.55;
      const lift = !coming ? 0.1 : drop ? 0.5 : 0.15;
      this.uMove.value.set(glow, 0.3, lift, 0);
    } else {
      this.uFront.value.set(0, 0, 0, 0);
      this.uMove.value.set(0, 0, 0, 0);
    }

    // The ring of light: starts under the logo on every kick and runs out across the city
    // A new ring on every onset; the one on screen moves to the second slot and keeps running out
    // (a snare or a double hit 0.15 to 0.3 s after the kick used to snap it away mid-screen)
    if (a.onKick || a.onDrop) {
      this.ring2Age = this.ringAge; this.ring2Pow = this.ringPow;
      this.ringAge = 0; this.ringPow = a.onDrop ? 1.0 : 0.35 + 0.65 * int;
    }
    this.ringAge = Math.min(this.ringAge + dt * bps, 64);
    this.ring2Age = Math.min(this.ring2Age + dt * bps, 64);
    this.stripe = (this.stripe + dt * bps * 0.06 * (0.25 + int)) % 1;
    this.uWave.value.set(this.ringAge * 8.5, this.ringPow * Math.exp(-this.ringAge * 1.3) * (1 - 0.6 * this.land), this.stripe, a.beat * int + a.dropFlash);
    this.uRing2.value.set(this.ring2Age * 8.5, this.ring2Pow * Math.exp(-this.ring2Age * 1.3) * (1 - 0.6 * this.land));
    // a sheen crosses the roof once a bar
    // the music's own beat position (not the scene's count, which starts between two beats), mod 64
    this.uLand.value.set(this.land, -1.6 + 3.2 * a.barPhase, a.dropFlash, ((a.beatPos % 64) + 64) % 64);
  }
}
