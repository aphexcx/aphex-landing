// Solines: ported from 'Solines' by poljere (Pol Jeremias), shadertoy.com/view/MtBGRt
//
// The original is one pass: a warm radial sky, five glowing lines that wave
// with the sound (abs(1 / sin(y + wave))), and twenty bubbles that swell with
// it. Here its maths is kept as it is and the picture is built out from it:
// the line bundle becomes a sea of light, one bundle after another rolling in
// from the horizon as the camera glides over it; the bubbles float above it in
// three depths; the sky's bright centre is a sun behind a glass Aphex logo,
// with rays through the gaps between the letters and the logo's reflection
// breaking up on the lines below.
//
// The microphone texture the original reads is replaced by the page's beat:
// spectrum() below makes its spectrum row from the bands, the kick and the
// intensity (once a frame, into uReact), so every 'react' in the original
// still moves with the music.
// The stock 'RGBA Noise Small' texture it reads is generated below.
//
// Its own exit and entrance (moves, below; transitions-interface.md): a sunset
// and a sunrise over its sea. Leaving at a breakdown or a phrase, the light goes
// out of the sea, line by line from under the camera out to the horizon, and
// then the sun sinks into the water behind the glass logo, leaving a calm dusk
// with the logo's rim and the last line of light on the horizon. Coming in, the
// same backwards: the sun rises out of the sea behind the letters and the light
// rolls in over the water from the horizon to us, a bright crest at its front.
// On a drop it is all inside the beat: the sun leaps up on the kick and the
// crest races in, flinging the waves up as it passes.

import * as THREE from 'three';
import { Frame, Moves, ShaderScene } from '../scene';
import { P } from './kit';

