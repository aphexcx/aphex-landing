// Lattice: the station. A crystal built from twelve thousand solid Aphex logos, with a tunnel bored through it and one
// big logo glowing at its heart.
//
// The story (story.ts): a few dark logos hang in space over Italy at night, and more click into place on every beat until
// they are walls around us (intro); we fly down the tunnel, light running along its rails to the logo on every beat
// (groove); we slip out between the logos and the whole crystal hangs in the dawn, turning, its thousand lamps blinking,
// closed at first, a glow in it, until it opens on its heart (breakdown); the orbit gets lower and faster, all the
// lights run to the mouth, and we dive in (build); every logo lights up at once around one as wide as the screen, and
// the layers begin to turn like gears (drop); the walls let go: the logos fly round us like a flock of birds that turns
// on the bar (peak); the flock settles into calm, wide rows, the big logo glowing between them (outro).
//
// The small logos cover the big one from time to time, and give it back: doors of them close across the tunnel and are
// open on a phrase's first beat, the crystal is shut for its first third, the flock winds round it in every third phrase
// (one bar before it, one behind), and a swell of the rows rolls over it.
//
// How it is made: the logos are the same ones from the first bar to the last. Each has a place in every formation (the
// crystal, the flock, the rows), worked out on the CPU every frame as a pure function of the music's clock and the
// story, and flies from one to the next. They are real solids (the logo's own polygons, extruded), drawn in two
// instanced calls: near ones with their edges cut, the rest plain. The camera always looks at the big logo, which
// stands at the origin of the world: the crystal streams past both of them while we fly.
//
// The Earth below is the real one, from NASA's maps (live/lattice/): the lamps of its cities, its land in December, and
// near us the streets of a town as an astronaut photographed them. The station comes in over the Alps, flies down over
// Italy and hovers over Tuscany; the sun stands where it rises there on New Year's morning.
//
// Any chapter can follow any other: what a chapter wants of the camera and the light is a pure function of the story
// (aim), and on a change what is shown keeps its place and speed and falls into it (the offsets in settle()).

import * as THREE from 'three';
import { LETTERS } from '../logo';
import { Frame, GLSL_COMMON, Kind, Moves, OwnStory, Scene, U } from '../scene';
import { Stock } from '../stock';
import { Chapter, Story, STORY_AT_REST } from '../story';
import { earthUnder, GLOBE, GLSL_EARTH } from './lattice-earth';
import { LatticeHint } from './lattice-hint';

// ---------------------------------------------------------------------------------------------------------------
// The crystal's measures (world units). A logo is 2 * LS wide.
// ---------------------------------------------------------------------------------------------------------------
const LS = 1.4;
const CX = 4.2, CY = 2.1, CZ = 4.2;      // one cell
const NX = 19, NY = 29, NL = 22;         // logos across, up, and layers deep
export const COUNT = NX * NY * NL;
const PER = NL * CZ;                     // while we fly the layers come round again after this much
const ZH = PER / 2;
/** How it is cut, seen from outside: x + y + z against these planes (in |x|, |y|, |z|). The tunnel's mouths are in the two z faces. */
const R2 = Math.SQRT1_2, R3 = 1 / Math.sqrt(3);
const FACETS: Array<[number, number, number, number]> = [
  [1, 0, 0, 36], [0, 1, 0, 27.5], [0, 0, 1, 45], [R2, R2, 0, 36.5], [0, R2, R2, 41], [R2, 0, R2, 46], [R3, R3, R3, 46],
];
/** How far light has to go over the crystal to its mouth: this much across a face, the rest along it. */
const WAY_X = 36, WAY_Y = 27.5, WAY_FACE = 0.35;
const TH = 0.13;                         // half a logo's thickness, in its own units (its half width is 1)

// Its own exit and entrance: the crystal's front (see moves)
const FRONT_BAND = 12;
const FRONT_JIT = 4;
const FRONT_REST = -(FRONT_BAND + FRONT_JIT + 2); // behind us: nothing in front of the camera has gone
const FRONT_K = 2.5;
const DROP_FROM = 0.72;
const HURL = 30;

// ---------------------------------------------------------------------------------------------------------------
// The Earth below (lattice-earth.ts)
// ---------------------------------------------------------------------------------------------------------------
/** How far below the big logo its ground is. */
const BELOW = 48;
/** The station flies straight over the maps' middle on their course (the world's -z), from BEHIND km before it. */
const BEHIND = 340;
/** How fast it goes as a visit begins (km a beat), and how far it gets if the visit never ends: it goes ever slower, and stays over the map. */
const PACE = 2.3, FAR = 470;

// ---------------------------------------------------------------------------------------------------------------
// The logo as a solid
// ---------------------------------------------------------------------------------------------------------------
/** The logo's polygons extruded, half width 1, half thickness TH; bevel > 0 cuts every edge by that much. */
export function slab(bevel: number): { position: number[]; normal: number[]; index: number[] } {
  const position: number[] = [], normal: number[] = [], index: number[] = [];
  const at = function (x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
    position.push(x, y, z); normal.push(nx, ny, nz);
    return position.length / 3 - 1;
  };
  LETTERS.forEach(function (polys) {
    polys.forEach(function (poly) {
      let pts = poly.map(function (p) { return new THREE.Vector2((p[0] - 600) / 600, -(p[1] - 150) / 600); });
      if (THREE.ShapeUtils.area(pts) < 0) pts = pts.reverse(); // counter-clockwise, seen from the front
      const n = pts.length;
      const out: THREE.Vector2[] = []; // each edge's outward normal (edge i runs from point i to i + 1)
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % n], l = Math.hypot(b.x - a.x, b.y - a.y);
        out.push(new THREE.Vector2((b.y - a.y) / l, -(b.x - a.x) / l));
      }
      const inner = pts.map(function (p, i) { // the face, drawn in by the bevel (mitred)
        const u = out[(i + n - 1) % n], v = out[i], k = bevel / Math.max(0.35, 1 + u.x * v.x + u.y * v.y);
        return new THREE.Vector2(p.x - (u.x + v.x) * k, p.y - (u.y + v.y) * k);
      });
      const tris = THREE.ShapeUtils.triangulateShape(inner, []);
      for (const side of [1, -1]) {
        const first = position.length / 3;
        inner.forEach(function (p) { at(p.x, p.y, TH * side, 0, 0, side); });
        tris.forEach(function (t) {
          if (side > 0) index.push(first + t[0], first + t[1], first + t[2]);
          else index.push(first + t[0], first + t[2], first + t[1]);
        });
      }
      const quad = function (a: THREE.Vector2, b: THREE.Vector2, za: number, c: THREE.Vector2, d: THREE.Vector2, zc: number, nx: number, ny: number, nz: number): void {
        const i = at(a.x, a.y, za, nx, ny, nz); // a, b along the edge at za; c, d the same edge at zc, farther back
        at(b.x, b.y, za, nx, ny, nz); at(c.x, c.y, zc, nx, ny, nz); at(d.x, d.y, zc, nx, ny, nz);
        index.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
      };
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n, e = out[i];
        quad(pts[i], pts[j], TH - bevel, pts[i], pts[j], bevel - TH, e.x, e.y, 0);
        if (bevel > 0) {
          quad(inner[i], inner[j], TH, pts[i], pts[j], TH - bevel, e.x * R2, e.y * R2, R2);
          quad(pts[i], pts[j], bevel - TH, inner[i], inner[j], -TH, e.x * R2, e.y * R2, -R2);
        }
      }
    });
  });
  return { position, normal, index };
}

// ---------------------------------------------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------------------------------------------
const GLSL_WORLD = /* glsl */ `
uniform sampler2D uSdf;
uniform vec3 uCam;
uniform mat3 uCamM;    // columns: right, up, back
uniform float uFocal;
uniform vec4 uBore;    // half width, half height, corner radius, softness of the wall
uniform vec4 uChamb;   // how far the chamber round the big logo widens the bore (x, y), its half length, the mouths' flare
uniform vec4 uAir;     // fog density, how much open space shows (0 in the tunnel), haze, how hard the beat drives
uniform vec4 uHero;    // the big logo: half width, light, its flare on the beat, how much the light sheet shows
uniform vec3 uRimCol, uHeroCol, uFogCol, uFaceCol, uSun;
uniform float uEnvRot; // the studio lights' turn: swings round on every kick
uniform vec4 uGone;    // its own exit and entrance: the front (ahead of us), its band, a logo's lateness, 0..1 gone
const float ZH = ${ZH.toFixed(2)};
const vec3 CELL = vec3(${CX.toFixed(2)}, ${CY.toFixed(2)}, ${CZ.toFixed(2)});
float sq(float x) { return x * x; }
// How deep inside the cut crystal (negative outside it), and how far its light has to go to the mouth (0..1)
float hull(vec3 p) {
  vec3 a = abs(p);
  float d = 1e9;
${FACETS.map((f) => '  d = min(d, ' + f[3].toFixed(4) + ' - dot(a, vec3(' + f.slice(0, 3).map((x) => x.toFixed(6)).join(', ') + ')));').join('\n')}
  return d;
}
float toMouth(vec3 p) {
  return ${WAY_FACE.toFixed(3)} * max(abs(p.x) / ${WAY_X.toFixed(3)}, abs(p.y) / ${WAY_Y.toFixed(3)}) + ${(1 - WAY_FACE).toFixed(3)} * (ZH - p.z) / (2.0 * ZH);
}
// Distance to the logo's outline, logo space (x -1..1, y -0.25..0.25), negative inside; it carries on past the texture's box
float sdLogo(vec2 p) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(p, -b, b);
  float s = (texture2D(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5)).r - 0.5) * 0.25;
  float o = length(p - q);
  return o > 0.0 ? sqrt(o * o + sq(max(s, 0.0))) : s;
}
// Distance to the wall of the bore: negative in the tunnel. The CPU's boreAt() is the same function.
float sdBore(vec3 p) {
  float z = abs(p.z);
  float fl = 1.0 - smoothstep(0.0, uChamb.z, z);
  float mo = uChamb.w * smoothstep(ZH * 0.55, ZH, z);
  vec2 h = uBore.xy + uChamb.xy * fl + mo;
  float r = min(uBore.z + min(uChamb.x, uChamb.y) * fl + mo, min(h.x, h.y));
  vec2 d = abs(p.xy) - h + r;
  return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - r;
}
// How much stands so far ahead of us (Lattice's own exit and entrance): 1 everywhere while it simply plays
float stands(float dz) { return smoothstep(uGone.x, uGone.x + uGone.y, dz); }
// The light in the air: deep colour in the walls, the big logo's own light down the middle
vec3 haze(vec3 rd) {
  float lobe = max(dot(rd, -normalize(uCam)), 0.0);
  return uFogCol * (0.02 + 0.02 * uBass) * (0.35 + 0.65 * lobe * lobe)
       + uHeroCol * (pow(lobe, 40.0) * 0.05 + pow(lobe, 400.0) * 0.1) * (0.6 + 0.6 * uHero.z) * uHero.y;
}
vec3 inAir(vec3 col, vec3 rd, float dist) {
  float T = exp(-uAir.x * dist);
  return col * T + haze(rd) * (1.0 - T) * uAir.z;
}
`;

