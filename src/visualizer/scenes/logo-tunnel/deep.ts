// Logo Tunnel: the things of the deep, made of real models and photographs (live/logo-tunnel/, see its CREDITS.md): the
// humpback whales and the manta rays (sculpted), the seabed (photographed sand), and on it a sunken three-master among
// scanned rocks. What lights them is the scene's own: the palette's sea, the light that falls through the water, and the
// cold light they carry themselves.
//
// All of it stands in tunnel space (x right, y up, z ahead of the camera). The far away fades into the water behind it, so
// the ship and the rocks are drawn before the ground, the ground before what swims.

import * as THREE from 'three';
import { GLSL_COMMON } from '../../scene';
import { Packed, Stock } from '../../stock';
import { TO_CLIP, WORLD } from './world';

type Uniforms = { [name: string]: THREE.IUniform };

/** The light that falls from the surface, a bump map's say in a normal, and where the ground is. */
const DEEP = GLSL_COMMON + WORLD + /* glsl */ `
const vec3 SUNWARD = vec3(0.281, 0.899, 0.337);
uniform float uDepth, uSea, uRush;
uniform sampler2D uHills;   // the seabed's height, 0..1, round and smooth; it repeats
uniform vec4 uWreck;        // where the ship lies (x, z), how high the ground is under her, how far she leans our way (1, -1)
// (a normal that came out as nothing stays what it was)
vec3 unit(vec3 v, vec3 or) { float l = dot(v, v); return l > 1e-10 ? v * inversesqrt(l) : or; }
// The height of the hills at w (x, z). They keep clear of our way, and are flat where the ship lies. (Deep.floor is the same.)
float hillAt(vec2 w) {
  float h = textureLod(uHills, (w + vec2(0.0, uDist)) * (2.0 / 256.0), 0.0).r * 11.6;
  h *= mix(0.70, 1.0, ss(3.0, 14.0, abs(w.x)));
  vec2 d = (w - uWreck.xy) / vec2(15.0, 25.0);
  return mix(h, uWreck.z, exp(-dot(d, d) * 1.2));
}
uniform vec3 uLogoPos;
uniform vec4 uLight;
// The logo is a lamp: its light reaches out through the glass, and gives what is out there a side.
float lampOn(vec3 n, vec3 w) {
  vec3 to = uLogoPos - w;
  float d2 = dot(to, to), k = clamp(dot(n, to) * inversesqrt(max(d2, 1e-6)) * 0.85 + 0.15, 0.0, 1.0);
  return k * k * uLight.y * 260.0 / (260.0 + d2);
}
float groundAt(vec2 w) { return hillAt(w) - 3.5 - mix(60.0, 9.5, uDepth); }
`;
/** For a fragment shader: the bumps of a picture (red to the right, green up it; v runs down it) put on a normal. */
export const BUMPED = /* glsl */ `
vec3 bumped(vec3 n, vec3 p, vec2 uv, vec2 b) {
  vec3 px = dFdx(p), py = dFdy(p);
  vec2 ux = dFdx(uv), uy = dFdy(uv);
  vec3 a = cross(py, n), c = cross(n, px);
  vec3 t = a * ux.x + c * uy.x, s = a * ux.y + c * uy.y;
  // (tunnel space is left-handed, and a face may be seen from inside: the sign says which way round it lies on the screen)
  float k = inversesqrt(max(max(dot(t, t), dot(s, s)), 1e-20)) * (dot(cross(px, py), n) < 0.0 ? -1.0 : 1.0);
  return unit(n + (t * b.x - s * b.y) * k, n);
}
`;

