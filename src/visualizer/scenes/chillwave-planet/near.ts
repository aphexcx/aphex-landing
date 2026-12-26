// Chillwave Planet's real things: how a scanned moon rock and NASA's spacesuit take this world's light, and the ways on which
// the two rocks and the man come close to us in the breakdown. The files are in live/chillwave-planet/ (CREDITS.md there).

/** The seven scans, and the three of them (with pictures twice as fine) that also stand as boulders. */
export const SCANS = ['01', '02', '03', '04', '05', '06', '07'];
export const GREAT_SCANS = ['02', '05', '07'];

// ---- The light on them (goes after NOISE and LIT_FS) ----

/** What the corners of a triangle hand on is taken inside the triangle: with four samples a pixel's middle can lie beside it, and a normal there is no number (Rain Window's black frame). */
export const inside = function (glsl: string): string { return glsl.replace(/\bvarying\b/g, 'centroid varying'); };

/** (Goes after a unit(): the scene and its hint have one each.) */
export const BUMPED = /* glsl */ `/** A picture of bumps in the frame that the surface gives at p with the picture's place t (Mikkelsen's way: no tangents). */
vec3 bumped(vec3 n, vec3 p, vec2 t, vec2 b) {
  vec3 px = dFdx(p), py = dFdy(p); vec2 tx = dFdx(t), ty = dFdy(t);
  vec3 a = cross(py, n), c = cross(n, px), u = a * tx.x + c * ty.x, w = a * tx.y + c * ty.y;
  float k = inversesqrt(max(max(dot(u, u), dot(w, w)), 1e-20));
  return unit(n + (u * b.x + w * b.y) * k);
}
/** A scan's picture is even grey: more of its light and dark. */
float stoneOf(float x) { return 0.5 * pow(max(x * 2.0, 0.0), 2.4); }
`;
export const SURFACE = /* glsl */ `
vec3 unit(vec3 v) { return v / max(length(v), 1e-6); }
` + BUMPED + /* glsl */ `/** The light on a thing at its face n, seen along V. L: toward the lamp (the planet over the plain, the sun up here), k: its strength; aside: the light of the stars on the side we see. */
vec3 lightOn(vec3 n, vec3 V, vec3 L, float k, float aside) {
  vec3 lamp = mix(uColB, uColA, 0.55);
  float wide = sat(dot(n, L) * 0.84 + 0.16);                                   // the lamp is wide: its light reaches a little round the edge
  vec3 light = lamp * wide * wide * 3.2 * k;
  light += mix(uColC, uColB, 0.45) * (0.07 + 0.22 * max(n.y, 0.0)) * (0.3 + 0.7 * k); // the dusk all round
  light += lamp * 0.26 * max(-n.y, 0.0) * k;                                    // the lit ground below
  float s = max(dot(n, vec3(-0.681, 0.541, 0.493)), 0.0);
  light += mix(lamp, silver(), 0.45) * aside * s * (0.4 + 1.2 * s);
  light += lamp * pow(1.0 - sat(dot(-V, n)), 3.0) * max(dot(V, L), 0.0) * 0.55 * k; // the lamp behind it grazes its edge
  return light;
}
`;

/** A stone's own face: its picture (how light it is, its cracks dark), its bumps, and the glow that wakes in its cracks as gravity goes. */
export const ROCK_FS = /* glsl */ `
uniform sampler2D uSkin, uSkinN;
uniform vec4 uGridK;
uniform vec3 uKey;
uniform vec4 uStone;
varying vec3 vPos, vN, vRock;
varying vec2 vT;
varying vec2 vHot; // how loose it is; how far this place is from the soil it lies in
void main() {
  vec3 V = unit(vPos);
  float skin = texture2D(uSkin, vT).r, base = stoneOf(skin);
  vec2 b = texture2D(uSkinN, vT).rg * 2.0 - 1.0;
  vec3 n = bumped(unit(vN), vPos, vT, vec2(b.x, -b.y) * 1.25);
  bool up = uStone.w > 0.5;
  vec3 col = base * lightOn(n, V, up ? uSun : uKey, up ? 1.0 : uGridK.w, 0.20) * mix(0.28, 1.0, vHot.y);
  float line = 1.0 - min(1.0, abs(n3(vRock * 1.7 + 3.0) - 0.5) * 9.0), low = fall(0.26, 0.44, skin);
  col += mix(uColB, uColA, 0.4) * line * line * line * line * (0.03 + low) * smoothstep(0.35, 0.7, n3(vRock * 2.6)) * vHot.x * (0.15 + 0.7 * uHit.y) * (up ? 0.25 : 0.8);
  gl_FragColor = vec4(col * (1.0 - uHit.w), 1.0);
}`;

