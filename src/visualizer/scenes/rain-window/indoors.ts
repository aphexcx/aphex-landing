// The light in the room, for every thing that stands in it: the window as the one great lamp it is (its share of what a
// surface sees, worked out exactly), the sun that comes through the glass, the fire, what a polished face mirrors, and what
// the things on the sill keep from each other. INDOORS goes after GLASS (glass.ts).

import { WIN } from './contract';
import { RAIL, SASH_GLASS } from './joinery';

/** What stands on the sill: where (x, z), how wide and how high; the first two are cups on saucers (indoors: CUP_ and DISH), the last the pot. */
export const CUPS = [[2.45, 2.15, 2.15], [3.72, 1.18, 0.75]];   // x, z, how far it is turned
export const POT = [6.05, 1.55, -0.75];
const f = function (x: number): string { return x.toFixed(4); };

export const INDOORS = /* glsl */ `
uniform sampler2D uView;
#define SILL ${f(WIN[2])}
#define SLANT 1.55
/** Towards the sun, as it stands for the room: higher than the one we see, so that the word falls on the sill. */
vec3 sunIn() { return normalize(vec3(uSunAt.x, SLANT, -1.0)); }
/** Where in the glass the ray of sun came through that strikes p. */
vec2 cameBy(vec3 p) { return p.xy + vec2(uSunAt.x, SLANT) * max(p.z, 0.0); }
float slab(float d, float e) { return smoothstep(-e, e, d); }
/** 1 where the window is open to the light at g (in its plane), 0 behind wood and wall; its edges as soft as e. */
float openAt(vec2 g, float e) {
  float x = abs(g.x), o = slab(WIN.y - x, e) * slab(g.y - WIN.z - ${f(RAIL)}, e) * slab(WIN.w - g.y, e) * slab(abs(x - POST) - 0.2, e) * slab(abs(g.y - BAR) - 0.14, e);
  vec2 s = min(vec2(x, g.y) - vec2(${f(SASH_GLASS[0])}, ${f(SASH_GLASS[2])}), vec2(${f(SASH_GLASS[1])}, ${f(SASH_GLASS[3])}) - vec2(x, g.y));
  float sash = step(POST, x) * step(g.y, BAR);
  return o * mix(1.0, slab(s.x, e) * slab(s.y, e), sash * (1.0 - min(uGlass.z * 3.0, 1.0)));
}
/** How much of a face at p that looks along n the window fills, 0..1: the rectangle as a lamp (Lambert's sum over its sides, cut at the horizon). */
vec3 rim(vec3 a, vec3 b) { float x = dot(a, b), y = abs(x), v = (0.8543985 + (0.4965155 + 0.0145206 * y) * y) / (3.4175940 + (4.1616724 + y) * y); return cross(a, b) * (x > 0.0 ? v : 0.5 * inversesqrt(max(1.0 - x * x, 1e-6)) - v); }
float windowOn(vec3 p, vec3 n) {
  p.z = max(p.z, 0.06);
  vec3 a = normalize(vec3(WIN.xz, 0.0) - p), b = normalize(vec3(WIN.yz, 0.0) - p), c = normalize(vec3(WIN.yw, 0.0) - p), d = normalize(vec3(WIN.xw, 0.0) - p);
  vec3 s = rim(a, d) + rim(d, c) + rim(c, b) + rim(b, a);
  float l = length(s);
  return clamp((l * l + dot(s, n)) / (l + 1.0), 0.0, 1.0);
}
/** The light that stands in the window, taken together: what is outside, dimmed by the mist, and the lightning. */
vec3 daylight() { return textureLod(uView, vec2(0.5, 0.56), 9.0).rgb * 0.9 + uHaze * 0.12; }
/** Its strength on a face it strikes squarely: the sun in the room. */
vec3 sunlight() { return uSunC * uSunAt.z * 1.55 * uWord.w; }
/**
 * What of it all comes back from the room's own walls and floor: a little, from everywhere; and from the sill, on what
 * stands over it and does not look away from it. In the sun that is the light the wood is seen by.
 */
vec3 around(vec3 p, vec3 n, vec3 day) {
  float h = max(p.y - SILL, 0.0), h2 = h * h, on = max(n.z, 0.0) * 0.5 * (1.0 - h / sqrt(h2 + 20.0)) + max(-n.y, 0.0) * 14.0 / (14.0 + h2);
  return day * vec3(0.110, 0.100, 0.086) * (1.0 + 0.25 * n.z) + uFire * vec3(0.055, 0.070, 0.095) * (1.0 - 0.3 * n.y) + on * vec3(0.30, 0.215, 0.135) * (sunlight() * 0.50 + day * 0.35);
}

/** The sun through the glass at g (fine: how much of the drops' small pattern is left by where it lands): the wood's shade, the mist, the word a finger cleared, the drops, and the glass, which is old and not quite flat. */
float drops(vec2 g, float s, float seed) {
  vec2 c = mat2(0.883, 0.469, -0.469, 0.883) * g * s + seed, i = floor(c), q = fract(c) - 0.5;
  float a = hash21(i + seed), b = hash21(i + seed + 19.7), k = hash21(i + seed + 41.3), r = mix(0.09, 0.27, k * k) * step(0.42, a);
  q = (q - (vec2(b, fract(a * 7.3)) - 0.5) * (0.94 - 2.0 * r)) / max(r, 1e-3);
  float d = length(q);
  return 1.0 - 0.62 * smoothstep(1.15, 0.75, d) + 2.1 * exp(-d * d * 14.0) * step(1e-3, r);   // dark, and all it caught in one point
}
float through(vec2 g, float fine) {
  if (uSunAt.z < 0.002) return 0.0;                                       // (no sun, no work)
  float open = openAt(g, 0.028); if (open <= 0.0) return 0.0;
  float gone = step(POST, abs(g.x)) * step(g.y, BAR) * uGlass.z, m = mistAt(g);
  vec2 w = wordAt(g);
  float word = smoothstep(0.040, -0.030, w.x) * w.y * uWord.y, halo = 0.16 * exp(-max(w.x, 0.0) * 5.0) * w.y * uWord.y, wet = smoothstep(0.05, 0.5, uGlass.x);
  float small = fine > 0.0 ? mix(1.0, drops(g, 5.5, 3.0) * drops(g + 0.37, 11.0, 57.0), (0.30 + 0.55 * wet) * fine) : 1.0, ripple = 1.0 + 0.30 * (vnoise(g * vec2(1.3, 0.55) + 5.0) - 0.5) + 0.22 * (vnoise(g * vec2(3.1, 1.2) + vec2(0.7 * g.y, 0.0)) - 0.5);
  float l = mix(0.44, 0.16, m) * ripple * small;
  l = mix(l + halo * (0.6 + 0.4 * uWord.z), 1.55 + 0.65 * uWord.z, word);
  return open * mix(l, 0.62, gone);
}

/** How the flames look from here along r: a hearth's mouth, brightest low in its middle, never still. */
vec3 hearth(vec3 p, vec3 r, float rough) {
  vec3 f = normalize(uFireAt - p), s = normalize(vec3(-f.z, 0.0, f.x)), t = cross(s, f);
  float c = dot(r, f); if (c < 0.1) return vec3(0.0);
  vec2 q = vec2(dot(r, s), dot(r, t)) / c, w = vec2(0.14, 0.17) + 0.6 * rough;
  float lick = 0.7 + 0.6 * vnoise(vec2(q.x * 9.0, q.y * 5.0 - uAir.z * 3.1));
  q /= w;
  return uFire * lick * 0.16 / (w.x * w.y) * exp(-dot(q, q) * 1.6);
}
/** What a face at p mirrors along r: the window with what is outside, its bars, the dark room, the fire. */
vec3 mirrored(vec3 p, vec3 r, float rough, vec3 day) {
  vec3 room = around(p, r, day) * 0.85 + hearth(p, r, rough);
  if (r.z > -0.015) return room;
  float t = max(p.z, 0.03) / -r.z, blur = 0.015 + rough * 0.9 * min(t, 12.0);
  vec2 g = p.xy + r.xy * t;
  vec3 v = textureLod(uView, clamp(toScreen(plane(r)), 0.03, 0.97), clamp(log2(1.0 + rough * 900.0), 1.5, 7.5)).rgb;
  return mix(room, mix(v, day, 0.55 * uGlass.x), openAt(g, blur));
}
/** GGX with Smith's shade, for one light: what it adds, over its light on a face it strikes squarely. */
float glint(vec3 n, vec3 v, vec3 l, float rough) {
  float a = max(rough * rough, 0.004), nl = dot(n, l), nv = max(dot(n, v), 0.03);
  if (nl <= 0.0) return 0.0;
  vec3 h = unit(l + v);
  float nh = max(dot(n, h), 0.0), k = a * 0.5;
  return min(ggx(nh, a) * 0.25 * nl / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)), 24.0);
}
float fresnel(float c, float f0) { float k = 1.0 - clamp(c, 0.0, 1.0); return f0 + (1.0 - f0) * k * k * k * k * k; }
/** A face whose normal turns within one pixel is that much rougher there (Tokuyoshi and Kaplanyan): no sparks along thin edges. */
float calmed(float rough, vec3 n) { vec3 a = dFdx(n), b = dFdy(n); float a2 = rough * rough; return sqrt(sqrt(clamp(a2 * a2 + min(0.35 * (dot(a, a) + dot(b, b)), 0.20), 0.0, 1.0))); }

const vec3 CUP_[2] = vec3[2](vec3(${CUPS[0].slice(0, 2).map(f).join(', ')}, 0.5), vec3(${CUPS[1].slice(0, 2).map(f).join(', ')}, 0.5));
#define POT_ vec2(${POT.slice(0, 2).map(f).join(', ')})
#define SPOUT vec2(${f(Math.sin(POT[2]))}, ${f(Math.cos(POT[2]))})
/** An egg of radii r, its middle at c from here: how much of a light along l it keeps from us. */
float egg(vec3 c, vec3 r, vec3 l, float soft) {
  vec3 q = c / r, d = l / r;
  float t = dot(q, d) / dot(d, d), e = 0.03 + soft * max(t, 0.0) / r.x;
  return smoothstep(1.0 + e, 1.0 - e, length(q - d * t)) * smoothstep(0.0, 0.05, t);
}
/** Something round that stands at c: how much of a light along l it keeps from a place h over the sill, d the way to its axis. low, wide: its radius below and above; high: how high it is. */
float round_(vec2 c, float h, vec3 l, float low, float wide, float foot, float high, float soft) {
  float ll = max(dot(l.xz, l.xz), 1e-4), s = max(dot(c, l.xz) / ll, 0.0), y = h + l.y * s, d = length(c - l.xz * s), e = 0.012 + soft * s;
  float r = mix(low, wide, clamp((y - foot) / (high - foot), 0.0, 1.0));
  return smoothstep(r + e, r - e, d) * slab(high - y, e) * slab(y - foot, e + 0.02) * step(1e-3, s);
}
float plate(vec2 c, float h, vec3 l, float wide, float high, float soft) {
  float s = (high - h) / max(l.y, 0.02), e = 0.010 + soft * abs(s);
  return s <= 0.0 ? 0.0 : smoothstep(wide + e, wide - e, length(c - l.xz * s));
}
/** What the cups and the pot leave of a light along l (unit), at p. */
float past(vec3 p, vec3 l, float soft) {
  float h = p.y - SILL, o = 1.0;
  for (int i = 0; i < 2; i++) {
    vec2 c = CUP_[i].xy - p.xz;
    o *= 1.0 - round_(c, h, l, 0.29, 0.52, 0.04, 0.71, soft);
    o *= 1.0 - plate(c, h, l, 0.742, 0.135, soft);
  }
  vec3 c = vec3(POT_.x - p.x, SILL - p.y, POT_.y - p.z), s = vec3(SPOUT.x, 0.0, SPOUT.y);
  float pot = max(egg(c + vec3(0.0, 0.62, 0.0), vec3(0.88, 0.60, 0.88), l, soft), egg(c + vec3(0.0, 1.20, 0.0), vec3(0.62, 0.34, 0.62), l, soft));
  pot = max(pot, max(egg(c + s * 0.95 + vec3(0.0, 0.80, 0.0), vec3(0.24, 0.36, 0.24), l, soft), egg(c - s * 1.08 + vec3(0.0, 0.70, 0.0), vec3(0.13, 0.36, 0.13), l, soft)));
  pot = max(pot, plate(c.xz, h, l, 0.70, 0.06, soft));
  return o * (1.0 - pot);
}
/** How open the sill lies beside them: dark under the saucers, dark round every foot. */
float beside(vec2 p) {
  float o = 1.0;
  for (int i = 0; i < 2; i++) { float d = length(CUP_[i].xy - p); o *= 1.0 - 0.80 * smoothstep(0.80, 0.42, d) - 0.22 * exp(-sq(max(d - 0.55, 0.0) / 0.34)) * smoothstep(0.42, 0.80, d); }
  float d = length(POT_ - p);
  return o * (1.0 - 0.88 * exp(-sq(max(d - 0.60, 0.0) / 0.30)));
}
/** The fire is the room's own lamp: its light on a face at p that looks along n. */
vec3 firelit(vec3 p, vec3 n) { return 1.6 * fireOn(p, n); }
/** Light that has found its way into a fold of something pale by way of the fold's other side. */
float folded(float ao, float pale) { return ao / (1.0 - pale * (1.0 - ao)); }
/** The way to the fire (it leaps: the shadows it throws are never still). */
vec3 toFire(vec3 p) { return normalize(uFireAt + vec3(0.5 * sin(uAir.z * 3.7), 0.35 * sin(uAir.z * 5.3 + 1.0), 0.4 * sin(uAir.z * 4.3 + 2.0)) - p); }
`;
