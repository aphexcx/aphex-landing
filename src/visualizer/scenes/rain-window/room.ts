// The room on our side of the glass: the window's joinery and ironwork, the sill and what stands on it, the curtains, the
// plaster of the deep opening. The shapes are made in joinery.ts, the cloth in curtains.ts, the light in indoors.ts; here is
// what each of them is made of. What the sun lays on the sill comes through the glass: the panes, the drops, the word.

import * as THREE from 'three';
import { Kit, mat, mesh, Now, OVER, Part, WIN } from './contract';
import { Curtains, RINGS } from './curtains';
import { GLASS, GlassUniforms } from './glass';
import { CUPS, INDOORS, POT } from './indoors';
import { FACE, frame, metal, panes, plaster, sill } from './joinery';
import { LAID, uLies } from './photo';
import { Packed } from './stock';

// All that is made of wood, plaster, metal and glass: the casements swing on their hinges
const SOLID_VS = /* glsl */ `
attribute float aPart; // 0 fixed, -1 the left casement, 1 the right one
attribute vec2 aHow;   // how worn, how deep in a corner
uniform float uOpen;
varying vec3 vP, vN; varying vec4 vT;
void main() {
  vec3 p = position, n = normal;
  if (abs(aPart) > 0.5) {
    float a = aPart * uOpen * 1.25, c = cos(a), s = sin(a), hx = aPart * WIN.y;
    p.x -= hx;
    p = vec3(c * p.x - s * p.z, p.y, s * p.x + c * p.z);
    n = vec3(c * n.x - s * n.z, n.y, s * n.x + c * n.z);
    p.x += hx;
  }
  vP = p; vN = n; vT = vec4(uv, aHow);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const WOOD = /* glsl */ `