const FRAG = /* glsl */ `
uniform sampler2D uSdf;
uniform sampler2D uNoise;   // the original's iChannel0: 64x64 RGBA noise
uniform float uPhrase;      // 0..1 through the 16-beat phrase
uniform vec4 uLook;         // x horizon height, y lines overhead (0..1), z camera roll, w eclipse (0..1)
uniform vec4 uLook2;        // x colour routing (0..1), y logo height above the horizon, z logo scale
// Its own move (all 0 while it simply plays; see moveUniforms()):
uniform vec4 uMove;         // x the light's front, y its half width (where a line lies: 0 the horizon, 1 the frame's edge),
                            // z the crest's light at the front, w how far the crest flings the waves up
uniform vec4 uMove2;        // x how far the sun has sunk, y the sunset (0..1), z the light gone from the sea (0..1),
                            // w 1 while a move is drawn

const float DZ = 0.8;       // world distance between two bundles of lines (1024 / DZ whole: no seam when travel wraps)
const float SPEED = 0.25;   // world distance per beat of travel
const float CAMH = 0.23;    // a bundle at depth 1 lies this far below the horizon

float gHy;                  // horizon (screen y)
vec2 gS;                    // the logo's centre (the sun's place)
vec2 gSun;                  // the sun: behind the logo, or sunk under the horizon in its own move
float gLs;                  // logo scale: screen units per logo unit
float gCam;                 // how far the camera has travelled over the sea
float gClear;               // 1, or less right round the letters: the lines make room for the logo
vec3 cIn, cOut, cLine, cLine2, cBub, cSun;

float sq(float x) { return x * x; }   // pow() is undefined for a negative base (NaN on Metal)
// The same hue at no more than luminance m: bright palettes (cyan, acid, white) would flood the bloom otherwise.
vec3 lumCap(vec3 c, float m) { return c * min(1.0, m / max(dot(c, vec3(0.2126, 0.7152, 0.0722)), 1e-4)); }

// The original's sound input (iChannel1, the spectrum row) where it samples it: [0..4] its lines (i / 5),
// [5..24] its bubbles (i / 20), [25..48] the far bubbles (i / 24). Made from the page's beat by spectrum() in TS.
uniform float uReact[49];

vec4 noiseAt(vec2 uv) { return textureLod(uNoise, uv, 0.0); }

// ---- the original's lines: five of them, verbatim maths ----
// q: the original's uv with 0.25 added to y (so the bundle sits at q.y = 0); sx: screen x for its brightness ramp.
// .x: the original's c (the five lines summed and clamped, its soft ribbon); .y: each line on its own, a crisp strand.
vec2 bundle(vec2 q, float sx, float n, float amp) {
  vec2 o = fract(n * vec2(0.6180339, 0.4142136));  // each bundle its own draw from the noise (bundle 0: the original's)
  float c = 0.0, strands = 0.0;
  for (int i = 0; i < 5; i++) {
    float i01 = float(i) / 5.0;
    float rnd = noiseAt(vec2(i01) + o).x;
    float react = uReact[i];
    float s = sin(clamp(q.y + sin(q.x * 4.0 * rnd + rnd * 7.0 + uTime * 0.75) * (0.01 + 0.15 * react) * amp, -1.5, 1.5));
    float c1 = (sx + 1.1 + react) * 0.004 * abs(1.0 / max(abs(s), 1e-5));
    c = clamp(c + c1, 0.0, 1.0);
    strands += min(c1 * c1, 1.0);
  }
  return vec2(c, strands);
}

// A sea (side = 1) or a ceiling (side = -1) of bundles in perspective. Each pixel looks at the
// bundles around its own depth; a smooth window keeps the sum seamless as they roll past.
vec3 lineField(vec2 p, float side, float camH, float refl) {
  float dy = (gHy - p.y) * side;
  if (dy <= 1e-4) return vec3(0.0);                                       // nothing that far out (and no overflow at the horizon)
  float z = camH / dy;
  float nf = (gCam + z) / DZ;
  float n0 = floor(nf);
  float waveF = mix(16.0, 0.3, smoothstep(0.0, 0.16, uPhrase));          // a light front rolls in on each phrase
  float waveA = smoothstep(0.0, 0.025, uPhrase) * (1.0 - smoothstep(0.12, 0.2, uPhrase));   // 0 on both sides of the phrase's wrap
  float dropF = 0.3 + 22.0 * uDrop * uDrop;                                // and a brighter one on the drop
  vec3 acc = vec3(0.0);
  for (int k = -2; k <= 3; k++) {
    float n = n0 + float(k);
    float zr = n * DZ - gCam;
    float w = 1.0 - smoothstep(2.0, 3.0, abs(n - nf));
    if (zr < 0.08 || w <= 0.0) continue;
    float yc = gHy - side * camH / zr;
    vec2 q = vec2(p.x * zr, (p.y - yc) * zr * side);
    // its own move: the light's front over the sea, by where this bundle lies on the screen (0 the horizon,
    // 1 the frame's edge): nearer than the front it is dark; a crest of light at the front flings the waves up
    float lit = 1.0, crest = 0.0;
    if (uMove2.w > 0.0) {
      float s = camH / (zr * max(side > 0.0 ? gHy + 0.5 : 0.5 - gHy, 0.05));
      lit = 1.0 - smoothstep(uMove.x - uMove.y, uMove.x + uMove.y, s);
      crest = exp(-sq((s - uMove.x) / (2.0 * uMove.y)));
    }
    vec2 b = bundle(q, p.x, mod(n, 1280.0) + (side < 0.0 ? 2000.5 : 0.0), 1.0 + uMove.w * crest);
    float fog = exp(-zr * 0.17);
    float near = smoothstep(0.08, 0.9, zr);
    float lift = 1.0 + 1.6 * exp(-abs(zr - waveF) * 1.2) * waveA + 1.6 * exp(-abs(zr - dropF) * 1.5) * uDrop;
    vec3 lc = mix(cLine, cLine2, 0.5 + 0.5 * sin(q.x * 0.6 - uTime * 0.45 + n * 1.7));   // colour travels along the wave
    lc = mix(cOut * 0.6, lc, fog);                                                       // and fades into the haze
    acc += lc * (b.y + b.x * b.x * 0.08) * w * fog * near * lift * lit * (1.0 + uMove.z * crest);   // crisp strands in a faint ribbon of their own glow
  }
  return acc * 0.65 * mix(0.75, 1.0, smoothstep(0.2, 0.8, uInt)) * (1.0 + 0.55 * uKick * uInt) * (1.0 + refl * 0.8);
}

// ---- the logo ----
float sdLogo(vec2 lp) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(lp, -b, b);
  float d = (textureLod(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5), 0.0).r - 0.5) * 0.25;
  return d + length(lp - q);
}
float logoAt(vec2 lp, float lod) {
  vec2 uv = vec2(lp.x * 0.5 + 0.5, lp.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  return textureLod(uLogo, uv, lod).r;
}

// ---- sky: the original's radial gradient around the sun, at dusk, with clouds ----
float fbm(vec2 uv) {
  float s = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { s += a * noiseAt(uv).y; uv = uv * 2.0 + vec2(0.13, 0.37); a *= 0.5; }
  return s / 0.9375;
}
vec3 skyGrad(vec2 p) {
  float r = length(p - gSun);
  vec3 bg = mix(cIn, cOut, clamp(r, 0.0, 1.0));                 // the original: mix(centre, edge, r)
  bg *= 0.32 / (1.0 + r * r * 8.0);                              // dusk: the edges fall away
  vec2 e = (p - gSun) / (gLs * vec2(0.95, 0.30));
  float sunAmt = mix(0.35, 1.0, uLook.w);                        // full behind dark glass, dimmed behind lit glass
  bg += (lumCap(mix(cLine2, cSun, 0.35), 0.6) * exp(-dot(e, e) * 1.8) * 0.5 + cSun * exp(-r * 10.0) * 0.25) * sunAmt;   // the sun, as wide as the logo behind it
  return bg;
}
vec3 sky(vec2 p) {
  vec3 bg = skyGrad(p);
  float dy = p.y - gHy;
  float cz = 0.16 / (dy + 0.035);
  vec2 cuv = vec2(p.x * cz * 0.45, (cz + gCam) * 0.25);
  float cl = smoothstep(0.5, 0.78, fbm(cuv)) * smoothstep(0.0, 0.08, dy);
  float r = length((p - gSun) * vec2(0.6, 1.0));
  vec3 lit = mix(cOut * 0.05, mix(cIn, cSun, 0.4) * 0.5, exp(-r * 3.5));       // silver linings near the sun, dark far from it
  bg = mix(bg, lit, cl * 0.75);
  bg += cIn * 0.3 * exp(-abs(dy) * 70.0) * (0.5 + 0.5 * exp(-abs(p.x) * 2.0));   // horizon haze
  bg += cSun * exp(-abs(dy) * 420.0) * exp(-abs(p.x) * 1.6) * (0.5 + 0.4 * uBeat);   // the sun's line on the horizon
  return bg;
}

// ---- the sea: the sky mirrored, the sun and the logo broken up on the water, glints ----
vec3 sea(vec2 p, out float refl) {
  float dy = gHy - p.y;
  float z = CAMH / max(dy, 1e-3);
  float rip = sin(z * 37.0 - uTime * 1.9) * 0.010 + sin(z * 11.0 + uTime * 1.1 + p.x * 3.0) * 0.008;
  vec2 m = vec2(p.x + rip * (0.6 + 0.6 * uInt), 2.0 * gHy - p.y);
  vec3 col = skyGrad(m) * 0.32;
  vec2 lm = (m - gS) / gLs;
  float letters = logoAt(lm, 2.0);
  float column = exp(-abs(m.x - gS.x) * 5.0) * exp(-abs(dy) * 2.2) * (1.0 - uMove2.y);   // the sun's path (gone when it has set)
  float sunR = column * (1.0 - letters * uLook.w) + letters * (1.0 - uLook.w) * 0.8;
  refl = sunR * 1.4;
  col += cSun * sunR * 0.18;
  // glints on the water, densest in the sun's path
  vec2 sp = vec2(p.x * z * 9.0, (z + gCam) * 7.0);
  vec2 id = floor(sp);
  vec2 f = fract(sp) - 0.5;
  id.y = mod(id.y, 7168.0);                                     // travel wraps at 1024: the same glints after it
  float h = hash21(id);
  vec2 off = vec2(hash21(id + 7.1), hash21(id + 3.7)) - 0.5;
  float tw = pow(max(0.0, sin(uTime * (2.0 + h * 3.0) + h * 40.0)), 24.0);
  float g = (1.0 - smoothstep(0.0, 0.12, length(f - off * 0.6))) * tw * step(0.55, h);
  col += cSun * g * (column * 3.0 + 0.15) * exp(-z * 0.12) * (1.0 + uHigh);
  col += cIn * 0.2 * exp(-abs(dy) * 60.0);                      // haze on the far water
  col += cSun * exp(-dy * 420.0) * exp(-abs(p.x) * 1.6) * (0.5 + 0.4 * uBeat);   // the sun's line on the horizon
  float swell = smoothstep(0.75, 1.0, sin((z + gCam) * 4.0 * TAU + sin(p.x * z * 2.0 + uTime * 0.5)));   // fine swell lines on the water
  col += mix(cIn, cSun, column) * swell * 0.05 * exp(-z * 0.25) * (1.0 + column * 4.0);
  return col;
}

// ---- the original's bubbles, plus a far layer ----
vec3 bubbles(vec2 p, inout float cover) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 20; i++) {
    float i01 = float(i) / 20.0;
    float react = uReact[5 + i];
    vec2 rnd = noiseAt(vec2(i01)).xy;
    vec2 rnd2 = rnd - 0.5;
    rnd2 = vec2(0.85 * sin(rnd2.x * 200.0 + rnd2.y * uTime * 0.1),
                -0.1 - 0.15 * sin(rnd2.x * rnd2.x * 200.0 + uTime * rnd2.x * 0.25));
    rnd2.y += gHy + 0.02;                                          // they ride with the horizon
    float d = length(p - rnd2);
    float R = clamp(0.03 * rnd.y + react * 0.05, 0.0, 1.0);
    float rad = 1.0 - R;
    float disc = smoothstep(rad, rad + 0.015, 1.0 - d);            // the original's circle
    float e = R - 0.0075;
    float ring = exp(-sq((d - e) * 260.0)) * step(0.004, e);
    float hl = (1.0 - smoothstep(0.0, max(e * 0.5, 1e-4), length(p - rnd2 + vec2(0.38, -0.38) * e))) * step(0.004, e);
    acc += cBub * (disc * 0.14 + ring * 0.85 + hl * disc * 1.0);
    cover = max(cover, disc);
  }
  for (int i = 0; i < 24; i++) {
    float i01 = float(i) / 24.0;
    vec2 rnd = noiseAt(vec2(i01) + vec2(0.5, 0.25)).xy;
    vec2 rnd2 = rnd - 0.5;
    vec2 c = vec2(0.95 * sin(rnd2.x * 150.0 + rnd2.y * uTime * 0.07),
                  gHy + 0.02 + 0.045 * sin(rnd2.x * rnd2.x * 170.0 + uTime * rnd2.x * 0.2));
    float R = 0.004 + 0.008 * rnd.y + uReact[25 + i] * 0.006;
    float d = length(p - c);
    acc += cBub * 0.6 * ((1.0 - smoothstep(R - 0.003, R, d)) * 0.5 + exp(-sq((d - R) * 500.0)));
  }
  return acc;
}

vec3 world(vec2 p) {
  vec3 col;
  float refl = 0.0;
  if (p.y < gHy) col = sea(p, refl);
  else col = sky(p);
  col += lineField(p, 1.0, CAMH, refl) * gClear;
  float overhead = uLook.y * smoothstep(0.3, 0.65, uInt);        // in a breakdown the camera rises out of the corridor
  if (overhead > 0.01) col += lineField(p, -1.0, 0.34, 0.0) * overhead * 0.5 * gClear;
  float cover = 0.0;
  vec3 b = bubbles(p, cover);
  return col * (1.0 - cover * 0.35) + b * (1.0 - 0.6 * uMove2.z);
}

// ---- light from the sun, blocked by the letters, streaming out through the gaps ----
float sunLight(vec2 q) {
  vec2 e = (q - gSun) / (gLs * vec2(0.95, 0.30));
  float hid = (1.0 - smoothstep(gHy - 0.02, gHy + 0.02, q.y)) * uMove2.y;   // a sun that has set is behind the sea
  return exp(-dot(e, e) * 1.6) * (1.0 - logoAt((q - gS) / gLs, 3.0)) * (1.0 - hid);
}
float rays(vec2 p) {
  vec2 st = (gSun - p) * (0.85 / 24.0);
  vec2 q = p + st * hash21(p * 1931.0 + fract(uTime * 7.0));
  float sum = 0.0, w = 1.0;
  for (int i = 0; i < 24; i++) { sum += sunLight(q) * w; w *= 0.94; q += st; }
  return sum / 24.0;
}

// ---- out-of-focus orbs right in front of the lens ----
vec3 bokeh(vec2 p) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 7; i++) {
    float i01 = float(i) / 7.0;
    vec4 r = noiseAt(vec2(i01) + vec2(0.13, 0.71));
    float R = 0.07 + 0.09 * r.x;
    vec2 c = vec2((r.z * 2.0 - 1.0) * 0.95 + 0.05 * sin(uTime * 0.13 + float(i)),
                  mod(r.y * 1.5 + uTime * 0.012 * (0.5 + r.w) + uTravel * (1.5 / 1024.0), 1.5) - 0.75);
    float d = length(p - c);
    float disc = (1.0 - smoothstep(R * 0.82, R, d));
    float rim = disc * smoothstep(R * 0.7, R * 0.98, d);
    acc += mix(cLine, cSun, r.w) * (disc * 0.05 + rim * 0.06) * (0.7 + 0.5 * uBeat);
  }
  return acc;
}

void main() {
  ${P}
  p = rot(uLook.z) * p;
  gHy = uLook.x;
  gS = vec2(0.0, gHy + uLook2.y);
  gSun = gS - vec2(0.0, uMove2.x);
  gLs = uLook2.z * (1.0 + 0.025 * uKick * uInt);
  gCam = journey() * SPEED;

  // colour: the original's roles (warm centre, deeper edge, light lines, near-white bubbles) from the live palette
  vec3 A = uColA, B = uColB, C = uColC;
  float rt = uLook2.x;
  cIn = mix(mix(A, B, 0.55), mix(A, C, 0.5), rt);
  cOut = mix(mix(B, C, 0.7), mix(C, B, 0.4), rt);
  cLine = lumCap(mix(mix(A, B, 0.6), mix(A, C, 0.55), rt), 0.5);
  cLine2 = lumCap(mix(B, mix(B, C, 0.5), rt) * 1.2, 0.55);
  cBub = mix(A, vec3(1.0), 0.5);
  cSun = mix(A, vec3(1.0), 0.25);

  vec2 lp = (p - gS) / gLs;
  float sd = sdLogo(lp);
  float px = 1.2 / (uRes.y * gLs);
  float ecl = uLook.w;
  float corona = uLook.w * (1.0 - 0.6 * uMove2.y);                 // the sun's light round dark glass, less once it has set
  gClear = mix(0.3, 1.0, smoothstep(0.0, 0.2, sd));
  vec3 col;
  if (sd > 0.06) {
    col = world(p);
    col += cSun * (exp(-sd * 22.0) * (0.12 + 0.15 * uBeat) + exp(-sd * 40.0) * (0.5 + 0.25 * uBeat) * corona);   // halo; a corona round dark glass
  } else {
    // glass: a rounded bevel from the distance field, refracting the world behind it
    float e = 0.004;
    vec2 g = vec2(sdLogo(lp + vec2(e, 0.0)) - sdLogo(lp - vec2(e, 0.0)),
                  sdLogo(lp + vec2(0.0, e)) - sdLogo(lp - vec2(0.0, e))) / (2.0 * e);
    float bev = 0.028;
    float t = clamp(-sd / bev, 0.0, 1.0);
    float slope = (1.0 - t) / sqrt(max(1.0 - (1.0 - t) * (1.0 - t), 0.02));
    vec3 n = normalize(vec3(g * slope * 0.6, 1.0));
    float inside = (1.0 - smoothstep(-px, px, sd));
    vec2 refr = -n.xy * 0.07 * gLs * inside;
    vec3 behind = vec3(0.0);
    if (inside > 0.0) behind = world(p + refr);                               // the world is drawn once a pixel away from the rim
    vec3 face = behind * mix(0.25, 0.05, ecl) + cSun * (1.0 - ecl) * (1.15 + 0.35 * t);   // dark glass, or white-hot
    face += cLine * (0.15 + 0.25 * uBeat) * (1.0 - t) * mix(1.0, 0.4, ecl);                  // light caught in the glass
    // key light from the upper left, rim from the sun behind, a glint sweeping on each bar
    vec3 L = normalize(vec3(-0.45, 0.75, 0.55));
    float spec = pow(max(dot(n, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0), 60.0);
    float rim = pow(max(1.0 - n.z, 0.0), 1.2);
    float sw = mix(-2.2, 2.2, smoothstep(0.0, 0.4, uBar));                     // starts and ends off the logo: no pop at the bar's wrap
    float sweep = exp(-sq((lp.x + lp.y * 1.6 - sw) * 5.0)) * (1.0 - smoothstep(0.35, 0.45, uBar));
    face += cSun * (spec * 2.2 + rim * mix(0.6, 1.0, ecl) * (1.6 + 1.2 * uBeat + 1.5 * uDrop)) + cSun * sweep * (0.5 + 2.2 * (1.0 - t)) * (0.5 + 0.5 * uInt);
    float ang = length(n.xy) > 1e-4 ? atan(n.y, n.x) : 0.0;                         // atan(0, 0) is undefined (the flat face)
    face += pal(ang / TAU + uTime * 0.04) * rim * (0.5 + 0.5 * uBeat);   // the bevel splits the light into the palette
    // solines inside the glass: thin wavy threads of light running through the letters
    float fl = abs(fract(lp.y * 13.0 + 0.3 * sin(lp.x * 5.0 + uTime * 0.75)) - 0.5);
    face += cLine2 * smoothstep(0.44, 0.5, fl) * t * (0.3 + 0.6 * uBeat * ecl + 0.5 * ecl);   // a thin thread where fl nears 0.5
    vec3 outside = vec3(0.0);
    if (inside < 1.0) outside = world(p);
    outside += cSun * (exp(-max(sd, 0.0) * 22.0) * (0.12 + 0.15 * uBeat) + exp(-max(sd, 0.0) * 40.0) * (0.5 + 0.25 * uBeat) * corona);
    col = mix(outside, face, inside);
    col += cSun * exp(-abs(sd) / px * 0.7) * (0.9 + 0.8 * uBeat) * smoothstep(-0.02, 0.0, sd);   // the edge itself
  }
  float ry = rays(p);
  col += lumCap(mix(cLine2, cSun, 0.5), 0.6) * ry * ry * mix(0.35, 1.5, ecl) * (1.0 + 0.6 * uBeat + 1.2 * uDrop + 0.6 * (1.0 - smoothstep(0.2, 0.6, uInt)));
  // dust drifting in the light
  vec2 dg = p * vec2(70.0, 70.0) + vec2(uTime * 0.6, uTime * 0.35);
  vec2 did = floor(dg);
  float dh = hash21(did);
  float dust = (1.0 - smoothstep(0.0, 0.09, length(fract(dg) - 0.5 - (vec2(hash21(did + 1.3), hash21(did + 9.1)) - 0.5) * 0.7))) * step(0.82, dh);
  col += cSun * dust * ry * 6.0;
  col += bokeh(p) * (1.0 - uMove2.z);
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}
`;