// ---- What swims: the whales and the mantas ---------------------------------------------------------------------------
/** How a humpback swims: its shape (q, n; one unit from nose to tail, its nose ahead) bent as `stroke` and `turn` have it. */
export const WHALE_SWIM = /* glsl */ `
attribute vec4 aPart;   // along the body (0 nose, 1 tail), round it (0 the back, 1 the belly), out along a long fin, out along a fluke
void swims(inout vec3 q, inout vec3 n, float stroke, float turn) {
  float s = aPart.x, side = q.x < 0.0 ? -1.0 : 1.0;
  float an = side * (0.10 + 0.36 * sin(stroke * 0.5 - aPart.z * 0.9)) * aPart.z;   // the long fins row slowly
  float ca = cos(an), sa = sin(an);
  vec2 root = vec2(side * 0.10, -0.03), d = q.xy - root;
  if (aPart.z > 0.0) { q.xy = root + vec2(ca * d.x - sa * d.y, sa * d.x + ca * d.y); n.xy = vec2(ca * n.x - sa * n.y, sa * n.x + ca * n.y); }
  float amp = 0.008 + 0.075 * s * s;                  // and the tail beats up and down
  float ph = stroke - s * 3.0;
  q.y += amp * sin(ph) - 0.012 * sin(stroke);
  float slope = -(0.15 * s * sin(ph) - 3.0 * amp * cos(ph));
  n.z -= slope * n.y;
  q.x += turn * (s - 0.35) * (s - 0.35);
}
`;
const WHALE_VERT = WHALE_SWIM + /* glsl */ `
uniform mat4 uPose;
uniform float uSwim, uTurn;
varying vec3 vN, vW;
varying vec4 vPart;
varying vec2 vUv;
${TO_CLIP}
void main() {
  vec3 q = position, n = normal;
  swims(q, n, uSwim, uTurn);
  vec4 w = uPose * vec4(q, 1.0);
  vW = w.xyz;
  vN = mat3(uPose) * n;
  vPart = aPart;
  vUv = uv;
  gl_Position = toClip(vW);
}
`;
const WHALE_FRAG = /* glsl */ `
uniform vec4 uLife;     // how much it is there, its song (0..1), its own number, how bright its light is
uniform sampler2D uHide;  // the sculpt's bumps (r, g), and how deep in a fold a place lies (b; a half: on the open skin)
varying vec3 vN, vW;
varying vec4 vPart;
varying vec2 vUv;
${BUMPED}
void main() {
  if (uLife.x < 0.003) discard;
  vec3 v = uCamPos - vW;
  float far = max(length(v), 1e-3);
  v /= far;
  vec3 skin = texture2D(uHide, vUv).rgb;
  vec3 smoothed = unit(vN, vec3(0.0, 1.0, 0.0));
  vec3 n = bumped(smoothed, vW, vUv, (skin.rg * 2.0 - 1.0) * 1.25);
  float s = vPart.x, side = clamp(vPart.y, 0.0, 1.0) * 0.5, fin = clamp(vPart.z + vPart.w, 0.0, 1.0);
  float fold = clamp(skin.b * 2.0 - 1.0, 0.0, 1.0), ridge = clamp(1.0 - skin.b * 2.0, 0.0, 1.0);
  float rim = 1.0 - clamp(dot(mix(n, smoothed, 0.5), v), 0.0, 1.0);
  rim = rim * rim * rim;
  float near = ss(3.0, 11.0, far);                    // (right beside us it must not burn)
  float small = ss(0.04, 0.4, fwidth(s) * 12.0);      // far away the drawing gives way to the shape
  vec3 ink = mix(uCRay, uCLine, 0.35 + 0.35 * sin(uLife.z * 2.3));
  vec3 pale = mix(ink, uCLogo, 0.35);
  // the light it carries runs from its head to its tail, and once a bar with its song
  float run = fract(s * 0.8 - uTime * 0.16 - uLife.z * 0.37);
  float pulse = exp(-run * 5.0) * ss(0.0, 0.16, run) * 1.3 + 0.6 * uLife.y * exp(-abs(fract(s - uBar) - 0.5) * 9.0);
  float mottle = textureLod(uNoise, vec2(s * 1.7 + uLife.z * 0.3, side * 2.4), 0.0).r;
  // the light from above, and the web the surface throws on its back
  float sun = clamp(dot(n, SUNWARD) * 0.62 + 0.38, 0.0, 1.0);
  float lit = sun * sun * (0.75 + 1.6 * web(vW.xz + vec2(0.0, uDist), 0.0) * clamp(n.y, 0.0, 1.0));
  // dark above, pale below, and the edge between them is ragged
  float line = 0.27 + 0.05 * sin(s * 11.0 + 0.6), edge = line + 0.12 * (mottle - 0.5);
  float under = max(ss(edge, edge + 0.07, side) * ss(1.0, 0.72, s), 0.85 * ss(0.05, 0.5, fin));
  vec3 back = uCSea * 0.5 + uCRay * (0.05 + 0.42 * lit);
  vec3 belly = mix(ink * 1.25, uCLogo, 0.26) * (0.15 + 0.34 * sun + (0.05 + 0.20 * pulse) * uLife.w) * (0.85 + 0.3 * mottle);
  vec3 col = mix(back, belly, under * (1.0 - 0.35 * small));
  col += mix(uCRay, uCLogo, 0.55) * lampOn(n, vW) * (0.22 + 0.42 * under) * (0.8 + 0.4 * mottle);
  col *= (1.0 - 0.78 * fold) * (1.0 + 0.7 * ridge);
  // the folds of its throat glow as the light goes by
  float throat = ss(0.52, 0.40, s) * ss(0.16, 0.24, side);
  col += ink * fold * throat * (0.10 + 0.95 * pulse) * uLife.w;
  // lights on its back, like stars, and one line of round ones down its side, from behind the long fin to the tail
  vec2 g = vec2(s * 30.0, side * 18.0), cell = floor(g), c = fract(g) - 0.5;
  float h = hash12(cell + uLife.z * 7.0);
  float star = step(0.74, h) * ss(0.30, 0.05, length(c - (vec2(fract(h * 17.0), fract(h * 31.0)) - 0.5) * 0.4)) * (1.0 - under);
  float row = ss(0.20 + 0.13 * hash12(vec2(floor(s * 36.0), uLife.z)), 0.10, length(vec2(fract(s * 36.0) - 0.5, (side - line + 0.04) * 20.0))) * ss(0.40, 0.46, s) * ss(0.98, 0.9, s) * (1.0 - ss(0.0, 0.1, fin));
  col += (ink * star * (0.35 + 1.5 * pulse) + pale * row * (0.5 + 2.2 * pulse)) * uLife.w * (1.0 - 0.75 * small);
  // its edge against the water, brighter where the light runs
  col += mix(ink, uCSun, 0.3) * rim * (0.55 + 1.1 * pulse) * uLife.w * (1.0 - 0.4 * small);
  col *= 0.35 + 0.65 * near;
  float seen = exp(-far * 0.013) * uLife.x;
  gl_FragColor = vec4(clamp(col, 0.0, 8.0) * powerAt(max(vW.z, 0.0)), clamp(seen, 0.0, 1.0));
}
`;
const MANTA_VERT = /* glsl */ `
attribute vec4 aPart;   // along the body (0 its mouth, 1 the tail's end), whether it faces up (1) or down (0), out along a wing, down the tail
uniform mat4 uPose;
uniform float uSwim, uTurn;
varying vec3 vN, vW;
varying vec4 vPart;
varying vec2 vUv;
${TO_CLIP}
void main() {
  vec3 q = position, n = normal;
  float o = aPart.z, side = q.x < 0.0 ? -1.0 : 1.0;
  // a wave runs out along the wings, and their tips lag behind
  float ph = uSwim - o * 1.5 - q.z * 1.6, a = 0.24 * o * o + 0.05 * o;
  q.y += a * sin(ph) + 0.05 * o * o - 0.02 * sin(uSwim) + aPart.w * 0.03 * sin(uSwim - 2.0);
  float slope = ((0.48 * o + 0.05) * sin(ph) - 1.5 * a * cos(ph) + 0.10 * o) * 2.4;
  n.x -= side * slope * n.y;
  n.z += 1.6 * a * cos(ph) * n.y;
  q.x += uTurn * (q.z - 0.2) * (q.z - 0.2) - side * 0.05 * o * abs(sin(ph));
  vec4 w = uPose * vec4(q, 1.0);
  vW = w.xyz;
  vN = mat3(uPose) * n;
  vPart = aPart;
  vUv = uv;
  gl_Position = toClip(vW);
}
`;
const MANTA_FRAG = /* glsl */ `
uniform vec4 uLife;
uniform sampler2D uHide;
varying vec3 vN, vW;
varying vec4 vPart;
varying vec2 vUv;
${BUMPED}
void main() {
  if (uLife.x < 0.003) discard;
  vec3 v = uCamPos - vW;
  float far = max(length(v), 1e-3);
  v /= far;
  vec3 skin = texture2D(uHide, vUv).rgb;
  vec3 n = bumped(unit(vN, vec3(0.0, 1.0, 0.0)), vW, vUv, (skin.rg * 2.0 - 1.0) * 1.2);
  float s = vPart.x, up = ss(0.42, 0.58, vPart.y), o = clamp(vPart.z, 0.0, 1.0);
  float fold = clamp(skin.b * 2.0 - 1.0, 0.0, 1.0);
  float rim = 1.0 - clamp(dot(n, v), 0.0, 1.0);
  rim = rim * rim * rim;
  vec3 ink = mix(uCRay, uCLine, 0.35 + 0.35 * sin(uLife.z * 2.3)), pale = mix(ink, uCLogo, 0.4);
  float mottle = textureLod(uNoise, vec2(o * 1.3 + uLife.z * 0.3, s * 2.1), 0.0).r;
  float sun = clamp(dot(n, SUNWARD) * 0.62 + 0.38, 0.0, 1.0);
  float lit = sun * sun * (0.7 + 1.8 * web(vW.xz + vec2(0.0, uDist), 0.0) * clamp(n.y, 0.0, 1.0));
  // dark above but for its pale shoulders, white below with spots
  float shoulder = ss(0.10, 0.02, abs(s - 0.30 - 0.10 * o)) * ss(0.02, 0.2, o) * ss(0.75, 0.4, o);
  vec3 above = uCSea * 0.5 + uCRay * (0.05 + 0.40 * lit) + pale * shoulder * (0.05 + 0.3 * lit);
  // (the light shines through the wings, thin as they are)
  vec3 below = pale * (0.22 + 0.24 * sun + 0.22 * o) * (1.0 - 0.75 * ss(0.62, 0.72, mottle) * ss(0.5, 0.1, o));
  vec3 col = (mix(below, above, up) + mix(uCRay, uCLogo, 0.55) * lampOn(n, vW) * mix(0.6, 0.25, up)) * (1.0 - 0.7 * fold);
  // once a bar a light runs out along the wings to their tips
  float wave = exp(-abs(o - fract(uBar + uLife.z * 0.11) * 1.3) * 7.0);
  col += ink * (fold * 0.8 + 0.10) * wave * uLife.w * ss(0.0, 0.1, o);
  col += mix(ink, uCSun, 0.3) * (rim * (0.8 + 1.1 * wave) + ss(0.80, 1.0, o) * (0.25 + 0.7 * wave)) * uLife.w;
  col *= 0.35 + 0.65 * ss(2.0, 8.0, far);
  float seen = exp(-far * 0.013) * uLife.x;
  gl_FragColor = vec4(clamp(col, 0.0, 8.0) * powerAt(max(vW.z, 0.0)), clamp(seen, 0.0, 1.0));
}
`;