const SLAB_VS = /* glsl */ `
attribute vec4 iPos;  // place, half width
attribute vec4 iRot;  // turn
attribute vec4 iLit;  // the letters' neon, the faces' light, its colour (0 the walls', 1 the big logo's), how lit it is by the room
attribute vec4 iExt;  // a number of its own (0..1), burning at the front of its own exit
varying vec3 vQ, vN, vW;
varying vec4 vL;
varying vec4 vE;
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
  vec3 w = iPos.xyz + turn(iRot, position) * iPos.w;
  vQ = position; vN = turn(iRot, normal); vW = w; vL = iLit;
  vE = vec4(iPos.w, iExt.x, iExt.y, abs(normal.z));
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const SLAB_FS = /* glsl */ `
uniform float uDay;    // how much of the sun is on the logos
varying vec3 vQ, vN, vW;
varying vec4 vL;
varying vec4 vE;
// Studio lights for the polished faces: soft boxes that swing round on the kick
vec3 studio(vec3 r) {
  vec2 rr = rot(uEnvRot) * r.xy;
  float a = exp(-sq((rr.x - 0.3) * 4.0)) * smoothstep(-0.3, 0.4, r.z);
  float b = exp(-sq((rr.y + 0.35) * 5.5)) * 0.55;
  float c = exp(-sq((rr.x + rr.y + 0.8) * 7.0)) * 0.35;
  return uRimCol * (a + c) + mix(uRimCol, uHeroCol, 0.5) * b;
}
void main() {
  vec3 to = vW - uCam;
  float dist = max(length(to), 1e-3);
  vec3 rd = to / dist;
  vec3 n = normalize(vN);
  float face = smoothstep(0.8, 0.95, vE.w);
  float room = vL.w;                                   // 1 at the bore's own wall, dark in the depths
  float px = max(length(fwidth(vQ.xy)), 1e-4);
  // the neon inlay round the letters: anti-aliased, its energy kept as it thins
  float s2 = sdLogo(vQ.xy);
  float lw = 0.009, dd = abs(s2 + 0.022), aa = px * 0.6;
  float inlay = exp(-dd * dd / (lw * lw + aa * aa)) * lw / sqrt(lw * lw + aa * aa) * face;
  float scan = 0.72 + 0.28 * cos(vQ.y * TAU * 30.0) * (1.0 - smoothstep(0.004, 0.012, px));
  // polished black: the studio lights, the big logo mirrored in the sides
  float ndv = clamp(dot(n, -rd), 0.0, 1.0);
  float fres = 0.16 + 0.84 * pow(1.0 - ndv, 5.0);
  vec3 r = reflect(rd, n);
  vec3 toHero = -vW;
  float hd = max(length(toHero), 1e-3);
  vec3 hl = toHero / hd;
  vec3 refl = studio(r) * (0.03 + 0.97 * room) * (0.6 + 0.4 * uBeat) * (1.0 - 0.9 * uAir.y);
  float thr = abs(r.z) > 0.05 ? -vW.z / r.z : -1.0;
  if (thr > 0.0) {
    vec2 lp = (vW.xy + r.xy * thr) / uHero.x;
    float s = sdLogo(lp);
    refl += uHeroCol * ((1.0 - smoothstep(-0.02, 0.02, s)) * 1.3 + 0.35 * exp(-max(s, 0.0) * 14.0)) * uHero.y;
  }
  vec3 col = uFaceCol * 0.004 + refl * fres * (0.25 + 0.65 * uAir.w);
  // light of the big logo on whatever side faces it
  col += uHeroCol * max(dot(n, hl), 0.0) * uHero.y * (0.7 + 0.5 * uHero.z) * 1.6 / (1.0 + hd * hd * 0.006) * (0.12 + 0.88 * room) * 0.3;
  // in open space: the sun, and the planet's light from below
  float day = uAir.y * uDay;
  float sd = max(dot(n, uSun), 0.0), sp = pow(max(dot(r, uSun), 0.0), 40.0);
  col += (mix(uColA, uHeroCol, 0.4) * (0.05 * sd + 1.3 * sp) + uRimCol * 0.03 * max(-n.y, 0.0)) * day * (0.15 + 0.85 * room);
  // its own light
  vec3 own = mix(uRimCol, uHeroCol, vL.z);
  col += own * (inlay * vL.x * 3.0 + face * scan * vL.y * 0.55 + (1.0 - face) * vL.y * 0.10);
  // at the front of its own exit or entrance: burning
  col += mix(uRimCol, uHeroCol, 0.5) * vE.z * (0.5 * face * scan + 4.0 * inlay);
  gl_FragColor = vec4(max(inAir(col, rd, dist), 0.0), 1.0);
}`;

/** Drawn over the whole frame, at the back. */
const BACK_VS = 'void main() { gl_Position = vec4(position.xy, 0.99999, 1.0); }';

const SKY_FS = GLSL_EARTH + /* glsl */ `
uniform float uPlanet;  // the light on the planet's edge
uniform float uGird;    // how much we see the crystal from outside
float n3(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0.0, 1.0);
  #define H(o) hash21((i + o).xy + (i + o).z * 17.17)
  return mix(mix(mix(H(e.xxx), H(e.yxx), f.x), mix(H(e.xyx), H(e.yyx), f.x), f.y),
             mix(mix(H(e.xxy), H(e.yxy), f.x), mix(H(e.xyy), H(e.yyy), f.x), f.y), f.z);
}
float fbm(vec3 p) { return n3(p) * 0.5 + n3(p * 2.1 + 3.1) * 0.27 + n3(p * 4.3 + 7.7) * 0.15 + n3(p * 9.1 + 1.3) * 0.08; }
vec3 stars(vec3 rd, float k, float px) {
  vec3 p = rd * k, id = floor(p), f = fract(p);
  float h = hash21(id.xy + id.z * 31.7), h2 = hash21(id.yz + id.x * 11.3 + 5.0);
  vec3 c = vec3(h2, fract(h * 57.3), fract(h2 * 91.7)) * 0.7 + 0.15;
  float d = length(f - c) / k, w = px * (0.8 + 0.7 * step(0.97, h));
  float b = step(0.72, h) * pow(fract(h * 13.7), 5.0) * (0.8 + 0.2 * sin(uTime * (1.0 + 3.0 * h2) + h * 40.0));
  return mix(vec3(1.0), mix(uRimCol, uColA, h2), 0.45) * exp(-d * d / (w * w)) * b;
}
void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 rd = normalize(uCamM * vec3(p, -uFocal));
  float px = 1.0 / (uRes.y * uFocal);
  vec3 col = haze(rd) * uAir.z * (1.0 - exp(-uAir.x * 110.0));
  float space = uAir.y;
  // the planet far below: how near the ray passes by its middle, against its radius
  const float PR = ${GLOBE.toFixed(1)};
  vec3 pc = vec3(0.0, ${(-GLOBE - BELOW).toFixed(1)}, 0.0) - uCam;
  float D = length(pc);
  vec3 pd = pc / D;
  float ca = dot(rd, pd);
  float b = D * length(cross(rd, pd));       // closest approach
  float over = ca > 0.0 ? b - PR : D - PR - ca * 200.0;   // height above the ground where it passes (looking up, away from it, ever more)
  // the place on the maps under this pixel, and how fine they are read there: by how much it changes to the next pixel, and a
  // little coarser, or the smallest lamps flicker as we fly (worked out for every pixel: inside the if it would not be defined)
  float t = D * ca - sqrt(max(-over * (PR + b), 0.0));
  vec3 g = uEarth * ((rd * t - pc) / PR);
  vec2 at = onMaps(g);
  vec2 atX = 1.4 * dFdx(at), atY = 1.4 * dFdy(at);
  if (space > 0.001) {
    vec3 sky = vec3(0.0);
    float az = max(dot(rd.xz / max(length(rd.xz), 1e-4), uSun.xz / max(length(uSun.xz), 1e-4)), 0.0);
    float dawn = 0.10 + 0.9 * pow(az, 3.0);
    float glare = max(dot(rd, uSun), 0.0);
    if (over > 0.0) {
      float neb = fbm(rd * 2.6 + vec3(0.0, uSeed * 0.37, 0.0));
      float neb2 = fbm(rd * 5.0 - 4.0);
      sky += (stars(rd, 38.0, px) + stars(rd, 90.0, px) * 0.6) * 1.6 * (1.0 - 0.6 * smoothstep(0.45, 0.7, neb));
      sky += mix(uFogCol, uRimCol, smoothstep(0.4, 0.75, neb2)) * pow(smoothstep(0.38, 0.85, neb), 1.6) * (0.10 + 0.14 * neb2);
      // the thin air on its edge, brightest where the sun comes up
      sky += mix(uRimCol, uHeroCol, 0.35 * exp(-over / 9.0)) * (exp(-over / 5.0) * 0.55 + exp(-over / 34.0) * 0.10) * dawn * uPlanet;
      sky += uHeroCol * smoothstep(0.35, 0.8, space) * (pow(glare, 2600.0) * 3.0 + pow(glare, 160.0) * 0.12 + pow(glare, 14.0) * 0.045) * uPlanet;
    } else {
      // its night side: the land under the moon, and the lamps of its cities
      float lim = -over;                         // how far inside its edge
      float land = textureGrad(uLand, at, atX, atY).r, lamp = shine(at, atX, atY);
      float clear = exp(-0.2 / max(dot(rd, pc - rd * t) / PR, 0.02));    // the air between: the flatter we look through it, the less comes through
      // no city outshines the big logo: they go by its light; and through the crystal they come dimmer than beside it
      lamp *= clear * (0.5 + 0.55 * uHero.y) * (1.0 - 0.5 * uGird * (1.0 - smoothstep(28.0, 46.0, length(cross(uCam, rd)))));
      sky += mix(uRimCol, uHeroCol, 0.1 + 0.8 * smoothstep(0.04, 0.45, lamp)) * lamp;
      sky += uFogCol * (0.012 + 0.014 * exp(-lim / 60.0));
      sky += mix(uFogCol, uHeroCol * 0.3, 0.75) * 0.21 * land * clear;       // (snow is pale, in the show's own light)
      float water = 1.0 - smoothstep(0.0, 0.03, textureGrad(uLand, at, 5.0 * atX, 5.0 * atY).r);
      sky += mix(uRimCol, uHeroCol, 0.3) * water * pow(az, 7.0) * exp(-lim / 55.0) * 0.05 * uPlanet;   // the dawn on the sea
      sky += mix(uRimCol, uHeroCol, 0.3) * (exp(-lim / 3.0) * 0.5 + exp(-lim / 26.0) * 0.14) * dawn * uPlanet;
    }
    col += sky * space;
  }
  gl_FragColor = vec4(max(col, 0.0), 1.0);
}`;

const HERO_VS = /* glsl */ `
varying vec3 vQ, vN, vW;
varying float vF;
uniform float uTurn;   // seen from outside it turns to us
void main() {
  float cs = cos(uTurn), sn = sin(uTurn);
  mat3 T = mat3(cs, 0.0, -sn, 0.0, 1.0, 0.0, sn, 0.0, cs);
  vQ = position; vN = T * normal; vF = normal.z;
  vec3 w = T * (position * vec3(uHero.x, uHero.x, uHero.x * 0.55));
  vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
/** The big logo: glowing faces, dark polished sides. */
const HERO_FS = /* glsl */ `
uniform float uEight;  // how far through eight beats of the music we are (0..1)
varying vec3 vQ, vN, vW;
varying float vF;
void main() {
  vec3 rd = normalize(vW - uCam);
  float s = sdLogo(vQ.xy);
  float px = max(length(fwidth(vQ.xy)), 1e-4);
  float front = smoothstep(0.8, 0.95, abs(vF));
  float shimmer = 0.85 + 0.15 * sin(vQ.x * 9.0 - uTime * 1.7 + sin(vQ.y * 20.0 + uTime));
  float fine = 1.0 - smoothstep(0.003, 0.010, px);
  float lines = 1.0 - 0.16 * (0.5 - 0.5 * cos(vQ.y * 190.0 + uTime * 2.0)) * fine;
  float hot = 1.0 - smoothstep(0.0, 0.7, length(vQ.xy * vec2(0.8, 3.2)));
  // across a stroke: a bright line at its edge, a dark gap, a tube of light down its middle
  float edge = exp(-sq((s + 0.0055) / max(0.0028, px * 0.7)));
  float tube = (1.0 - smoothstep(-0.026, -0.012, s + px * 0.5)) * fine + (1.0 - fine) * 0.75;
  float cells = 0.86 + 0.14 * smoothstep(-0.4, 0.4, cos(vQ.x * 420.0)) * (1.0 - smoothstep(0.0012, 0.0035, px));
  float sweep = exp(-sq(fract(vQ.x * 0.32 + vQ.y * 0.3 - uEight) - 0.5) * 90.0);
  vec3 core = (uHeroCol * (0.62 + 0.3 * shimmer) + vec3(1.0) * (0.10 + 0.32 * hot)) * lines * cells;
  vec3 col = front * (core * tube * (0.75 + 0.55 * uHero.z + 0.35 * sweep) + mix(uRimCol, uHeroCol, 0.5) * edge * (1.0 + 0.9 * uHero.z) + uHeroCol * 0.05);
  vec3 r = reflect(rd, normalize(vN));
  col += (1.0 - front) * (uHeroCol * 0.035 + uRimCol * (0.05 + 0.55 * exp(-sq((r.y - 0.35) * 5.0)) + 0.25 * exp(-sq((r.x + 0.5) * 6.0))));
  col *= uHero.y;
  float d = length(vW - uCam);
  gl_FragColor = vec4(inAir(col, rd, d * 0.5), 1.0);
}`;

/** The big logo's halo and its echoes: planes behind it. position.z = -1 .. 0 is how far back, in echoes. */
const HALO_VS = /* glsl */ `
attribute float iK;   // 0 the halo, 1..5 an echo behind it
varying vec2 vP;
varying float vK;
varying vec3 vW;
uniform float uEcho, uTurn;
void main() {
  float cs = cos(uTurn), sn = sin(uTurn);
  vK = iK;
  float back = iK * uHero.x * uEcho;
  float sc = uHero.x * (1.0 + iK * uEcho * 0.25);
  vP = position.xy * vec2(1.9, 1.15);
  vec3 w = mat3(cs, 0.0, -sn, 0.0, 1.0, 0.0, sn, 0.0, cs) * vec3(vP * sc, -0.09 * uHero.x - back);
  vW = w;
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;
const HALO_FS = /* glsl */ `
uniform float uHalo, uEchoes;
varying vec2 vP;
varying float vK;
varying vec3 vW;
void main() {
  float s = sdLogo(vP);
  float edge = (1.0 - smoothstep(1.35, 1.9, abs(vP.x))) * (1.0 - smoothstep(0.7, 1.15, abs(vP.y)));
  float px = max(length(fwidth(vP)), 1e-4);
  vec3 col;
  if (vK < 0.5) col = uHalo * uHeroCol * (exp(-max(s, 0.0) * 14.0) * 0.24 + exp(-max(s, 0.0) * 4.0) * 0.035) * (0.7 + 0.8 * uHero.z);
  else {
    float w = max(0.006, px * 0.8);
    col = mix(uHeroCol, uRimCol, vK / 5.0) * exp(-abs(s - 0.004) / w) * 0.006 / w * (1.0 - vK / 6.5) * 0.55 * uEchoes * (0.5 + 0.8 * uHero.z);
  }
  gl_FragColor = vec4(col * edge * uHero.y * exp(-uAir.x * length(vW - uCam) * 0.6), 1.0);
}`;

/**
 * The lines: ribbons turned to the camera. The rails run along the tunnel between the logos, light running along them
 * to the big logo; the girders are the edges of the cut crystal, seen from outside, with the light running to its mouth.
 */
const RAIL_VS = /* glsl */ `
attribute vec4 iA;     // from, a number of its own
attribute vec4 iB;     // to, 0 a rail, 1 a girder
varying vec4 vA;       // side, how far the light has to go (0..1), how much of it is there, how far it is thinned
varying vec3 vW;
varying vec2 vH;
uniform float uRails, uGird, uTwist;
void main() {
  vec3 c = mix(iA.xyz, iB.xyz, position.z * 0.5 + 0.5);
  vec3 along = normalize(iB.xyz - iA.xyz);
  if (iB.w < 0.5) {                                      // the rails wind with the tunnel
    float a = uTwist * c.z, cs = cos(a), sn = sin(a);
    c.xy = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs);
    along = normalize(vec3(uTwist * vec2(-c.y, c.x), 1.0));
  }
  vec3 to = c - uCam;
  float d = length(to);
  vec3 side = cross(along, to);
  side /= max(length(side), 1e-3);
  float px = d / (uRes.y * uFocal);
  float w = max(mix(0.06, 0.035, iB.w), px * 0.9);
  float dep = sdBore(c);
  float rail = smoothstep(0.5, 1.6, dep) * mix(exp(-max(dep, 0.0) * 0.28), 0.55, uAir.y) * uRails;
  float there = mix(rail, uGird, iB.w) * stands(dot(to, -uCamM[2])) * smoothstep(0.6, 3.0, d);
  float way = toMouth(c);
  rail *= mix(1.0, smoothstep(-2.0, 1.0, hull(c)), uAir.y);            // outside the cut there is nothing
  vA = vec4(position.x, mix(abs(c.z) / ZH, way, iB.w), there, mix(0.06, 0.035, iB.w) / w);   // at 0 on the beat: at the big logo, or in the mouth
  vH = vec2(iA.w, iB.w);
  vec3 v = c + side * position.x * w * 2.2;
  vW = v;
  gl_Position = projectionMatrix * viewMatrix * vec4(v, 1.0);
}`;
const RAIL_FS = /* glsl */ `
varying vec4 vA;
varying vec3 vW;
varying vec2 vH;
uniform vec2 uPulse;   // how bright the running light is, how many run at once
void main() {
  if (vA.z < 0.002) discard;
  float u = fract(vA.y * uPulse.y + uPhase);
  float pulse = pow(1.0 - u, 14.0) * 3.0 + pow(1.0 - u, 3.0) * 0.18;
  float core = exp(-vA.x * vA.x * 5.0);
  float d = length(vW - uCam);
  vec3 col = uRimCol * mix(0.07, 0.10, vH.y) + mix(uRimCol, uHeroCol, 0.25 + 0.5 * exp(-vA.y * 5.0)) * pulse * uPulse.x * (0.6 + 0.4 * vH.x);
  gl_FragColor = vec4(col * core * vA.z * vA.w * exp(-uAir.x * d), 1.0);
}`;

/** The station's lamps, on its corners: they blink one after the other. */
const LAMP_VS = /* glsl */ `
attribute float iN;
uniform float uGird;
varying vec4 vC;
void main() {
  vec4 mv = viewMatrix * vec4(position, 1.0);
  float d = max(-mv.z, 0.01);
  float ph = fract(uTime * 0.28 - iN);
  float on = exp(-ph * 7.0) + 0.10;
  vC = vec4(mix(uHeroCol, uRimCol, step(0.5, fract(iN * 7.0))), on * uGird * stands(d));
  gl_PointSize = clamp(1.7 * uFocal * uRes.y / d, 4.0, 0.12 * uRes.y);
  gl_Position = projectionMatrix * mv;
}`;
const LAMP_FS = /* glsl */ `
varying vec4 vC;
void main() {
  vec2 q = gl_PointCoord - 0.5;
  float r = length(q) * 2.0;
  float star = exp(-r * r * 60.0) * 3.5 + exp(-r * 7.0) * 0.5 + exp(-abs(q.y) * 90.0) * exp(-abs(q.x) * 9.0) * 0.5;
  gl_FragColor = vec4(vC.rgb * vC.a * star * (1.0 - smoothstep(0.6, 1.0, r)), 1.0);
}`;

/**
 * The traffic: small ships with a trail of light. Outside they go round the crystal, and in a build they make for its
 * mouth; inside they overtake us along the tunnel's wall and are at the big logo on a downbeat. The trail is the same
 * path a little earlier.
 */
const SHIP_VS = /* glsl */ `
attribute vec2 iShip;  // a number of its own, 0 outside, 1 inside
uniform float uCall;   // how far a build has called them in
uniform vec4 uShips;   // how bright outside, inside; the flight inside (beats / 8), a trail's length there
varying vec3 vC;       // across, along (1 at the ship), how bright
vec3 path(float back) {
  float h = iShip.x;
  if (iShip.y < 0.5) {
    float a = (uTime * 0.034 * (0.7 + 0.6 * h) - back * 0.05) * TAU * (fract(h * 13.0) > 0.5 ? 1.0 : -1.0) + h * 40.0;
    float r = 50.0 + 26.0 * fract(h * 5.3);
    vec3 o = vec3(cos(a) * r, sin(a + h * 9.0) * r * 0.34 + (fract(h * 7.7) - 0.5) * 26.0, sin(a) * r);
    float k = pow(clamp(uCall * 1.25 - 0.3 * h - back * 0.03, 0.0, 1.0), 2.0);
    return mix(o, vec3(0.0, 0.0, ZH + 2.0), k);
  }
  float u = fract(uShips.z + h) - back * uShips.w;
  float a = h * 40.0 + u * 2.6;
  float k = clamp(u, -0.4, 1.0);
  return vec3(vec2(cos(a), sin(a)) * (uBore.xy - 0.7) * (1.0 - 0.75 * smoothstep(0.6, 1.0, k)), mix(uCam.z + 6.0, 1.0, k));
}
void main() {
  float back = 0.5 - 0.5 * position.y;                       // 0 at the ship, 1 at the end of its trail
  vec3 c = path(back), to = c - uCam;
  vec3 along = path(back - 0.02) - path(back + 0.02);
  vec3 side = cross(along, to);
  side /= max(length(side), 1e-4);
  float d = length(to), px = d / (uRes.y * uFocal);
  float w = max(0.10 * (1.0 - 0.6 * back), px * 1.1);
  vC = vec3(position.x, 1.0 - back, (iShip.y < 0.5 ? uShips.x : uShips.y) * stands(dot(to, -uCamM[2])) * smoothstep(1.0, 5.0, d) * min(1.0, 0.16 / w));
  gl_Position = projectionMatrix * viewMatrix * vec4(c + side * position.x * w, 1.0);
}`;
const SHIP_FS = /* glsl */ `
varying vec3 vC;
void main() {
  float a = vC.y * vC.y;
  gl_FragColor = vec4((mix(uRimCol, uHeroCol, a) * a * a * 1.6 + vec3(1.0) * smoothstep(0.93, 1.0, vC.y) * 2.0) * exp(-vC.x * vC.x * 3.0) * vC.z, 1.0);
}`;

/** The light sheet: a ring at the bore's wall and a grid through the logos, from the big logo to us on every bar. */
const SHEET_VS = /* glsl */ `
uniform vec2 uSheet;   // where, how bright
varying vec3 vW;
void main() {
  vW = vec3(position.xy * 40.0, uSheet.x);
  gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const SHEET_FS = /* glsl */ `
uniform vec2 uSheet;
varying vec3 vW;
void main() {
  float rb = sdBore(vW);
  if (rb < -3.0) discard;
  float px = max(fwidth(rb), 1e-3);
  float w = max(0.07, px * 0.9);
  float ring = exp(-abs(rb + 0.12) / w) * 0.07 / w + exp(-abs(rb) * 2.5) * 0.10;
  vec2 g = abs(fract(vW.xy / CELL.xy + 0.5) - 0.5);
  float grid = max(exp(-g.x * 90.0), exp(-g.y * 50.0)) * smoothstep(0.0, 1.5, rb) * exp(-max(rb, 0.0) * 0.25);
  float d = length(vW - uCam);
  gl_FragColor = vec4(uRimCol * (ring + grid * 0.5) * uSheet.y * smoothstep(1.0, 6.0, d) * exp(-uAir.x * d), 1.0);
}`;

/** Light round the big logo, over the whole frame at its depth: rays, an anamorphic streak, the crystal's inner glow. */
const GLOW_VS = /* glsl */ `
varying vec2 vP;
varying vec3 vS;
void main() {
  vec3 hv = transpose(uCamM) * -uCam;
  float z = min(hv.z, -0.5);
  vS = vec3(hv.xy * uFocal / -z, step(hv.z, -1.0));
  vP = position.xy * 0.5 * vec2(uRes.x / uRes.y, 1.0);
  vec4 c = projectionMatrix * vec4(0.0, 0.0, z + 0.3 * uHero.x, 1.0);
  gl_Position = vec4(position.xy, clamp(c.z / c.w, -1.0, 0.99999), 1.0);
}`;
const GLOW_FS = /* glsl */ `
varying vec2 vP;
varying vec3 vS;
uniform vec4 uGlow;    // rays, streak, the glow of the crystal's heart (and how wide)
void main() {
  vec2 dv = vP - vS.xy;
  float rr = length(dv);
  float ray = 0.0;
  if (rr > 0.02) {                             // atan never sees (0, 0)
    float ang = atan(dv.y, dv.x) / TAU * 56.0 + uTime * 0.25;
    float a0 = floor(ang);
    ray = mix(hash11(mod(a0, 56.0)), hash11(mod(a0 + 1.0, 56.0)), smoothstep(0.0, 1.0, fract(ang)));
    ray = pow(ray, 3.0) * smoothstep(0.05, 0.18, rr) * exp(-rr * 2.6);
  }
  float streak = exp(-abs(dv.y) * 160.0) * exp(-abs(dv.x) * 1.4);
  vec3 col = uHeroCol * ray * uGlow.x + mix(uHeroCol, uRimCol, 0.4) * streak * uGlow.y;
  gl_FragColor = vec4(col * vS.z, 1.0);
}`;
const HEART_FS = /* glsl */ `
varying vec2 vP;
varying vec3 vS;
uniform vec4 uGlow;
void main() {
  float rr = length((vP - vS.xy) * vec2(0.8, 1.0)) / max(uGlow.w, 1e-3);
  gl_FragColor = vec4(mix(uRimCol, uHeroCol, 0.6) * (exp(-rr * rr * 2.0) * 0.6 + exp(-rr * 2.2) * 0.4) * uGlow.z * vS.z, 1.0);
}`;

/** Dust in the air round us. */
const DUST_VS = /* glsl */ `
uniform vec3 uDust;    // how far it has streamed by, how bright, its size
varying vec4 vC;
void main() {
  vec3 box = vec3(44.0, 26.0, 60.0);
  vec3 p = position * box;
  p.z += uDust.x;
  p.xy += vec2(sin(uTime * 0.2 + position.z * 40.0), cos(uTime * 0.17 + position.x * 40.0)) * 0.6;
  p = uCam + mod(p - uCam + box * 0.5, box) - box * 0.5;   // always a box of it round the camera
  vec4 mv = viewMatrix * vec4(p, 1.0);
  float d = max(-mv.z, 0.01);
  float px = uFocal * uRes.y / d;              // pixels to a unit
  float h = fract(position.x * 91.7 + position.y * 13.3);
  float size = (0.018 + 0.03 * h * h) * uDust.z * px;
  gl_PointSize = clamp(size * 2.5, 2.0, 0.03 * uRes.y);
  float thin = min(1.0, size * 1.25) * min(1.0, 0.012 * uRes.y / max(size, 1.0));
  float tw = 0.5 + 0.5 * sin(h * 40.0 + uTime * (2.0 + h * 3.0));
  vC = vec4(mix(uRimCol, uHeroCol, fract(h * 7.0)), tw * thin * smoothstep(0.8, 3.0, d) * (1.0 - smoothstep(22.0, 30.0, d)) * uDust.y * exp(-uAir.x * d));
  gl_Position = projectionMatrix * mv;
}`;
const DUST_FS = /* glsl */ `
varying vec4 vC;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  gl_FragColor = vec4(vC.rgb * vC.a * exp(-dot(d, d) * 18.0) * step(dot(d, d), 0.25), 1.0);
}`;

const FLASH_FS = /* glsl */ `
uniform float uBang;
void main() { gl_FragColor = vec4(mix(uHeroCol, vec3(1.0), 0.45) * uBang, 1.0); }`;

// ---------------------------------------------------------------------------------------------------------------
// The looks of the tunnel: the scene glides between them on each phrase
// ---------------------------------------------------------------------------------------------------------------
interface Look {
  bore: [number, number, number, number]; // half w, half h, corner radius, wall softness
  cam: [number, number, number, number];  // x, y, drift x, drift y
  roll: [number, number];                 // base, swing (radians)
  focal: number;
  fog: number;
  twist: number;                          // how the layers wind round the tunnel (radians a unit)
  yaw: number;                            // every logo turned this far round its vertical axis
  // colour routing: weights of palette a, b, c
  rim: [number, number, number];
  heroC: [number, number, number];
  fogC: [number, number, number];
  face: [number, number, number];
}
const LOOKS: Look[] = [
  { // round bore, neon in b, the big logo in a
    bore: [3.8, 3.8, 3.8, 2.6], cam: [0, 0, 0.7, 0.5], roll: [0, 0.22], focal: 1.15, fog: 0.036, twist: 0, yaw: 0,
    rim: [0, 1, 0], heroC: [1, 0, 0], fogC: [0, 0.25, 0.75], face: [0, 0.3, 0.7],
  },
  { // avenue: a wide low slot, the logo ahead like a rising sun
    bore: [10, 2.4, 1.2, 3.0], cam: [0, -0.5, 2.2, 0.25], roll: [0, 0.08], focal: 1.05, fog: 0.032, twist: 0, yaw: 0.25,
    rim: [1, 0, 0], heroC: [0.3, 0.7, 0], fogC: [0, 0.6, 0.4], face: [0, 0.5, 0.5],
  },
  { // canyon: tall walls left and right, the logos turned toward us
    bore: [3.9, 10, 1.2, 2.4], cam: [0.5, 0.4, 0.7, 1.8], roll: [0.06, 0.12], focal: 1.2, fog: 0.038, twist: 0, yaw: 0.55,
    rim: [0.6, 0.4, 0], heroC: [0.15, 0.85, 0], fogC: [0, 0.2, 0.8], face: [0, 0.2, 0.8],
  },
  { // drift: a tighter bore, the camera off the axis and rolling
    bore: [3.4, 3.4, 3.4, 3.0], cam: [0.7, 0.4, 0.8, 0.6], roll: [-0.06, 0.22], focal: 1.0, fog: 0.042, twist: 0, yaw: -0.35,
    rim: [0.3, 0.7, 0], heroC: [1, 0, 0], fogC: [0.1, 0.1, 0.8], face: [0.2, 0.2, 0.6],
  },
  { // helix: the whole tunnel winds round the big logo
    bore: [4.3, 4.3, 4.3, 2.4], cam: [0, 0, 0.5, 0.5], roll: [0, 0.1], focal: 1.0, fog: 0.032, twist: 0.024, yaw: 0,
    rim: [0, 1, 0], heroC: [1, 0, 0], fogC: [0, 0.4, 0.6], face: [0, 0.4, 0.6],
  },
  { // hall: wide and high, the walls far off
    bore: [8, 5.2, 2, 2.6], cam: [0, -0.8, 1.6, 0.6], roll: [0, 0.06], focal: 1.0, fog: 0.028, twist: 0, yaw: 0.12,
    rim: [0.5, 0.5, 0], heroC: [0.6, 0.4, 0], fogC: [0, 0.3, 0.7], face: [0, 0.3, 0.7],
  },
];
function lookVec(l: Look): number[] {
  return [...l.bore, ...l.cam, ...l.roll, l.focal, l.fog, l.yaw, l.twist, ...l.rim, ...l.heroC, ...l.fogC, ...l.face];
}
const LOOK_VECS = LOOKS.map(lookVec);
const NLOOK = LOOK_VECS[0].length;
const LOOK = { BORE: 0, CAM: 4, ROLL: 8, FOCAL: 10, FOG: 11, YAW: 12, TWIST: 13, RIM: 14, HERO: 17, FOGC: 20, FACE: 23 };

// ---------------------------------------------------------------------------------------------------------------
// What a chapter wants: one number each, a pure function of the story (aim)
// ---------------------------------------------------------------------------------------------------------------
const enum K {
  R, PHI, EL, OX, OY, LX, LY, ROLL, FOC,  // the camera: how far from the big logo, round it, above it, off that line, where it looks, roll, focal length
  HW, CORE,                               // the big logo: half width, light
  OUT, SPACE, FOG, HAZE,                  // how much the crystal is seen from outside, open space, fog
  BW, BH, BR, BS, CHX, CHY, CHL, MOUTH,   // the bore, the chamber, the mouths
  YAW, STREAM, GEAR, BELT, CLEAR,         // the logos' turn, the flight (layers a beat), the layers' gears, how fast the belt goes round (radians a beat), how far from the camera they keep
  DEEP, NEAR, SUN, SUNH,                  // how deep into the walls there are logos, how far off the near ones fade, where the sun stands and how high
  FACE, LAMPS, WAY,                       // how far the walls' logos turn to the tunnel, how many lamps are lit, how far the flock has come
  OPEN, TWIST,                            // how far the crystal's facets are drawn apart, how the tunnel winds (radians a unit)
  LI, LG, LB, LD, LX_, LK, LO,            // each chapter's own light
  RAILS, SHEET, DUST, HEART, DRIVE,
  CALL, HOT, RUNS, SHIPS,                 // how far a build has called the lights in, the drop's heat, lights to a rail, the traffic outside
  SHUT, SWELL,                            // how far the crystal has closed over its heart, how high the rows swell before the big logo
  N,
}

/** Shares of the picture among them: between 0 and 1, always. */
export const SHARES: number[] = [K.OUT, K.SPACE, K.NEAR, K.LI, K.LG, K.LB, K.LD, K.LX_, K.LK, K.LO, K.CALL, K.HOT, K.SHIPS, K.LAMPS, K.FACE, K.WAY, K.SHUT, K.SWELL];

/** The camera's numbers come first; how far each may swing on (what it did in its last beat, at most this). */
const CAMERA = K.HW;
const SWING = [5, 0.12, 0.06, 1, 1, 1, 1, 0.08, 0.05];

/** The arrangements of the logos: the crystal while it is being built, the crystal, the flock, the rows. */
const enum Form { Site, Crystal, Flock, Rows }
const FORM: Record<Chapter, Form> = {
  intro: Form.Site, groove: Form.Crystal, breakdown: Form.Crystal, build: Form.Crystal, drop: Form.Crystal,
  peak: Form.Flock, outro: Form.Rows,
};
/** Beats a chapter takes to have the picture where it wants it (from whichever chapter came before). */
const SETTLE: Record<Chapter, number> = { intro: 6, groove: 8, breakdown: 12, build: 6, drop: 0, peak: 10, outro: 16 };
/** Beats the logos take to fly to a new formation: each its own flight, and how much later the last ones leave. */
const FLY = 5, LATE = 4;
/** The fastest a logo flies on in any direction (units a beat): a little over the flock's own fastest, the wheel tipping over. */
const FAST = 26;
/**
 * A door in the tunnel: so many layers in a row close across it once they have passed the big logo, and open again as
 * they come up to us, the last of them on the first beat of a phrase. One in every DOOR_EVERY beats of a groove, the
 * first at DOOR_FIRST.
 */
const DOOR = 4, DOOR_FIRST = 32, DOOR_EVERY = 64;
/** A door's layer has closed so far past the big logo, and opens over so many units; the last one is open this far before us too. */
const DOOR_SHUTS = 6, DOOR_OPENS = 7;
/** A deck that goes back by no more beats than this may be held in a loop. */
const LOOP_BEATS = 16;
/** The outro's rows swell: from its beat SWELL_FIRST, every SWELL_EVERY beats, a wave that takes SWELL_LASTS to roll through them. */
const SWELL_FIRST = 12, SWELL_EVERY = 28, SWELL_LASTS = 24;
/** The flight's count of layers starts again after this many (hours): the crystal's numbers and the dust both come round in it. */
const SCROLL_WRAP = 64 * NL * 25;

// ---- small numbers -----------------------------------------------------------------------------------------------
const TAU = Math.PI * 2;
function finite(x: number, fallback: number): number { return typeof x === 'number' && isFinite(x) ? x : fallback; }
function clamp01(x: number): number { return x <= 0 ? 0 : x >= 1 ? 1 : x; }
function ss(a: number, b: number, x: number): number { const t = x <= a ? 0 : x >= b ? 1 : (x - a) / (b - a); return t * t * (3 - 2 * t); }
function lerp(a: number, b: number, t: number): number { return a + (b - a) * t; }
function luma(c: THREE.Color): number { return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }
function mod(a: number, n: number): number { return ((a % n) + n) % n; }
/** A sine from a table: twelve thousand logos ask for a dozen each, every frame. */
const SIN_N = 16384;
const SIN = new Float32Array(SIN_N);
for (let i = 0; i < SIN_N; i++) SIN[i] = Math.sin(i / SIN_N * TAU);
function fsin(x: number): number { return SIN[Math.floor(x * (SIN_N / TAU)) & (SIN_N - 1)]; }
function fcos(x: number): number { return SIN[Math.floor(x * (SIN_N / TAU) + SIN_N / 4) & (SIN_N - 1)]; }
/** A small seeded random source (mulberry32): the crystal is the same crystal every night. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return function (): number {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const DICE_N = 8192;
const DICE = new Float32Array(DICE_N);
{ const r = seeded(99); for (let i = 0; i < DICE_N; i++) DICE[i] = r(); }

/** The turn of a logo that looks along each facet of the crystal: 7 kinds of facet, 8 sign combinations. */
const FACET_Q = new Float32Array(7 * 8 * 4);
for (let j = 0; j < 7; j++) for (let s = 0; s < 8; s++) {
  const n = [FACETS[j][0] * (s & 1 ? -1 : 1), FACETS[j][1] * (s & 2 ? -1 : 1), FACETS[j][2] * (s & 4 ? -1 : 1)];
  const flat = Math.hypot(n[0], n[2]) < 1e-6;
  const yaw = flat ? 0 : Math.atan2(n[0], n[2]), pitch = -Math.asin(Math.max(-1, Math.min(1, n[1])));
  const sy = Math.sin(yaw / 2), cy = Math.cos(yaw / 2), sp = Math.sin(pitch / 2), cp = Math.cos(pitch / 2);
  FACET_Q.set([cy * sp, sy * cp, -sy * sp, cy * cp], (j * 8 + s) * 4);
}

/** The edges and corners of the cut crystal, its facets pushed out by `grow`: a station's girders and its lamps. */
export function girders(grow: number): { edges: Array<[THREE.Vector3, THREE.Vector3]>; corners: THREE.Vector3[] } {
  const planes: THREE.Vector4[] = [];
  for (const [a, b, c, d] of FACETS) for (let s = 0; s < 8; s++) {
    if ((s & 1 && !a) || (s & 2 && !b) || (s & 4 && !c)) continue;
    planes.push(new THREE.Vector4(s & 1 ? -a : a, s & 2 ? -b : b, s & 4 ? -c : c, d + grow));
  }
  const corners: THREE.Vector3[] = [], on: number[][] = [];
  const m = new THREE.Matrix3(), n = planes.length;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) {
    const A = planes[i], B = planes[j], C = planes[k];
    m.set(A.x, A.y, A.z, B.x, B.y, B.z, C.x, C.y, C.z);
    if (Math.abs(m.determinant()) < 1e-6) continue;
    const p = new THREE.Vector3(A.w, B.w, C.w).applyMatrix3(m.invert());
    if (planes.some((q) => q.x * p.x + q.y * p.y + q.z * p.z > q.w + 1e-6)) continue;
    if (corners.some((q) => q.distanceTo(p) < 1e-4)) continue;
    corners.push(p);
    const touch: number[] = [];
    planes.forEach((q, x) => { if (Math.abs(q.x * p.x + q.y * p.y + q.z * p.z - q.w) < 1e-6) touch.push(x); });
    on.push(touch);
  }
  const edges: Array<[THREE.Vector3, THREE.Vector3]> = [];
  for (let i = 0; i < corners.length; i++) for (let j = i + 1; j < corners.length; j++) {
    if (on[i].filter((x) => on[j].indexOf(x) >= 0).length >= 2) edges.push([corners[i], corners[j]]);
  }
  return { edges, corners };
}