interface Look { hy: number; ceil: number; roll: number; ecl: number; route: number; lift: number; ls: number }

/** One look per phrase, cycling (Frame.variant bumps every 16 beats). */
const LOOKS: Look[] = [
  { hy: -0.03, ceil: 0, roll: 0.0, ecl: 1, route: 0, lift: 0.19, ls: 0.46 },     // sunset over the sea, the logo eclipsing the sun
  { hy: 0.07, ceil: 0, roll: 0.035, ecl: 0, route: 1, lift: 0.15, ls: 0.45 },    // high glide, the logo white-hot
  { hy: 0.0, ceil: 1, roll: -0.03, ecl: 1, route: 0, lift: 0.04, ls: 0.46 },     // a corridor of lines into the sun
  { hy: -0.1, ceil: 0, roll: 0.02, ecl: 0, route: 1, lift: 0.22, ls: 0.48 },     // low over the water, big sky
];

/**
 * The original's spectrum row (Shadertoy's microphone texture, iChannel1 row 0), made from the page's beat:
 * a body falling from the bass to the highs, each band on its own part of it, the kick pumping the low end,
 * all scaled by the intensity. f is the position along the row (0 = bass).
 */
function spectrum(f: number, bass: number, mid: number, high: number, kick: number, intensity: number): number {
  const g = Math.min(1, Math.max(0, intensity));
  let s = 0.30 + 0.30 * Math.pow(1 - f, 1.5) * (0.5 + 0.5 * g);
  s += Math.min(bass, 1.2) * 0.22 * (1 - f) * (1 - f);
  s += Math.min(mid, 1.2) * 0.16 * Math.exp(-((f - 0.4) * 3.5) * ((f - 0.4) * 3.5));
  s += Math.min(high, 1.2) * 0.20 * f * f;
  s += kick * g * 0.42 * Math.pow(1 - f, 2.5);
  return s > 1 ? 1 : s > 0 ? s : 0; // NaN (no audio yet) reads as 0
}