/** The two rocks that pass close by, and the man: things of their own, each with its place. */
export const NEAR_VS = /* glsl */ `
varying vec3 vPos, vN, vObj;
varying vec2 vT;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vPos = w.xyz; vObj = position; vT = uv;
  vN = mat3(modelMatrix) * normal;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
// The light up there: the sun on the side it stands, the planet's wide glow behind them, a little of the stars
const UP_THERE = /* glsl */ `
uniform vec4 uPlanet;
vec3 upThere(vec3 n, vec3 V, vec3 p, float sunny) {
  vec3 ball = unit(uPlanet.xyz - p), sun = mix(mix(uColB, uColA, 0.6), silver(), 0.45);
  float s = dot(n, uSun);
  return (lightOn(n, V, ball, 0.42, 0.10) + sun * sunny * (max(s, 0.0) + 0.20 * sat(s * 0.5 + 0.5))) * uBall.x;
}
`;
export const NEAR_ROCK_FS = UP_THERE + /* glsl */ `
uniform sampler2D uSkin, uSkinN;
varying vec3 vPos, vN, vObj;
varying vec2 vT;
void main() {
  vec3 V = unit(vPos);
  float skin = texture2D(uSkin, vT).r, base = stoneOf(skin);
  vec2 b = texture2D(uSkinN, vT).rg * 2.0 - 1.0;
  vec3 n = bumped(unit(vN), vPos, vT, vec2(b.x, -b.y) * 1.25);
  vec3 col = base * 0.52 * mix(vec3(1.0), 0.16 + mix(uColB, uColA, 0.35), 0.80) * upThere(n, V, vPos, 1.35); // (moon rock is dark, and takes the colour of the place)
  float line = 1.0 - min(1.0, abs(n3(vObj * 2.3 + 3.0) - 0.5) * 11.0), low = fall(0.26, 0.44, skin);
  col += mix(uColB, uColA, 0.4) * line * line * line * (0.05 + low) * smoothstep(0.45, 0.75, n3(vObj * 3.1 + 9.0)) * (0.10 + 0.7 * uHit.y);
  gl_FragColor = vec4(col * (1.0 - uHit.w), 1.0);
}`;

// ---- The man ----

/** The suit as NASA has it stands; here its knees, hips and arms give, so that he floats (lengths in metres, his feet at 0, his face toward +z). */
export const MAN_VS = manVs('p.y -= 1.05; // he turns about his middle', '');
/** The same man on his feet, on the plain (goes after NOISE and LAND): uFeet is his place on the map. */
export const STANDS_VS = manVs('', 'w.y += landLod(uFeet, 0.4).x;');
function manVs(own: string, world: string): string { return /* glsl */ `
uniform vec2 uFeet;
uniform vec4 uLimbs; // how far each thigh is lifted (right, left), how far each knee is bent
uniform vec2 uArms;  // how far each arm is lifted
attribute float limb; // 1: of his right arm, 2: of his left
varying vec3 vPos, vN, vObj;
varying vec2 vT;
void swing(inout vec3 p, inout vec3 n, vec2 at, float an) { // round an axis from side to side through at (up, forward)
  float c = cos(an), s = sin(an); vec2 q = p.yz - at;
  p.yz = at + vec2(q.x * c + q.y * s, q.y * c - q.x * s);
  n.yz = vec2(n.y * c + n.z * s, n.z * c - n.y * s);
}
void main() {
  vec3 p = position, n = normal;
  float left = smoothstep(-0.03, 0.03, p.x), leg = limb > 0.5 ? 0.0 : 1.0;
  float knee = (1.0 - smoothstep(0.42, 0.60, p.y)) * leg, hip = (1.0 - smoothstep(0.84, 1.06, p.y)) * leg;
  if (limb > 0.5) swing(p, n, vec2(1.47, 0.02), limb < 1.5 ? uArms.x : uArms.y);
  swing(p, n, vec2(0.51, -0.06), -knee * mix(uLimbs.z, uLimbs.w, left));
  swing(p, n, vec2(0.95, -0.04), hip * mix(uLimbs.x, uLimbs.y, left));
  ${own}
  vec4 w = modelMatrix * vec4(p, 1.0);
  ${world}
  vPos = w.xyz; vObj = p; vT = uv;
  vN = mat3(modelMatrix) * n;
  gl_Position = projectionMatrix * viewMatrix * w;
}`; }
export const MAN_FS = UP_THERE + /* glsl */ `
uniform sampler2D uSkin, uSkinN;
varying vec3 vPos, vN, vObj;
varying vec2 vT;
void main() {
  vec3 V = unit(vPos);
  float root = texture2D(uSkin, vT).r;
  vec2 b = texture2D(uSkinN, vT).rg * 2.0 - 1.0;
  vec3 n = bumped(unit(vN), vPos, vT, vec2(b.x, -b.y));
  if (dot(n, V) > 0.2) n = -n;
  root = mix(root, 0.27 + 0.70 * root, smoothstep(0.05, 0.16, root));              // (the dust on the cloth is grey, not soot)
  vec3 col = (0.018 + root * root) * upThere(n, V, vPos, 1.0);
  col /= 1.0 + 0.5 * max(col.r, max(col.g, col.b));                              // white cloth in full light keeps its folds
  if (!gl_FrontFacing) col *= 0.06;                                              // inside a sleeve it is dark
  col += mix(uColB, silver(), 0.5) * pow(sat(dot(unit(uSun - V), n)), 24.0) * 0.10 * uBall.x;
  gl_FragColor = vec4(col * (1.0 - uHit.w), 1.0);
}`;
/** His visor is a gold mirror: the planet and the logo are in it, the moon's edge below (goes after NOISE, SKY and SIGN). The planet is in it also when he looks at us, with nothing but the dark behind us: it shows us what he has been looking at. */
export const VISOR_FS = /* glsl */ `
varying vec3 vPos, vN, vObj;
varying vec2 vT;
void main() {
  vec3 V = unit(vPos), n = unit(vN);
  if (dot(n, V) > 0.0) n = -n;
  vec3 r = unit(reflect(V, n)), gold = mix(vec3(1.0, 0.68, 0.24), uColA, 0.22);
  float e = asin(clamp(r.y, -1.0, 1.0)) + uHit.z, ground = fall(-0.10, 0.06, e);
  float c = n3(r * 3.1 + 5.0);
  vec3 sky = heavens(vPos, vec3(r.xy, -r.z), 1) + mix(deep(), uColB, 0.5) * (0.05 + 0.9 * c * c * c) * uAir.z, soil = mix(deep(), uColB, 0.5) * (0.05 + 0.05 * n3(r * 13.0) + 0.45 * exp(e * 7.0)) * uBall.x;
  vec4 sg = signMirror(vPos, r, 0.02);
  vec3 col = mix(sky, soil, ground);
  col = mix(col, vec3(dot(col, vec3(0.30, 0.59, 0.11))), 0.55);                  // (gold takes most of the colour out of what it mirrors: it is never green)
  col = mix(col, sg.rgb, sg.a) + sg.rgb * (1.0 - sg.a);
  float edge = pow(1.0 - sat(dot(-V, n)), 4.0);
  col = col * mix(gold, vec3(1.0), edge) * (0.80 + 0.20 * edge) * 1.8;
  float s = dot(r, uSun);
  col += (silver() * pow(sat(s), 500.0) * 5.0 + gold * (0.75 * pow(sat(s), 9.0) + 0.045)) * uBall.x;  // the sun in it, and its light on the gold
  col += mix(uColB, uColA, 0.55) * gold * edge * 0.9 * uBall.x;                       // its edge, bright all round: a dome, not a hole
  gl_FragColor = vec4(col * (1.0 - uHit.w), 1.0);
}`;

// ---- Their ways through the breakdown and the build ----

/** Through the points [at, value...] as one smooth line (Catmull and Rom's), still at both ends. */
export function through(points: readonly (readonly number[])[], x: number, k: number): number {
  const n = points.length;
  if (x <= points[0][0]) return points[0][k];
  if (x >= points[n - 1][0]) return points[n - 1][k];
  let i = 0;
  while (x > points[i + 1][0]) i++;
  const a = points[i], b = points[i + 1], w = b[0] - a[0], t = (x - a[0]) / w;
  const slope = function (j: number): number { return j <= 0 || j >= n - 1 ? 0 : (points[j + 1][k] - points[j - 1][k]) / (points[j + 1][0] - points[j - 1][0]) * w; };
  const s0 = slope(i), s1 = slope(i + 1), t2 = t * t, t3 = t2 * t;
  return a[k] * (2 * t3 - 3 * t2 + 1) + s0 * (t3 - 2 * t2 + t) + b[k] * (3 * t2 - 2 * t3) + s1 * (t3 - t2);
}
/** Where a near thing stands on the screen: across (half widths), up (half heights), how large (its radius in half heights). */
export interface Spot { x: number; y: number; size: number }
/** A rock's way past us: p of the breakdown, then across, up, radius. From a speck ahead it comes near, goes by slowly and leaves past the edge. */
type Way = readonly (readonly number[])[];
const ROCK_A: Way = [[0.02, 0.42, 0.56, 0], [0.12, 0.34, 0.42, 0.10], [0.21, 0.17, 0.12, 0.42], [0.29, 0.01, -0.07, 0.76], [0.37, -0.32, -0.16, 0.84], [0.46, -1.12, -0.28, 0.88], [0.53, -1.95, -0.38, 0.90]];
const ROCK_B: Way = [[0.50, -0.28, 0.68, 0], [0.62, -0.38, 0.60, 0.10], [0.75, -0.62, 0.42, 0.28], [0.86, -0.84, 0.24, 0.44], [0.95, -1.24, 0.04, 0.55], [1.00, -1.75, -0.08, 0.60]];
function spot(w: Way, p: number): Spot { return { x: through(w, p, 1), y: through(w, p, 2), size: through(w, p, 3) }; }
/** The first rock comes right before the logo, all of it is gone behind it for a moment, and on it goes, past us on our left; the second passes above there as the man goes. */
export function rockA(p: number): Spot { return spot(ROCK_A, p); }
export function rockB(p: number): Spot { return spot(ROCK_B, p); }
/** The man floats in from the right until he is before the logo's last letters, and back. p of the breakdown, then across, up, half his height, how far he has turned (0: his face to us, a half turn: his back). */
const MAN_CALM: Way = [
  [0.22, 1.50, 0.62, 0.42, 3.50], [0.40, 0.80, 0.26, 0.50, 1.20], [0.50, 0.24, -0.02, 0.62, -0.40], [0.56, 0.14, -0.04, 0.64, -0.85], [0.66, 0.50, 0.10, 0.60, -1.25], [0.82, 0.62, 0.18, 0.54, -1.60], [1.00, 0.60, 0.28, 0.42, -2.05]];
/** And in the build he goes up toward the planet, ahead of everything that has let go. */
const MAN_UP: Way = [[0.00, 0.60, 0.28, 0.42, -2.05], [0.50, 0.52, 0.46, 0.27, -2.55], [1.00, 0.34, 0.62, 0.13, -2.95]];
export function man(p: number, build: boolean): Spot & { turn: number } {
  const w = build ? MAN_UP : MAN_CALM, s = spot(w, p);
  return { x: s.x, y: s.y, size: s.size, turn: through(w, p, 4) };
}