// ---- The seabed ------------------------------------------------------------------------------------------------------
const FAR = 132, BACK = 14, ROWS = FAR + BACK, COLS = 120, WIDE = 125;
const GROUND_VERT = /* glsl */ `
varying vec3 vW;
${TO_CLIP}
void main() {
  vec2 w = vec2(position.x, position.z - fract(uDist));   // (its rows stand still on the ground as we pass over it)
  vW = vec3(w.x, groundAt(w), w.y);
  gl_Position = toClip(vW);
}
`;
const GROUND_FRAG = /* glsl */ `
uniform mat4 uShip;
uniform sampler2D uSand;    // how light the sand is (r), and its ripples (g, b)
varying vec3 vW;
void main() {
  vec2 w = vW.xz, q = w + vec2(0.0, uDist);
  float far = max(length(vW - uCamPos), 1e-3);
  float h = hillAt(w);
  vec2 lean = vec2(hillAt(w + vec2(1.0, 0.0)) - h, hillAt(w + vec2(0.0, 1.0)) - h);
  vec3 sand = texture2D(uSand, q / 32.0).rgb;
  vec2 rip = sand.gb * 2.0 - 1.0;
  vec3 n = unit(vec3(-lean.x + rip.x * 1.5, 1.0, -lean.y - rip.y * 1.5), vec3(0.0, 1.0, 0.0));
  // the light falls low over the ripples, and the web of the surface plays on them
  float sun = clamp(dot(n, vec3(0.52, 0.62, 0.59)) * 1.5 - 0.35, 0.0, 1.0);
  float w1 = web(q * 1.5, 0.0);   // (scales of the way are such that a wrap of uDist is a whole number of patterns)
  vec3 col = (uCSea * 0.55 + uCRay * (0.02 + 0.15 * sun * (0.45 + 1.9 * w1) + 0.62 * lampOn(n, vW))) * (0.35 + 1.0 * sand.r);
  // round the ship it is dark, and in her, where one looks through the breach, black
  vec2 d = w - uShip[3].xz, bow = normalize(uShip[0].xz + vec2(1e-6, 0.0));
  d = vec2(dot(d, bow), dot(d, vec2(-bow.y, bow.x)));
  col *= (1.0 - 0.7 * exp(-dot(d / vec2(21.0, 8.5), d / vec2(21.0, 8.5)) * 1.6)) * ss(0.92, 1.25, length(d / vec2(17.0, 4.6)));
  // small lights that live on it
  vec2 g = q * 0.5, cell = mod(floor(g), 2048.0);
  float k = hash12(cell);
  float lamp = step(0.90, k) * exp(-dot(fract(g) - 0.5, fract(g) - 0.5) * 60.0) * (0.55 + 0.45 * sin(uTime * 0.8 + k * 90.0));
  col += uCLogo * lamp * 1.4 * ss(70.0, 20.0, far);
  float seen = exp(-far * 0.024) * ss(0.04, 0.4, uDepth) * (1.0 - 0.75 * uRush);
  gl_FragColor = vec4(clamp(col * uSea, 0.0, 8.0) * powerAt(max(vW.z, 0.0)), clamp(seen, 0.0, 1.0));
}
`;