/** Where the shader samples the spectrum: its lines, its bubbles, the far bubbles (see uReact). */
const REACT_AT: number[] = [];
for (let i = 0; i < 5; i++) REACT_AT.push(i / 5);
for (let i = 0; i < 20; i++) REACT_AT.push(i / 20);
for (let i = 0; i < 24; i++) REACT_AT.push(i / 24);

/** 64x64 RGBA noise: the original's stock 'RGBA Noise Small' (iChannel0), made here. */
function noiseTexture(): THREE.DataTexture {
  const n = 64 * 64 * 4;
  const data = new Uint8Array(n);
  let s = 0x2f6b1d3;
  for (let i = 0; i < n; i++) {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    data[i] = ((t ^ (t >>> 14)) >>> 0) & 255;
  }
  const tex = new THREE.DataTexture(data, 64, 64, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

function finite(x: number, fallback: number): number {
  return typeof x === 'number' && isFinite(x) ? x : fallback;
}
function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}
function smooth(x: number): number {
  return x * x * (3 - 2 * x);
}

/** How far under the horizon the sun sinks at the end of its sunset (screen units below the horizon). */
export const SUN_UNDER = 0.16;
/** Where the light's front starts and ends a move, less its half width (1 = the frame's lower edge). */
export const FRONT_HOME = 1.25;

/**
 * Its own move as the shader's two uniforms, a pure function of the frame's change fields (and the look's logo
 * height `lift`, which the move does not touch): so a change that runs back undoes itself, and while no own move
 * plays every value is exactly 0 (the usual picture).
 * `m`: how far the sun has gone down: its own exit, or its own entrance played backwards.
 */
export function moveUniforms(f: Frame, lift: number, move: THREE.Vector4, move2: THREE.Vector4): void {
  const m = !f.own ? 0 : clamp01(f.exit > 0 ? finite(f.exit, 0) : 1 - finite(f.arrive, 1));
  if (!(m > 0)) {
    move.set(0, 0, 0, 0);
    move2.set(0, 0, 0, 0);
    return;
  }
  const drop = f.moment === 'drop' && !(f.exit > 0);
  const entrance = !(f.exit > 0);
  // The light leaves the sea first and then the sun sets (and, backwards, the sun rises and then the light rolls
  // in). On a drop it is all in the beat: the sun is up in its first half and the crest crosses the sea after it.
  const eL = drop ? clamp01(m / 0.9) : smooth(clamp01(m / 0.8));
  const eS = drop ? smooth(clamp01((m - 0.55) / 0.45)) : smooth(clamp01((m - 0.3) / 0.7));
  // The front's half width is a share of the move, so a short one (a drop at 174 BPM: 20 frames) lights each line
  // over several frames, not one.
  const beats = Math.max(1, finite(f.moveBeats, 1));
  const w = Math.min(0.55, Math.max(0.2, 1.4 / beats));
  // Where the front is: well past the frame's edge at home (every line lit, in the corners of a rolled camera too:
  // a line there lies at up to 1.1), past the horizon when the light is gone. Its height on the screen closes on the
  // horizon a little faster at first, as a sea in perspective asks.
  const front = (FRONT_HOME + 2 * w) * Math.pow(1 - eL, 1.6) - w;
  // the crest: none at home (it has faded before the front leaves the frame's edge), none once the sea is dark
  const sb = Math.sin(Math.PI * eL);
  const bell = sb * sb;
  const crest = (drop ? 2.0 : entrance ? 1.4 : 0.8) * bell;
  const fling = (drop ? 2.5 : 0.6) * bell;
  const sink = eS * (Math.max(0, finite(lift, 0)) + SUN_UNDER);
  move.set(front, w, crest, fling);
  move2.set(sink, eS, eL, 1);
}

export class Solines extends ShaderScene {
  /**
   * Its own exit and entrance (transitions-interface.md): the sunset and the sunrise over its sea. It leaves at a
   * breakdown slowly (the light goes out of the sea, then the sun sets: a calm dusk for the fade) and at a phrase
   * in three beats; it comes in at a breakdown slowly, at a return or a phrase in three beats, and on a drop
   * inside the beat. A return away from it takes the page's pick.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
    arrive: {
      drop: { own: 1, under: 'cut' },
      break: { own: 8, under: 'fade' },
      return: { own: 3, under: 'fade' },
      phrase: { own: 3, under: 'fade' },
    },
  };
  private uPhrase = { value: 0 };
  private uReact = { value: new Float32Array(REACT_AT.length) };
  private uLook = { value: new THREE.Vector4() };
  private uLook2 = { value: new THREE.Vector4() };
  private uMove = { value: new THREE.Vector4() };
  private uMove2 = { value: new THREE.Vector4() };
  private cur: Look = Object.assign({}, LOOKS[0]);
  private snap = true;

  constructor() {
    super('Solines', 'both', 0.45, FRAG);
    const u = this.material.uniforms;
    u.uNoise = { value: noiseTexture() };
    u.uPhrase = this.uPhrase;
    u.uReact = this.uReact;
    u.uLook = this.uLook;
    u.uLook2 = this.uLook2;
    u.uMove = this.uMove;
    u.uMove2 = this.uMove2;
    this.apply();
  }

  enter(): void {
    super.enter();
    this.snap = true;
  }

  update(f: Frame): void {
    const a = f.audio;
    const v = (((f.variant + this.uSeed.value) % LOOKS.length) + LOOKS.length) % LOOKS.length;
    const to = LOOKS[v] || LOOKS[0];
    const k = this.snap ? 1 : 1 - Math.exp(-Math.max(0, f.dt || 0) * 0.9);
    this.snap = false;
    const c = this.cur;
    c.hy += (to.hy - c.hy) * k;
    c.ceil += (to.ceil - c.ceil) * k;
    c.roll += (to.roll - c.roll) * k;
    c.ecl += (to.ecl - c.ecl) * k;
    c.route += (to.route - c.route) * k;
    c.lift += (to.lift - c.lift) * k;
    c.ls += (to.ls - c.ls) * k;
    // a slow sway on top of the look's roll
    const sway = Math.sin((f.t || 0) * 0.11) * 0.012;
    this.apply(sway);
    moveUniforms(f, c.lift, this.uMove.value, this.uMove2.value);
    if (a) {
      const bi = ((a.beatIndex % 16) + 16) % 16;
      this.uPhrase.value = (bi + (a.beatPhase || 0)) / 16;
    }
    const r = this.uReact.value;
    for (let i = 0; i < REACT_AT.length; i++) {
      r[i] = a ? spectrum(REACT_AT[i], a.bass, a.mid, a.high, a.kick, a.intensity) : 0;
    }
  }

  private apply(sway = 0): void {
    const c = this.cur;
    this.uLook.value.set(c.hy, c.ceil, c.roll + sway, c.ecl);
    this.uLook2.value.set(c.route, c.lift, c.ls, 0);
  }
}