/** One of the two instanced draws: the logos it holds this frame. */
class Batch {
  data = new Float32Array(COUNT * 16);
  buf = new THREE.InstancedInterleavedBuffer(this.data, 16, 1);
  geo = new THREE.InstancedBufferGeometry();
  mesh: THREE.Mesh;
  n = 0;
  constructor(bevel: number, mat: THREE.Material) {
    const g = slab(bevel);
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(g.position, 3));
    this.geo.setAttribute('normal', new THREE.Float32BufferAttribute(g.normal, 3));
    this.geo.setIndex(g.index);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    ['iPos', 'iRot', 'iLit', 'iExt'].forEach((name, i) => this.geo.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }
  done(): void {
    this.geo.instanceCount = this.n;
    this.buf.clearUpdateRanges();
    if (this.n) { this.buf.addUpdateRange(0, this.n * 16); this.buf.needsUpdate = true; }
  }
}

/** The story as this scene follows it: a DJ's loop does not throw it back (follow). */
interface Tale {
  chapter: Chapter;
  p: number;              // how far through the chapter: held while a loop repeats its last beats
  b: number;              // beats in it, running on through a loop and a cue
  at: number;             // beats in it by the track's own count: what comes round in a chapter (a door, a swell, the flock's phrases) comes by this one
  cued: boolean;          // the DJ has gone to another place in it: farther than a loop, or no farther and the deck has since played on past where it was
  jumped: boolean;        // the track is at another place in it than a frame ago, by a cue or a loop
  leapt: boolean;         // it has gone forward in it, on this frame
  back: number;           // so many beats back it went, and it may be a loop (0: it did not)
  since: number;          // beats since then
  shut: number;           // how far the crystal is closed over its heart: over beats, also where p leaps
  len: number;            // its whole length in beats; NaN: not known
  toDrop: number;         // beats to the next drop; Infinity: not known
  drops: number;
  vocal: number;
}