// ---- The ship, and the rocks round her -------------------------------------------------------------------------------
const SHIP_LONG = 1.15;   // her metres in our units: 39 units from the figurehead to the stern
const SHIP_VERT = /* glsl */ `
attribute vec4 aGlow;     // is it a gun port or a pane of her stern (x), and where on it (y, z)
uniform mat4 uShip;
varying vec3 vN, vW, vS;
varying vec2 vUv;
varying vec3 vGlow;
${TO_CLIP}
void main() {
  vec3 q = position;
#ifdef SAILS
  // what is left of her sails moves in the water
  q.x += 0.35 * sin(uTime * 0.55 + q.y * 0.35 + q.z * 0.5) * ss(23.0, 6.0, q.y);
#endif
  vS = q;
  vec4 w = uShip * vec4(q, 1.0);
  vW = w.xyz;
  vN = mat3(uShip) * normal;
  vUv = uv;
  vGlow = aGlow.xyz;
  gl_Position = toClip(vW);
}
`;
/** What the sea has eaten: a breach in her side and holes in her sails. The same for her shape and for her light. */
const EATEN = /* glsl */ `
varying vec3 vN, vW, vS;
varying vec2 vUv;
varying vec3 vGlow;
float eaten() {
  float a = textureLod(uNoise, vS.xy * 0.045 + vS.z * 0.02, 0.0).r, b = textureLod(uNoise, vS.xy * 0.21 + 0.4, 0.0).g;
#ifdef SAILS
  return ss(6.0, 21.0, vS.y) * 0.10 + 0.485 - (a * 0.62 + b * 0.36);   // (less than nothing: gone; the lower the more)
#else
#ifdef HULL
  if (vS.z * uWreck.w > 0.0) return 1.0;                               // (only the side she shows us)
  vec2 d = (vS.xy - vec2(-0.6, 1.2)) / vec2(3.3, 1.5);
  return dot(d, d) + (a - 0.5) * 2.2 + (b - 0.5) * 0.7 - 0.75;
#else
  return 1.0;
#endif
#endif
}
`;
const SHIP_DEPTH = /* glsl */ `
${EATEN}
void main() {
  if (eaten() < 0.0 || vW.y < groundAt(vW.xz) - 0.05) discard;
  gl_FragColor = vec4(0.0);
}
`;
const SHIP_FRAG = /* glsl */ `
uniform sampler2D uSkin;    // how light it is (r), its bumps (g, b)
${EATEN}
${BUMPED}
void main() {
  float hole = eaten(), high = vW.y - groundAt(vW.xz);
  if (hole < 0.0 || high < -0.05) discard;
  vec3 v = uCamPos - vW;
  float far = max(length(v), 1e-3);
  v /= far;
  vec3 skin = texture2D(uSkin, vUv).rgb;
  vec3 flat_ = unit(vN, vec3(0.0, 1.0, 0.0));
  float inside = step(dot(flat_, v), 0.0);
  if (inside > 0.5) flat_ = -flat_;
  vec3 n = bumped(flat_, vW, vUv, (skin.gb * 2.0 - 1.0) * (1.0 - 2.0 * inside));
  float a = textureLod(uNoise, vS.xz * 0.06 + vS.y * 0.05, 0.0).r, b = textureLod(uNoise, vS.xy * 0.31, 0.0).g;
  // silt lies on all that faces up, and pale crusts have grown on her
  float silt = ss(0.30, 0.75, n.y + (a - 0.5) * 0.9), crust = ss(0.56, 0.70, a * 0.6 + b * 0.5) * 0.5;
  float light = mix(skin.r * 0.95, 0.62, max(silt * 0.8, crust));
  float sun = clamp(dot(n, SUNWARD) * 0.70 + 0.30, 0.0, 1.0);
  float lit = sun * sun * (0.55 + 1.9 * web(vW.xz + vW.y * 0.3 + vec2(0.0, uDist), 0.0) * clamp(n.y + 0.4, 0.0, 1.0));
  vec3 col = (uCSea * 0.75 + uCRay * (0.10 + 1.25 * lit) + mix(uCRay, uCLogo, 0.4) * lampOn(n, vW) * 1.7) * light;
  // the cold light in her: at the ports and panes, on what lies behind the breach, and once a bar it runs from bow to stern
  float along = clamp((17.0 - vS.x) / 30.0, 0.0, 1.0);
  float wave = exp(-abs(along * 0.9 + 0.05 - uBar) * 9.0);
  float breath = 0.75 + 0.25 * sin(uTime * 0.6 + vS.x * 0.7);
#ifdef HULL
  vec3 cold = mix(uCLogo, uCRay * 2.0, 0.55);
  // (a port is a dark frame and a glow in the dark behind it, and it spills over the planks round it: her lower ports
  // are PORT_STEP apart, and climb a little toward the bow and the stern)
  vec2 pq = abs(vGlow.yz - 0.5) * 2.0;
  float port = ss(1.0, 0.70, max(pq.x, pq.y)) * (0.18 + 0.82 * ss(1.25, 0.1, length(vGlow.yz - vec2(0.5, 0.25)) * 1.7));
  vec2 sp = vec2((fract((vS.x + 4.46) / 2.404 + 0.5) - 0.5) * 2.404, vS.y - 2.08 - 0.012 * (vS.x - 1.6) * (vS.x - 1.6));
  float spill = exp(-dot(sp, sp) * 1.1) * ss(-7.5, -5.5, vS.x) * ss(10.0, 8.5, vS.x) * (1.0 - inside);
  col += cold * spill * (0.16 * breath + 0.45 * wave) * (0.4 + skin.r);
  col = mix(col, cold * port * (0.75 * breath + 0.9 * wave), clamp(vGlow.x, 0.0, 1.0));
  float room = inside * ss(9.0, 0.5, length(vS.xy - vec2(-0.6, 1.6)));
  col = mix(col, cold * room * 0.40 * breath * (0.4 + skin.r), inside);
  col *= 1.0 - 0.85 * ss(0.30, 0.02, hole) * (1.0 - inside);                // (the broken planks are dark)
#endif
  float rim = 1.0 - clamp(dot(n, v), 0.0, 1.0);
  col += mix(uCRay, uCLogo, 0.25) * rim * rim * rim * (0.60 + 0.6 * wave) * (1.0 - inside);
#ifdef SAILS
  col += uCRay * 0.16 * (0.5 + skin.r);                                     // (the light comes through the cloth)
#endif
  col *= ss(-0.05, 1.2, high) * 0.7 + 0.3;
  float seen = exp(-max(far - 8.0, 0.0) * 0.016) * ss(0.04, 0.4, uDepth) * (1.0 - 0.75 * uRush);
  gl_FragColor = vec4(clamp(col * uSea, 0.0, 8.0) * powerAt(max(vW.z, 0.0)), clamp(seen, 0.0, 1.0));
}
`;
const ROCK_VERT = /* glsl */ `
attribute vec4 aRock;     // where it lies from the ship (x, z), how large it is, which way it is turned
varying vec3 vN, vW;
varying vec2 vUv;
${TO_CLIP}
void main() {
  float c = cos(aRock.w), s = sin(aRock.w);
  mat3 m = mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
  vec2 at = uWreck.xy + aRock.xy;
  vW = vec3(at.x, groundAt(at) - 0.10 * aRock.z, at.y) + m * position * aRock.z;
  vN = m * normal;
  vUv = uv;
  gl_Position = toClip(vW);
}
`;
const ROCK_FRAG = /* glsl */ `
uniform sampler2D uSkin;
varying vec3 vN, vW;
varying vec2 vUv;
${BUMPED}
void main() {
  float high = vW.y - groundAt(vW.xz);
  if (high < -0.05) discard;
  vec3 v = uCamPos - vW;
  float far = max(length(v), 1e-3);
  v /= far;
  vec3 skin = texture2D(uSkin, vUv).rgb;
  vec3 n = bumped(unit(vN, vec3(0.0, 1.0, 0.0)), vW, vUv, skin.gb * 2.0 - 1.0);
  float sun = clamp(dot(n, SUNWARD) * 0.70 + 0.30, 0.0, 1.0);
  float lit = sun * sun * (0.6 + 1.9 * web((vW.xz + vec2(0.0, uDist)) * 1.25, 0.0) * clamp(n.y + 0.2, 0.0, 1.0));
  float rim = 1.0 - clamp(dot(n, v), 0.0, 1.0);
  vec3 col = (uCSea * 0.75 + uCRay * (0.09 + 1.1 * lit) + mix(uCRay, uCLogo, 0.4) * lampOn(n, vW) * 1.8) * mix(skin.r, 0.55, 0.3 * ss(0.4, 0.9, n.y)) + uCRay * rim * rim * rim * 0.12;
  col *= ss(-0.05, 0.8, high) * 0.6 + 0.4;
  float seen = exp(-far * 0.021) * ss(0.04, 0.4, uDepth) * (1.0 - 0.75 * uRush);
  gl_FragColor = vec4(clamp(col * uSea, 0.0, 8.0) * powerAt(max(vW.z, 0.0)), clamp(seen, 0.0, 1.0));
}
`;