uniform sampler2D uPine, uPineN;
varying vec3 vP, vN; varying vec4 vT;
/** The pine as it is after many winters: the scan is fresh varnish, orange and dark. */
vec3 pine(vec2 t) { vec3 c = texture2D(uPine, t).rgb; return mix(vec3(lum(c)), c, 0.62) * vec3(2.1, 2.3, 2.65); }
/** A varnished face in the room's light. ao: how open it lies; sun: how much of the sun reaches it; fire: how much of the fire. */
vec3 varnished(vec3 n, vec3 v, vec3 base, float rough, float f0, float ao, float sun, float fire, vec3 day) {
  vec3 s = sunIn(), r = reflect(-v, n), rays = sunlight() * sun;
  // (a casement that stands open hangs in the day itself)
  float outdoors = smoothstep(-0.10, -0.5, vP.z);
  vec3 e = (mix(windowOn(vP, n) * day, skyLight(n) + uSunC * uSunAt.z * 1.6 * max(dot(n, sunWay()), 0.0), outdoors) + around(vP, n, day)) * ao + rays * max(dot(n, s), 0.0);
  // (red light on red wood: all of it would be the strongest colour of the storm)
  vec3 col = base * e + mix(base, vec3(lum(base)), 0.40) * firelit(vP, n) * fire * 0.62 * mix(ao, 1.0, 0.35);
  col += mirrored(vP, r, rough, day) * fresnel(dot(n, v), f0) * (1.0 - 0.45 * rough) * sqrt(ao);
  return col + rays * glint(n, v, s, rough) * fresnel(dot(unit(s + v), v), f0);
}
`;
const WOOD_FS = /* glsl */ `
void main() {
  vec3 g = unit(vN), v = unit(uEye - vP), day = daylight();
  if (dot(g, v) < 0.0) g = -g;
  vec2 t = vT.xy / 7.4;
  vec3 base = pine(t), m = texture2D(uPineN, t).rgb;
  float near = smoothstep(17.0, 5.0, distance(uEye, vP)), worn = clamp(vT.z, 0.0, 1.0), dirt = clamp(vT.w, 0.0, 1.0);
  vec3 n = bumped(g, vP, t, (m.xy - 0.5) * vec2(1.0, -1.0) * (0.7 + 0.9 * near));
  // hands and years have rubbed its edges bare, and darkened what lies back
  float rub = worn * smoothstep(0.30, 0.75, 0.65 * vnoise(vT.xy * vec2(1.3, 5.0)) + 0.35 * vnoise(vT.xy * vec2(9.0, 23.0)));
  base = mix(base * 0.92, base * vec3(1.5, 1.45, 1.4) + 0.045, 0.75 * rub);
  base *= 1.0 - 0.55 * dirt * (0.6 + 0.4 * vnoise(vT.xy * 6.0));
  float rough = calmed(clamp(0.16 + 0.62 * m.z + 0.18 * rub + 0.20 * dirt, 0.12, 0.9), g);
  // where the rain comes in it stands on the rail and in the corners
  float low = vP.y - SILL, wet = uGust.w * smoothstep(1.3, 0.1, low + 1.2 * vnoise(vec2(vP.x * 1.7, 3.0))) * smoothstep(-0.5, 0.2, vP.z);
  base *= 1.0 - 0.45 * wet; rough = mix(rough, 0.10, 0.8 * wet);
  float ao = (1.0 - 0.50 * dirt) * (1.0 - 0.55 * exp(-max(low, 0.0) * 5.0) * step(-0.01, low)) * mix(1.0, 0.45, smoothstep(6.6, 8.2, abs(vP.x)) * step(0.0, vP.z) * (1.0 - 0.7 * uGlass.z));   // (the curtains stand before it)
  vec3 col = varnished(n, v, base, rough, 0.045, ao, through(cameBy(vP + g * 0.02), 0.3) * step(0.02, vP.z), past(vP, toFire(vP), 0.10), day);
  gl_FragColor = vec4(col * (1.0 - uVeil.y), 1.0);
}`;
const SILL_FS = /* glsl */ `
/** What a wet cup once left on the varnish: a ring, not whole. */
float ringAt(vec2 p, vec2 c, float r) { vec2 d = p - c; float l = length(d); return exp(-sq((l - r) / 0.022)) * smoothstep(0.25, 0.8, vnoise(d * 2.2 / max(l, 0.05) + c)); }
void main() {
  vec3 g = unit(vN), v = unit(uEye - vP), day = daylight();
  // two boards, each from another place in the tree
  float second = step(2.58, vT.y);
  vec2 t = (vT.xy + mix(vec2(1.3, 0.35), vec2(4.35, 3.05), second)) / 7.4;
  vec3 base = pine(t), m = texture2D(uPineN, t).rgb;
  float near = smoothstep(17.0, 5.0, distance(uEye, vP)), top = smoothstep(0.6, 0.95, g.y), nose = clamp(vT.z, 0.0, 1.0);
  float gap = abs(vT.y - 2.58 - 0.012 * (vnoise(vec2(vT.x * 2.0, 1.0)) - 0.5)), seam = smoothstep(0.022, 0.006, gap);
  vec3 n = bumped(g, vP, t, (m.xy - 0.5) * vec2(1.0, -1.0) * (1.5 + 1.0 * near) + vec2(0.0, sign(vT.y - 2.58) * 0.5 * smoothstep(0.05, 0.015, gap)));
  float tone = 1.02 + 0.30 * vnoise(vP.xz * vec2(0.22, 0.6) + second * 9.0);
  base = base * tone * mix(1.0, 1.12, second);
  float rub = max(nose * smoothstep(0.25, 0.7, vnoise(vec2(vT.x * 1.1, 7.0)) * 0.7 + 0.3 * vnoise(vT.xy * vec2(7.0, 20.0))), 0.35 * smoothstep(0.62, 0.8, vnoise(vP.xz * vec2(0.5, 0.9) + 4.0)));
  base = mix(base, base * 1.45 + 0.04, 0.7 * rub);
  float ring = top * max(ringAt(vP.xz, vec2(0.95, 3.35), 0.33), 0.7 * ringAt(vP.xz, vec2(1.32, 3.05), 0.33));
  base = mix(base, base * vec3(0.62, 0.55, 0.50), 0.6 * ring);
  base *= 1.0 - 0.8 * seam;
  float rough = clamp(0.05 + 0.44 * m.z + 0.22 * rub - 0.08 * ring, 0.07, 0.9);
  // the rain that came in: along the window it stands on the varnish in beads and a pool
  float in_ = vP.z - ${FACE.toFixed(3)}, wn = 0.65 * vnoise(vP.xz * vec2(1.1, 2.3)) + 0.35 * vnoise(vP.xz * vec2(4.0, 5.0) + 3.0), wet = uGust.w * top * smoothstep(0.50, 0.62, wn + 0.42 * exp(-max(in_, 0.0) * 1.5) - 0.10);
  // dust, that lies still: less where the picture lay before
  vec2 q = vP.xz - vec2(-4.46, 2.58); q = mat2(0.9945, 0.1045, -0.1045, 0.9945) * q;
  float lay = smoothstep(0.03, -0.03, max(abs(q.x) - 1.50, abs(q.y) - 1.22) + 0.03 * vnoise(vP.xz * 7.0));
  float dust = top * (1.0 - 0.88 * lay) * (1.0 - wet) * (0.35 + 0.65 * vnoise(vP.xz * vec2(1.6, 1.1) + 11.0)) * (0.65 + 0.7 * vnoise(vP.xz * 31.0)) * (1.0 - 0.7 * nose);
  float flat_ = max(dot(g, v), 0.0);
  rough = mix(rough + 0.16 * dust, 0.05, wet * 0.9);
  base *= 1.0 - 0.42 * wet;
  base = mix(base, vec3(0.42, 0.40, 0.37), dust * (0.07 + 0.34 * edgeOn(flat_, 3.0)));
  n = unit(mix(n, g, 0.85 * wet));                                        // (water lies flat over the grain)
  rough = calmed(rough, g);
  vec3 s = sunIn();
  float ao = beside(vP.xz) * (1.0 - 0.60 * exp(-max(in_, 0.0) * 7.0)) * (1.0 - 0.45 * smoothstep(6.4, 7.4, abs(vP.x)) * smoothstep(3.0, 1.6, vP.z)) * (1.0 - 0.6 * seam);
  if (g.y < -0.1 || vP.y < SILL - 0.35) ao *= 0.5;
  // the frame lies on it, and the one ray on both
  vec4 lies = top > 0.0 ? framed(vP) : vec4(1.0, 1.0, 1.0, 0.0);
  float sun = through(cameBy(vP), 1.0) * past(vP, s, 0.010) * step(0.05, in_ + 0.1) * lies.z * (1.0 - 0.8 * min(lies.w, 1.0));
  vec3 col = varnished(n, v, base, rough, 0.045, ao * lies.x, sun, past(vP, toFire(vP), 0.10) * lies.y, day), found = uSunC * lies.w * 2.0, from = unit(RAY);
  col += base * found * max(dot(n, from), 0.0) + found * glint(n, v, from, rough) * fresnel(dot(unit(from + v), v), 0.045);
  // the dust in the light that comes at us over it
  col += dust * 0.085 * edgeOn(flat_, 2.0) * (day * windowOn(vP, g) * 1.6 + sunlight() * sun * 1.3 + firelit(vP, g) * 0.8);
  gl_FragColor = vec4(col * (1.0 - uVeil.y), 1.0);
}`;
const PLASTER_FS = /* glsl */ `
uniform sampler2D uPlaster;
varying vec3 vP, vN; varying vec4 vT;
void main() {
  vec3 g = unit(vN), v = unit(uEye - vP), day = daylight(), m = texture2D(uPlaster, vT.xy / 9.0).rgb;
  vec3 n = bumped(g, vP, vT.xy / 9.0, (m.xy - 0.5) * vec2(1.0, -1.0) * 1.6);
  vec3 base = vec3(0.60, 0.555, 0.49) * mix(1.0, m.z * 1.67, 0.8) * (0.86 + 0.22 * vnoise(vP.xy * 0.7 + vP.z));
  float hid = (1.0 - smoothstep(0.3, 1.9, vP.z)) * 0.55, ao = (1.0 - 0.6 * vT.w) * (1.0 - hid) * (1.0 - 0.5 * exp(-max(vP.y - SILL, 0.0) * 2.5));
  vec3 col = base * ((windowOn(vP, n) * day + around(vP, n, day)) * ao + firelit(vP, n) * mix(ao, 1.0, 0.3));
  gl_FragColor = vec4(col * (1.0 - uVeil.y), 1.0);
}`;
const METAL_FS = /* glsl */ `
varying vec3 vP, vN; varying vec4 vT;
void main() {
  vec3 g = unit(vN), v = unit(uEye - vP), day = daylight();
  if (dot(g, v) < 0.0) g = -g;
  // old brass: bright where it is touched, brown in the hollows
  float k = 0.6 * vnoise(vP.xy * 5.0 + vP.z * 3.0) + 0.4 * vnoise(vP.xy * 19.0);
  vec3 f0 = mix(vec3(0.62, 0.42, 0.20), vec3(0.22, 0.14, 0.08), smoothstep(0.35, 0.75, k));
  float rough = calmed(mix(0.24, 0.55, k), g);
  vec3 n = unit(g + 0.05 * (vec3(vnoise(vP.xy * 23.0), vnoise(vP.yz * 23.0), vnoise(vP.zx * 23.0)) - 0.5)), r = reflect(-v, n), s = sunIn();
  float sun = through(cameBy(vP), 0.0) * step(0.05, vP.z);
  vec3 f = f0 + (1.0 - f0) * edgeOn(dot(n, v), 5.0);
  vec3 col = f * (mirrored(vP, r, rough, day) + sunlight() * sun * glint(n, v, s, rough)) + f0 * 0.25 * (windowOn(vP, n) * day + around(vP, n, day) + firelit(vP, n));
  gl_FragColor = vec4(col * (1.0 - uVeil.y), 1.0);
}`;
// An open casement's pane: what it mirrors, most of all at a slant, and a little of the summer's dust on it
const PANES_FS = /* glsl */ `
varying vec3 vP, vN; varying vec4 vT;
void main() {
  vec3 n = unit(vN), v = unit(uEye - vP), day = daylight();
  if (dot(n, v) < 0.0) n = -n;
  n = unit(n + 0.012 * (vec3(vnoise(vT.xy * 1.7), vnoise(vT.xy * 1.7 + 9.0), 0.5) - 0.5));
  vec3 r = reflect(-v, n);
  float f = min(2.0 * fresnel(dot(n, v), 0.04), 0.9), film = 0.035 + 0.05 * smoothstep(0.4, 0.8, fbm(vT.xy * vec2(1.5, 0.6)));
  vec3 sky = r.z < -0.02 ? textureLod(uView, clamp(toScreen(plane(r)), 0.03, 0.97), 1.5).rgb : mix(day * 0.25, uHaze, smoothstep(0.3, -0.02, r.z) * 0.6);
  float a = f + film;
  gl_FragColor = vec4((sky * f + day * film * 0.9) * (1.0 - uVeil.y), a) * smoothstep(0.03, 0.3, uGlass.z);
}`;

// The china: bone white under a clear glaze, a gilt line, thin enough for light to come through its rim; and the spoon
const CHINA_VS = /* glsl */ `
attribute float aOpen, aKind;  // how much of its sky each place sees; 0 china, 1 the spoon
varying vec3 vP, vN; varying vec4 vT;
void main() {
  vP = position; vN = normal; vT = vec4(uv, aOpen, aKind);
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;
const CHINA_FS = /* glsl */ `
uniform sampler2D uTea, uTeaN;
varying vec3 vP, vN; varying vec4 vT;
void main() {
  vec3 n = unit(vN), v = unit(uEye - vP), day = daylight(), s = sunIn();
  if (dot(n, v) < 0.0) n = unit(n - 1.02 * dot(n, v) * v);                 // (the far side of a rim, within one pixel)
  float ao = clamp(vT.z * 1.15, 0.0, 1.0), h = vP.y - SILL, sun = through(cameBy(vP), 0.25) * smoothstep(0.02, 0.25, vT.z);
  vec3 r = reflect(-v, n), rays = sunlight() * sun, col;
  // the sill throws the light back up at what stands on it, and in the sun that is much
  vec3 floor_ = vec3(0.24, 0.175, 0.11) * (max(-n.y, 0.0) * 0.7 + 0.3) * exp(-h * 0.9) * (0.4 * day * windowOn(vec3(vP.x, SILL, vP.z), vec3(0.0, 1.0, 0.0)) + 0.25 * sunlight() * through(cameBy(vec3(vP.x, SILL, vP.z + 0.5)), 0.0));
  if (vT.w < 0.5) {
    vec3 base = texture2D(uTea, vT.xy).rgb, m = texture2D(uTeaN, vT.xy).rgb;
    float gilt = smoothstep(0.35, 0.65, m.z), rough = calmed(mix(0.10, 0.24, gilt), n);
    base = mix(mix(vec3(lum(base)), base, 0.35) * 1.12, base, gilt);
    vec3 e = (windowOn(vP, n) * day + around(vP, n, day) * 1.05) * mix(ao, 1.0, 0.15) + firelit(vP, n) * mix(ao, 1.0, 0.25) + rays * max(dot(n, s), 0.0) * smoothstep(0.1, 0.4, ao);
    // the light inside the clay: it wraps the edge, and comes through where the wall is thin
    e += vec3(1.0, 0.86, 0.68) * (0.13 * windowOn(vP, -n) * day + rays * (0.10 * max(dot(-n, s), 0.0) + 0.05)) * smoothstep(0.08, 0.6, h);
    col = base * (e + floor_) * (1.0 - gilt);
    vec3 f0 = mix(vec3(0.052), vec3(1.0, 0.72, 0.32), gilt), f = f0 + (1.0 - f0) * edgeOn(dot(n, v), 5.0);
    col += f * ((mirrored(vP, r, rough, day) + 1.6 * hearth(vP, r, rough) + gilt * (0.18 * day + 0.10 * uFire)) * mix(ao, 1.0, 0.3) + rays * glint(n, v, s, rough));
  } else {
    float rough = calmed(0.17 + 0.10 * vnoise(vT.xy * vec2(9.0, 40.0)), n);
    vec3 f0 = vec3(0.72, 0.69, 0.63), f = f0 + (1.0 - f0) * edgeOn(dot(n, v), 5.0);
    vec3 e = mirrored(vP, r, rough, day);
    if (r.y < 0.0) e = mix(e, vec3(0.55) * (around(vP, n, day) + floor_ * 1.5 + firelit(vP, vec3(0.0, 1.0, 0.0))), smoothstep(0.0, -0.25, r.y));      // it shows the saucer it lies on
    col = f * (e * mix(ao, 1.0, 0.25) + rays * glint(n, v, s, rough));
  }
  gl_FragColor = vec4(col * (1.0 - uVeil.y), 1.0);
}`;
// The tea: nearly black from above, amber where the light goes through it at the edge; it mirrors the window, and a kick rings it
const TEA_FS = /* glsl */ `
uniform vec4 uCup;  // the steam, the ring a kick makes in the tea (its age in beats, its strength), the clock
varying vec3 vP, vN; varying vec4 vT;
void main() {
  vec3 v = unit(uEye - vP), day = daylight(), s = sunIn();
  vec2 d = vT.xy; float r = min(length(d), 1.0), wall = 1.0 - r; vec2 u = d / max(r, 1e-3);
  // rings that run out from the middle and come back from the wall; and a slow swing of its own
  float age = uCup.y, live = uCup.z * exp(-age * 1.5) * 1.5;
  float slope = live * (cos(r * 13.0 - age * 13.0) + 0.55 * cos(r * 13.0 + age * 13.0)) * smoothstep(0.0, 0.2, r);
  float lip = 0.95 * exp(-wall / 0.035);                                  // where it climbs the wall
  vec3 n = unit(vec3(-u.x * (slope - lip) + 0.010 * sin(uAir.z * 1.7 + d.y * 4.0), 1.0, -u.y * (slope - lip) + 0.012 * sin(uAir.z * 1.3 + d.x * 3.0)));
  float c = max(dot(n, v), 0.0), f = fresnel(c, 0.022), sun = through(cameBy(vP), 0.0) * smoothstep(-0.25, 0.25, -d.y + 0.1);
  vec3 deep = mix(vec3(0.055, 0.016, 0.004), vec3(0.42, 0.17, 0.035), exp(-wall / 0.10));
  vec3 e = windowOn(vP, vec3(0.0, 1.0, 0.0)) * day * 0.8 + around(vP, n, day) + firelit(vP, n) + sunlight() * sun * 0.7;
  vec3 col = deep * e + f * mirrored(vP, reflect(-v, n), 0.03, day) + sunlight() * sun * glint(n, v, s, 0.07) * f;
  float foam = smoothstep(0.55, 0.8, vnoise(vec2(atan(d.y, d.x) * 5.0, 3.0))) * exp(-sq((wall - 0.035) / 0.022)) * step(0.4, fract(vnoise(d * 60.0) * 7.0));
  col = mix(col, vec3(0.45, 0.34, 0.22) * e, 0.5 * foam);
  gl_FragColor = vec4(col * (1.0 - uVeil.y), 1.0);
}`;
// The steam: thin sheets of it that turn and tear as they rise, seen because the light stands behind them
const STEAM_VS = /* glsl */ `
attribute float aKind;
varying vec3 vP; varying vec4 vT;
void main() {
  vec3 side = unit(vec3(uCamR.x, 0.0, uCamR.z)), c = position;
  vP = vec3(c.x, SILL, c.z) + side * (uv.x - 0.5) * 2.3 + vec3(0.0, c.y - SILL + uv.y * 3.6, 0.0);
  vT = vec4(uv, aKind, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
const STEAM_FS = /* glsl */ `
uniform vec4 uCup;
varying vec3 vP; varying vec4 vT;
float wisp(vec2 p, float t, float seed) {
  // the air it rises in turns it: two warps, the second within the first
  vec2 q = vec2(fbm(p * vec2(1.1, 0.7) + vec2(seed, -t * 0.55)), fbm(p * vec2(1.1, 0.7) + vec2(seed + 7.7, -t * 0.55))) - 0.47;
  vec2 w = vec2(fbm(p * 1.7 + q * 2.6 + vec2(seed + 1.3, -t * 0.80)), fbm(p * 1.7 + q * 2.6 + vec2(seed + 4.1, -t * 0.80))) - 0.47;
  float n = fbm(vec2(p.x * 2.6, p.y * 0.9 - t * 0.95) + w * 2.4 + seed);
  float sheet = 1.0 - abs(2.0 * n - 0.94) * 2.3;                          // where the noise turns over, a sheet seen from its edge
  return smoothstep(0.0, 1.0, sheet) * 0.50 + 0.42 * smoothstep(0.38, 0.75, n);
}
void main() {
  if (uCup.x < 0.002) discard;
  float y = vT.y, t = uCup.w, seed = vT.z * 13.7;
  float sway = (vnoise(vec2(y * 1.4 - t * 0.35, seed)) - 0.5) * 1.5 * y + 0.55 * uGlass.z * y * y;
  float x = (vT.x - 0.5) * 2.3 - sway, wide = 0.26 + 0.42 * y;
  float body = exp(-sq(x / wide) * 1.5) * smoothstep(0.0, 0.06, y) * pow(max(1.0 - y, 0.0), 1.4) * smoothstep(0.0, 0.12, vT.x) * smoothstep(1.0, 0.88, vT.x);
  float a = body * wisp(vec2(x * 1.25, y * 3.4), t, seed) * uCup.x * 0.55;
  vec3 v = unit(uEye - vP);
  float to = max(dot(-v, normalize(vec3(uSunAt.xy, -1.0))), 0.0);        // it throws the light forwards: bright before the sun
  vec3 light = daylight() * 0.75 + sunlight() * (0.10 + 0.55 * pow(to, 5.0)) + firelit(vP, v) * 0.6;
  gl_FragColor = vec4(light * a, a * 0.75) * (1.0 - uVeil.y);
}`;

export class Room implements Part {
  uOpen = { value: 0 };
  /** The steam, the ring in the tea (its age in beats, its strength), the clock: rain-window.ts writes it. */
  uCup = { value: new THREE.Vector4() };
  room: THREE.Object3D[];
  passes: THREE.Object3D[];
  private curtains: Curtains;

  constructor(kit: Kit, glass: GlassUniforms, view: THREE.Texture, uFind: { value: number }) {
    const S = kit.stock, own = Object.assign({ uOpen: this.uOpen, uCup: this.uCup, uView: { value: view } }, glass), LIGHT = GLASS + INDOORS;
    const pine = Object.assign({ uPine: { value: S.picture('pine.webp', { repeat: true, colour: true }) }, uPineN: { value: S.picture('pine-n.webp', { repeat: true }) } }, own);
    const both = { side: THREE.DoubleSide };
    this.curtains = new Curtains(kit, glass, view);
    this.passes = this.curtains.passes;
    const china = new THREE.BufferGeometry();
    this.room = [
      mesh(plaster(), mat(kit, SOLID_VS, LIGHT + PLASTER_FS, Object.assign({ uPlaster: { value: S.picture('plaster-n.webp', { repeat: true }) } }, own), both), 0),
      mesh(sill(), mat(kit, SOLID_VS, LIGHT + LAID + WOOD + SILL_FS, Object.assign({ uLies, uFind }, pine), both), 0),
      mesh(frame(), mat(kit, SOLID_VS, LIGHT + WOOD + WOOD_FS, pine, both), 0),
      mesh(metal(RINGS), mat(kit, SOLID_VS, LIGHT + METAL_FS, own, both), 0),
      mesh(china, mat(kit, CHINA_VS, LIGHT + CHINA_FS, Object.assign({ uTea: { value: S.picture('tea.webp', { colour: true }) }, uTeaN: { value: S.picture('tea-n.webp') } }, own), both), 0),
      mesh(this.tea(), mat(kit, CHINA_VS, LIGHT + TEA_FS, own, both), 0),
      mesh(panes(), mat(kit, SOLID_VS, LIGHT + PANES_FS, own, Object.assign({}, OVER, { depthWrite: false })), 4),
      ...this.curtains.room,
      mesh(this.steam(), mat(kit, '#define SILL ' + WIN[2].toFixed(4) + '\n' + STEAM_VS, LIGHT + STEAM_FS, own, Object.assign({}, OVER, { depthWrite: false })), 6),
    ];
    S.model('room.bin.gz', (p) => { this.curtains.hang(p); this.lay(china, p); });
  }

  /** The cups on their saucers, the spoon, the pot: each thing's own mesh, put where it stands. */
  private lay(g: THREE.BufferGeometry, p: Packed): void {
    const pos: number[] = [], nor: number[] = [], tex: number[] = [], open: number[] = [], kind: number[] = [], idx: number[] = [];
    const put = function (name: string, x: number, z: number, turn: number, what = 0, shade = name): void {
      const P = p.places(name + '.p'), N = p.numbers(name + '.n'), T = p.numbers(name + '.t'), A = p.numbers(shade + '.a'), I = p.numbers(name + '.i'), at = pos.length / 3, c = Math.cos(turn), s = Math.sin(turn);
      for (let i = 0; i < P.length / 3; i++) {
        pos.push(x + c * P[i * 3] + s * P[i * 3 + 2], WIN[2] + P[i * 3 + 1] + 0.004, z - s * P[i * 3] + c * P[i * 3 + 2]);
        nor.push((c * N[i * 4] + s * N[i * 4 + 2]) / 127, N[i * 4 + 1] / 127, (-s * N[i * 4] + c * N[i * 4 + 2]) / 127);
        tex.push(T[i * 2] / 65535, T[i * 2 + 1] / 65535); open.push(A[i] / 255); kind.push(what);
      }
      for (let i = 0; i < I.length; i++) idx.push(at + I[i]);
    };
    CUPS.forEach(function (c, i) { put('saucer', c[0], c[1], i ? 1.3 : 0.35, 0, i ? 'bare' : 'saucer'); put('cup', c[0], c[1], c[2]); });
    put('spoon', CUPS[0][0], CUPS[0][1], 0.35, 1);                         // (turned as its saucer is: they shade each other)
    put('pot', POT[0], POT[1], POT[2]); put('lid', POT[0], POT[1], POT[2]);
    const f = function (a: number[], n: number): THREE.BufferAttribute { return new THREE.Float32BufferAttribute(a, n); };
    g.setAttribute('position', f(pos, 3)); g.setAttribute('normal', f(nor, 3)); g.setAttribute('uv', f(tex, 2)); g.setAttribute('aOpen', f(open, 1)); g.setAttribute('aKind', f(kind, 1));
    g.setIndex(idx);
  }
  /** A round of tea in each cup: uv runs from -1 to 1 over it. */
  private tea(): THREE.BufferGeometry {
    const pos: number[] = [], nor: number[] = [], tex: number[] = [], zero: number[] = [], idx: number[] = [], N = 72, R = 7;
    CUPS.forEach(function (c, k) {
      const at = pos.length / 3;
      for (let j = 0; j <= R; j++) for (let i = 0; i < N; i++) {
        const r = [0, 0.35, 0.65, 0.85, 0.93, 0.965, 0.985, 1][j], a = i / N * Math.PI * 2, x = Math.cos(a) * r, z = Math.sin(a) * r;
        pos.push(c[0] + x * 0.4275, WIN[2] + 0.518 + 0.022 * Math.exp((r - 1) / 0.035), c[1] + z * 0.4275); nor.push(0, 1, 0); tex.push(x, z); zero.push(k);
        if (j < R) { const n = (i + 1) % N, b = at + j * N; idx.push(b + i, b + n, b + N + n, b + i, b + N + n, b + N + i); }
      }
    });
    const g = new THREE.BufferGeometry(), f = function (a: number[], n: number): THREE.BufferAttribute { return new THREE.Float32BufferAttribute(a, n); };
    g.setAttribute('position', f(pos, 3)); g.setAttribute('normal', f(nor, 3)); g.setAttribute('uv', f(tex, 2)); g.setAttribute('aOpen', f(zero, 1)); g.setAttribute('aKind', f(zero, 1));
    g.setIndex(idx);
    return g;
  }
  private steam(): THREE.BufferGeometry {
    const pos: number[] = [], tex: number[] = [], kind: number[] = [], idx: number[] = [];
    CUPS.forEach(function (c, k) { const at = k * 4; for (const q of [[0, 0], [1, 0], [1, 1], [0, 1]]) { pos.push(c[0], WIN[2] + 0.52, c[1]); tex.push(q[0], q[1]); kind.push(k + 1); } idx.push(at, at + 1, at + 2, at, at + 2, at + 3); });
    const g = new THREE.BufferGeometry(), f = function (a: number[], n: number): THREE.BufferAttribute { return new THREE.Float32BufferAttribute(a, n); };
    g.setAttribute('position', f(pos, 3)); g.setAttribute('uv', f(tex, 2)); g.setAttribute('aKind', f(kind, 1)); g.setIndex(idx);
    return g;
  }

  enter(): void { this.curtains.enter(); }
  update(n: Now): void { this.uOpen.value = n.look.open; this.curtains.update(n); }
  draw(r: THREE.WebGLRenderer): void { this.curtains.draw(r); }
  resize(w: number, h: number): void { this.curtains.resize(w, h); }
}