/** The camera's place in the world, as this frame draws it. */
interface Eye { x: number; y: number; z: number; r: THREE.Vector3; u: THREE.Vector3; f: THREE.Vector3; tx: number; ty: number }

export class Lattice implements Scene {
  name = 'Lattice';
  kind: Kind = 'peak';
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(47, 16 / 9, 0.3, 900);
  bloom = 1.0;
  /** It tells its own story, and draws the whole bang of its drop itself. */
  story: OwnStory = { drop: 'own' };
  split = 0.25;
  /**
   * Its own exit and entrance (transitions-interface.md), all one move of its own world: a front goes out from us and
   * the logos burn down as it passes them, near ones first, until the big logo hangs alone in its haze. Coming in, the
   * same front builds them out of the haze toward us. It works from any chapter: it is a matter of how far ahead of us
   * a logo is, whatever formation it is in.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 3, under: 'fade' } },
  };

  // ---- the logos: fixed numbers of each ----
  private h1 = new Float32Array(COUNT);
  private h2 = new Float32Array(COUNT);
  private h3 = new Float32Array(COUNT);
  private h4 = new Float32Array(COUNT);
  private blob = new Float32Array(COUNT * 3);   // its place in its flock (a ball of radius 1)
  private lag = new Float32Array(COUNT);        // how many bars it flies behind the flock's head
  private seat = new Float32Array(COUNT * 3);   // its seat in the rows: x, above or below, how far back
  // ---- the logos: as shown ----
  pos = new Float32Array(COUNT * 3);
  rot = new Float32Array(COUNT * 4);
  size = new Float32Array(COUNT);
  lit = new Float32Array(COUNT * 4);
  // ---- as they would stand if nothing had to make way ----
  private home = new Float32Array(COUNT * 3);
  private homeS = new Float32Array(COUNT);
  private homeL = new Float32Array(COUNT * 4);
  private pace = new Float32Array(COUNT * 3);   // how fast each flies (a beat), over the last quarter of a beat: a kick's shove goes out of it
  // ---- a change of formation: where each was when it began, and how fast it flew (a beat) ----
  private from = new Float32Array(COUNT * 3);
  private fromV = new Float32Array(COUNT * 3);
  private fromQ = new Float32Array(COUNT * 4);
  private fromS = new Float32Array(COUNT);
  private fromL = new Float32Array(COUNT * 4);
  private form: Form = Form.Crystal;
  private flown = 1e9;                          // beats since the change

  // ---- the state of the picture ----
  private want = new Float64Array(K.N);
  readonly now = new Float64Array(K.N);         // as shown (without its own exit or entrance)
  private held = new Float64Array(K.N);         // as shown when the chapter began, and how the camera moved then (a beat)
  private heldV = new Float64Array(K.N);
  private vel = new Float64Array(K.N);
  private since = 1e9;                          // beats since the chapter began
  private turnFrom = -2.5 * Math.PI;            // a build's way round the crystal: from here, to the line of the mouth
  private turnTo = 0;
  private tale: Tale = { chapter: 'groove', p: 0, b: 0, at: 0, cued: false, jumped: false, leapt: false, back: 0, since: 0, shut: 1, len: NaN, toDrop: Infinity, drops: 0, vocal: 0 };
  private look = new Float64Array(NLOOK);
  private seedLook = 0;
  private fresh = true;                         // nothing has been drawn since enter()
  private lastBeats = 0;
  private lastT = 0;
  private bars = 0;                             // the flock's own clock, in bars: it runs on and keeps to the music's bar lines
  private notches = 0;                          // how many notches the drop's gears have turned: from its second bar on, one a beat
  private notchFrom = 0;                        // the music's beat they began at
  private part = 0;                             // how far the birds part round the big logo
  private loose = 0;                            // how far a loose one that goes by close to us, across the big logo, is left out
  private door = NaN;                           // the door on its way through the tunnel: its last layer (by its own number, see place)
  private doorZ = 0;                            // and where that one is, all open, on the first beat of the phrase
  private swell = 0;                            // how high the rows swell
  private roll = 0;                             // how far that has rolled through them, in beats
  private ebbs = false;                         // it is one from before a cue: it sinks
  private belt = 0;                             // how far the belt round the crystal has gone
  private hush = 1;                             // the lights, going out in the last beat before a drop that is known to come
  private scroll = 0;                           // the flight down the tunnel, in layers
  private envRot = 0;
  private envTarget = 0;
  private aspect = 16 / 9;

  private aloft = 0;                            // beats this visit has lasted: how far the station has flown over the Earth

  // ---- what is drawn ----
  private stock = new Stock('lattice');
  /** Over another scene: the Earth's edge in its own lights (lattice-hint.ts), from the same maps. */
  hint: LatticeHint;
  private u: Record<string, THREE.IUniform>;
  private near: Batch;
  private far: Batch;
  private hero: THREE.Mesh;
  private halo: THREE.Mesh;
  private rails: THREE.Mesh;
  private lamps: THREE.Points;
  private ships: THREE.Mesh;
  private sheet: THREE.Mesh;
  private glow: THREE.Mesh;
  private heart: THREE.Mesh;
  private dust: THREE.Points;
  private bang: THREE.Mesh;
  private eye: Eye = { x: 0, y: 0, z: 30, r: new THREE.Vector3(1, 0, 0), u: new THREE.Vector3(0, 1, 0), f: new THREE.Vector3(0, 0, -1), tx: 1, ty: 1 };
  private basis = new THREE.Matrix4();
  // per layer, worked out once a frame
  private lz = new Float32Array(NL);
  private lid = new Int32Array(NL);
  private ln = new Int32Array(NL);              // each layer's own number: it is one higher for the next one ahead of it on its way to us
  private order = new Array<number>(NL);
  private way = new Float32Array(3 * 6 * 3);    // the flocks' way points round this bar

  constructor() {
    const V3 = THREE.Vector3, V4 = THREE.Vector4, C = THREE.Color;
    this.u = Object.assign({
      uCam: { value: new V3(0, 0, 30) }, uCamM: { value: new THREE.Matrix3() }, uFocal: { value: 1.15 },
      uBore: { value: new V4(3.8, 3.8, 3.8, 2.6) }, uChamb: { value: new V4(3.4, 3.4, 8, 0) },
      uAir: { value: new V4(0.036, 0, 1, 1) }, uHero: { value: new V4(3.7, 1, 0, 1) },
      uRimCol: { value: new C(0.5, 0.5, 0.5) }, uHeroCol: { value: new C(1, 1, 1) }, uFogCol: { value: new C(0.1, 0.1, 0.1) }, uFaceCol: { value: new C(0.1, 0.1, 0.1) },
      uSun: { value: new V3(-0.5, -0.16, -0.85).normalize() }, uEnvRot: { value: 0 },
      uGone: { value: new V4(FRONT_REST, FRONT_BAND, FRONT_JIT, 0) },
      uSeed: { value: 0 }, uPlanet: { value: 1 }, uLights: { value: this.stock.picture('lights.webp', { colour: true }) }, uLand: { value: this.stock.picture('land.webp', { colour: true }) }, uStreets: { value: this.stock.picture('streets.webp', { colour: true, repeat: true }) }, uEarth: { value: new THREE.Matrix3() }, uEcho: { value: 0.3 }, uHalo: { value: 1 }, uEchoes: { value: 1 }, uDay: { value: 1 }, uRails: { value: 1 }, uGird: { value: 0 }, uTwist: { value: 0 }, uShips: { value: new V4(0, 0, 0, 0.16) }, uCall: { value: 0 }, uEight: { value: 0 }, uTurn: { value: 0 }, uPulse: { value: new THREE.Vector2(1, 1) },
      uSheet: { value: new THREE.Vector2(0, 0) }, uGlow: { value: new V4() }, uDust: { value: new V3() }, uBang: { value: 0 },
    }, U) as Record<string, THREE.IUniform>;
    this.hint = new LatticeHint(this.u);
    this.plant();

    const mat = (vs: string, fs: string, o: THREE.ShaderMaterialParameters = {}): THREE.ShaderMaterial => new THREE.ShaderMaterial(Object.assign({
      uniforms: this.u, vertexShader: GLSL_COMMON + 'uniform float uSeed;\n' + GLSL_WORLD + vs, fragmentShader: GLSL_COMMON + 'uniform float uSeed;\n' + GLSL_WORLD + fs,
    }, o));
    const added = { blending: THREE.AdditiveBlending, transparent: true, depthWrite: false };
    const over = Object.assign({ depthTest: false }, added);
    const quad = new THREE.PlaneGeometry(2, 2);
    const put = <T extends THREE.Object3D>(o: T, order: number): T => { o.frustumCulled = false; o.renderOrder = order; this.scene.add(o); return o; };

    put(new THREE.Mesh(quad, mat(BACK_VS, SKY_FS, { depthWrite: false })), 2.5);   // after the solids: only where nothing stands
    const solid = mat(SLAB_VS, SLAB_FS);
    this.near = new Batch(0.022, solid);
    this.far = new Batch(0, solid);
    put(this.near.mesh, 1);
    put(this.far.mesh, 2);

    const hg = new THREE.BufferGeometry(), hs = slab(0.012);
    hg.setAttribute('position', new THREE.Float32BufferAttribute(hs.position, 3));
    hg.setAttribute('normal', new THREE.Float32BufferAttribute(hs.normal, 3));
    hg.setIndex(hs.index);
    this.hero = put(new THREE.Mesh(hg, mat(HERO_VS, HERO_FS)), 0.5);

    const eg = new THREE.InstancedBufferGeometry();
    eg.index = quad.index; eg.setAttribute('position', quad.getAttribute('position'));
    eg.setAttribute('iK', new THREE.InstancedBufferAttribute(new Float32Array([0, 1, 2, 3, 4, 5]), 1));
    eg.instanceCount = 6;
    this.halo = put(new THREE.Mesh(eg, mat(HALO_VS, HALO_FS, added)), 3);

    // rails between the logos: every other column, every other row; and the girders
    const from: number[] = [], to: number[] = [];
    const rnd = seeded(7), cut = girders(1.8);
    for (let ix = -8; ix <= 8; ix++) for (let iy = -6; iy <= 6; iy++) {
      const x = ix * CX, y = iy * CY * 2 + CY / 2;
      if (Math.abs(x) + Math.abs(y) < 50 && Math.abs(y) < 27) { from.push(x, y, -ZH, rnd()); to.push(x, y, ZH, 0); }
    }
    for (const [p, q] of cut.edges) { from.push(p.x, p.y, p.z, rnd()); to.push(q.x, q.y, q.z, 1); }
    const strip = new THREE.PlaneGeometry(2, 2, 1, 40); // x across, y along: laid along z
    const rp: number[] = [], sp = strip.getAttribute('position');
    for (let i = 0; i < sp.count; i++) rp.push(sp.getX(i), 0, sp.getY(i));
    const rg = new THREE.InstancedBufferGeometry();
    rg.index = strip.index; rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
    rg.setAttribute('iA', new THREE.InstancedBufferAttribute(new Float32Array(from), 4));
    rg.setAttribute('iB', new THREE.InstancedBufferAttribute(new Float32Array(to), 4));
    rg.instanceCount = from.length / 4;
    this.rails = put(new THREE.Mesh(rg, mat(RAIL_VS, RAIL_FS, Object.assign({ side: THREE.DoubleSide }, added))), 4);

    const tail = new THREE.PlaneGeometry(2, 2, 1, 28), sg = new THREE.InstancedBufferGeometry(), ships: number[] = [];
    for (let i = 0; i < 8; i++) ships.push(rnd(), 0);
    for (let i = 0; i < 4; i++) ships.push(i / 4 + 0.001, 1);          // one every other beat
    sg.index = tail.index; sg.setAttribute('position', tail.getAttribute('position'));
    sg.setAttribute('iShip', new THREE.InstancedBufferAttribute(new Float32Array(ships), 2));
    sg.instanceCount = ships.length / 2;
    this.ships = put(new THREE.Mesh(sg, mat(SHIP_VS, SHIP_FS, Object.assign({ side: THREE.DoubleSide }, added))), 8);

    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(([] as number[]).concat(...cut.corners.map((p) => p.toArray())), 3));
    lg.setAttribute('iN', new THREE.Float32BufferAttribute(cut.corners.map((p) => mod(Math.atan2(p.x, p.z) / TAU + (p.y > 0 ? 0.25 : 0), 1)), 1));
    this.lamps = put(new THREE.Points(lg, mat(LAMP_VS, LAMP_FS, added)), 8);

    this.sheet = put(new THREE.Mesh(quad, mat(SHEET_VS, SHEET_FS, Object.assign({ side: THREE.DoubleSide }, added))), 5);
    this.glow = put(new THREE.Mesh(quad, mat(GLOW_VS, GLOW_FS, added)), 6);
    this.heart = put(new THREE.Mesh(quad, mat(GLOW_VS, HEART_FS, added)), 7);

