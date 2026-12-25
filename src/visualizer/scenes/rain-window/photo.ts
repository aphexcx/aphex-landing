// The photograph on the sill, and the frame it lies in.
//
// It is TAKEN IN THE SCENE: once, when the files are in, shoot() lights the place outside as on its best day, puts the two
// into it, and draws it from where the photographer stood, sixteen times, each time from a hair's breadth beside the last
// and a moment later (a lens has a width, a shutter a time). Then it is developed: a film's curve, a little faded, warm
// paper, grain, a white border. So it cannot help matching what stands beyond the window. They are only in the photograph.
//
// THE TWO are a card that stands in the meadow: two people built, dressed and lit in Blender (lanes/.../assets), seen from
// the photographer's side, their light in two pictures: what the sun gives (it stands before them: the rim in the hair, the
// dress that glows through) and what the sky and the ground give. The scene's own sun and sky colour the two again.
//
// THE FRAME is a scanned one, on its back on the sill, a little askew, as a hand leaves it: wood, worn pale where two
// thumbs hold it; over the print a glass that shows the window, and fingerprints when the light grazes it; its shadows.

import * as THREE from 'three';
import { FULL_VS, full, groundAt, Kit, mat, mesh, Now, OVER, Part, PLAIN, alone, WIN } from './contract';
import { GLASS, GlassUniforms } from './glass';

// ---- What the director moves
/** THE SHOT, in metres outside. Move the camera and the two as you like; keep the way from it to them within some 12 degrees of level and the sun before them (their light was made for that). */
export const SHOT = {
  /** Where the photographer stands (x, z), and how high over the ground there the camera is. */
  eye: [1.0, -10.6], high: 1.5,
  /** Where the two stand (x, z), and on what height: null is the ground there, a number a deck's (the pier). */
  two: [3.3, -16.0], on: null as number | null,
  /** What the middle of the picture looks at: this far to the left of the two (m, across the view), this high over their feet. */
  aside: 0.40, up: 1.14,
  /** Degrees seen from the bottom of the picture to its top. Smaller: they are larger in it. */
  fov: 34,
  /** The sun: degrees to the right of the view, degrees over the horizon. (They were lit with -9 and 19.) */
  sun: [-9, 19],
  /** The lens: how wide (m; more: what is not at their distance blurs more). How bright the print is made. */
  lens: 0.008, light: 1.0,
};
/** THE PLACE ON THE SILL (room units): the frame's middle, x and z, and how far it is turned (degrees, against the clock seen from above). */
export const LIES = { x: -4.7, z: 2.4, turn: 11 };

/** The print: its pixels, and how much of it is the white border. */
const PRINT_W = 1536, PRINT_H = 1112, BORDER = 0.038;
/** The frame as it was scanned and laid down (photo.bin.gz): how high over the sill the print lies, half its opening, half its outside, how high it is. */
const DEEP = 0.053, HALF = [1.045, 0.757], OUTER = [1.497, 1.215], HIGH = 0.2;
/** The picture's middle in the room: the one ray looks for it. */
export const PICTURE = [LIES.x, WIN[2] + DEEP, LIES.z];
/** The card of the two: how wide and high it is, and how far it reaches under their feet (m). */
const CARD = [1.6, 2.1333, 0.07];
const SHOTS = 16;

/** The best day, whatever the palette: high sky, horizon, sun, land. */
const DAY = { zenith: [0.030, 0.120, 0.400], haze: [0.245, 0.400, 0.590], sun: [1.42, 0.98, 0.52], land: [0.096, 0.215, 0.034] };