/** One that swims: its pose, its glow (uLife), its stroke and how it bends. */
export interface Beast { mesh: THREE.Mesh; pose: THREE.Matrix4; glow: THREE.Vector4; swim: { value: number }; turn: { value: number } }

/** The numbers a beast's shader needs at each point go with its shape. */
function beast(p: Packed, g: THREE.BufferGeometry, name: string): void {
  p.into(g, name);
  g.setAttribute('aPart', new THREE.BufferAttribute(p.numbers(name + '.a') as Uint16Array, 4, true));
}

export class Deep {
  readonly whales: Beast[] = [];
  /** A whale's shape and its skin, for the scene's hint: filled as the files come in. */
  readonly whale: { shape: THREE.BufferGeometry; hide: THREE.Texture };
  readonly mantas: Beast[] = [];
  private bottom: THREE.Mesh[] = [];
  private ship = new THREE.Matrix4();
  private wreck = new THREE.Vector4(1e4, 1e4, 5.8, 1);
  private m = new THREE.Matrix4();

  /** `hills`: the height of the seabed's hills at (x, the place along the way), as the shaders read it. */
  constructor(scene: THREE.Scene, shared: Uniforms, stock: Stock, whales: number, mantas: number, private hills: (x: number, z: number) => number) {
    const uniforms: Uniforms = Object.assign({ uWreck: { value: this.wreck }, uShip: { value: this.ship } }, shared);
    const add = (g: THREE.BufferGeometry, order: number, m: THREE.ShaderMaterialParameters, own: Uniforms = {}): THREE.Mesh => {
      // (x right, y up and z ahead make a left-handed space: what the models call their front comes out as the back)
      const mesh = new THREE.Mesh(g, new THREE.ShaderMaterial(Object.assign({ transparent: true, side: THREE.BackSide, uniforms: Object.assign({}, uniforms, own) }, m)));
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      scene.add(mesh);
      return mesh;
    };
    // the ship: first where she is, then her light, so that nothing of her shows through her side
    const parts = ['hull', 'rigging', 'sails'].map(function (name) { return { name, g: new THREE.BufferGeometry(), skin: stock.picture('ship-' + name + '.webp', { repeat: true }) }; });
    for (const pass of [0, 1]) for (const q of parts) {
      this.bottom.push(add(q.g, 0.2 + 0.1 * pass, {
        defines: { [q.name.toUpperCase()]: '' }, side: THREE.DoubleSide, vertexShader: DEEP + SHIP_VERT, fragmentShader: DEEP + (pass ? SHIP_FRAG : SHIP_DEPTH), colorWrite: pass > 0,
      }, { uSkin: { value: q.skin } }));
    }
    stock.model('ship.bin.gz', function (p) {
      for (const q of parts) {
        p.into(q.g, q.name);
        q.g.setAttribute('uv', new THREE.BufferAttribute(p.places(q.name + '.t'), 2));   // (planks and ropes repeat their picture)
        q.g.setAttribute('aGlow', new THREE.BufferAttribute(p.numbers(q.name + '.g') as Uint8Array, 4, true));
      }
    });
    // rocks along her side, and some further off
    const rocks = new THREE.InstancedBufferGeometry(), at: number[] = [];
    let r = 97;
    const rnd = function (): number { r = (r * 16807) % 2147483647; return r / 2147483647; };
    for (let i = 0; i < ROCKS; i++) {
      const close = i < 8, a = rnd() * Math.PI * 2, far = close ? 1 : 1.5 + 1.1 * rnd();
      at.push(Math.cos(a) * 9 * far, Math.sin(a) * 21 * far, close ? 3 + 4 * rnd() : 4 + 8 * rnd() * rnd(), rnd() * 6.28);
    }
    rocks.setAttribute('aRock', new THREE.InstancedBufferAttribute(new Float32Array(at), 4));
    rocks.instanceCount = ROCKS;
    stock.model('rock.bin.gz', function (p) { p.into(rocks, 'rock'); });
    this.bottom.push(add(rocks, 0.4, { vertexShader: DEEP + ROCK_VERT, fragmentShader: DEEP + ROCK_FRAG }, { uSkin: { value: stock.picture('rock.webp') } }));
    // the ground: a net of points, a unit apart along our way, wider and wider apart to the sides
    const pos: number[] = [], idx: number[] = [];
    for (let i = 0; i <= ROWS; i++) for (let j = 0; j <= COLS; j++) {
      const x = j / COLS * 2 - 1;
      pos.push(Math.sign(x) * Math.pow(Math.abs(x), 1.5) * WIDE, 0, i - BACK);
      if (i < ROWS && j < COLS) { const q = i * (COLS + 1) + j; idx.push(q, q + COLS + 1, q + 1, q + 1, q + COLS + 1, q + COLS + 2); }
    }
    const ground = new THREE.BufferGeometry();
    ground.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    ground.setIndex(idx);
    this.bottom.push(add(ground, 0.5, { vertexShader: DEEP + GROUND_VERT, fragmentShader: DEEP + GROUND_FRAG, side: THREE.DoubleSide }, { uSand: { value: stock.picture('sand.webp', { repeat: true }) } }));
    // what swims: each has a pose and a glow of its own
    const whale = new THREE.BufferGeometry(), manta = new THREE.BufferGeometry();
    stock.model('beasts.bin.gz', function (p) { beast(p, whale, 'whale'); beast(p, manta, 'manta'); });
    const hide = { whale: { value: stock.picture('whale.webp') }, manta: { value: stock.picture('manta.webp') } };
    this.whale = { shape: whale, hide: hide.whale.value };
    for (let i = 0; i < whales + mantas; i++) {
      const w = i < whales, pose = new THREE.Matrix4(), glow = new THREE.Vector4(0, 0, i, 0), swim = { value: 0 }, turn = { value: 0 };
      const mesh = add(w ? whale : manta, 1, { vertexShader: DEEP + (w ? WHALE_VERT : MANTA_VERT), fragmentShader: DEEP + (w ? WHALE_FRAG : MANTA_FRAG) },
        { uPose: { value: pose }, uLife: { value: glow }, uSwim: swim, uTurn: turn, uHide: w ? hide.whale : hide.manta });
      (w ? this.whales : this.mantas).push({ mesh, pose, glow, swim, turn });
    }
  }