    const dp: number[] = [];
    for (let i = 0; i < 700; i++) dp.push(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5);
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.Float32BufferAttribute(dp, 3));
    this.dust = put(new THREE.Points(dg, mat(DUST_VS, DUST_FS, added)), 8);

    this.bang = put(new THREE.Mesh(quad, mat(BACK_VS, FLASH_FS, over)), 9);
    this.look.set(LOOK_VECS[0]);
  }

  /** Every logo's own numbers: its dice, its place in the flock, its seat in the rows. */
  private plant(): void {
    const rnd = seeded(20270101);
    const cols = 61;
    for (let i = 0; i < COUNT; i++) {
      this.h1[i] = rnd(); this.h2[i] = rnd(); this.h3[i] = rnd(); this.h4[i] = rnd();
      // a ball, thin in the middle: a flock is a skin more than a lump
      const a = rnd() * TAU, c = rnd() * 2 - 1, r = Math.pow(0.12 + 0.88 * rnd(), 0.45), s = Math.sqrt(1 - c * c);
      this.blob[i * 3] = Math.cos(a) * s * r; this.blob[i * 3 + 1] = c * r; this.blob[i * 3 + 2] = Math.sin(a) * s * r;
      this.lag[i] = clamp01(0.5 - 0.5 * this.blob[i * 3] + (rnd() - 0.5) * 0.25) * 1.3;
      // rows: half of them under us, half over us, the seats filled from the nearest row back
      const side = i & 1, j = i >> 1, row = Math.floor(j / cols), col = j % cols;
      this.seat[i * 3] = (col - (cols - 1) / 2 + (row & 1 ? 0.5 : 0)) * 4.3;
      this.seat[i * 3 + 1] = side ? 1 : -1;
      this.seat[i * 3 + 2] = row;
    }
  }

  /** Every file the scene is made of (Scene.load). */
  load(): Promise<void> { return this.stock.load(); }

  enter(): void {
    this.seedLook = Math.floor(Math.random() * LOOKS.length);
    this.u.uSeed.value = Math.floor(Math.random() * 100);
    this.fresh = true;
  }

  resize(w: number, h: number): void {
    this.aspect = h > 0 && w > 0 ? w / h : 16 / 9;
  }

  /** How wide the big logo must be to fill `share` of the frame's width, seen from `r` at focal length `foc`. */
  private wide(share: number, r: number, foc: number): number { return share * 0.5 * this.aspect * r / foc; }

  /**
   * What this chapter wants, all of it. It keeps nothing and changes nothing: it reads the story as the scene follows it,
   * the clock, and what update() has settled for this frame (the look, a build's way round, the gears' notches).
   */
  private aim(s: Readonly<Tale>, t: number, w: Float64Array): void {
    const c = this.look, b = s.b, p = s.p;
    const again = Math.min(2, Math.max(0, s.drops - (s.chapter === 'drop' || s.chapter === 'peak' || s.chapter === 'outro' ? 1 : 0))); // the second time round it is bigger
    // the tunnel at rest: what a chapter does not say
    const sx = c[4] + c[6] * Math.sin(t * 0.23) + 0.25 * Math.sin(t * 0.71), sy = c[5] + c[7] * Math.sin(t * 0.17 + 1.3) + 0.15 * Math.sin(t * 0.53);
    w.fill(0);
    w[K.R] = 30; w[K.FOC] = c[LOOK.FOCAL]; w[K.HW] = 3.7; w[K.CORE] = 1; w[K.HAZE] = 0.65;
    w[K.BW] = c[0]; w[K.BH] = c[1]; w[K.BR] = c[2]; w[K.BS] = c[3];
    w[K.CHX] = w[K.CHY] = 3.4; w[K.CHL] = 8; w[K.YAW] = c[LOOK.YAW]; w[K.CLEAR] = 2.5; w[K.DEEP] = 9; w[K.SUN] = -0.53; w[K.SUNH] = -0.16; w[K.FACE] = 0.8; w[K.DRIVE] = 1;
    w[K.DUST] = 1; w[K.RAILS] = 1; w[K.RUNS] = 1; w[K.SHIPS] = 1; w[K.SHUT] = 1;
    switch (s.chapter) {
      case 'intro': {
        const q = p * p * (3 - 2 * p);
        w[K.R] = 66 - 30 * q; w[K.OX] = 2.2 * Math.sin(t * 0.13) * (1 - p) + sx * 0.5 * p; w[K.OY] = 1.6 + 1.2 * Math.sin(t * 0.11 + 1) * (1 - p) + sy * 0.5 * p;
        w[K.LY] = -2.2 * (1 - q); w[K.ROLL] = 0.10 * Math.sin(t * 0.07); w[K.FOC] = 1.15;
        w[K.SPACE] = 1 - 0.85 * ss(0.35, 1, p); w[K.FOG] = 0.004 + 0.026 * q; w[K.CORE] = 0.45 + 0.5 * p;
        w[K.LI] = 1; w[K.FACE] = 0.8 * p; w[K.SUNH] = -0.22 + 0.08 * p; w[K.DEEP] = 7.5; w[K.RAILS] = 0.5 * p * p; w[K.DUST] = 0.6; w[K.DRIVE] = 0.6; w[K.YAW] = c[LOOK.YAW] * p;
        break;
      }
      case 'groove':
        w[K.R] = 36 - 11 * p; w[K.WAY] = p;
        w[K.OX] = sx; w[K.OY] = sy; w[K.LX] = sx * 0.45 + 0.6 * Math.sin(t * 0.13); w[K.LY] = sy * 0.45 + 0.35 * Math.sin(t * 0.19);
        w[K.ROLL] = c[8] + c[9] * Math.sin(t * 0.11 + 0.4); w[K.FOG] = c[LOOK.FOG]; w[K.STREAM] = 1; w[K.TWIST] = c[LOOK.TWIST]; w[K.LG] = 1; w[K.SHEET] = 1;
        break;
      case 'breakdown':
        // first the whole of it, small in open space, closed all round: of the big logo only the light between the others.
        // Then we come nearer, its lamps come on, the sun comes up, and it opens on its heart
        w[K.SHUT] = s.shut;
        w[K.OUT] = 1; w[K.SPACE] = 1; w[K.MOUTH] = 7; w[K.FOG] = 0.0008; w[K.CLEAR] = 12; w[K.NEAR] = 0.85;
        w[K.PHI] = 0.75 + b * 0.024; w[K.EL] = 0.40 - 0.18 * p + 0.05 * Math.sin(b * 0.045); w[K.R] = 152 - 50 * ss(0.15, 1, p) - 8 * again;
        w[K.HW] = 13 - 7.5 * w[K.SHUT]; w[K.CHX] = 13; w[K.CHY] = 8; w[K.CHL] = 34; w[K.LAMPS] = 0.10 + 0.75 * p; w[K.SUNH] = -0.32 + 0.26 * p;
        w[K.LX] = 5 * Math.sin(b * 0.031); w[K.LY] = 2 * Math.sin(b * 0.053); w[K.ROLL] = 0.07 * Math.sin(b * 0.027); w[K.FOC] = 1.12;
        w[K.OPEN] = 4.5 * again; w[K.LB] = 1; w[K.RAILS] = 0.35; w[K.BELT] = 0.012; w[K.HEART] = 0.25 + 0.2 * p; w[K.CORE] = 0.85 - 0.6 * w[K.SHUT]; w[K.DUST] = 0.35; w[K.SHIPS] = 0.7; w[K.DRIVE] = 0.35;
        break;
      case 'build': {
        // on round it from where the orbit is, once and a bit, faster and faster, down to the axis, and in at the mouth
        const q = clamp01(p / 0.86), turnIn = Math.pow(q, 1.7), sweep = turnIn * turnIn * (3 - 2 * turnIn);
        const dive = clamp01((p - 0.62) / 0.38);
        w[K.HW] = lerp(13, 4.2, ss(0.45, 1, p)); w[K.CHX] = lerp(13, 3.4, ss(0.6, 1, p)); w[K.CHY] = lerp(8, 3.4, ss(0.6, 1, p)); w[K.CHL] = lerp(34, 8, ss(0.6, 1, p));
        w[K.LAMPS] = 0.85; w[K.NEAR] = 0.85 * (1 - ss(0.8, 1, p)); w[K.SUN] = -0.53 - 0.75 * p; w[K.SUNH] = -0.06; w[K.CLEAR] = 10 - 7 * p; w[K.OUT] = 1 - ss(0.93, 1, p); w[K.SPACE] = 1 - 0.8 * ss(0.9, 1, p); w[K.MOUTH] = 7 + 2 * p; w[K.FOG] = 0.0012 + 0.006 * ss(0.85, 1, p);
        w[K.PHI] = this.turnTo - (this.turnTo - this.turnFrom) * (1 - sweep); w[K.EL] = 0.34 * (1 - ss(0, 0.85, p));
        w[K.R] = lerp(102, 74, p) - 46 * Math.pow(dive, 2.4); w[K.ROLL] = -0.35 * Math.sin(Math.PI * ss(0.15, 0.9, p)); w[K.FOC] = lerp(1.12, 0.86, p * p);
        w[K.OPEN] = 4.5 * again * (1 - ss(0.3, 0.8, p)); w[K.LD] = 1; w[K.RAILS] = 0.35 + p; w[K.BELT] = 0.012 + 0.14 * p * p; w[K.HEART] = (0.45 + 0.9 * p) * (1 - 0.8 * ss(0.7, 0.95, p)); w[K.CORE] = 0.85 + 0.6 * p; w[K.DUST] = 0.35 + p; w[K.DRIVE] = 0.5 + 0.5 * p;
        w[K.SHUT] = 0; w[K.CALL] = p; w[K.RUNS] = 2; w[K.SHIPS] = 0.7 * (1 - ss(0.85, 1, p));
        break;
      }
      case 'drop': {
        const r = 21 + 18 * Math.exp(-2.4 * b), foc = 1.12, hw = this.wide(0.86, 21, foc);
        w[K.R] = r; w[K.FOC] = foc; w[K.HW] = hw; w[K.CORE] = 1.15; w[K.PHI] = 0.10 * Math.sin(b * 0.22); w[K.EL] = 0.05 * Math.sin(b * 0.17);
        w[K.ROLL] = 0.05 * Math.sin(b * 0.3); w[K.SPACE] = 0.25; w[K.FOG] = 0.016; w[K.HAZE] = 0.35; w[K.FACE] = 0; w[K.CHX] = hw + 0.5; w[K.CHY] = hw * 0.25 + 1.2; w[K.CHL] = 24;
        w[K.BW] = 3.6; w[K.BH] = 3; w[K.BR] = 3; w[K.STREAM] = 1; w[K.LX_] = 1; w[K.HOT] = Math.exp(-1.2 * b); w[K.YAW] = 0; w[K.DEEP] = 17;
        // from the second bar on the layers turn like gears, a notch on every beat of the music
        w[K.GEAR] = 0.15 * this.notches;
        break;
      }
      case 'peak':
        w[K.R] = 27 + 2 * Math.sin(b * 0.05); w[K.PHI] = 0.22 * Math.sin(b * 0.043); w[K.EL] = 0.07 * Math.sin(b * 0.031); w[K.ROLL] = 0.10 * Math.sin(b * 0.037);
        w[K.FOC] = 1.05; w[K.HW] = this.wide(0.42 + 0.12 * p, 27, 1.05); w[K.WAY] = p; w[K.SUN] = -0.66; w[K.SUNH] = -0.18 + 0.26 * p; w[K.SPACE] = 1; w[K.FOG] = 0.011; w[K.HAZE] = 0.5; w[K.LK] = 1; w[K.CLEAR] = 7; w[K.NEAR] = 1; w[K.RAILS] = 0; w[K.CORE] = 1.05;
        break;
      case 'outro':
        w[K.R] = 36; w[K.PHI] = 0.10 * Math.sin(b * 0.02); w[K.EL] = 0.03 + 0.02 * Math.sin(b * 0.03); w[K.OY] = 0.4; w[K.FOC] = 1.05;
        w[K.HW] = this.wide(0.30, 36, 1.05); w[K.SPACE] = 0.8; w[K.FOG] = 0.012; w[K.LO] = 1; w[K.NEAR] = 0.5; w[K.SUN] = -0.66; w[K.SUNH] = -0.10 - 0.2 * p; w[K.WAY] = p; w[K.RAILS] = 0; w[K.DUST] = 0.5; w[K.DRIVE] = 0.6; w[K.CORE] = 0.9;
        { const r = mod(s.at - SWELL_FIRST, SWELL_EVERY) / SWELL_LASTS; w[K.SWELL] = s.at < SWELL_FIRST ? 0 : ss(0, 0.2, r) * (1 - ss(0.8, 1, r)); }
        break;
    }
  }

  /**
   * The story, followed: beats run on and progress holds while a DJ loops a few beats of the chapter. True when the
   * chapter begins: another one, or this one thrown back a good part of its way (a cue).
   */
  private follow(s: Readonly<Story>, db: number): boolean {
    const T = this.tale, p = clamp01(finite(s.p, 0)), b = Math.max(0, finite(s.beatsIn, 0));
    const chapter = FORM[s.chapter] === undefined ? 'groove' : s.chapter;
    const len = s.beatsLeft === null || s.beatsLeft === undefined ? NaN : b + finite(s.beatsLeft, NaN);
    const begins = !this.fresh && (chapter !== T.chapter || p < T.p - 0.3);
    const step = this.fresh || chapter !== T.chapter ? 0 : b - T.at - db;
    T.since += db;
    if (step < -0.5 && step >= -LOOP_BEATS) { T.back = -step; T.since = 0; }
    T.jumped = Math.abs(step) > 0.5;
    T.leapt = step > 2;
    T.cued = step < -LOOP_BEATS || T.leapt || (T.back > 0 && T.since > T.back + 1);
    if (T.cued || this.fresh || chapter !== T.chapter) T.back = 0;
    T.at = b;
    if (this.fresh || begins) { T.b = b; T.p = p; }
    else {
      const loops = b < T.b - 1e-6 || b >= T.b + 2;
      T.b = loops ? T.b + db : b;
      // held; only the intro builds on meanwhile, each logo to its beat
      T.p = Math.max(p, loops && chapter === 'intro' && len > 1 ? Math.min(1, T.p + db / len) : T.p);
    }
    const shut = 1 - Math.max(ss(0.24, 0.38, T.p), ss(44, 62, T.b));      // (in the longest breakdown too it is open by beat 62)
    T.shut = this.fresh || begins ? shut : Math.max(T.shut - db / 4, Math.min(T.shut + db / 4, shut));
    T.chapter = chapter;
    T.len = len;
    T.toDrop = s.toDrop === null || s.toDrop === undefined ? Infinity : Math.max(0, finite(s.toDrop, Infinity));
    T.drops = Math.max(0, finite(s.drops, 0));
    T.vocal = clamp01(finite(s.vocal, 0));
    return begins;
  }

  /**
   * What is shown goes from what it was when the chapter began to what the chapter wants: at once on a drop, else over
   * SETTLE beats, always between the two. The camera alone flies on a little the way it was flying.
   */
  private settle(begins: boolean, db: number): void {
    const w = this.want, v = this.now, over = SETTLE[this.tale.chapter];
    if (this.fresh || (begins && over === 0)) { this.since = 1e9; this.vel.fill(0); }
    else if (begins) {
      this.held.set(v);
      this.held[K.PHI] += TAU * Math.round((w[K.PHI] - v[K.PHI]) / TAU);   // the shorter way round
      for (let i = 0; i < CAMERA; i++) this.heldV[i] = Math.max(-SWING[i], Math.min(SWING[i], this.vel[i]));
      this.since = db;                                                    // (this frame is already on its way)
    } else this.since += db;
    const u = over > 0 ? clamp01(this.since / over) : 1, e = u * u * u * (u * (6 * u - 15) + 10), on = 1 - Math.exp(-Math.min(50, this.since));
    for (let i = 0; i < K.N; i++) {
      const x = u >= 1 ? w[i] : lerp(this.held[i] + (i < CAMERA ? this.heldV[i] * on : 0), w[i], e);
      if (db > 1e-4 && i < CAMERA) { const d = x - v[i]; this.vel[i] = this.fresh ? 0 : (i === K.PHI ? d - TAU * Math.round(d / TAU) : d) / db; }
      v[i] = x;
    }
  }

  update(f: Frame): void {
    const a = f.audio;
    const dt = Math.max(0, Math.min(0.25, finite(f.dt, 0)));
    const t = finite(f.t, 0);
    const s = f.story || STORY_AT_REST;
    const bpm = a ? Math.max(0, Math.min(400, finite(a.bpm, 126))) : 126;
    const inten = a ? clamp01(finite(a.intensity, 0.6)) : 0.6;
    // beats runs free and only ever says that a beat has come; what has its place in a bar or a phrase counts on `count`,
    // which a drop sets to its downbeat
    const beats = a ? finite(a.beatPos, finite(f.beats, 0)) : finite(f.beats, 0);
    const phase = a ? clamp01(finite(a.beatPhase, beats - Math.floor(beats))) : beats - Math.floor(beats);
    const count = (a ? finite(a.beatIndex, Math.floor(beats)) : Math.floor(beats)) + phase;
    const kick = a ? clamp01(finite(a.kick, 0)) * inten : 0;
    const db = dt * bpm / 60;

    // The first frame of a visit, also of one that comes without enter(): nothing of the last visit is left
    if (t < this.lastT - 1e-3 || (s.entered && s.from === null)) this.fresh = true;
    this.lastT = t;
    if (this.fresh) { this.envRot = this.envTarget = 0; this.hush = 1; this.belt = 0; this.bars = count / 4; this.aloft = 0; }

    // ---- the look of the tunnel: another one each phrase, over a couple of beats ----
    const variant = Math.floor(finite(f.variant, 0));
    const goal = LOOK_VECS[mod(variant + this.seedLook, LOOKS.length)];
    const glide = 1 - Math.exp(-dt * 1.6);
    if (this.fresh) this.look.set(goal);
    else for (let i = 0; i < NLOOK; i++) this.look[i] += (goal[i] - this.look[i]) * glide;

    // ---- the story ----
    const T = this.tale, begins = this.follow(s, db);
    if (T.chapter === 'build' && (this.fresh || begins)) {
      this.turnFrom = this.fresh ? -2.5 * Math.PI : this.now[K.PHI];
      this.turnTo = TAU * Math.ceil(this.turnFrom / TAU + 0.8);
    }
    // every notch falls on the music's beat, the first one too: on the next whole beat once the drop's first bar is over,
    // wherever between two of them the drop was heard
    if (this.fresh || begins || T.chapter !== 'drop' || T.b < 4) this.notchFrom = Math.floor(beats) + 1;
    this.notches = Math.max(0, Math.floor(beats) + 1 - Math.pow(1 - phase, 3) - this.notchFrom);
    this.aim(T, t, this.want);
    const form = FORM[T.chapter];
    if (this.fresh) { this.form = form; this.flown = 1e9; this.scroll = Math.round(finite(f.travel, 0)); this.lastBeats = beats; }
    else if (form !== this.form || (begins && form === Form.Site) || (T.cued && form === Form.Flock)) this.takeOff(form, T.chapter === 'drop' ? 1e9 : db);
    else this.flown += db;
    this.settle(begins || T.leapt, db);     // (a cue forward leaps in the chapter's progress, and all that hangs on it: the camera, the sun)
    const v = this.now;
    const dark = T.chapter === 'build' ? ss(0, 1.2, T.toDrop) : 1;
    this.belt += db * v[K.BELT];
    this.aloft += db;
    // the flock parts round the big logo, but for the phrases in which it winds round it: one bar before it, one behind
    const verse = this.bars / 4, winds = mod(Math.floor(verse), 3) === 0 && verse - Math.floor(verse) > 0.2;
    const parts = form === Form.Flock && !(winds && this.flown > FLY + LATE) ? 1 : 0;
    const loose = form === Form.Flock || this.flown < FLY + LATE ? 1 : 0;     // (on their way to any formation, too)
    const near = (is: number, to: number): number => this.fresh ? to : is < to ? Math.min(to, is + db / 1.5) : Math.max(to, is - db / 1.5);
    this.part = near(this.part, parts); this.loose = near(this.loose, loose);
    // (after a cue it may be wanted all at once: it comes and goes in a few beats, from the place it would have by then. One
    // that is under way as the track jumps rolls on and sinks first)
    const due = mod(T.at - SWELL_FIRST, SWELL_EVERY);
    if (T.jumped && Math.abs(this.roll - due) > 0.5) this.ebbs = true;
    const swell = this.ebbs ? 0 : this.want[K.SWELL];
    this.swell = this.fresh ? swell : Math.max(this.swell - 0.35 * db, Math.min(this.swell + 0.35 * db, swell));
    if (this.fresh || this.swell <= 1e-4) { this.roll = due; this.ebbs = false; } else this.roll += db;
    this.hush = T.chapter === 'drop' ? 1 : Math.min(dark, this.hush + 3 * db);

    // ---- the flight: a layer a beat, and a layer goes by on the beat ----
    const step = Math.max(0, Math.min(4 * db + 1e-6, beats - this.lastBeats));
    this.lastBeats = beats;
    const speed = v[K.STREAM] * (1 - ss(0.05, 0.3, v[K.OUT]));      // seen from outside it stands still
    let ahead = this.scroll - beats; ahead -= Math.round(ahead);   // out of step with the music by this much of a layer
    this.scroll += step * speed - ahead * Math.min(1, step * 0.12) * speed;
    if (this.scroll > SCROLL_WRAP) { this.scroll -= SCROLL_WRAP; this.door += SCROLL_WRAP; }
    this.hangDoor(count, begins);
    // the flock turns on the bar line: its clock is never set, it closes up to the music's
    if (form !== Form.Flock) { if (begins) this.bars = count / 4; }
    else if (this.fresh || this.flown <= db) this.bars = T.at / 4 + 4;     // (as they leave for it, also after a cue: it winds round the big logo in the peak's third phrase, and every third after it)
    let late = count / 4 - this.bars; late -= Math.round(late);
    this.bars += step / 4 * (1 + Math.max(-0.5, Math.min(0.5, late * 3)));

    // ---- its own exit or entrance: how much is gone (0 while none plays: then nothing below moves) ----
    const gone = !f.own ? 0 : clamp01(f.exit > 0 ? finite(f.exit, 0) : 1 - finite(f.arrive, 1));
    const slam = f.own === true && f.moment === 'drop';
    // far enough for the whole of any formation: the belt round the crystal, the far end of the flock's spiral, the last of the rows
    const reach = Math.max(90, v[K.R] + 62 + 44 * v[K.OUT] + 42 * v[K.LK] + 150 * v[K.LO]);
    const ge = slam ? gone * DROP_FROM : (Math.exp(FRONT_K * gone) - 1) / (Math.exp(FRONT_K) - 1);
    const front = FRONT_REST + (reach - FRONT_REST) * ge;
    const hurl = slam ? gone * gone : 0;

    this.film(v, kick, HURL * hurl);
    earthUnder(FAR * (1 - Math.exp(-this.aloft * PACE / FAR)) - BEHIND, this.u.uEarth.value);   // the Earth turns away under the station
    this.paint(f, v, { count, phase, kick, inten, gone, front, dt, onKick: !!(a && a.onKick) });
    this.place(v, { db, beats, count, phase, kick, front, t, shove: (1 - Math.pow(1 - phase, 3) - phase) * inten * speed, bar: finite(a ? a.barPhase : 0, 0) });
    this.fresh = false;
  }

  /**
   * The next door of a groove is chosen while its layers are still behind the big logo, where nothing of it is seen: its
   * last layer is open on the first beat of a phrase. None that would still be shut when the groove ends.
   */
  private hangDoor(count: number, begins: boolean): void {
    const T = this.tale, at = (layer: number): number => (layer + this.scroll + 0.5) * CZ - ZH;
    // (one that has not come out from behind the big logo as the track jumps is chosen anew)
    if (this.fresh || at(this.door) > this.eye.z + CZ || (T.jumped && at(this.door + DOOR - 1) < 1)) this.door = NaN;
    if (T.chapter !== 'groove' || begins || !isNaN(this.door) || this.now[K.STREAM] < 0.999) return;     // (first the flight is up to its speed, or the door comes late)
    const next = DOOR_FIRST + DOOR_EVERY * Math.max(0, Math.ceil((T.at + 9 - DOOR_FIRST) / DOOR_EVERY));
    const wait = 4 * Math.round((count + next - T.at) / 4) - count;           // on a bar line of the music
    if (wait < 9 || wait > 14 || next > T.len - 4) return;
    const then = Math.round(this.scroll + wait);
    this.door = Math.round((this.now[K.R] - DOOR_OPENS + ZH) / CZ - 0.5) - then;
    this.doorZ = (this.door + then - 0.5) * CZ - ZH;                         // (the last of it a beat before, so that nothing is left of it on the first beat)
  }

  /** The logos leave for another formation: each remembers where it is and how it flies. */
  private takeOff(form: Form, flown: number): void {
    this.form = form;
    this.flown = flown;
    if (flown > 1e8) return;
    this.from.set(this.home); this.fromQ.set(this.rot); this.fromS.set(this.homeS); this.fromL.set(this.homeL);
    this.fromV.set(this.pace);
  }

  /** The camera, from its numbers. */
  private film(v: Float64Array, kick: number, back: number): void {
    const e = this.eye, r = v[K.R] + back, sp = Math.sin(v[K.PHI]), cp = Math.cos(v[K.PHI]), se = Math.sin(v[K.EL]), ce = Math.cos(v[K.EL]);
    // out along its line from the big logo; right and up across that line
    const rx = cp, rz = -sp, ux = -sp * se, uy = ce, uz = -cp * se;
    e.x = sp * ce * r + rx * v[K.OX] + ux * v[K.OY];
    e.y = se * r + uy * v[K.OY];
    e.z = cp * ce * r + rz * v[K.OX] + uz * v[K.OY];
    const tx = rx * v[K.LX] + ux * v[K.LY], ty = uy * v[K.LY], tz = rz * v[K.LX] + uz * v[K.LY];
    e.f.set(tx - e.x, ty - e.y, tz - e.z).normalize();
    const ro = v[K.ROLL], cr = Math.cos(ro), sr = Math.sin(ro);
    e.u.set(ux * cr + rx * sr, uy * cr, uz * cr + rz * sr);
    e.r.crossVectors(e.f, e.u).normalize();
    e.u.crossVectors(e.r, e.f).normalize();
    const foc = v[K.FOC] * (1 - 0.04 * kick);
    e.ty = 0.5 / foc; e.tx = e.ty * this.aspect;
    this.camera.position.set(e.x, e.y, e.z);
    this.basis.makeBasis(e.r, e.u, e.f.clone().negate());
    this.camera.quaternion.setFromRotationMatrix(this.basis);
    this.camera.fov = 2 * Math.atan(e.ty) * 180 / Math.PI;
    this.camera.aspect = this.aspect;
    this.camera.updateProjectionMatrix();
    this.u.uCam.value.set(e.x, e.y, e.z);
    this.u.uCamM.value.set(e.r.x, e.u.x, -e.f.x, e.r.y, e.u.y, -e.f.y, e.r.z, e.u.z, -e.f.z);
    this.u.uFocal.value = foc;
  }

  /** Everything the shaders ask for: the air, the colours, the big logo's light. */
  private paint(f: Frame, v: Float64Array, m: { count: number; phase: number; kick: number; inten: number; gone: number; front: number; dt: number; onKick: boolean }): void {
    const u = this.u, c = this.look, left = 1 - m.gone, T = this.tale, b = T.b, hush = this.hush;
    u.uBore.value.set(v[K.BW] + 0.45 * m.kick, v[K.BH] + 0.45 * m.kick, v[K.BR], Math.max(0.5, v[K.BS]));
    u.uChamb.value.set(v[K.CHX], v[K.CHY], Math.max(1, v[K.CHL]), v[K.MOUTH]);
    u.uAir.value.set(v[K.FOG], v[K.SPACE] * (1 - 0.6 * m.gone), v[K.HAZE], v[K.DRIVE]);
    const flare = Math.exp(-m.phase * 4) * m.inten * (1 - 0.75 * v[K.LB]);
    const pop = T.chapter === 'drop' ? 1 + 0.14 * Math.exp(-b * 3) * Math.cos(b * 9) : 1; // it lands, and rings
    u.uTurn.value = Math.atan2(Math.sin(v[K.PHI]), Math.cos(v[K.PHI])) * ss(0.3, 0.7, v[K.OUT]);
    u.uHero.value.set(v[K.HW] * (1 + 0.5 * m.gone * v[K.OUT]) * pop * (1 + 0.02 * m.kick), v[K.CORE] * (0.25 + 0.75 * hush), flare, v[K.SHEET]);
    u.uGone.value.set(m.front, FRONT_BAND, FRONT_JIT, m.gone);
    u.uRails.value = v[K.RAILS] * left;
    u.uTwist.value = v[K.TWIST];
    u.uCall.value = v[K.CALL];
    u.uDay.value = 1 - 0.85 * v[K.CALL];
    u.uPulse.value.set((0.7 + 1.5 * m.inten) * hush * (1 - 0.75 * v[K.LB]), v[K.RUNS]);
    u.uGlow.value.set((0.06 + 0.09 * m.kick) * (1 - 0.8 * v[K.SPACE]) * (1 - 0.6 * v[K.LX_]) * hush, (0.10 + 0.32 * m.kick) * hush * (1 - 0.7 * v[K.OUT]), v[K.HEART] * hush * left * (0.7 + 0.3 * m.kick), 0.23);
    // shut, the crystal's heart is a glow that breathes: once we are outside (on the way out every gap we pass would flash it at us)
    u.uGlow.value.z += v[K.SHUT] * v[K.LB] * ss(0.8, 1, v[K.OUT]) * (0.55 + 0.25 * Math.sin(this.aloft * Math.PI / 8)) * hush * left;
    u.uDust.value.set(this.scroll * CZ % 60, v[K.DUST] * (0.5 + 0.6 * m.kick), 1);
    u.uEcho.value = 0.26 + 0.12 * m.kick;
    u.uBang.value = T.chapter === 'drop' ? 1.2 * Math.exp(-b * 4) : 0;
    this.bang.visible = u.uBang.value > 0.003;
    this.heart.visible = u.uGlow.value.z > 0.002;
    u.uGird.value = ss(0.5, 1, v[K.OUT]) * left * (0.15 + 0.85 * hush);
    this.lamps.visible = u.uGird.value > 0.002;
    u.uEight.value = mod(m.count / 8, 1);
    u.uShips.value.set(u.uGird.value * v[K.SHIPS], v[K.LG] * left * (1 - v[K.OUT]), u.uEight.value, 0.16);
    this.ships.visible = u.uShips.value.x + u.uShips.value.y > 0.002;
    this.rails.visible = u.uRails.value > 0.002 || this.lamps.visible;

    // the studio lights drift, and swing round on every kick
    if (m.onKick) this.envTarget += 0.55 * Math.max(0.3, m.inten);
    this.envTarget += m.dt * 0.08;
    this.envRot += (this.envTarget - this.envRot) * (1 - Math.exp(-m.dt * 7));
    if (this.envTarget > 100) { this.envTarget -= 32 * Math.PI; this.envRot -= 32 * Math.PI; }
    u.uEnvRot.value = this.envRot;

    // the light sheet: from the big logo to us, once a bar, and it is at us on the downbeat
    const bar = f.audio ? clamp01(finite(f.audio.barPhase, 0)) : 0;
    const zs = this.eye.z * bar;
    u.uSheet.value.set(zs, v[K.SHEET] * (0.35 + 0.65 * m.inten) * ss(0, 0.06, bar) * left);
    this.sheet.visible = u.uSheet.value.y > 0.003;

    if (f.colors) {
      this.route(u.uRimCol.value, f, c, LOOK.RIM);
      this.route(u.uHeroCol.value, f, c, LOOK.HERO);
      this.route(u.uFogCol.value, f, c, LOOK.FOGC);
      this.route(u.uFaceCol.value, f, c, LOOK.FACE);
      const grand = clamp01(v[K.LX_] + 0.8 * v[K.LK] + 0.6 * v[K.LO]);
      u.uHeroCol.value.lerp(f.colors.a, grand);
      u.uRimCol.value.lerp(f.colors.b, grand);
      // a pale palette's big logo takes some of its second colour, or it is only white; a dark colour is lifted, or it is lost on black
      const hc = u.uHeroCol.value as THREE.Color, hi = Math.max(hc.r, hc.g, hc.b, 1e-6);
      hc.lerp(f.colors.b, 0.30 * grand * Math.min(hc.r, hc.g, hc.b) / hi);
      for (const c2 of [u.uRimCol.value as THREE.Color, hc]) {
        const low = clamp01((0.24 - luma(c2)) / 0.24);
        c2.lerp(f.colors.a, 0.35 * low).multiplyScalar(1 + 0.8 * low);
      }
    }
    const pale = ss(0.45, 0.9, luma(u.uHeroCol.value as THREE.Color));
    u.uHalo.value = (1 - 0.75 * v[K.LX_] - 0.45 * v[K.LK] - 0.3 * v[K.LO] - 0.4 * v[K.OUT]) * (1 - 0.35 * pale);   // large, it needs no halo to be seen
    u.uEchoes.value = Math.max(0, 1 - 0.8 * v[K.LX_] - 0.7 * v[K.LK] - v[K.LO] - v[K.OUT]);
    const az = v[K.SUN];
    u.uSun.value.set(Math.sin(az), v[K.SUNH], -Math.cos(az)).normalize();
    this.bloom = 1 - 0.45 * v[K.LX_] - 0.15 * v[K.LK];
    // small bright letters on black: the page's colour split would tear them into three. On the drop it is part of the hit
    this.split = 0.05 + 0.55 * v[K.LX_] * v[K.HOT];
  }

  /** The palette's three live colours, mixed by the weights at c[i..i+2]. */
  private route(out: THREE.Color, f: Frame, c: Float64Array, i: number): void {
    const a = f.colors.a, b = f.colors.b, d = f.colors.c;
    out.setRGB(a.r * c[i] + b.r * c[i + 1] + d.r * c[i + 2], a.g * c[i] + b.g * c[i + 1] + d.g * c[i + 2], a.b * c[i] + b.b * c[i + 1] + d.b * c[i + 2]);
  }

  /** The flocks' way points: a new heading every bar. */
  private wayPoint(flock: number, n: number, o: number): void {
    const h = DICE[(mod(n, 4096) * 3 + flock * 1001) & (DICE_N - 1)], g = DICE[(mod(n, 4096) * 3 + 1 + flock * 1001) & (DICE_N - 1)];
    const side = (mod(n, 2) ? 1 : -1) * (flock === 2 ? -1 : 1), high = Math.sin(n * 2.6 + 0.7 + (flock === 2 ? 3 : 0));
    this.way[o] = side * (15 + 9 * g + 4 * flock);
    this.way[o + 1] = high * 8 + (h - 0.5) * 4;
    this.way[o + 2] = -14 + 16 * Math.cos(n * 1.7 + flock * 0.6);
  }

  /** Every logo's place, turn, size and light, and the two draws' lists of them. */
  private place(v: Float64Array, m: { db: number; beats: number; count: number; phase: number; kick: number; front: number; t: number; shove: number; bar: number }): void {
    const { pos, rot, size, lit, h1, h2, h3, h4, blob, lag, seat, from, fromV, fromQ, fromS, fromL, home, homeS, homeL, pace } = this;
    const e = this.eye, ex = e.x, ey = e.y, ez = e.z, fx = e.f.x, fy = e.f.y, fz = e.f.z, rx = e.r.x, ry = e.r.y, rz = e.r.z, ux = e.u.x, uy = e.u.y, uz = e.u.z;
    const T = this.tale, b = T.b, p = T.p, t = m.t, phase = m.phase, kick = m.kick, beat = Math.round(m.count - phase), hush = this.hush;
    const out = v[K.OUT], drive = v[K.DRIVE], gear = v[K.GEAR], belt = this.belt;
    // the crystal's chapters share its light between them (what is left of the flock's or the rows' share comes with the logos)
    const all = v[K.LI] + v[K.LG] + v[K.LB] + v[K.LD] + v[K.LX_], one = all > 1e-3 ? 1 / all : 0;
    const wI = v[K.LI] * one, wG = v[K.LG] * one, wB = v[K.LB] * one, wD = v[K.LD] * one, wX = v[K.LX_] * one;
    const call = v[K.CALL], hot = v[K.HOT];
    const flying = this.flown < FLY + LATE;
    const site = this.form === Form.Site, crystal = site || this.form === Form.Crystal, flock = this.form === Form.Flock;
    const HW = this.u.uHero.value.x, hero = HW * 1.06, heroY = HW * 0.27;
    // ---- the layers ----
    const S = (this.scroll + m.shove) * CZ;
    for (let k = 0; k < NL; k++) {
      const turnN = Math.floor((k * CZ + S) / PER);
      this.lz[k] = k * CZ + S - turnN * PER - ZH + CZ / 2;
      this.ln[k] = k - NL * turnN;
      this.lid[k] = mod(this.ln[k], 64);
    }
    const inside = 1 - out;
    // the bore, as sdBore() in the shader
    const bw = v[K.BW] + 0.45 * kick, bh = v[K.BH] + 0.45 * kick, br = v[K.BR], soft = Math.max(0.5, v[K.BS]);
    const chx = v[K.CHX], chy = v[K.CHY], chl = Math.max(1, v[K.CHL]), mouth = v[K.MOUTH];
    const yaw = v[K.YAW], cyaw = Math.cos(yaw / 2), syaw = Math.sin(yaw / 2);
    // ---- the intro: how much is built, and how fast (a beat) ----
    const rate = Math.max(1 / 2000, isFinite(T.len) && T.len > 1 ? 1 / T.len : b > 1 ? p / b : 1 / 16);
    // ---- the flock ----
    const tau = this.bars, bar0 = Math.floor(tau), barF = tau - bar0;
    if (flock) for (let g = 0; g < 3; g++) for (let n = 0; n < 6; n++) this.wayPoint(g, bar0 - 3 + n, (g * 6 + n) * 3);
    // a third of the flock leads, another third each phrase
    const verse = Math.floor(m.count / 16), leadNow = mod(verse, 3), leadWas = mod(verse - 1, 3), leadIn = ss(0, 2, m.count - verse * 16);
    const phrase = Math.floor(tau / 4), phraseF = tau / 4 - phrase, wayNow = mod(phrase, 3), wayWas = mod(phrase - 1, 3);
    const tip = 0.50 * Math.cos(Math.PI * (bar0 + ss(0, 0.35, barF))), tipC = Math.cos(tip), tipS = Math.sin(tip);   // the wheel's tilt: over to the other side
    const swell = this.swell, rollZ = -75 + 5 * this.roll;
    const sheetZ = ez * m.bar, sheetK = v[K.SHEET];
    const beltC = Math.cos(0.10), beltS = Math.sin(0.10);
    const perBeat = m.db > 1e-3 ? 1 / m.db : 0, blend = this.fresh || m.db <= 1e-3 ? 0 : 1 - Math.exp(-m.db * 4);
    if (this.fresh) pace.fill(0);
    const part = this.part, loose = this.loose, clear = v[K.CLEAR], deepest = v[K.DEEP] + 60 * ss(0.4, 0.95, out), window = ss(0, 0.3, out) * (1 - v[K.SHUT]), nearFade = v[K.NEAR], open = v[K.OPEN], twist = v[K.TWIST], facing = v[K.FACE] * (1 - ss(0.1, 0.5, out)), lamps = v[K.LAMPS], far01 = v[K.WAY];
    const NB = this.near, FB = this.far;
    let nn = 0, nf = 0;

    // the nearest layers first: what they hide is not worked out
    const order = this.order;
    for (let k = 0; k < NL; k++) order[k] = k;
    order.sort((j, k) => (this.lz[k] - this.lz[j]) * (fz < 0 ? 1 : -1));
    for (let n = 0; n < NL; n++) {
      const k = order[n];
      let i = k * NX * NY;
      const z0 = this.lz[k], id = this.lid[k], odd = k & 1;
      const shift = (odd ? CX / 2 : 0) + fsin(id * 1.7 + t * 0.21) * 0.6 * inside;
      const az0 = z0 < 0 ? -z0 : z0;
      const fl = 1 - ss(0, chl, az0), mo = mouth * ss(ZH * 0.55, ZH, az0);
      // a door closes across the tunnel once it is past the big logo, and opens before it is at us
      const nth = this.ln[k] - this.door;
      const shut = nth >= 0 && nth < DOOR ? v[K.LG] * ss(1, DOOR_SHUTS, z0) * (1 - ss(this.doorZ - DOOR_OPENS, this.doorZ, z0)) : 0;
      const hx = lerp(bw + chx * fl + mo, -3, shut), hy = lerp(bh + chy * fl + mo, -3, shut), hr = Math.min(br + Math.min(chx, chy) * fl + mo, hx, hy);
      const ends = lerp(ss(0, 7, ZH - az0), 1, ss(0.3, 0.6, out));      // while they stream past, the layers grow in and out at the two ends
      const ga = gear * (odd ? 1 : -1) + twist * z0, gc = Math.cos(ga), gs = Math.sin(ga);
      const runS = az0 / ZH, run = Math.exp(-Math.max(0, runS - (1 - phase)) * 9) * (runS >= 1 - phase ? 1 : 0); // the light on the rails goes by
      const behind = sheetZ - z0, sheet = sheetK * (behind > 0 ? Math.exp(-behind * 0.45) : Math.exp(behind * 3)) * (1 - 0.8 * shut);   // (a door is across the whole picture: it does not light up at once)
      for (let iy = 0; iy < NY; iy++) {
        const y0 = (iy - (NY - 1) / 2) * CY + (odd ? CY / 2 * shut : 0);
        for (let ix = 0; ix < NX; ix++, i++) {
          const a1 = h1[i], a2 = h2[i], a3 = h3[i], a4 = h4[i];
          let x: number, y: number, z: number, qx = 0, qy = 0, qz = 0, qw = 1, sc = 1;
          let L = 0, F = 0, tint = a2 < 0.2 ? 0.6 : 0, dim = 1, ends2 = 1;
          if (crystal) {
            const x0 = (ix - (NX - 1) / 2) * CX + shift;
            x = x0 * gc - y0 * gs; y = x0 * gs + y0 * gc; z = z0;
            // ---- the wall it stands in ----
            const dx = (x < 0 ? -x : x) - hx + hr, dy = (y < 0 ? -y : y) - hy + hr;
            const mx = dx > 0 ? dx : 0, my = dy > 0 ? dy : 0, mxy = dx > dy ? dx : dy;
            const d = Math.sqrt(mx * mx + my * my) + (mxy < 0 ? mxy : 0) - hr;
            sc = d <= 0 ? 0 : d >= soft ? 1 : d / soft; sc = sc * sc * (3 - 2 * sc) * ends;
            if (a1 < 0.06) sc *= out;                        // a wall has gaps
            if (d > deepest) sc *= 1 - ss(deepest, deepest + 3, d);   // nobody sees that deep into the walls
            const wall = lerp(Math.exp(-(d > 0 ? d : 0) * 0.5), 0.5, shut);
            dim = wall;
            sc *= 1 + 0.42 * shut;
            // ---- its turn: the walls look into the tunnel and at us ----
            qy = syaw; qw = cyaw;
            if (inside > 0.02 && a1 < 0.4) {                 // some spin once round their vertical axis, in a sweep every two bars
              const ang = Math.atan2(y0, x0 + 1e-3) / TAU + 0.5;
              const ph = mod(m.count - 3.5 - ang * 3 - a1 * 1.5, 8);
              if (ph < 1.6) { const h = Math.PI * ss(0, 1.6, ph), c = Math.cos(h), n = Math.sin(h); qw = c * cyaw - n * syaw; qy = n * cyaw + c * syaw; }
            }
            if (facing > 0.01) {
              const len = Math.sqrt(mx * mx + my * my), k3 = facing * 0.80 * (1 - shut), gx = len > 1e-3 ? mx / len : dx > dy ? 1 : 0, gy = len > 1e-3 ? my / len : dx > dy ? 0 : 1;
              // the shortest turn from us to the axis: about (-ny, nx, 0)
              const nx = (x < 0 ? gx : -gx) * k3, ny = (y < 0 ? gy : -gy) * k3 * 0.75, w1 = 1 + Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)), l1 = 1 / Math.sqrt(nx * nx + ny * ny + w1 * w1);
              const ax = -ny * l1, ay = nx * l1, aw = w1 * l1, cy2 = qy, cw = qw;
              qx = ax * cw; qy = ay * cw + aw * cy2; qz = ax * cy2; qw = aw * cw - ay * cy2;
            }
            let path = 0;
            if (out > 0.3) {
              // ---- seen from outside: cut like a gem, every logo looks out of its facet; the corners are a belt round it ----
              const gx = (ix - (NX - 1) / 2) * CX + (odd ? CX / 2 : 0), px = gx < 0 ? -gx : gx, py = y0 < 0 ? -y0 : y0, pz = az0;
              let best = 1e9, j = 0;
              for (let n = 0; n < 7; n++) { const P = FACETS[n], h = P[3] - P[0] * px - P[1] * py - P[2] * pz; if (h < best) { best = h; j = n; } }
              const o = clamp01((out - 0.3) / 0.7 * 1.6 - a2 * 0.6), oo = o * o * (3 - 2 * o);
              const q = (j * 8 + (gx < 0 ? 1 : 0) + (y0 < 0 ? 2 : 0) + (z0 < 0 ? 4 : 0)) * 4;
              let bx = FACET_Q[q], by = FACET_Q[q + 1], bz = FACET_Q[q + 2], bq = FACET_Q[q + 3];
              if (best < 0) { // outside the cut: a belt of them round the crystal
                const w = a1 * TAU + belt * (1.4 - 0.6 * a2), rr = lerp(72 + 22 * Math.sqrt(a2), 40, ss(0, 0.55, call)), bh2 = (a3 - 0.5) * 2.4;
                const cx = Math.cos(w) * rr, cz = Math.sin(w) * rr;
                x = lerp(x, cx * beltC - bh2 * beltS, oo); y = lerp(y, cx * beltS + bh2 * beltC, oo); z = lerp(z, cz, oo);
                sc = lerp(sc, a4 < 0.36 ? (0.35 + 0.8 * a4) * ends : 0, oo) * (1 - ss(0.25, 0.55, call));   // (a build draws it in, and it is gone before it could cross the heart)
                const tu = t * (0.2 + 0.6 * a3) + a4 * TAU; bx = Math.sin(tu) * 0.25; by = Math.sin(w * 0.5 + 0.8); bz = 0; bq = Math.cos(w * 0.5 + 0.8);
                dim = lerp(dim, 0.22, oo); path = 1;
              } else {
                if (open > 0) {
                  const P = FACETS[j], away = open * oo * (0.75 + 0.25 * fsin(t * 0.5 + j * 1.9 + (gx < 0 ? 1 : 0) + (z0 < 0 ? 2 : 0)));
                  x += (gx < 0 ? -away : away) * P[0]; y += (y0 < 0 ? -away : away) * P[1]; z += (z0 < 0 ? -away : away) * P[2];
                }
                // a shell, hollow round the lining of the tunnel, so the light of its heart shows through
                sc *= lerp(1, best < 2.6 ? 1.38 : Math.max(1 - ss(4.5, 6.5, best), (1 - ss(2.5, 4.5, d)) * ss(18, 32, az0)), oo);
                dim = lerp(dim, Math.exp(-best * 0.13), oo);
                path = clamp01(WAY_FACE * Math.max(px / WAY_X, py / WAY_Y) + (1 - WAY_FACE) * (ZH - z) / PER);   // the way over its faces to the mouth: 0 there, 1 at the far end
              }
              const dot = qx * bx + qy * by + qz * bz + qw * bq < 0 ? -1 : 1;
              qx += (bx * dot - qx) * oo; qy += (by * dot - qy) * oo; qz += (bz * dot - qz) * oo; qw += (bq * dot - qw) * oo;
              const ql = 1 / Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw); qx *= ql; qy *= ql; qz *= ql; qw *= ql;
            }
            // ---- the intro: it flies in and clicks home on a beat, layer by layer from the big logo out ----
            let click = 0;
            if (site) {
              const gx = (ix - (NX - 1) / 2) * CX;
              const turnOf = 0.03 + 0.93 * (0.62 * az0 / ZH + 0.20 * Math.min(1, Math.sqrt(gx * gx + y0 * y0) / 45) + 0.18 * a3);
              const wait = Math.ceil(m.beats + (turnOf - p) / rate - 1e-4) - m.beats;  // beats until it clicks home, on a beat
              if (wait > 0) {
                const u = clamp01(1 - wait / 3.5), c = u * u * u, free = a4 < 0.006;       // a few hang there from the start
                const w = a1 * TAU, rr = (free ? 9 + 22 * a2 : 26 + 20 * a2) * (1 - c);
                if (free) {
                  x = lerp(Math.cos(w) * (7 + 22 * a2) + Math.sin(t * 0.1 + w) * 0.8, x, c); y = lerp(Math.sin(w) * (3 + 11 * a2) + Math.sin(t * 0.13 + a3 * 9) * 0.6, y, c); z = lerp((a3 * 2 - 0.9) * 30, z, c);
                } else { x += Math.cos(w) * rr; y += Math.sin(w) * rr * 0.6; z += (a3 - 0.3) * 30 * (1 - c); }
                const tu = (1 - c) * (a2 * 4 - 2 + (free ? t * 0.25 * (a3 - 0.5) : 0)), tv = (1 - c) * (a3 * 3 - 1.5);
                const s1 = Math.sin(tu), c1 = Math.cos(tu), s2 = Math.sin(tv), c2 = Math.cos(tv);
                qx = c1 * s2; qy = s1 * c2 + qy * c; qz = -s1 * s2; qw = c1 * c2;
                const ql = 1 / Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw); qx *= ql; qy *= ql; qz *= ql; qw *= ql;
                sc = free ? Math.max(sc, 1 - c) * lerp(0.8 + 0.5 * a1, 1, c) : sc * ss(0, 0.5, u);
                dim = lerp(1, dim, c);
              } else click = Math.exp(wait * 1.1) * (wait > -8 ? 1 : 0);
            }
            // ---- its light, chapter by chapter ----
            if (wI > 0.003) { L += wI * ((0.22 + 0.25 * kick) * wall + 1.7 * click * (0.15 + 0.85 * wall)); F += wI * click * 0.7 * wall; }
            if (wG > 0.003) {
              const blink = DICE[(i * 7 + beat * 131) & (DICE_N - 1)] > 0.965 ? Math.exp(-phase * 3) * (1 - 0.8 * shut) : 0;
              const by2 = lerp(0.55 + 1.0 * (1 - ss(5, 26, ez - z0)) + 0.35 * far01, 0.6, shut);      // brighter as they come by (but not a door: it is all over the picture), and the nearer we are to the end
              L += wG * by2 * ((0.55 + 2.0 * kick * drive) * (0.05 + 0.95 * wall) + (run * 2.2 + sheet * 1.8) * (0.2 + 0.8 * wall));
              F += wG * by2 * ((0.04 + 0.24 * kick * drive) * wall + blink * 1.2 + sheet * 0.35 * wall + run * 0.25 * wall);
              if (blink > 0) tint = lerp(tint, 1, blink * wG);
            }
            if (wB > 0.003 || wD > 0.003) {
              const deep = dim;
              if (wB > 0.003) {
                const sn = fsin(t * (0.7 + 1.5 * a3) + a4 * 40), lamp = sn > 0 ? sn * sn * sn * sn * sn * sn * clamp01((lamps - a1) * 12) : 0;
                const w = 0.5 + 0.5 * fsin(x * 0.055 + y * 0.09 - z * 0.05 + t * 0.55), ww = w * w * w * w;
                L += wB * deep * (0.05 + 1.3 * inside + 2.0 * lamp + (0.35 + 0.7 * lamps) * ww + 0.7 * T.vocal * a2); F += wB * deep * (0.95 * lamp + 0.22 * ww);
                if (a2 < 0.35 + 0.3 * Math.min(1, T.drops)) tint = lerp(tint, 1, wB);
              }
              if (wD > 0.003) {
                // every light runs over the crystal to the mouth we will dive into; behind it the crystal goes dark
                const ph = mod(path * (1.5 + call) + phase, 1), band = Math.pow(1 - ph, 5);
                const left = 1 - ss(1.1 - 1.15 * call, 1.35 - 1.15 * call, path + 0.2 * a3);
                L += wD * deep * hush * (0.06 * left + band * (1.2 + 2.8 * call) * Math.max(left, 0.04) + Math.exp(-path * 7) * 1.8 * call);
                F += wD * deep * hush * (band * (0.35 + 0.9 * call) * left + Math.exp(-path * 7) * 0.9 * call);
                tint = lerp(tint, Math.max(tint, Math.exp(-path * 3)), wD);
              }
            }
            if (wX > 0.003) {
              // all of them at once; then a wave out from the big logo on every beat
              const rr = Math.sqrt(x * x + y * y + z * z) / 60, w = Math.exp(-Math.abs(rr - phase * 1.15) * 9) * (1 - phase * 0.6);
              L += wX * (0.7 + 0.8 * hot + 1.5 * w); F += wX * (0.10 + 0.22 * a3 + 0.45 * hot + 0.7 * w); dim = lerp(dim, Math.max(dim, 0.25), wX);
              if (a2 < 0.33 || ((id + beat) & 3) === 0) tint = lerp(tint, 1, wX);
            }
          } else if (flock) {
            // ---- a flock of birds ----
            const g = i % 3, j3 = i * 3, bx = blob[j3], by = blob[j3 + 1], bz = blob[j3 + 2], br2 = 1 + 0.10 * kick;
            const turnTo = clamp01((phraseF * 16 - a4 * 3) / 5), mixIn = turnTo * turnTo * (3 - 2 * turnTo);
            x = y = z = 0;
            for (let w = 0; w < 2; w++) {
              const share = w ? mixIn : 1 - mixIn;
              if (share <= 0) continue;
              const way = w ? wayNow : wayWas;
              if (way === 0) {
                // one great flock and a small one across from it: over to the other side on every bar, each bird a little behind
                // (and it winds round the big logo: over to one side before it, back behind it; the small one the other way round)
                const at = 3 + barF - lag[i], n = Math.floor(at), q = at - n, over = mod(bar0 + n + (g === 2 ? 1 : 0), 2) ? fsin(Math.PI * q) : 0, o = (g * 6 + n) * 3, W = this.way, rd2 = 0.3;
                let wa = 1 - q, wb = q, wp = 0, wn = 0;          // straight flight with rounded corners
                if (q < rd2) { const u = rd2 - q, c = u * u / (4 * rd2); wp = c; wa -= 2 * c; wb += c; }
                else if (q > 1 - rd2) { const u = q - 1 + rd2, c = u * u / (4 * rd2); wn = c; wb -= 2 * c; wa += c; }
                const op = o - 3, on = o + 6;
                x += share * (W[o] * wa + W[o + 3] * wb + W[op] * wp + W[on] * wn + (bx * 13 + 5.0 * fsin(by * 3.1 + t * 0.9 + g) + 2.4 * fsin(bz * 5.3 - t * 1.3)) * br2);
                y += share * ((W[o + 1] * wa + W[o + 4] * wb + W[op + 1] * wp + W[on + 1] * wn) * (1 - 0.85 * over) + (by * 6.5 + 3.4 * fsin(bz * 2.7 + t * 0.8 + 2 * g) + 1.6 * fsin(bx * 6.1 + t * 1.1)) * br2);
                z += share * (W[o + 2] * wa + W[o + 5] * wb + W[op + 2] * wp + W[on + 2] * wn + 24 * over + (bz * 14 * (1 - 0.5 * over) + 6.0 * fsin(bx * 2.9 - t * 0.7) + 2.2 * fsin(by * 4.7 + t * 1.2)) * br2);
              } else if (way === 1) {
                // one wheel of them round the big logo; it tips over to the other side on every bar
                const an = a1 * TAU + tau * (1.15 - 0.4 * a2), rr = (19 + 15 * a2 * a2 + 1.8 * fsin(an * 3 + t * 0.7)) * br2, h = (by * 2.2 + 2.2 * fsin(an * 2 - t * 0.9)) * br2;
                const wx = fcos(an) * rr, wz = fsin(an) * rr;
                x += share * (wx * tipC - h * tipS); y += share * (wx * tipS + h * tipC + wz * 0.22); z += share * (wz - 6);
              } else {
                // two arms of them come at us in a great spiral, and past us
                const u = a3 * 2.2 + tau * 0.42, f = u - Math.floor(u), an = (i & 1 ? Math.PI : 0) + (a1 + a4 - 1) * 0.55 + f * 7.5 - tau * 0.9, rr = 12 + 6 * a2 + 5 * f;
                x += share * fcos(an) * rr * 1.35 * br2; y += share * fsin(an) * rr * 0.8 * br2; z += share * (-95 + f * 128);
                ends2 = Math.min(ends2, 1 - Math.min(1, share * 20) * (1 - ss(0, 0.08, f) * (1 - ss(0.95, 1, f))));
              }
            }
            // the turn runs through it: each flips once as the flock takes its new heading
            const fp = barF * 4 - (0.4 + lag[i]) * 1.2, flip = a1 < 0.6 && fp > 0 && fp < 1.4 ? ss(0, 1.4, fp) * Math.PI : 0;
            const ya = (0.45 * fsin(tau * 1.57 + bx * 1.5 + g) + flip * 2) * 0.5, ro = (0.35 * fsin(tau * 3.14 + bx * 2 + g) + 0.12 * fsin(t * 5 + a4 * 40)) * 0.5;
            const s1 = fsin(ya), c1 = fcos(ya), s2 = fsin(ro), c2 = fcos(ro);
            qx = s1 * s2; qy = s1 * c2; qz = c1 * s2; qw = c1 * c2;
            sc = (0.30 + 0.34 * a4 * a4) * ends2;
            const wave = Math.exp(-Math.abs(fp - 0.7) * 2.2), third = Math.floor(a2 * 3), lead = (third === leadNow ? leadIn : 0) + (third === leadWas ? 1 - leadIn : 0), lit2 = Math.max(lead, clamp01((0.6 * far01 - a3) * 10));
            L = (0.22 + 0.9 * wave + (0.2 + 1.4 * lit2) * kick); F = (0.03 + 0.20 * lit2 + 0.55 * wave + 0.45 * lit2 * kick); dim = 0.45;
            tint = lerp(a4 < 0.25 ? 0.6 : 0, 1, lead);   // (which third leads is its colour, how many burn is how far the peak has come)
          } else {
            // ---- calm, wide rows, under us and over us ----
            const j3 = i * 3, side = seat[j3 + 1], back = seat[j3 + 2];
            x = seat[j3]; z = 34 - back * 3.1 + mod(t * 0.35, 6.2);   // (two rows make one: every other one stands half a seat over)
            y = side * (5.2 + 1.8 * far01 + 0.0019 * x * x + 0.55 * fsin(x * 0.045 + t * 0.35) + 0.45 * fsin(z * 0.06 - t * 0.28 + side));
            let crest = 0;
            if (swell > 0) {                                 // a swell rolls through them to us, and over the big logo: the rows stand close in it
              const h = (z - rollZ) / 12; crest = swell * Math.exp(-h * h);
              y += (side < 0 ? 9 : 2) * crest; z += (rollZ - z) * 0.58 * crest;
            }
            const ya = 0.10 * fsin(x * 0.03 + t * 0.2 - z * 0.05); qy = fsin(ya); qw = fcos(ya);
            qx = -side * 0.12 * qw; qz = side * 0.12 * qy;
            sc = ss(0, 8, z + 175) * (1.1 + 0.35 * crest) * (1 - ss(20, 32, z)); dim = 0.7;
            const far = Math.sqrt(x * x * 0.35 + z * z), w = Math.exp(-Math.abs(far * 0.022 - phase * 1.25) * 6) * (1 - phase * 0.5);
            const low = 1 - 0.45 * far01; L = (0.16 + 1.1 * w * drive) * low + 0.55 * crest; F = (0.05 + 0.4 * w * drive) * low + 0.16 * crest; tint = Math.exp(-far * 0.03);   // (its crest is lit)
          }

          if (flying) {
            // ---- on its way from the formation before: it flies on a little, then turns to its new place ----
            const u = clamp01((this.flown - a4 * LATE) / FLY), c = u * u * (3 - 2 * u), g = (1 - Math.exp(-this.flown * 0.9)) / 0.9, j3 = i * 3, j4 = i * 4;
            x = lerp(from[j3] + fromV[j3] * g, x, c); y = lerp(from[j3 + 1] + fromV[j3 + 1] * g, y, c); z = lerp(from[j3 + 2] + fromV[j3 + 2] * g, z, c);
            const bx = fromQ[j4], by = fromQ[j4 + 1], bz = fromQ[j4 + 2], bq = fromQ[j4 + 3], dot = qx * bx + qy * by + qz * bz + qw * bq < 0 ? -1 : 1;
            qx = lerp(bx * dot, qx, c); qy = lerp(by * dot, qy, c); qz = lerp(bz * dot, qz, c); qw = lerp(bq * dot, qw, c);
            const ql = 1 / Math.sqrt(Math.max(1e-9, qx * qx + qy * qy + qz * qz + qw * qw)); qx *= ql; qy *= ql; qz *= ql; qw *= ql;
            L = lerp(fromL[j4], L, c); F = lerp(fromL[j4 + 1], F, c); tint = lerp(fromL[j4 + 2], tint, c); dim = lerp(fromL[j4 + 3], dim, c);
            sc = lerp(fromS[i], sc, c) * lerp(1, crystal ? ends : ends2, ss(0, 1.5, this.flown)); // (a layer that comes round again meanwhile is out of sight)
          }

          const j3 = i * 3, j4 = i * 4;
          if (blend > 0) {
            const px = (x - home[j3]) * perBeat, py = (y - home[j3 + 1]) * perBeat, pz = (z - home[j3 + 2]) * perBeat; // (a layer that comes round again: at most FAST)
            pace[j3] += ((px > FAST ? FAST : px < -FAST ? -FAST : px) - pace[j3]) * blend;
            pace[j3 + 1] += ((py > FAST ? FAST : py < -FAST ? -FAST : py) - pace[j3 + 1]) * blend;
            pace[j3 + 2] += ((pz > FAST ? FAST : pz < -FAST ? -FAST : pz) - pace[j3 + 2]) * blend;
          }
          home[j3] = x; home[j3 + 1] = y; home[j3 + 2] = z; homeS[i] = sc; homeL[j4] = L; homeL[j4 + 1] = F; homeL[j4 + 2] = tint; homeL[j4 + 3] = dim;

          // ---- nothing flies into the camera: they make way ----
          let vx = x - ex, vy = y - ey, vz = z - ez;
          const d2 = vx * vx + vy * vy + vz * vz;
          if (d2 < clear * clear) {
            const d = Math.sqrt(d2) + 1e-3, k2 = (clear * 0.5 + 0.5 * d) / d;
            x = ex + vx * k2; y = ey + vy * k2; z = ez + vz * k2; vx *= k2; vy *= k2; vz *= k2;
          }
          const depth = vx * fx + vy * fy + vz * fz;
          let sx = vx * rx + vy * ry + vz * rz, sy = vx * ux + vy * uy + vz * uz;
          // ---- the big logo among them: birds part round it (but where the flock winds), the crystal opens a window on it (when it is not shut), whatever is behind it is dark ----
          const D = v[K.R], sizeAt = depth / D;
          if (loose > 0 && depth > 0.3 && depth < D - 1) {
            // a loose one close to us stands large, and is by in a frame or two: across the big logo it would only flicker
            const own = sc * LS, large = ss(0.10, 0.20, own / (hero * sizeAt));
            if (large > 0) {
              const over = Math.max(((sx < 0 ? -sx : sx) - own) / (hero * sizeAt), ((sy < 0 ? -sy : sy) - own * 0.27) / (heroY * sizeAt));
              sc *= 1 - loose * large * (1 - ss(1, 1.5, over));
            }
          }
          if (depth > 3) {
            const qx2 = sx / (hero * 1.2 * sizeAt), qy2 = sy / (heroY * 1.6 * sizeAt), r2 = qx2 * qx2 + qy2 * qy2;
            if (part > 0 && r2 < 6.25 && depth < D + 8) {
              // straight through its middle becomes round its edge
              const here = ss(3, 7, depth) * (1 - ss(D - 1, D + 5, depth)), w = part * here, r1 = Math.sqrt(r2);
              const k2 = (Math.sqrt(Math.sqrt(r2 * r2 + 1)) / Math.max(0.05, r1) - 1) * w, mx = sx * k2, my = sy * k2;
              x += rx * mx + ux * my; y += ry * mx + uy * my; z += rz * mx + uz * my; sx += mx; sy += my;
              sc *= 1 - part * Math.min(1, here * 4) * (1 - ss(0.35, 0.8, r1));
            }
            if (window > 0 && depth < D) { const ry2 = sy / (hero * 0.62 * sizeAt); sc *= 1 - Math.min(1, window * 2) * (1 - ss(1.5 * window - 0.65, 1.3 * window, Math.sqrt(qx2 * qx2 + ry2 * ry2))); }   // (it opens from its middle)
            const ox = Math.abs(sx) / (hero * sizeAt);
            if (ox < 1.35 && depth > D) {
              const across = 1 - ss(0.95, 1.35, ox), oy = Math.abs(sy) / (heroY * sizeAt), k2 = 1 - (0.88 - 0.3 * out) * across * (1 - ss(0.95, 1.5, oy));
              L *= k2; F *= k2; dim *= k2;
            }
          }

          if (nearFade > 0 && depth < 15) sc *= 1 - nearFade * (1 - ss(4, 15, depth));

          // ---- its own exit or entrance: the front ----
          const st = ss(m.front, m.front + FRONT_BAND, depth - a4 * FRONT_JIT);
          sc *= st;
          const burn = st * (1 - st) * 4;

          pos[j3] = x; pos[j3 + 1] = y; pos[j3 + 2] = z; rot[j4] = qx; rot[j4 + 1] = qy; rot[j4 + 2] = qz; rot[j4 + 3] = qw; size[i] = sc;
          lit[j4] = L; lit[j4 + 1] = F; lit[j4 + 2] = tint; lit[j4 + 3] = dim;
          // ---- into the draw, if the camera can see it ----
          if (sc < 0.02 || depth < -2 || (sx < 0 ? -sx : sx) > depth * e.tx + 2.6 || (sy < 0 ? -sy : sy) > depth * e.ty + 2.6) continue;
          const nearOne = depth < 17, B = nearOne ? NB.data : FB.data;
          let o = (nearOne ? nn++ : nf++) * 16;
          B[o++] = x; B[o++] = y; B[o++] = z; B[o++] = sc * LS; B[o++] = qx; B[o++] = qy; B[o++] = qz; B[o++] = qw;
          B[o++] = L; B[o++] = F; B[o++] = tint; B[o++] = dim; B[o++] = a4; B[o++] = burn; B[o++] = 0; B[o] = 0;
        }
      }
    }
    NB.n = nn; FB.n = nf;
    NB.done(); FB.done();
  }
}

/** The station: a crystal of solid logos, a tunnel through it, and the big logo at its heart. */
export function lattice(): Lattice {
  return new Lattice();
}