const TWO_VS = /* glsl */ `
uniform vec4 uTwo;    // where their feet are, how far the card is turned
varying vec2 vT; varying vec3 vP;
void main() {
  float c = cos(uTwo.w), s = sin(uTwo.w);
  vT = uv; vP = uTwo.xyz + vec3(c * position.x, position.y, s * position.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
const TWO_FS = /* glsl */ `
uniform sampler2D uInSun, uInSky;
varying vec2 vT; varying vec3 vP;
void main() {
  vec4 a = texture2D(uInSun, vT); vec3 b = texture2D(uInSky, vT).rgb;
  if (a.a < 0.004) discard;
  vec3 up = mix(uZenith * 2.2, uHaze, 0.45);
  // (their own shade is in the pictures: the tree's is asked for a step nearer to the sun)
  vec3 col = a.rgb * 4.0 * uSunC * uSunAt.z * 3.4 * shadeAt(vP + sunWay() * 0.7) + b * 2.0 * mix(up, vec3(lum(up)), 0.35) * 1.5;
  gl_FragColor = vec4(col, a.a);
}`;
/** Their shade on the grass: the card as the sun sees it. */
const TWO_SHADE_FS = /* glsl */ `
uniform sampler2D uInSun;
varying vec2 vT; varying vec3 vP;
void main() { if (texture2D(uInSun, vT).a < 0.5) discard; gl_FragColor = vec4(1.0); }`;
/** Where their feet press the ground, it is dark (each foot: along the card, m). */
const TOUCH_VS = /* glsl */ `
varying vec2 vT;
void main() { vT = uv; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`;
const TOUCH_FS = /* glsl */ `
varying vec2 vT;
float foot(float x) { vec2 d = (vT - vec2(x, 0.02)) * vec2(9.0, 4.2); return exp(-dot(d, d)); }
void main() { float a = 0.42 * (foot(-0.26) + foot(-0.085) + foot(0.06) + foot(0.28)) + 0.12 * exp(-dot(vT * vec2(2.2, 3.0), vT * vec2(2.2, 3.0))); gl_FragColor = vec4(0.0, 0.0, 0.0, min(a, 0.7)); }`;
/** One of the shots, onto those before it. */
const ADD_UP_FS = 'uniform sampler2D uFrom; uniform float uShare; varying vec2 vUv; void main() { gl_FragColor = vec4(min(texture2D(uFrom, vUv).rgb, vec3(24.0)) * uShare, 0.0); }';
/** From what fell on the film to the print. */
const DEVELOP_FS = /* glsl */ `
uniform sampler2D uFilmed;
uniform float uLight;
varying vec2 vUv;
vec3 at(vec2 u, float l) { return textureLod(uFilmed, u, l).rgb; }
float gauss(vec2 p) { return hash21(p) + hash21(p + 71.3) + hash21(p + 143.9) - 1.5; }
void main() {
  vec2 asp = vec2(${(PRINT_W / PRINT_H).toFixed(4)}, 1.0), e = min(vUv, 1.0 - vUv) * asp, u = (vUv - 0.5) / (1.0 - 2.0 * ${BORDER.toFixed(3)} / asp) + 0.5;
  // sharp where it is sharp; and light that strays in the film round what is bright
  vec3 c = max(at(u, 0.0) * 1.36 - at(u, 1.6) * 0.50, at(u, 0.0) * 0.45) + at(u, 3.0) * 0.05 + at(u, 5.0) * vec3(0.055, 0.045, 0.035) + at(u, 7.0) * vec3(0.05, 0.04, 0.03);
  float r = dot((u - 0.5) * asp, (u - 0.5) * asp);
  c *= uLight * (1.0 - 0.42 * r);                                            // darker towards its corners
  vec3 x = c * 1.85, dark = x * x / (x + 0.16);                              // the film: a foot, a straight part, a long shoulder
  vec3 p = 1.0 - exp(-dark * 1.22);
  p = max(mix(vec3(lum(p)), p, 1.10), 0.0);
  float g = gauss(floor(vUv * vec2(${PRINT_W}.0, ${PRINT_H}.0))) * 0.6 + gauss(floor(vUv * vec2(${PRINT_W}.0, ${PRINT_H}.0) * 0.5) + 311.0) * 0.4;
  p *= 1.0 + 0.055 * g * (1.0 - 0.6 * lum(p));
  // paper: its white is warm, its black is no longer quite black, and the years took a little of the blue
  vec3 white = vec3(0.80, 0.77, 0.70), black = vec3(0.020, 0.014, 0.011);
  p = mix(black, white, clamp(p, 0.0, 1.0)) * vec3(1.02, 1.0, 0.95);
  vec3 paper = white * vec3(0.90, 0.885, 0.85) * (0.985 + 0.02 * vnoise(vUv * vec2(420.0, 300.0)));
  vec2 in_ = smoothstep(vec2(0.0), vec2(0.0016), e - ${BORDER.toFixed(3)});
  gl_FragColor = vec4(mix(paper, p, in_.x * in_.y), 1.0);
}`;

/** The light on the sill, for the frame, the print and their shadows. Goes after GLASS. */
const SILL_LIGHT = /* glsl */ `
uniform vec4 uLies;      // where the frame lies: its middle, how far it is turned
uniform sampler2D uMirror;   // the sky over the lake (sky.ts)
uniform float uFind;
#define OUTER vec2(${OUTER[0].toFixed(3)}, ${OUTER[1].toFixed(3)})
#define HALF vec2(${HALF[0].toFixed(3)}, ${HALF[1].toFixed(3)})
vec2 toFrame(vec2 d) { float c = cos(uLies.w), s = sin(uLies.w); return vec2(c * d.x - s * d.y, s * d.x + c * d.y); }   // room x, z to the frame's own
/** The window as a lamp: its mean light. */
vec3 paneLight() { return mix(vec3(0.10, 0.12, 0.145), uHaze * 0.9, uSky.x) + uBolt.z * vec3(0.50, 0.56, 0.66); }
/** What of the window's light falls on something level that lies z from it, where what stands before it hides all under the tangent t. */
float windowOn(float z, float t) {
  float high = WIN.w - WIN.z, top = z / sqrt(z * z + high * high);
  return max(1.0 / sqrt(1.0 + t * t) - top, 0.0) * 1.35;
}
/** The one ray, where it lies on the sill. Its swell goes with the beat (uWord.w). */
float foundAt(vec3 p) {
  vec2 d = p.xz - uLies.xy; d.x -= uSunAt.x * d.y; d = toFrame(d) / vec2(2.35, 1.85);
  float a = 0.80 + 0.30 * fbm(p.xz * 1.7 + vec2(uAir.z * 0.05, 3.0));        // (it came through leaves)
  return uFind * uWord.w * a * smoothstep(1.18, 0.55, length(d));
}
/** The sun through the panes, as it lies on the sill (room.ts). */
vec3 sunOn(vec3 p) {
  if (uSunAt.z < 0.01) return vec3(0.0);
  vec2 g = p.xy + vec2(uSunAt.x, 1.55) * max(p.z, 0.0);
  float w = wordMask(g) * uWord.y;
  return uSunC * uSunAt.z * paneAt(g) * mix(mix(0.5, 0.16, mistAt(g)), 1.1 + 0.5 * uWord.z, w) * 1.5 * uWord.w;
}
/** The room as a thing that shines at p shows it, in the direction r: the window with the sky in it, else the dark. soft: how blurred. */
vec3 mirrored(vec3 p, vec3 r, float soft) {
  vec3 dark = vec3(0.010, 0.009, 0.008) + uHaze * 0.012 * uSky.x;
  float fire = max(dot(r, unit(uFireAt - p)), 0.0);
  dark += uFire * (0.9 * pow(fire, 40.0) + 0.10 * pow(fire, 5.0));
  if (r.z > -0.02) return dark;
  vec2 g = p.xy - r.xy * (p.z / r.z), q = r.xy / -r.z, e = min(g - WIN.xz, WIN.yw - g);
  float w = 0.10 + 1.2 * soft, post = smoothstep(-w, w, abs(abs(g.x) - POST) - 0.2) * smoothstep(-w, w, abs(g.y - BAR) - 0.14);
  float in_ = smoothstep(-w, w, e.x) * smoothstep(-w, w, e.y) * mix(post, 0.92, clamp(soft * 0.8, 0.0, 1.0));
  vec3 sky = min(textureLod(uMirror, vec2(q.x / 2.72 + 0.5, max(q.y, 0.0) + 0.02), 2.0 + 4.0 * soft).rgb, vec3(3.0));
  if (q.y < 0.0) sky = mix(sky, uLand, 0.6);
  sky = mix(sky, vec3(lum(sky)) * 0.8 + uHaze * 0.1, 0.6 * mistAt(clamp(g, WIN.xz, WIN.yw)));
  return mix(dark, sky + uBolt.z * vec3(0.5, 0.56, 0.66), in_);
}
`;
const LIE_VS = /* glsl */ `
uniform vec4 uLies;
varying vec3 vP, vN, vO; varying vec2 vT;
void main() {
  float c = cos(uLies.w), s = sin(uLies.w);
  vO = position; vT = uv;
  vP = vec3(uLies.x + c * position.x + s * position.z, uLies.z + position.y, uLies.y - s * position.x + c * position.z);
  vN = vec3(c * normal.x + s * normal.z, normal.y, -s * normal.x + c * normal.z);
  gl_Position = projectionMatrix * viewMatrix * vec4(vP, 1.0);
}`;
/** The print under its glass. */
const PRINT_FS = /* glsl */ `
uniform sampler2D uPrint;
varying vec3 vP, vN, vO; varying vec2 vT;
/** How high the frame stands over the print's edge as light from the direction d (the frame's own x, z) meets it: the tangent. */
float rail(vec2 p, vec2 d) {
  vec2 t = (sign(d) * HALF - p) / (abs(d) * sign(d) + vec2(1e-4)); float l = max(min(abs(t.x), abs(t.y)), 0.004);
  return max(0.045 / l, 0.145 / (l + 0.40));
}
/** A finger's print: ridges that run round a middle. */
float finger(vec2 p, vec2 c, float a, float seed) {
  p -= c; p = mat2(cos(a), sin(a), -sin(a), cos(a)) * p / 0.105; p.y *= 0.76;
  float r = length(p), k = r + 0.16 * (vnoise(p * 2.2 + seed) - 0.5) + 0.10 * p.y * p.x;
  float ridges = smoothstep(0.15, 0.75, 0.5 + 0.5 * sin(k * 44.0));
  return smoothstep(1.0, 0.72, r) * (0.35 + 0.65 * mix(ridges, 0.5, smoothstep(0.15, 0.6, fwidth(k * 7.0)))) * (0.45 + 0.8 * vnoise(p * 3.0 + seed * 3.1));
}
void main() {
  vec3 v = unit(uEye - vP), n = vec3(0.0, 1.0, 0.0); vec2 f = vO.xz, wdir = toFrame(vec2(0.0, -1.0));
  vec3 paper = texture2D(uPrint, vT).rgb;
  // ---- what lights it: the window over the far rail, the fire over its own, lightning, the sun, the one ray
  float open = 0.25 * (windowOn(vP.z, rail(f, wdir)) * 2.0 + windowOn(vP.z, rail(f, toFrame(vec2(0.7, -0.7)))) + windowOn(vP.z, rail(f, toFrame(vec2(-0.7, -0.7)))));
  vec3 drops = vec3(1.0 - 0.22 * uAir.x * smoothstep(0.15, 0.75, clearAt(vec2(vP.x, 0.5) + vec2(0.0, 1.1) * (vP.z - 2.4))));      // the water that runs down the panes crawls over it
  vec3 light = paneLight() * open * 2.0 * drops;
  vec3 toFire = uFireAt - vP; vec2 fd = toFrame(toFire.xz); float fl = max(length(fd), 1e-3);
  light += fireOn(vP, n) * 1.6 * smoothstep(-0.05, 0.10, toFire.y / fl - rail(f, fd / fl));
  vec2 sd = toFrame(vec2(uSunAt.x, -1.0)); float edge = smoothstep(-0.35, 0.35, 1.55 - rail(f, unit(vec3(sd, 0.0)).xy));
  float found = foundAt(vP);
  light += sunOn(vP) * edge + uSunC * found * 1.2 * edge;
  vec3 col = paper * light;
  // ---- dust, where the glass meets the wood
  vec2 e = HALF - abs(f); float corner = exp(-min(e.x, e.y) * 16.0) * 0.5 + exp(-length(max(vec2(f.x + HALF.x, HALF.y - f.y), 0.0)) * 5.0);
  float fluff = smoothstep(0.62, 0.95, vnoise(f * 95.0) * 0.6 + vnoise(f * vec2(31.0, 210.0) + 5.0) * 0.5) * clamp(corner, 0.0, 1.0) + 0.10 * corner * vnoise(f * 40.0);
  col = mix(col, vec3(0.34, 0.32, 0.29) * light, clamp(fluff, 0.0, 0.6));
  // ---- the glass
  vec3 r = reflect(-v, unit(n + 0.0035 * vec3(vnoise(f * 1.3) - 0.5, 0.0, vnoise(f * 1.3 + 9.0) - 0.5)));
  float nv = clamp(dot(n, v), 0.0, 1.0), F = 0.04 + 0.96 * edgeOn(nv, 5.0); F = 2.0 * F / (1.0 + F);
  float touch = finger(f, vec2(0.86, 0.40), 0.5, 1.0) + 0.8 * finger(f, vec2(0.74, 0.52), 0.9, 5.0) + 0.7 * finger(f, vec2(-0.90, 0.33), -0.6, 9.0) + 0.55 * finger(f, vec2(-0.20, 0.10), 0.2, 13.0);
  float wiped = smoothstep(0.35, 0.8, vnoise(vec2(f.x * 1.1 + f.y * 2.0, f.y * 14.0 - f.x * 9.0))) * exp(-dot((f - vec2(0.15, 0.05)) * vec2(1.1, 1.9), (f - vec2(0.15, 0.05)) * vec2(1.1, 1.9)));   // a sleeve went over it
  float film = clamp(touch * 0.9 + wiped * 0.30, 0.0, 1.0);
  col = col * (1.0 - F) + mirrored(vP, r, 0.12) * F * (1.0 - 0.6 * film);
  // skin's grease scatters what grazes it: seen towards the light only
  float graze = edgeOn(nv, 2.0) * max(v.z, 0.0), at = pow(max(dot(r, sunWay()), 0.0), 26.0);
  col += film * (graze * (paneLight() * 0.12 + uSunC * found * 0.25 + fireOn(vP, n) * 0.10) + uSunC * uSunAt.z * at * 0.55);
  vec3 over = max(col - 0.5, 0.0); col = min(col, vec3(0.5)) + over / (1.0 + 1.2 * over);   // it is a picture still where the sun lies on it
  gl_FragColor = vec4(col * (1.0 - uVeil.y), 1.0);
}`;
/** The frame's wood. */
const FRAME_FS = /* glsl */ `
uniform sampler2D uFrameC, uFrameN, uOak, uOakN;
varying vec3 vP, vN, vO; varying vec2 vT;
void main() {
  vec3 v = unit(uEye - vP), n0 = unit(vN); vec2 a = abs(vO.xz) - (OUTER - 0.45);
  bool side = a.x > a.y;                                                   // two rails run this way, two that way; they meet at the corners
  vec2 along = side ? vO.zx : vO.xz, t = vec2((along.y + vO.y) * 0.42 + (side ? 0.13 : 0.57) + sign(along.y) * 0.21, along.x * 0.17 + sign(along.y) * 0.37);
  vec3 paint = texture2D(uFrameC, vT).rgb, oak = texture2D(uOak, t).rgb; vec3 bn = texture2D(uFrameN, vT).rgb, on = texture2D(uOakN, t).rgb;
  float raw = smoothstep(0.10, 0.45, (paint.r - paint.b) / max(paint.r, 0.05));                          // where the scan's edges are worn through
  // held by both hands, so often: the thumbs' places
  vec2 th = vec2(abs(vO.x) - 1.29, vO.z - 0.42); float held = exp(-dot(th * vec2(3.2, 1.7), th * vec2(3.2, 1.7))) * (0.65 + 0.5 * vnoise(vO.xz * 9.0));
  float wear = clamp(0.45 * raw * smoothstep(0.02, 0.10, vO.y) + 0.85 * held + 0.25 * smoothstep(0.17, 0.20, vO.y) * vnoise(vO.xz * 7.0), 0.0, 1.0);
  float l = lum(oak); vec3 stain = mix(vec3(0.058, 0.029, 0.015), vec3(0.235, 0.125, 0.064), smoothstep(0.12, 0.48, l)), base = mix(stain, vec3(0.50, 0.335, 0.20) * (0.55 + l), wear);
  float rough = mix(0.36, 0.30, held) + 0.25 * (1.0 - on.b) * 0.5 + 0.18 * wear * (1.0 - held);
  vec3 n = bumped(n0, vP, vT, (bn.xy * 2.0 - 1.0) * vec2(0.25, -0.25)); n = bumped(n, vP, t, (on.xy * 2.0 - 1.0) * vec2(0.7, -0.7));
  // ---- light: the window before it (what faces it gets the most), the fire, the sun, the ray
  float in_ = smoothstep(0.0, 0.09, vO.y - ${DEEP.toFixed(3)} + 0.02), low = mix(0.35, 1.0, smoothstep(0.0, 0.12, vO.y)), ao = (max(abs(vO.x) - HALF.x, abs(vO.z) - HALF.y) < 0.10 ? in_ : 1.0) * low;
  float to = windowOn(vP.z, 0.0), face = max(dot(n, normalize(vec3(0.0, 0.62, -0.78))), 0.0) * 1.15 + 0.12 * max(n.y, 0.0) + 0.05;
  vec3 light = paneLight() * to * 2.0 * face * ao + fireOn(vP, n) * 1.4 * ao;
  vec3 s = normalize(vec3(uSunAt.x, 1.55, -1.0)); float ns = max(dot(n, s), 0.0) * 1.18, found = foundAt(vP); vec3 sun = sunOn(vP) + uSunC * found * 1.7;
  vec3 col = base * (light + sun * ns);
  // ---- the varnish
  vec3 h = unit(s + v); float nv = max(dot(n, v), 0.03), f = 0.04 + 0.96 * edgeOn(nv, 5.0) * (1.0 - 0.6 * rough);
  col += mirrored(vP, reflect(-v, n), 0.4 + rough) * f * ao * (1.0 - 0.45 * wear);
  col += sun * ns * min(ggx(max(dot(n, h), 0.0), rough * rough), 12.0) * 0.012 * (1.0 - 0.5 * wear);
  col += light * 0.035 * smoothstep(0.75, 1.0, n0.y) * (0.4 + vnoise(vO.xz * 3.0)) * (0.6 + 0.8 * vnoise(vO.xz * 210.0)) * (1.0 - held);   // dust, not where the thumbs are
  gl_FragColor = vec4(col * (1.0 - uVeil.y), 1.0);
}`;
/** What the frame takes from the sill's light and what the one ray adds to it: a number for each colour that the sill is multiplied by. */
const UNDER_FS = /* glsl */ `
varying vec3 vP, vN, vO; varying vec2 vT;
/** The frame as light from d (its own x, z) meets it at p beside it: the tangent under which all is dark. */
float hides(vec2 p, vec2 d) {
  vec2 k = 1.0 / (d + vec2(d.x < 0.0 ? -1e-4 : 1e-4, d.y < 0.0 ? -1e-4 : 1e-4)), a = (-OUTER - p) * k, b = (OUTER - p) * k, lo = min(a, b), hi = max(a, b);
  float in_ = max(max(lo.x, lo.y), 0.0), out_ = min(hi.x, hi.y);
  return ${HIGH.toFixed(2)} / max(in_, 0.012) * smoothstep(0.0, 0.10, out_ - in_);
}
void main() {
  vec2 p = vO.xz, q = abs(p) - OUTER; float away = length(max(q, 0.0));
  float open = 0.0, all = windowOn(vP.z, 0.0);
  for (int i = 0; i < 7; i++) { float a = (float(i) - 3.0) * 0.36; open += windowOn(vP.z, hides(p, toFrame(vec2(sin(a), -cos(a))))) * cos(a) / 5.05; }
  vec3 up = vec3(0.0, 1.0, 0.0), window = paneLight() * 0.74, fire = fireOn(vP, up), sun = sunOn(vP), ray_ = uSunC * foundAt(vP) * 2.3;
  vec3 toFire = uFireAt - vP; vec2 fd = toFrame(toFire.xz); float fl = max(length(fd), 1e-3), el = toFire.y / fl;
  float seen = 1.0 - smoothstep(0.55 * el, 1.5 * el, hides(p, fd / fl)), sunny = 1.0 - smoothstep(1.2, 1.9, hides(p, unit(vec3(toFrame(vec2(uSunAt.x, -1.0)), 0.0)).xy));
  float touch = mix(0.55, 1.0, smoothstep(0.0, 0.16, away));                // right beside it, dark on every side
  // (the clouds have opened for this one ray only: round its pool the sill is darker than before)
  float dim = 1.0 - 0.34 * uFind * (1.0 - smoothstep(1.30, 0.55, length(p / vec2(2.35, 1.85))));
  vec3 total = window + fire + sun + 0.004, left = ((window * open / max(all, 1e-3) + fire * seen) * touch + sun * sunny) * dim + ray_ * sunny * smoothstep(0.0, 0.03, away) + 0.004;
  vec2 rim = smoothstep(vec2(1.0), vec2(0.72), abs(vT * 2.0 - 1.0));
  gl_FragColor = vec4(mix(vec3(1.0), clamp(left / total, 0.0, 14.0), rim.x * rim.y), 1.0);
}`;
/** How far the light and shadow round the frame reach (the decal's half size). */
const ROUND = [4.6, 3.3];

/** What shoot() needs of the scene, beside its renderer, its outside pass and its outside camera. */
export interface Set {
  /** What throws shade outside (Part.shades). */
  shades: THREE.Scene;
  /** The parts that stand outside (the sky, the lake, the land, the tree, the air): shown the best day, they draw what they draw for it. */
  parts: Part[];
  /** This frame's Now. */
  now: Now;
}

export class Photo implements Part {
  uFind = { value: 0 };
  /** The sky's mirror sheet (sky.ts): what the glass shows of the window. */
  uMirror = { value: null as THREE.Texture | null };
  uFairSky = { value: new THREE.Vector3() };
  uFairHaze = { value: new THREE.Vector3() };
  uFairLand = { value: new THREE.Vector3() };
  /** Is the print there? False until shoot(), and again once the renderer has lost its context. */
  taken = false;
  room: THREE.Object3D[];
  passes: THREE.Object3D[];
  private uTwo = { value: new THREE.Vector4() };
  private print = new THREE.WebGLRenderTarget(PRINT_W, PRINT_H, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
  private two: THREE.Mesh;
  private twoShade: THREE.Mesh;
  private touch: THREE.Mesh;
  private addUp: THREE.ShaderMaterial;
  private develop: THREE.ShaderMaterial;
  private adding: THREE.Scene;
  private developing: THREE.Scene;
  private minds: THREE.WebGLRenderer | null = null;
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(private kit: Kit, glass: GlassUniforms) {
    const uLies = { value: new THREE.Vector4(LIES.x, LIES.z, WIN[2], LIES.turn * Math.PI / 180) }, stock = kit.stock;
    const own = Object.assign({}, glass, { uLies, uFind: this.uFind, uMirror: this.uMirror });
    this.print.texture.anisotropy = 16;
    // ---- on the sill
    const wood = new THREE.BufferGeometry(), under = new THREE.PlaneGeometry(2 * ROUND[0], 2 * ROUND[1]), print = new THREE.PlaneGeometry(2 * HALF[0], 2 * HALF[1]);
    stock.model('photo.bin.gz', function (p) { p.into(wood, 'frame'); });
    under.rotateX(-Math.PI / 2); under.translate(0.3, 0.004, 0.2);
    print.rotateX(-Math.PI / 2); print.translate(0, DEEP, 0);
    const board = new THREE.PlaneGeometry(2 * OUTER[0] - 0.05, 2 * OUTER[1] - 0.05);   // (what is seen through the hair cracks of the scan)
    board.rotateX(-Math.PI / 2); board.translate(0, 0.012, 0);
    const uFrameC = { value: stock.picture('frame.webp', { colour: true }) }, uFrameN = { value: stock.picture('frame-n.webp') };
    const uOak = { value: stock.picture('oak.webp', { repeat: true, colour: true }) }, uOakN = { value: stock.picture('oak-n.webp', { repeat: true }) };
    const frame = mat(kit, LIE_VS, GLASS + SILL_LIGHT + FRAME_FS, Object.assign({ uFrameC, uFrameN, uOak, uOakN }, own));
    this.room = [
      mesh(under, mat(kit, LIE_VS, GLASS + SILL_LIGHT + UNDER_FS, own, { transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor }), 0.5),
      mesh(print, mat(kit, LIE_VS, GLASS + SILL_LIGHT + PRINT_FS, Object.assign({ uPrint: { value: this.print.texture } }, own)), 1),
      mesh(wood, frame, 1), mesh(board, frame, 1),
    ];
    // ---- for the photograph
    const card = new THREE.PlaneGeometry(CARD[0], CARD[1]), lit = { uTwo: this.uTwo, uInSun: { value: stock.picture('two-sun.webp', { colour: true }) }, uInSky: { value: stock.picture('two-sky.webp', { colour: true }) } };
    card.translate(0, CARD[1] / 2 - CARD[2], 0);
    const t = card.getAttribute('uv'); for (let i = 0; i < t.count; i++) t.setY(i, 1 - t.getY(i));
    this.two = mesh(card, mat(kit, TWO_VS, TWO_FS, lit, Object.assign({}, OVER, { depthWrite: false })), 9.5);
    this.twoShade = mesh(card, mat(kit, TWO_VS, TWO_SHADE_FS, lit, { side: THREE.DoubleSide }));
    this.touch = mesh(new THREE.PlaneGeometry(1.6, 1.0, 12, 8), mat(kit, TOUCH_VS, TOUCH_FS, {}, Object.assign({}, OVER, { depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 })), 3.5);
    this.addUp = mat(kit, FULL_VS, ADD_UP_FS, { uFrom: { value: null }, uShare: { value: 1 / SHOTS } }, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true, depthTest: false, depthWrite: false });
    this.develop = mat(kit, FULL_VS, DEVELOP_FS, { uFilmed: { value: null }, uLight: { value: 1 } }, PLAIN);
    this.adding = alone(full(this.addUp)); this.developing = alone(full(this.develop));
    this.passes = [this.adding, this.developing, alone(this.two), alone(this.twoShade), alone(this.touch)];
  }

  /**
   * Takes the photograph. `view` is the outside pass and `outside` its camera. Call it whenever `taken` is false and the
   * files are in, before the parts' update() of a frame whose Now says `cut`: the parts have been shown another day. Every
   * uniform of Kit.shared, the camera and the renderer are as they were.
   */
  shoot(r: THREE.WebGLRenderer, view: THREE.Scene, outside: THREE.PerspectiveCamera, set: Set): void {
    if (this.minds !== r) { this.minds = r; r.domElement.addEventListener('webglcontextrestored', () => { this.taken = false; }); }
    this.taken = true;
    const U_ = this.kit.shared, was: { [k: string]: unknown } = {}, put = function (k: string, ...v: number[]): void { (U_[k].value as THREE.Vector3).fromArray(v); };
    for (const k of Object.keys(U_)) { const v = U_[k].value; was[k] = v && typeof v.clone === 'function' && !v.isTexture ? v.clone() : v; }
    const back = r.getRenderTarget(), auto = r.autoClear, cam = outside.clone(), eyeWas = outside.position.clone(), turnWas = outside.quaternion.clone(), fov = outside.fov, asp = outside.aspect;
    // ---- where everybody stands
    const S = SHOT, feet = new THREE.Vector3(S.two[0], S.on === null ? groundAt(S.two[0], S.two[1]) : S.on, S.two[1]);
    const eye = new THREE.Vector3(S.eye[0], groundAt(S.eye[0], S.eye[1]) + S.high, S.eye[1]), way = new THREE.Vector3().subVectors(feet, eye).setY(0).normalize(), side = new THREE.Vector3(-way.z, 0, way.x);
    const look = feet.clone().addScaledVector(side, -S.aside).setY(feet.y + S.up);
    this.uTwo.value.set(feet.x, feet.y, feet.z, Math.atan2(side.z, side.x));
    const lie = this.touch.geometry.getAttribute('position'), on = this.touch.geometry.getAttribute('uv');
    for (let i = 0; i < lie.count; i++) {
      const u = (i % 13) / 12 * 1.6 - 0.8, v = Math.floor(i / 13) / 8 - 0.5, x = feet.x + side.x * u - way.x * v, z = feet.z + side.z * u - way.z * v;
      lie.setXYZ(i, x, (S.on === null ? groundAt(x, z) : S.on) + 0.01, z); on.setXY(i, u, v);
    }
    lie.needsUpdate = on.needsUpdate = true;
    // ---- the best day
    const az = Math.atan2(way.x, -way.z) + S.sun[0] * Math.PI / 180, sx = Math.tan(az), sy = Math.tan(S.sun[1] * Math.PI / 180) / Math.cos(az);
    put('uSky', 1, 0.4, 0, 0); put('uSunAt', sx, sy, 0.95, 0.9); put('uAir', 0, 0.12, 40, 0.02); put('uBolt', 0, 0.3, 0, 0); put('uAloft', 0, 0, 0, 1); put('uGust', 20, 0.12, 0, 0); put('uVeil', 0, 0); put('uFire', 0, 0, 0);
    put('uZenith', ...DAY.zenith); put('uHaze', ...DAY.haze); put('uSunC', ...DAY.sun); put('uLand', ...DAY.land); put('uGlow', ...DAY.sun);
    U_.uLamps.value = 0;
    // ---- what the sun sees of it: the land, the tree and the two
    const shade = new THREE.WebGLRenderTarget(4096, 2048, { depthTexture: new THREE.DepthTexture(4096, 2048, THREE.UnsignedIntType) }), sun = new THREE.OrthographicCamera(-15, 15, 8, -8, 20, 64);
    shade.depthTexture!.compareFunction = THREE.LessEqualCompare; shade.depthTexture!.minFilter = shade.depthTexture!.magFilter = THREE.LinearFilter;
    sun.position.set(feet.x, 0.5, feet.z).addScaledVector(new THREE.Vector3(sx, sy, -1).normalize(), 42); sun.lookAt(feet.x, 0.5, feet.z); sun.updateMatrixWorld();
    U_.uShadeM.value.multiplyMatrices(sun.projectionMatrix, sun.matrixWorldInverse);
    U_.uShade.value = shade.depthTexture;
    r.autoClear = false; r.setClearColor(0x000000, 0);
    const aim = (dx: number, dy: number, px: number, py: number): void => {
      outside.position.copy(eye).addScaledVector(side, dx); outside.position.y += dy;
      outside.fov = S.fov; outside.aspect = PRINT_W / PRINT_H; outside.updateProjectionMatrix();
      outside.projectionMatrix.elements[8] += 2 * px / PRINT_W; outside.projectionMatrix.elements[9] += 2 * py / PRINT_H; outside.projectionMatrixInverse.copy(outside.projectionMatrix).invert();
      outside.lookAt(look); outside.updateMatrixWorld();
      const m = outside.matrixWorld, th = Math.tan(S.fov * Math.PI / 360);
      U_.uStand.value.copy(outside.position); U_.uCamR.value.setFromMatrixColumn(m, 0); U_.uCamU.value.setFromMatrixColumn(m, 1); U_.uCamF.value.setFromMatrixColumn(m, 2).negate();
      U_.uTan.value.set(th * outside.aspect, th);
    };
    aim(0, 0, 0, 0);
    const n = set.now, day: Now = Object.assign({}, n, { look: Object.assign({}, n.look, { day: 1, rain: 0, wind: 0.12, sun: 0.95, ray: 0.9, aloft: 0, whirl: 0, crack: 0, cloud: 0 }), dt: 0, beats: 0, clock: 40, day: 1, swell: 0.5, intensity: 0, sunny: 1, ring: 99, cut: true, finale: false, through: 0, wind: 1.7, wet: 0 });
    for (const p of set.parts) { if (p.update) p.update(day); }
    set.shades.add(this.twoShade); view.add(this.two, this.touch);
    this.uTwo.value.x += way.x * 0.05; this.uTwo.value.z += way.z * 0.05;   // (a shade begins a little behind what throws it: the bias)
    r.setRenderTarget(shade); r.clear(); r.render(set.shades, sun);
    this.uTwo.value.x = feet.x; this.uTwo.value.z = feet.z;
    for (const p of set.parts) if (p.draw) p.draw(r, day);
    // ---- sixteen looks through the lens, one after the other
    const film = new THREE.WebGLRenderTarget(PRINT_W, PRINT_H, { type: THREE.HalfFloatType, samples: 4, depthBuffer: true }), sum = new THREE.WebGLRenderTarget(PRINT_W, PRINT_H, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    sum.texture.generateMipmaps = false;
    r.setRenderTarget(sum); r.clear();
    for (let i = 0; i < SHOTS; i++) {
      const a = i * 2.39996, d = S.lens * Math.sqrt((i + 0.5) / SHOTS);
      aim(d * Math.cos(a), d * Math.sin(a), (i + 0.5) / SHOTS - 0.5, ((i * 7 + 3) % SHOTS + 0.5) / SHOTS - 0.5);
      U_.uAir.value.z = 40 + i * 0.0012;
      r.setRenderTarget(film); r.clear(); r.render(view, outside);
      this.addUp.uniforms.uFrom.value = film.texture;
      if (i === SHOTS - 1) sum.texture.generateMipmaps = true;
      r.setRenderTarget(sum); r.render(this.adding, this.flat);
    }
    this.develop.uniforms.uFilmed.value = sum.texture; this.develop.uniforms.uLight.value = S.light;
    r.setRenderTarget(this.print); r.render(this.developing, this.flat);
    // ---- all as it was
    set.shades.remove(this.twoShade); view.remove(this.two, this.touch);
    this.addUp.uniforms.uFrom.value = this.develop.uniforms.uFilmed.value = null;
    film.dispose(); sum.dispose(); shade.depthTexture!.dispose(); shade.dispose();
    for (const k of Object.keys(was)) { const v = U_[k].value; if (v && typeof v.copy === 'function' && !v.isTexture) v.copy(was[k]); else U_[k].value = was[k]; }
    outside.position.copy(eyeWas); outside.quaternion.copy(turnWas); outside.fov = fov; outside.aspect = asp; outside.projectionMatrix.copy(cam.projectionMatrix); outside.projectionMatrixInverse.copy(cam.projectionMatrixInverse); outside.updateMatrixWorld();
    r.autoClear = auto; r.setRenderTarget(back);
  }
}