  /**
   * The seabed and what lies on it. `ahead`: how far ahead of us the ship is, on which `side` of our way (1 right, -1 left);
   * `way`: our place on it (uDist); `depth`: how far we have sunk to it.
   */
  lay(ahead: number, side: number, way: number, depth: number): void {
    const seen = depth > 0.03;
    for (const m of this.bottom) m.visible = seen;
    if (!seen) return;
    const x = side * SHIP_OFF, h = this.hills(x, ahead + way) * 0.6 + 2.2, y = h - 3.5 - (60 + (9.5 - 60) * depth);
    this.wreck.set(x, ahead, h, side);
    // she lies on her side, her masts over our way, her bow toward us; her keel is in the sand
    this.ship.makeTranslation(x + side * 1.5, y + 0.3, ahead)
      .multiply(this.m.makeRotationY(Math.PI / 2 + side * SHIP_TURN))
      .multiply(this.m.makeRotationX(-side * SHIP_HEEL))
      .multiply(this.m.makeRotationZ(0.05))
      .multiply(this.m.makeScale(SHIP_LONG, SHIP_LONG, SHIP_LONG));
  }
  /** How much of a whale may be seen at (x, y, z), for the ship: it swims round her or high over her masts, not through her. */
  clear(x: number, y: number, z: number, way: number, depth: number): number {
    if (depth <= 0.03) return 1;
    const dx = (x - this.wreck.x) / 17, dz = (z - this.wreck.y) / 28, over = (y - this.floor(x, z, way, depth) - 19) / 7;
    return Math.min(1, Math.max(0, Math.sqrt(dx * dx + dz * dz) * 2.6 - 2.0, over));
  }
  /** The ground's height at (x, z ahead): what the shaders have as groundAt (hillAt), number for number. */
  floor(x: number, z: number, way: number, depth: number): number {
    const k = Math.min(1, Math.max(0, (Math.abs(x) - 3) / 11)), dx = (x - this.wreck.x) / 15, dz = (z - this.wreck.y) / 25;
    const h = this.hills(x, z + way) * (0.7 + 0.3 * k * k * (3 - 2 * k)), mound = Math.exp(-(dx * dx + dz * dz) * 1.2);
    return h + (this.wreck.z - h) * mound - 3.5 - (60 + (9.5 - 60) * depth);
  }
}
const ROCKS = 24;
/** The ship: how far beside our way she lies, how her bow is turned toward it, and how far she leans over (radians). */
const SHIP_OFF = 20, SHIP_TURN = 0.36, SHIP_HEEL = 0.52;
