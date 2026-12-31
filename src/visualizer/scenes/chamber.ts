// Chamber: the cathedral. One place, told in the chapters of a track (story.ts):
//
//   intro      a huge iron door in the dark, light at its edges: it unlocks ring by ring, and opens
//   groove     down an endless corridor of eight-sided neon frames; a ring passes on every beat, a heavier one on
//              the bar; the logo hangs small and far ahead before a glowing gate; now and then steam fills the way to it
//   breakdown  the gate comes up and it was the way into a cathedral: floating up between its pillars while coloured
//              light falls through tall windows; we turn to them and leave the logo behind, and later float up the side
//              aisle, where the pillars pass before it
//   build      the windows go dark and light up one after another, from the far end towards us; their beams meet behind the
//              logo under the roof, the roof shakes and light breaks through its cracks
//   drop       the roof flies off, a shaft of light crashes down, and in it hangs the logo, as wide as the hall
//   peak       the cathedral is a club: a crowd that jumps, beams from every window, neon rings round the giant logo
//   outro      the windows go out one by one; hundreds of candles rise past the logo, which goes out for a while too
//
// Any chapter can follow any other. The corridor and the hall are two raymarched worlds, and the only way between them
// is the gate: an eight-sided opening through which the other world is seen, and which comes at us until we are through
// (a drop cuts). Every pixel belongs to one of the two, so a passage costs about what one world costs. Both write depth,
// so ordinary geometry stands in them correctly: the logo (one chrome solid that stays on screen while the worlds change
// round it), sparks, dust, the rings, the stones of the roof, the crowd, the candles.
//
// The look follows Scott Pagano's stage visuals (the logo in the middle while you zoom into something).

import * as THREE from 'three';
import { logoGeometry } from '../logo';
import { Frame, GLSL_COMMON, Kind, Moves, Scene, U } from '../scene';
import { Stock } from '../stock';
import { Chapter, midway } from '../story';
import { stageLights } from '../lights/accents';
import { ChamberHint } from './chamber-hint';

// ---- The corridor (world units) ----
const S = 4.5;            // length of one bay (bulkhead to bulkhead): one bay a beat
const CELLS = 32;         // the corridor's pattern repeats after this many bays
const PERIOD = S * CELLS; // so the scroll can wrap without a seam
// Everything that moves with the scroll repeats on a length that divides PERIOD (bays, panels, clamps,
// pipe pulses, dust, the gate's rings: 48 per PERIOD), so the wrap from PERIOD back to 0 never shows.
const PANEL_ROWS = PERIOD / 2.25;          // wall panel rows per PERIOD (panels are 2.25 long): 64
const DUST_LEN = PERIOD / 2;               // the dust's depth: 72
const GATE_Z = -31;       // the gate's distance ahead of the camera
const DOOR_Z = -10.1;     // the door's, while it is shut
const DOOR_OPEN = 5.75;   // the door's aperture when it has gone into the walls
const SPARKS = 1400;
const DUST = 2600;

// ---- The hall: a nave of pillars before walls that are all window ----
const BAY = 10;           // pillar to pillar
const HALL_CELLS = 120;   // its pattern repeats after this many bays (whole words of five letters, whole bars)
// As in the corridor, whatever goes by with the scroll repeats on a length that divides this one (test/chamber.test.ts)
const HALL_PERIOD = BAY * HALL_CELLS;
const PILLAR_X = 8.5;     // the pillars' distance from the middle
const NAVE = 7.55;        // the free half width between them
const WALL_X = 13;        // the walls'
const SPRING_Y = 26;      // where the vault springs from the pillars; its crown is at 40
const ROSE_Z = -84;       // the rose window at the far end
const MOTES = 3200;
const STONES = 520;
const CANDLES = 430;
const RINGS = 4;
const BEAMS = 14;
const CROWD = 900;
const KINDS = 8;          // of people
const NEAR = 15;          // up to here from the camera they are drawn with all their points
/** A deck that goes back less than this inside a chapter loops; further back is a jump. */
const LOOP_BEATS = 16.5;

const CORRIDOR_GEO = /* glsl */ `
#define R 7.2
#define RI 5.2
#define BH 0.55
#define RF 6.0
#define S_ ${S.toFixed(2)}
`;

// ---- What every material here shares: the two cameras, the gate between the worlds, the logo ----
const SHARED = /* glsl */ `
uniform mat3 uCorRot, uHallRot;   // each world's camera (view to world)
uniform vec3 uCorPos, uHallPos;
uniform vec3 uLogoCor, uLogoHall; // the logo's middle in each world
uniform mat3 uLogoCorRot, uLogoHallRot;
uniform float uLogoS;             // half its width
uniform float uPulse, uKickE, uFlood, uBlack;
uniform vec3 uHazeCol, uPortalCol, uEdgeCol, uLogoTint;

vec2 fold8(vec2 p) {
  p = abs(p);
  if (p.y > p.x) p = p.yx;
  vec2 n = vec2(-0.38268343, 0.92387953);
  float k = dot(p, n);
  if (k > 0.0) p -= 2.0 * k * n;
  return p; // x: distance along the nearest side's normal, y: along that side
}
float sdBox2(vec2 p, vec2 b) { vec2 d = abs(p) - b; return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0); }
// Undefined maths gives NaN on some GPUs (and the bloom spreads one NaN pixel into a blot), so every
// normalize, inversesqrt, pow, atan and division here is guarded at its source.
vec3 safeNorm(vec3 v) { return v * inversesqrt(max(dot(v, v), 1e-12)); }
float lum1(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float sq(float x) { return x * x; }
float angle(vec2 p) { return atan(p.y, abs(p.x) + abs(p.y) < 1e-6 ? 1e-6 : p.x); }
float fresnel(vec3 rd, vec3 n, float k) { return pow(1.0 - clamp(dot(-rd, n), 0.0, 1.0), k); }
// The shared logo() at a fixed mip level: it is read inside branches, where derivatives are undefined
vec2 logoLod(vec2 p, float lod) {
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return vec2(0.0);
  return textureLod(uLogo, uv, lod).rg;
}
/** The logo along a ray, on its own plane: coverage, glow, distance (no hit: 0, 0, 1e4). */
vec3 logoAlong(vec3 p, vec3 r, vec3 c, mat3 m, float lod) {
  vec3 o = m * (p - c), d = m * r;
  if (abs(d.z) < 1e-4) return vec3(0.0, 0.0, 1e4);
  float t = -o.z / d.z;
  if (t < 0.02) return vec3(0.0, 0.0, 1e4);
  return vec3(logoLod((o.xy + d.xy * t) / uLogoS, lod), t);
}
`;

// ---- For fragments only ----
const FLOOD = /* glsl */ `
// How much of what lies behind the logo is left: dim round the letters, all of it a logo's height away
float behindLogo(vec3 p, vec3 r, vec3 c, mat3 m, float t) {
  vec3 o = m * (p - c), d = m * r;
  if (abs(d.z) < 1e-4) return 1.0;
  float tl = -o.z / d.z;
  if (tl < 0.02 || tl > t) return 1.0;
  vec2 q = max(abs((o.xy + d.xy * tl) / uLogoS) - vec2(0.98, 0.20), 0.0);
  return 1.0 - 0.55 * exp(-dot(q, q) * 9.0);
}
// Its own exit and entrance: the light ahead grows from the middle of the picture and reaches the corners last
float flooded() {
  vec2 q = (gl_FragCoord.xy / uRes * 2.0 - 1.0) * vec2(uRes.x / uRes.y, 1.0);
  float r = min(length(q) / max(length(vec2(uRes.x / uRes.y, 1.0)), 1.0), 1.0);
  return smoothstep(0.0, 1.0, uFlood * 2.3 - r * 1.3);
}
vec3 floodCol() {
  vec2 q = (gl_FragCoord.xy / uRes * 2.0 - 1.0) * vec2(uRes.x / uRes.y, 1.0);
  float r = length(q), rays = 0.95 + 0.05 * sin(angle(q) * 9.0 + uTime * 0.4) * sin(angle(q) * 16.0 - uTime * 0.3);
  return mix(mix(uPortalCol, vec3(1.0), 0.35) * 1.15, uHazeCol * 0.55 + uPortalCol * 0.18, smoothstep(-0.5, 2.1, r / rays));
}
`;

// ---- The gate: the eight-sided opening between the two worlds ----
const GATE = /* glsl */ `
uniform vec3 uGateC;    // its middle, in view space
uniform mat3 uGateR;    // view space to its own
uniform vec4 uGate;     // 1 while a passage is under way, how much its own light still covers what is behind, its turn, its rim
uniform vec3 uFrameCol;
uniform float uSide;    // of what is being drawn: 0 its world is alone; 1 it lies around the gate; 2 it is seen through it
bool gateHit(vec3 rdV, out vec2 q, out float tg) {
  vec3 o = uGateR * -uGateC, d = uGateR * rdV;
  q = vec2(0.0); tg = 1e4;
  if (abs(d.z) < 1e-4) return false;
  float t = -o.z / d.z;
  if (t < 0.0) return false;
  q = o.xy + d.xy * t;
  tg = t;
  return fold8(q).x < 4.85;
}
// Its light: an endless octagonal zoom, falling in at the speed of the journey
vec3 gateLight(vec2 q, float turn) {
  float oc = fold8(q).x;
  float rr = max(oc, 0.02);
  float lz = log(rr);
  float z = lz * 1.4 - turn;
  float rings = pow(max(0.0, 0.5 + 0.5 * cos(z * TAU)), 8.0);
  float ang = angle(q);
  float swirl = pow(max(0.0, 0.5 + 0.5 * sin(ang * 3.0 + lz * 4.0 - uTime * 0.8)), 3.0);
  float edge = 1.0 - smoothstep(4.0, 4.85, oc);
  float core = exp(-rr * 2.2);
  float depth = smoothstep(0.0, 3.5, rr);
  vec3 col = uPortalCol * (0.06 + 0.9 * rings * depth) * edge * (0.6 + 0.8 * uPulse);
  col += uFrameCol * swirl * 0.35 * edge * depth * (0.5 + uKickE);
  col += mix(uPortalCol, vec3(1.0), 0.3) * core * (0.6 + 0.5 * uPulse);
  return col;
}
vec3 gateRim(vec2 q) {
  float oc = fold8(q).x;
  float a = abs(oc - 4.65);
  return (uFrameCol * 1.3 + 0.2) * (1.0 - smoothstep(0.0, 0.16, a)) + uFrameCol * exp(-a * 3.0) * 0.35;
}
// The last steps of all that is drawn in either world, in this order and only here: what is seen through the gate has the
// gate's light over it and its rim before it; then comes the light of the scene's own exit, and then the dark
vec3 lastSteps(vec3 col, vec2 q) {
  if (uSide > 1.5) col = mix(col, gateLight(q, uGate.z), uGate.y) + gateRim(q) * uGate.w;
  return mix(col, floodCol(), flooded()) * uBlack;
}
/** What only adds light to a picture that has had them adds as much as they leave of it, pixel by pixel: in an exit the sparks and the motes go out from the middle, as the picture does. */
vec3 lastStepsOfLight(vec3 light) {
  return light * ((uSide > 1.5 ? 1.0 - uGate.y : 1.0) * (1.0 - flooded()) * uBlack);
}
`;

// ---- The border: whatever stands in one of the two worlds asks the gate which side of it a pixel is on. The world that lies
// around the gate is seen up to it, the one behind it only through it ----
const BORDER = /* glsl */ `
uniform mat4 uInvProj;
uniform vec2 uDepthAB;
vec3 pixelRay() {
  vec4 v = uInvProj * vec4(gl_FragCoord.xy / uRes * 2.0 - 1.0, 1.0, 1.0);
  return safeNorm(v.xyz / v.w);
}
/** Whether this pixel's thing is on its own side. q: where its ray meets the gate. */
bool ofWorld(out vec2 q) {
  q = vec2(0.0);
  if (uSide < 0.5) return true;
  vec3 r = pixelRay();
  float tg;
  bool through = gateHit(r, q, tg);
  if (uSide > 1.5) return through;
  float far = -uDepthAB.y / min(gl_FragCoord.z * 2.0 - 1.0 + uDepthAB.x, -1e-6) / min(r.z, -1e-3); // how far along its ray it is
  return !(through && far > tg);
}
`;
/** Its own main() gives the thing as it is; then the border has its say, and it takes the last steps like the world it stands in. */
function bordered(fragment: string, adds: boolean): string {
  return GLSL_COMMON + SHARED + FLOOD + GATE + BORDER + fragment.replace('void main()', 'void drawn()') + `
void main() {
  vec2 q;
  bool here = ofWorld(q);
  drawn();
  if (!here) discard;
  gl_FragColor.rgb = ` + (adds ? 'lastStepsOfLight(gl_FragColor.rgb)' : 'lastSteps(gl_FragColor.rgb, q)') + ';\n}';
}

const QUAD_VS = /* glsl */ `
uniform mat4 uInvProj;
varying vec3 vRay;
void main() {
  vec4 v = uInvProj * vec4(position.xy, 1.0, 1.0);
  vRay = v.xyz / v.w;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

// ---- The corridor seen along a reflected ray (no march): the neon rings on its inner surface, the gate's light ----
const CORRIDOR_LIB = CORRIDOR_GEO + /* glsl */ `
uniform float uScroll, uWave, uChase, uLive;
uniform vec4 uDoor;  // the door: its z (above 5: there is none), its aperture, how it shudders, how far its rods are drawn back
uniform vec3 uTubeCol, uLampCol;
// How bright the neon of a bay is: a wave runs away from the camera on every beat. Before the door it is dark (uLive)
float bayGlow(float worldZ, float id) {
  float ahead = -worldZ;
  float w = exp(-abs(ahead - uWave * 60.0) * 0.2) * uPulse;
  float k = mod(id, ${CELLS}.0);
  float h = hash11(k * 7.31 + 3.0);
  float bar = step(mod(k, 4.0), 0.5);                    // the ring that passes on the bar
  float near = 0.5 + 0.5 * smoothstep(1.0, 12.0, ahead); // the bays right at the camera are dimmer: the eye goes in
  float live = worldZ > uDoor.x ? uLive : 1.0;
  return ((0.6 + 0.3 * h + 0.55 * bar) * (0.8 + 0.4 * uPulse) + w) * near * live;
}
// Steam from the vents: it fills the corridor between us and the gate, and we fly into it; r: a ray of the corridor's.
// rgb its light, a how much of what lies behind it is gone. uSteam: how thick it is, how far it has torn open in the middle
uniform vec2 uSteam;
float puff(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
vec4 steamAt(vec3 r) {
  if (uSteam.x < 0.002) return vec4(0.0);
  vec2 q = r.xy / max(-r.z, 0.15);
  float rr = length(q), clear = 1.0, lit = 0.0;
  for (int i = 0; i < 4; i++) { // four banks of it, each comes at us in its turn, a bank every two bays (the scroll wraps after four rounds)
    float k = float(i), f = fract(uScroll / ${(S * 8).toFixed(1)} + k * 0.25), there = sin(f * PI);
    if (there < 0.03 || clear < 0.03) continue; // nothing of it would be seen
    vec2 u = rot(k * 1.7 + f * 0.25) * q * exp2(2.4 * (1.0 - f)) * 1.15 + k * 17.3;
    u += 0.9 * vec2(puff(u * 0.9 + 3.1), puff(u * 0.9 + 9.7)); // it curls
    float body = 0.62 * puff(u) + 0.38 * puff(u * 2.1 + 5.0), n = 0.78 * body + 0.15 * puff(u * 4.3 + 11.0) + 0.07 * puff(u * 9.1 + 3.0);
    vec2 to = u - k * 17.3; // the side of a billow that looks to the gate is lit, the other is dark
    float side = n - 0.62 * puff(u - 0.22 * to / max(length(to), 0.2)) - 0.38 * puff((u - 0.22 * to / max(length(to), 0.2)) * 2.1 + 5.0);
    float bank = smoothstep(1.06 - 1.06 * uSteam.x, 1.36 - 1.10 * uSteam.x, n) * there;
    lit += clear * bank * max(0.0, 0.06 + 1.5 * n * n * n + 1.9 * side);
    clear *= 1.0 - 0.92 * bank;
  }
  float hole = smoothstep(1.9 * uSteam.y - 0.55, 1.9 * uSteam.y, rr + 0.0001); // (torn: all of it is past us)
  if (uSteam.y < 0.001) hole = 1.0;
  // lit from behind by the gate, from the sides by the neon that passes
  vec3 light = mix(uPortalCol, vec3(1.0), 0.25) * (0.03 + 0.95 * exp(-rr * 2.6)) * (0.8 + 0.35 * uPulse) + uFrameCol * (0.10 + 0.22 * smoothstep(0.1, 1.1, rr));
  return vec4(light * lit, (1.0 - clear)) * hole;
}
vec3 corridorSeen(vec3 p, vec3 r, bool withLogo) {
  float tw = 1e4;
  float rad = max(RI, length(p.xy) * 0.95 + 0.05);
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.78539816;
    vec2 n = vec2(cos(a), sin(a));
    float dn = dot(r.xy, n);
    if (dn > 1e-3) tw = min(tw, max(0.0, rad - dot(p.xy, n)) / dn);
  }
  vec3 h = p + r * tw;
  float zc = h.z - uScroll;
  float id = floor(zc / S_);
  float zl = zc - (id + 0.5) * S_;
  float fid = floor(zc / S_ + 0.5);
  float zf = zc - fid * S_;
  vec3 c = uHazeCol * 0.02;
  c += uTubeCol * exp(-zl * zl * 30.0) * 1.6 * bayGlow(h.z, id);
  c += uFrameCol * exp(-zf * zf * 40.0) * 1.3 * bayGlow(h.z, fid);
  c += uTubeCol * 0.08 * step(abs(zl), BH);
  float fog = exp(-tw * 0.045);
  vec3 farc = uPortalCol * (0.35 + 0.4 * uPulse) * pow(max(-r.z, 0.0), 6.0);
  c = c * fog + farc + uHazeCol * (1.0 - fog) * 0.03;
  if (withLogo) {
    vec3 L = logoAlong(p, r, uLogoCor, uLogoCorRot, 1.0);
    c += (uLogoTint * L.x * 1.2 + uEdgeCol * L.y * 0.6) * exp(-L.z * 0.03);
  }
  return c;
}
`;

// ---- The hall's light: what its windows, its sky and its shaft give, wherever it is asked for ----
const HALL_LIB = /* glsl */ `
#define BAY ${BAY.toFixed(1)}
#define WX ${WALL_X.toFixed(1)}
#define PX ${PILLAR_X.toFixed(1)}
#define HS ${SPRING_Y.toFixed(1)}
#define GLASS 1.6 // how much brighter the clearest pane is than its picture can say
uniform sampler2D uGlass, uRose;      // the windows (five bays side by side) and the rose, photographed: each pane as a share of one of the three glass colours
uniform vec3 uGA, uGB, uGC;           // the glass colours
uniform vec3 uSun;                    // towards the light outside: up and along the hall for 1 outwards; its strength
uniform vec2 uSides;                  // how much light falls in from the left and from the right
uniform vec4 uWin;                    // the windows' light, from how far ahead on they are lit (a build lights them from the rose towards us), the light of the dark ones, the beat's pattern
uniform vec4 uWinBeat;                // the pattern: the beat's decay, which beat (0..63), its kind (0 every other window, 1 a run down the hall, 2 columns of light), the beat's phase
uniform vec3 uSwell;                  // a slow wave of light through the windows: how far ahead it is, its light; and how many windows have gone out
uniform float uHScroll, uClock;
uniform vec4 uRoseAt;                 // the rose: its z, its light, cos and sin of its turn
uniform vec4 uCol;                    // the shaft of light: its light, its foot (it falls), its width, 0
uniform vec3 uColAt, uColCol;
uniform vec2 uShock;                  // the wave of light from the shaft's foot: its radius, its light
uniform float uOpen;                  // the roof: 0 whole, 1 gone
uniform vec3 uSkyCol;
uniform float uLift;                  // how far the ruins have risen out of the sky

vec3 glassCol(vec3 w) { return uGA * w.r + uGB * w.g + uGC * w.b; }
// Where a place of a bay (0..1 across and up) lies in the picture of the five. They follow each other as the letters in them do, and
// the word reads from the left on either side
vec2 bayUv(vec2 uv, float id, float side) {
  return vec2((floor(mod(side * id + 0.5, 5.0)) + 0.5 + (clamp(uv.x, 0.0, 1.0) - 0.5) * side) / 5.0, 1.0 - uv.y);
}
vec3 bayLod(vec2 uv, float id, float side, float lod) { return glassCol(textureLod(uGlass, bayUv(uv, id, side), lod + 1.0).rgb * GLASS); }
float winLevel(float k, float side) {
  float ahead = -((k + 0.5) * BAY + uHScroll);
  float x = (ahead + side * 2.5 - uWin.y) / 5.0;
  float lit = smoothstep(0.0, 1.0, x);
  float h = hash11(mod(k, ${HALL_CELLS}.0) * 3.7 + side * 11.0 + 17.0);
  float cloud = 0.8 + 0.2 * sin(uClock * (0.25 + 0.2 * h) + h * 40.0);
  float beat = uWinBeat.z < 0.5 ? 1.5 * step(0.5, fract(0.5 * (k + step(0.0, side) + uWinBeat.y)) + 0.01) * uWinBeat.x
    : uWinBeat.z < 1.5 ? 1.9 * exp(-sq((ahead - uWinBeat.w * 100.0) / 13.0)) : 0.9 * uWinBeat.x;
  float l = mix(uWin.z, uWin.x, lit) * cloud + lit * (1.0 - smoothstep(0.6, 3.0, x)) * 0.9 * uWin.x * step(-200.0, uWin.y);
  l = l * (1.0 - 0.88 * smoothstep(h * 0.85, h * 0.85 + 0.15, uSwell.z)) + uSwell.y * exp(-sq((ahead - uSwell.x) / 8.0));
  return l * mix(1.0, 0.45 + beat, uWin.w);
}
// How strongly the sun stands behind a window: strong shafts with dark between them, and they wander
float sunLevel(float k, float side) {
  float h = hash11(mod(k, ${HALL_CELLS}.0) * 5.3 + side * 7.0 + 31.0);
  float s = 0.5 + 0.5 * sin(k * 2.0943951 + side * 1.1 + h * 1.4 + uClock * 0.11);
  return mix(0.06 + 1.45 * smoothstep(0.55, 0.98, s), 1.0, uWin.w);
}
// The light that falls on p through the windows of one side (-1 left, 1 right). lod: how blurred the panes are
vec3 winLight(vec3 p, float side, float lod) {
  float k = WX - side * p.x;
  vec3 w = p + vec3(side, uSun.x, uSun.y) * k;
  float zc = w.z - uHScroll, id = floor(zc / BAY);
  vec2 uv = vec2((zc - (id + 0.5) * BAY) / 7.8 + 0.5, (w.y - 4.0) / 34.0);
  if (uv.y <= 0.0 || uv.y >= 1.0) return vec3(0.0);
  float soft = min(0.0016 * exp2(lod), 0.25);
  float m = 1.0 - smoothstep(0.5 - soft, 0.5 + soft, abs(uv.x - 0.5));
  if (m <= 0.0) return vec3(0.0);
  float kp = PX - side * p.x, sh = 1.0;
  if (kp > 0.0) { // the row of pillars stands in the light
    float z2 = mod(p.z + uSun.y * kp - uHScroll + 0.5 * BAY, BAY) - 0.5 * BAY;
    sh = smoothstep(0.60 - 0.004 * exp2(lod), 0.72 + 0.008 * exp2(lod), abs(z2));
  }
  return bayLod(uv, id, side, lod) * (m * sh * winLevel(id, side) * sunLevel(id, side));
}
vec3 roseSeen(vec2 q, float lod) {
  vec2 d = q - vec2(0.0, 24.0);
  vec2 e = vec2(uRoseAt.z * d.x - uRoseAt.w * d.y, uRoseAt.w * d.x + uRoseAt.z * d.y) / 7.6;
  vec3 c = vec3(0.0);
  float r = length(e);
  if (r < 1.0) c = glassCol(textureLod(uRose, vec2(e.x, -e.y) * 0.5 + 0.5, lod + 1.0).rgb * GLASS) * 1.5;
  c += mix(uGA, uGB, 0.4) * exp(-max(r - 0.95, 0.0) * 5.0) * 0.05;
  // three windows of the hall, small, below it
  if (q.y > 2.5 && q.y < 13.5 && abs(q.x) < 7.2) c += bayLod(vec2(fract(q.x / 4.8 + 0.5), (q.y - 2.5) / 17.3), floor(q.x / 4.8 + 0.5), 1.0, lod + 1.2) * 0.4;
  return c * uRoseAt.y;
}
vec3 sky(vec3 rd) {
  float up = max(rd.y, 0.0);
  vec3 c = uSkyCol * (0.018 + 0.07 * sq(1.0 - up));
  vec2 q = rd.xz / max(rd.y, 0.12);
  // two layers of stars
  for (int i = 0; i < 2; i++) {
    vec2 g = q * (i == 0 ? 11.0 : 23.0), id = floor(g);
    float h = hash21(id + float(i) * 57.0);
    vec2 o = vec2(hash21(id + 13.0), hash21(id + 29.0)) - 0.5;
    float s = step(0.72, h) * exp(-dot(fract(g) - 0.5 - o * 0.6, fract(g) - 0.5 - o * 0.6) * (i == 0 ? 170.0 : 120.0));
    c += mix(vec3(1.0), uGA, 0.5) * s * (0.6 + 0.5 * sin(uClock * (1.0 + 2.0 * h) + h * 90.0)) * (i == 0 ? 2.0 : 0.9);
  }
  // curtains of light that wander over it
  float a = q.x * 1.3 + 0.7 * sin(q.y * 1.1 + uClock * 0.21) + 0.35 * sin(q.y * 2.7 - uClock * 0.33);
  float fold = pow(max(0.0, 0.5 + 0.5 * sin(a * 2.2)), 6.0);
  float fine = 0.7 + 0.3 * sin(q.y * 9.0 + a * 6.0 + uClock);
  c += mix(uGB, uGC, 0.5 + 0.5 * sin(a * 0.7 + 1.0)) * fold * fine * (0.06 + 0.14 * uLift) * smoothstep(0.1, 0.6, up);
  return c;
}
// The hall along a ray without a march: the windows behind the pillars, the rose, the floor, the vault or the sky
vec3 hallSeen(vec3 p, vec3 r, float lod) {
  float sx = r.x >= 0.0 ? 1.0 : -1.0, ax = max(abs(r.x), 1e-3);
  float tw = max(WX - sx * p.x, 0.0) / ax;
  float tz = r.z < -1e-3 ? max(uRoseAt.x - p.z, -200.0) / r.z : 1e4;
  float tf = r.y < -1e-3 ? max(p.y, 0.0) / -r.y : 1e4;
  float ty = r.y > 1e-3 ? max(36.0 - p.y, 0.0) / r.y : 1e4;
  tz = max(tz, 0.0);
  float t = min(min(tw, tz), min(tf, ty)); // never negative: the haze is an exp of it
  vec3 h = p + r * t, c;
  if (t == tw) {
    float zc = h.z - uHScroll, id = floor(zc / BAY);
    vec2 uv = vec2((zc - (id + 0.5) * BAY) / 7.8 + 0.5, (h.y - 4.0) / 34.0);
    float inside = step(abs(uv.x - 0.5), 0.5) * step(abs(uv.y - 0.5), 0.5);
    c = bayLod(uv, id, sx, lod + log2(1.0 + t * 0.03)) * inside * winLevel(id, sx) * 1.1 + uHazeCol * 0.012;
    float tp = (PX - sx * p.x) / ax;
    if (tp > 0.0) {
      float z2 = mod(p.z + r.z * tp - uHScroll + 0.5 * BAY, BAY) - 0.5 * BAY;
      c *= smoothstep(0.55, 0.95, abs(z2));
    }
  } else if (t == tz) c = roseSeen(h.xy, lod);
  else if (t == tf) c = winLight(h, -1.0, 5.5) * uSides.x * 0.10 + winLight(h, 1.0, 5.5) * uSides.y * 0.10 + uHazeCol * 0.01;
  else c = mix(uHazeCol * 0.02, sky(r), uOpen);
  c = c * exp(-t * 0.012);
  // the shaft of light, seen in what shines
  vec2 o = p.xz - uColAt.xz, d = r.xz;
  float tc = clamp(-dot(o, d) / max(dot(d, d), 1e-4), 0.0, 60.0);
  vec2 q = o + d * tc;
  c += uColCol * uCol.x * exp(-dot(q, q) / 14.0) * 0.16;
  return c;
}
`;

const CORRIDOR_FS = /* glsl */ `
uniform float uBeamRot, uBeamAmt, uBeamSpread, uGateZ, uGateGlow;
uniform float uHaze, uFloorGloss, uPix, uFlare, uLampStep;
uniform vec2 uFR; // cos and sin of the frames' turn (spin + twist), once per frame
uniform vec4 uTurn, uFree; // the door's four rings, from the middle out: how far each has turned, how far it is unlocked
uniform vec2 uDepthAB;
varying vec3 vRay;

// Distances to the two kinds of neon, for the glow in the haze
float gTube, gFrame, gChase;

/** The door: four eight-sided iron rings, each a step nearer than the one inside it; they slide out behind each other. */
float door(vec3 p) {
  float z = p.z - uDoor.x;
  float far = abs(z - 0.55) - 1.05;
  if (far > 0.6) return far;
  float d = 1e3;
  for (int i = 0; i < 4; i++) {
    float fi = float(i), a = uTurn[i];
    float in0 = max(1.36 * fi, uDoor.y);
    vec2 f = fold8(vec2(cos(a) * p.x - sin(a) * p.y, sin(a) * p.x + cos(a) * p.y));
    float zi = z - 0.26 * fi - uDoor.z * (0.5 + 0.5 * sin(fi * 2.4));
    float e = sdBox2(vec2(f.x - in0 - 0.76, zi), vec2(0.72, 0.15)) - 0.04;
    e = min(e, sdBox2(vec2(f.x - in0 - 0.2, zi - 0.18), vec2(0.09, 0.09)) - 0.02);            // a lip round its inner edge
    float perp = abs(dot(f, vec2(-0.38268343, 0.92387953)));
    vec3 rb = abs(vec3(perp, f.x - in0 - 0.8, zi - 0.17)) - vec3(0.10, 0.42, 0.07);              // a bar over each corner
    e = min(e, length(max(rb, 0.0)) + min(max(rb.x, max(rb.y, rb.z)), 0.0) - 0.02);
    float bolt = length(vec3(f.y - 0.32 * (0.5 + fi * 0.35), f.x - in0 - 0.85, zi - 0.16)) - 0.12; // two bolts a side
    d = min(d, min(e, bolt));
  }
  // the rods over its corners, each in two sleeves on the wall side, and the hub they meet in
  vec2 f = fold8(p.xy);
  float perp = dot(f, vec2(-0.38268343, 0.92387953)), along = dot(f, vec2(0.92387953, 0.38268343));
  float zr = z - 1.18 - uDoor.z;
  float rod = max(length(vec2(perp, zr)) - 0.15, uDoor.w + uDoor.y - along);
  float sleeve = max(length(vec2(perp, zr)) - 0.27, abs(abs(along - 5.0 - uDoor.y) - 0.42) - 0.13); // they go into the wall with the rings
  d = min(d, min(rod, sleeve));
  float hr = 0.62 * (1.0 - smoothstep(0.0, 0.7, uDoor.y)); // it is unscrewed as the middle ring lets go
  if (hr > 0.01) {
    float hz = z - 0.32, r = length(p.xy);
    d = min(d, min(max(r - hr, abs(hz) - 0.14), length(vec2(r - hr, hz - 0.14)) - 0.075));
  }
  return d;
}

// x: distance, y: material
// 0 wall, 1 bulkhead, 2 tube neon, 3 frame, 5 frame neon, 6 pipe, 7 pipe light strip, 8 the door
vec2 map(vec3 p) {
  float zc = p.z - uScroll;
  float id = floor(zc / S_);
  float zl = zc - (id + 0.5) * S_;
  vec2 f = fold8(p.xy);
  float u = f.x, v = f.y;
  vec2 res = vec2(R - u, 0.0);

  // Bulkhead: a heavy octagonal ring with a channel in its inner face
  float dB = sdBox2(vec2(u - (RI + 1.3), zl), vec2(1.3, BH)) - 0.05;
  dB = max(dB, -sdBox2(vec2(u - RI, zl), vec2(0.2, 0.17)));
  // a step on the camera-facing face: an inner collar
  dB = min(dB, sdBox2(vec2(u - (RI + 0.32), zl - BH), vec2(0.12, 0.1)) - 0.02);
  // ribs on the face, out along the octagon's corners
  float perp = abs(dot(f, vec2(-0.38268343, 0.92387953)));
  float along = dot(f, vec2(0.92387953, 0.38268343));
  vec3 rb = abs(vec3(perp, along - (RI + 1.6), zl - (BH + 0.07))) - vec3(0.07, 1.05, 0.07);
  dB = min(dB, length(max(rb, 0.0)) + min(max(rb.x, max(rb.y, rb.z)), 0.0) - 0.015);
  if (dB < res.x) res = vec2(dB, 1.0);
  float dT = length(vec2(u - (RI + 0.06), zl)) - 0.075;
  gTube = dT;
  if (dT < res.x) res = vec2(dT, 2.0);

  // Corner pipes, with clamps every metre and a half
  vec2 pc = vec2(R - 0.34, (R - 0.34) * 0.41421356);
  float rp = length(f - pc);
  float dP = rp - 0.2;
  float cz = mod(zc, 1.5) - 0.75;
  dP = min(dP, max(rp - 0.27, abs(cz) - 0.06));
  if (dP < res.x) res = vec2(dP, 6.0);
  // a light strip along the inner side of each pipe, with pulses racing down it
  float dS = length(f - pc * (1.0 - 0.2 / length(pc))) - 0.04;
  gChase = dS;
  if (dS < res.x) res = vec2(dS, 7.0);

  // Thin neon frames halfway between the bulkheads; they can spin, in turn each way
  float fid = floor(zc / S_ + 0.5);
  float zf = zc - fid * S_;
  float sgn = mod(fid, 2.0) * 2.0 - 1.0;
  vec2 ff = fold8(mat2(uFR.x, -sgn * uFR.y, sgn * uFR.y, uFR.x) * p.xy); // rot(sgn * (spin + twist))
  float dF = sdBox2(vec2(ff.x - RF, zf), vec2(0.13, 0.13)) - 0.025;
  if (dF < res.x) res = vec2(dF, 3.0);
  float dFN = length(vec2(ff.x - (RF - 0.18), zf)) - 0.045;
  gFrame = dFN;
  if (dFN < res.x) res = vec2(dFN, 5.0);

  if (uDoor.x < 5.0) {
    float dD = door(p);
    if (dD < res.x) res = vec2(dD, 8.0);
  }
  return res;
}

vec3 calcNormal(vec3 p, float e) {
  vec2 k = vec2(1.0, -1.0);
  return safeNorm(k.xyy * map(p + k.xyy * e).x + k.yyx * map(p + k.yyx * e).x +
                  k.yxy * map(p + k.yxy * e).x + k.xxx * map(p + k.xxx * e).x);
}

// Light pulses racing down the corner strips, away from the camera
float chase(float z) {
  float x = fract((z - uScroll) / 9.0 + uChase);
  return (pow(max(0.0, 1.0 - x), 12.0) * (1.0 + 1.5 * uPulse) + 0.05) * (z > uDoor.x ? uLive : 1.0);
}

float lineGlow(vec3 ro, vec3 rd, vec3 o, vec3 d, float tHit, out float along) {
  vec3 w = ro - o;
  float b = dot(rd, d);
  float den = max(1e-4, 1.0 - b * b);
  float dw = dot(d, w), rw = dot(rd, w);
  float tr = (b * dw - rw) / den;
  float tb = (dw - b * rw) / den;
  along = tb;
  if (tr < 0.0 || tr > tHit || tb < 0.0) return 1e3;
  return length(ro + rd * tr - (o + d * tb));
}

// The light in the door's seams at a radius u: the edge of each ring that has unlocked, and a thin line round the whole
float seams(float u, out float near) {
  float s = 1.0 * exp(-abs(u - RI) * 6.0) * (1.0 - smoothstep(1.0, 4.0, uDoor.y)); // round its edge, from the first beat
  near = RI;
  float best = abs(u - RI);
  for (int i = 0; i < 4; i++) {
    float r0 = max(1.36 * float(i), uDoor.y);
    if (i == 0 && uDoor.y < 0.05) continue;
    float d = abs(u - r0);
    s += uFree[i] * exp(-d * 7.0);
    if (d < best && uFree[i] > 0.3) { best = d; near = r0; }
  }
  return s;
}

void main() {
  vec3 rdV = normalize(vRay);
  vec2 q; float tg;
  bool through = gateHit(rdV, q, tg);
  if (uSide > 1.5 && !through) discard;
  vec3 ro = uCorPos;
  vec3 rd = uCorRot * rdV;

  float tMax = 78.0;
  bool gate = false;
  if (uSide < 1.5 && through) { tMax = min(tMax, tg); gate = true; }

  float t = 0.02;
  vec2 h = vec2(1e3, -1.0);
  bool hit = false;
  float gT = 0.0, gF = 0.0, gC = 0.0;
  float cT = 1e3, cF = 1e3; // nearest approach to the neon, in pixel footprints (anti-aliased thin lines far away)
  float zT = 0.0, zF = 0.0; // where that was
  for (int i = 0; i < 110; i++) {
    vec3 p = ro + rd * t;
    h = map(p);
    float sl = clamp(h.x, 0.02, 0.6);
    float fp = max(t * uPix, 1e-4);
    float live = p.z > uDoor.x ? uLive : 1.0;
    float rT = max(gTube, 0.0) / fp, rF = max(gFrame, 0.0) / fp;
    if (rT < cT) { cT = rT; zT = p.z; }
    if (rF < cF) { cF = rF; zF = p.z; }
    gT += exp(-max(gTube, 0.0) * 9.0) * sl * live;
    gF += exp(-max(gFrame, 0.0) * 10.0) * sl * live;
    if (gChase < 0.8) gC += exp(-max(gChase, 0.0) * 12.0) * sl * chase(p.z);
    if (h.x < 0.0012 * t) { hit = true; break; }
    t += h.x * 0.92;
    if (t > tMax) break;
  }
  if (!hit && t < tMax && h.x < 0.3) hit = true; // out of steps at a grazing angle: shade what is there
  if (!hit) t = tMax;
  if (uSide > 0.5 && uSide < 1.5 && !hit && gate) discard; // the other world is seen here

  vec3 col = vec3(0.0);
  vec3 pos = ro + rd * t;
  float pz = pos.z - uScroll;
  bool onDoor = false;
  if (hit) {
    float m = h.y;
    onDoor = m > 7.5;
    vec3 n = calcNormal(pos, 0.0015 * max(1.0, t * 0.5));
    vec2 f = fold8(pos.xy);
    float u = f.x, v = f.y;
    float id = floor(pz / S_);
    float zl = pz - (id + 0.5) * S_;
    float fid = floor(pz / S_ + 0.5);
    float zf = pz - fid * S_;
    float bg = bayGlow(pos.z, id);
    float fg = bayGlow(pos.z, fid);

    // Light from the nearest tube rings (this bay's and the next) and the nearest frames
    float tubeU = RI + 0.06;
    vec3 lit = vec3(0.0), spc = vec3(0.0);
    float ao = 1.0;
    if (m < 1.5 || abs(m - 3.0) < 0.5 || abs(m - 6.0) < 0.5 || onDoor) {
      vec3 vv = -rd;
      float sb = zl >= 0.0 ? 1.0 : -1.0, sf = zf >= 0.0 ? 1.0 : -1.0;
      for (int k = 0; k < 2; k++) {
        float dz = k == 0 ? zl : zl - sb * S_;
        vec3 lp = vec3(pos.xy * (tubeU / max(u, 0.1)), pos.z - dz);
        vec3 L = lp - pos;
        float d2 = dot(L, L);
        L *= inversesqrt(max(d2, 1e-6));
        vec3 li = uTubeCol * (k == 0 ? bg : bayGlow(pos.z - dz, id + sb)) / (1.0 + d2 * 0.9);
        lit += li * (max(dot(n, L), 0.0) * 0.8 + 0.2) * 1.6;
        spc += li * pow(clamp(dot(n, safeNorm(L + vv)), 0.0, 1.0), 48.0) * 6.0;
        float dzf = k == 0 ? zf : zf - sf * S_;
        vec3 lf = vec3(pos.xy * ((RF - 0.19) / max(u, 0.1)), pos.z - dzf);
        vec3 Lf = lf - pos;
        float d2f = dot(Lf, Lf);
        Lf *= inversesqrt(max(d2f, 1e-6));
        vec3 lfi = uFrameCol * (k == 0 ? fg : bayGlow(pos.z - dzf, fid + sf)) / (1.0 + d2f * 0.45);
        lit += lfi * (max(dot(n, Lf), 0.0) * 0.8 + 0.2) * 1.4;
        spc += lfi * pow(clamp(dot(n, safeNorm(Lf + vv)), 0.0, 1.0), 48.0) * 6.0;
      }
      float live = pos.z > uDoor.x ? uLive : 1.0;
      // light bouncing around a corridor full of neon
      lit += (uTubeCol + uFrameCol) * 0.025 * (0.8 + 0.4 * uPulse) * live;
      // The logo lights the bays as they pass it
      vec3 Lg = uLogoCor - pos;
      float dLg = dot(Lg, Lg);
      lit += uEdgeCol * 1.2 * (0.8 + 0.8 * uPulse) * (max(dot(n, Lg * inversesqrt(dLg + 1e-4)), 0.0) * 0.7 + 0.3) / (1.0 + dLg * 0.08) * live;
      // The gate's light from ahead, and a dim fill from the camera so faces read
      lit += uPortalCol * 0.25 * max(dot(n, vec3(0.0, 0.0, -1.0)), 0.0) * (0.6 + 0.6 * uPulse) * live;
      lit += uHazeCol * 0.05 * (0.5 + 0.5 * max(dot(n, -rd), 0.0)) * (0.35 + 0.65 * live);
      // The light that breaks through the door
      if (uDoor.x < 5.0 && pos.z > uDoor.x - 1.0) {
        float near;
        float s = seams(u, near);
        vec3 Ld = vec3(safeNorm(vec3(pos.xy, 0.0)).xy * (near - u), -0.25);
        float dl = length(Ld);
        float open = uDoor.y / ${DOOR_OPEN.toFixed(2)};
        float up = pos.z - uDoor.x;
        vec3 e = mix(uPortalCol, vec3(1.0), 0.22) * (0.45 + 1.1 * uPulse);
        lit += e * (0.7 + 1.75 * max(uFree.x, max(uFree.y, max(uFree.z, uFree.w)))) * (max(dot(n, Ld / max(dl, 1e-3)), 0.0) * 0.8 + 0.2) * exp(-dl * 2.7) * exp(-up * 0.35) * 5.0;
        lit += e * 0.05 * (0.4 + 0.6 * max(dot(n, vec3(0.0, 0.8, 0.6)), 0.0)); // and a little of it hangs in the air on our side
        lit += e * open * 3.0 * max(dot(n, vec3(-safeNorm(vec3(pos.xy, 0.0)).xy, -0.4)), 0.0) / (1.0 + up * 0.35);
        spc += e * s * 0.25;
      }

      ao = clamp(map(pos + n * 0.35).x / 0.35, 0.0, 1.0);
      ao = 0.35 + 0.65 * ao;
    }

    if (m < 0.5) {
      // Wall plates: panel seams, rivets, some glowing vents
      vec2 pg = vec2(v / 2.48, pz / 2.25);
      vec2 cell = floor(pg);
      vec2 g = fract(pg) - 0.5;
      float seam = smoothstep(0.485, 0.5, max(abs(g.x), abs(g.y)));
      float ph = hash21(mod(cell, vec2(64.0, ${PANEL_ROWS}.0)) + floor(u * 0.1));
      vec3 alb = vec3(0.02 + 0.05 * ph) * (1.0 - seam * 0.5);
      col = alb * lit * ao;
      float vent = step(0.82, ph) * (1.0 - smoothstep(0.0, 0.08, abs(g.y))) * step(abs(g.x), 0.3);
      col += uLampCol * vent * (0.15 + 0.35 * uPulse) * (pos.z > uDoor.x ? uLive : 1.0);
      float rough = 0.25 + 0.5 * ph;
      col += spc * 0.05 * (1.0 - rough) * (1.0 - seam) * ao;
      vec3 rr = reflect(rd, n);
      float fr = 0.03 + 0.3 * fresnel(rd, n, 5.0);
      col += corridorSeen(pos, rr, true) * fr * (1.0 - rough) * (1.0 - seam) * ao * (0.5 + uFloorGloss * step(0.5, n.y));
    } else if (m < 1.5) {
      // Bulkheads: dark painted metal, seams, bolts; lamps on the faces that look at the camera
      vec3 alb = vec3(0.045);
      float face = step(0.7, n.z);
      float seam = smoothstep(0.47, 0.5, abs(fract(v) - 0.5)) * face;
      float bolt = face * (1.0 - smoothstep(0.04, 0.07, length(vec2(fract(v / 0.62) - 0.5, (u - (RI + 1.72)) / 0.62))));
      col = alb * (1.0 - seam * 0.6) * lit * ao;
      col += lit * bolt * 0.12;
      col += spc * 0.035 * (1.0 - seam * 0.8) * ao;
      // lamps: one per side, chasing around the octagon on the beat
      vec2 ap = pos.xy;
      float sector = floor(mod(angle(ap) / 0.78539816 + 0.5, 8.0));
      float on = step(mod(sector + id + uLampStep, 4.0), 0.5);
      float lamp = face * step(abs(v), 0.8) * step(abs(u - (RI + 1.2)), 0.16);
      float live = pos.z > uDoor.x ? uLive : 1.0;
      col += uLampCol * lamp * (0.12 + on * (0.5 + 0.7 * uPulse)) * live;
      // a fine light line on the collar's lip, tracing the bulkhead's opening
      float lip = face * (1.0 - smoothstep(0.0, 0.035, abs(u - (RI + 0.22))));
      col += mix(uFrameCol, uTubeCol, 0.5) * lip * (0.35 * live + 0.5 * bg);
      vec3 rr = reflect(rd, n);
      float fr = 0.06 + 0.6 * fresnel(rd, n, 5.0);
      col += corridorSeen(pos, rr, true) * fr * 0.7 * ao;
    } else if (m < 2.5) {
      col = (uTubeCol * 1.2 + 0.25) * bg;
    } else if (m < 3.5) {
      vec3 alb = vec3(0.06);
      col = alb * lit * ao + spc * 0.12 * ao;
      vec3 rr = reflect(rd, n);
      col += corridorSeen(pos, rr, true) * (0.1 + 0.5 * fresnel(rd, n, 4.0));
    } else if (m < 5.5) {
      col = (uFrameCol * 1.3 + 0.25) * fg;
    } else if (m < 6.5) {
      vec3 alb = vec3(0.04);
      col = alb * lit * ao + spc * 0.12 * ao;
      vec3 rr = reflect(rd, n);
      col += corridorSeen(pos, rr, false) * (0.12 + 0.6 * fresnel(rd, n, 5.0));
    } else if (m < 7.5) {
      col = (uLampCol * 1.2 + 0.2) * chase(pos.z);
    } else {
      // The door: worn iron, brushed round, with lamps that light on each ring as it unlocks
      float ang = angle(pos.xy);
      float brush = hash21(floor(vec2(u * 26.0, ang * 5.0 + u * 3.0)));
      float wear = 0.5 + 0.5 * sin(pos.x * 2.3 + sin(pos.y * 1.9) * 2.0) * sin(pos.y * 2.7 + 1.0);
      vec3 alb = vec3(0.055 + 0.03 * brush + 0.04 * wear);
      col = alb * lit * ao + spc * 0.10 * ao * (0.6 + 0.4 * brush);
      vec3 rr = reflect(rd, n);
      col += uHazeCol * 0.05 * fresnel(rd, n, 3.0) * ao;
      if (pos.z < uDoor.x + 0.95) for (int i = 0; i < 4; i++) {
        float r0 = max(1.36 * float(i), uDoor.y);
        float a = uTurn[i];
        vec2 fr = fold8(vec2(cos(a) * pos.x - sin(a) * pos.y, sin(a) * pos.x + cos(a) * pos.y));
        float zi = pos.z - uDoor.x - 0.26 * float(i);
        float here = step(abs(zi - 0.1), 0.2) * step(r0, fr.x) * step(fr.x, r0 + 1.4);
        float slot = step(abs(fr.x - r0 - 1.12), 0.045) * step(fr.y, 0.10 + 0.13 * r0) * step(0.8, n.z);
        col += (uLampCol * 1.3 + 0.1) * slot * here * (0.03 + uFree[i] * (0.5 + 0.8 * uPulse));
      }
    }
  } else if (gate) {
    // the gate, while no other world is behind it yet
    col = gateLight(q, uGate.z) * uGateGlow + gateRim(q) * (0.5 + 0.5 * uPulse);
  }

  // Haze: fog towards the gate's colour, neon halos, beams
  float open = uDoor.x < 5.0 ? uDoor.y / ${DOOR_OPEN.toFixed(2)} : 1.0;
  float lead = pos.z > uDoor.x - 0.8 && uDoor.x < 5.0 ? uLive : 1.0;
  float fog = exp(-t * 0.032);
  vec3 hz = uHazeCol * (0.015 + 0.025 * uKickE) + uPortalCol * pow(max(-rd.z, 0.0), 12.0) * (0.07 + 0.05 * uKickE);
  col = col * fog + hz * (1.0 - fog) * uHaze * lead;
  // far neon that the march stepped over: an anti-aliased line from the nearest approach
  {
    float zcT = zT - uScroll;
    float zcF = zF - uScroll;
    float notT = (hit && abs(h.y - 2.0) < 0.5) ? 0.0 : 1.0;
    float notF = (hit && abs(h.y - 5.0) < 0.5) ? 0.0 : 1.0;
    col += (uTubeCol * 1.2 + 0.25) * (1.0 - smoothstep(0.2, 1.5, cT)) * bayGlow(zT, floor(zcT / S_)) * 0.45 * notT * exp(-max(0.0, -zT) * 0.035);
    col += (uFrameCol * 1.3 + 0.25) * (1.0 - smoothstep(0.2, 1.5, cF)) * bayGlow(zF, floor(zcF / S_ + 0.5)) * 0.45 * notF * exp(-max(0.0, -zF) * 0.035);
  }
  col += uTubeCol * gT * 0.0035 * (0.6 + 1.2 * uKickE) * uHaze;
  col += uFrameCol * gF * 0.003 * (0.6 + 1.2 * uKickE) * uHaze;
  col += uLampCol * gC * 0.03 * (0.5 + 1.0 * uPulse);

  float tHit = hit ? t : 1e3;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 0.78539816 + uBeamRot + 0.3927;
    vec3 d = normalize(vec3(cos(a) * uBeamSpread, sin(a) * uBeamSpread, 1.0));
    float along;
    float dist = lineGlow(ro, rd, vec3(0.0, 0.0, uGateZ), d, tHit, along);
    float wdt = 0.035 + max(along, 0.0) * 0.007;
    float b = exp(-dist * dist / (wdt * wdt)) * smoothstep(1.0, 7.0, along) * (1.0 - smoothstep(-uGateZ - 14.0, -uGateZ - 2.0, along));
    col += mix(uPortalCol, uFrameCol, mod(float(i), 2.0)) * b * uBeamAmt * 0.22;
  }
  // An anamorphic streak through the gate's core (dimmed where the logo hides it)
  {
    vec3 cx = uCorRot[0], cy = uCorRot[1], cf = -uCorRot[2];
    vec3 pc = vec3(0.0, 0.0, uGateZ) - ro;
    vec2 sp = vec2(dot(rd, cx), dot(rd, cy)) / max(dot(rd, cf), 1e-3);
    vec2 sc = vec2(dot(pc, cx), dot(pc, cy)) / max(dot(pc, cf), 1e-3);
    vec2 dd = sp - sc;
    vec3 L = logoAlong(ro, pc / max(length(pc), 1e-3), uLogoCor, uLogoCorRot, 0.0);
    float streak = exp(-abs(dd.y) * 70.0) * exp(-abs(dd.x) * 1.1) * smoothstep(0.02, 0.25, abs(dd.x));
    col += mix(uPortalCol, uFrameCol, 0.4) * streak * uFlare * (1.0 - 0.75 * L.x) * open;
  }
  // The light that pours through the door as it opens, and round its edge while it is shut
  if (uDoor.x < 5.0 && rd.z < -1e-3) {
    float td = (uDoor.x + 1.2 - ro.z) / rd.z;
    if (td > 0.0) {
      vec2 dq = ro.xy + rd.xy * td;
      float u = fold8(dq).x, near;
      float s = seams(u, near);
      float a = angle(dq);
      float rays = 0.65 + 0.35 * sin(a * 9.0 + uTime * 0.31) * sin(a * 17.0 - uTime * 0.23);
      float pour = uDoor.y > 0.02 ? exp(-max(u - uDoor.y, 0.0) * 0.8) * smoothstep(0.0, 1.5, uDoor.y) : 0.0;
      col += mix(uPortalCol, vec3(1.0), 0.22) * (0.5 + 0.9 * uPulse) * (pour * rays * 0.13 + s * s * 0.34) * smoothstep(1.0, 8.0, -uDoor.x);
    }
  }
  // the logo's own glow in the haze, and a thin shadow just around the letters
  {
    vec3 L = logoAlong(ro, rd, uLogoCor, uLogoCorRot, 1.0);
    if (L.z < t) col = col * behindLogo(ro, rd, uLogoCor, uLogoCorRot, t) + uEdgeCol * L.y * L.y * 0.05 * (0.8 + 0.8 * uPulse) * exp(-L.z * 0.03);
  }

  { vec4 st = steamAt(rd) * smoothstep(3.0, 17.0, t); col = col * (1.0 - st.a) + st.rgb; } // what is beside us stands before it
  gl_FragColor = vec4(lastSteps(col, q), 0.0); // (its alpha: how much of the hall's floor a pixel is)
  float vz = t * rdV.z;
  float nd = (uDepthAB.x * vz + uDepthAB.y) / max(-vz, 1e-4);
  gl_FragDepth = (hit || gate) ? clamp(nd * 0.5 + 0.5, 0.0, 1.0) : 1.0;
}`;

const HALL_FS = /* glsl */ `
uniform vec2 uDepthAB;
uniform float uPix, uAir, uCrack, uDance;
uniform vec4 uBeamO[14], uBeamD[14]; // the narrow beams: where each begins and its light; where it goes and how far
uniform vec3 uBeamC[14];
uniform float uBang;                 // the drop's one flash: 1 on its first beat, gone within the second
uniform float uSpot;                 // the hot spot where they meet
uniform float uBeamOn, uSteps;       // 0 none, 1 they sweep, 2 they point at the logo; how finely the light in the air is gone through
uniform vec2 uTile;      // the dance floor: which tiles, the beat's decay
varying vec3 vRay;

// The openings of a window's stone, as its picture has them: one broad pointed window, over it a wheel of round ones, one more in the
// head and two at its sides. q: along the wall from the window's middle (0 and up), and up. How far inside an opening it is
float opening(vec2 q) {
  float o = max(min(4.5645 - length(vec2(q.x + 1.2145, max(q.y - 22.5, 0.0))), q.y - 4.35), 0.58 - length(q - vec2(2.85, 27.10)));
  if (q.y < 25.0) return o;
  vec2 w = abs(vec2(q.x, q.y - 30.05));
  if (w.y > w.x) w = w.yx;
  float c = max(0.93 - length(w), max(0.565 - min(length(w - vec2(1.62, 0.0)), length(w - vec2(1.1455))), 0.38 - length(w - vec2(2.171, 0.8993))));
  return max(o, max(c, 1.05 - length(q - vec2(0.0, 34.10))));
}
// x: distance, y: material. 0 floor, 1 pillar, 2 vault, 3 rib, 4 wall, 5 glass
vec2 hall(vec3 p) {
  float x = abs(p.x), zc = p.z - uHScroll;
  float zl = mod(zc + 0.5 * BAY, BAY) - 0.5 * BAY, zb = 0.5 * BAY - abs(zl);
  float up = HS - p.y, yu = max(-up, 0.0);
  float d2 = 22.1 - length(vec2(zb + 17.1, yu));   // each bay's pointed vault from below (along)
  vec2 r = vec2(p.y, 0.0);
  if (up > 1.5) { if (up - 0.4 < r.x) r = vec2(up - 0.4, 2.0); } else {
  float d1 = 15.78 - length(vec2(x + 7.28, yu));   // and the nave's (across)
  float d3 = 6.06 - length(vec2(abs(x - 11.0) + 4.06, yu)); // and an arch over each side aisle, from pillar to wall
  float dv = max(max(max(d1, d2), d3), up);
  if (dv < r.x) r = vec2(dv, 2.0);
  // Ribs: across the nave over each pair of pillars, the diagonals where the two vaults meet, and round each window
  float rib = min(length(vec2(d1, zl)) - 0.40, length(vec2(d1, d2)) - 0.24);
  rib = min(rib, length(vec2(d2, x - WX)) - 0.34);
  rib = min(rib, length(vec2(d3, zl)) - 0.30);
  rib = max(rib, up - 0.4) * 0.75;
  if (rib < r.x) r = vec2(rib, 3.0);
  }
  // Pillars: a round core with eight shafts, on a plinth, ringed three times, opening into a capital
  vec2 q = vec2(x - PX, zl);
  float far = length(q) - 1.6;
  float dp = far;
  if (far < 0.7) {
    vec2 a = abs(q); if (a.y > a.x) a = a.yx;
    float y = p.y;
    float prof = 0.07 * (exp(-sq((y - 9.0) * 5.0)) + exp(-sq((y - 17.0) * 5.0)));
    prof += 0.42 * smoothstep(23.9, 26.0, y) + 0.10 * (1.0 - smoothstep(0.0, 0.12, abs(y - 23.7)));
    prof += 0.16 * (1.0 - smoothstep(1.5, 1.9, y)) + 0.07 * (1.0 - smoothstep(0.0, 0.14, abs(y - 2.15)));
    dp = min(length(q) - 0.50, min(length(a - vec2(0.61, 0.0)), length(a - vec2(0.44, 0.44)) + 0.03) - 0.155) - prof;
    float pl = max(a.x, a.x * 0.70710678 + a.y * 0.70710678);
    dp = min(dp, max(pl - 1.12 + 0.10 * smoothstep(0.85, 0.95, y), y - 1.25));
    dp = max(dp, y - HS - 0.7) * 0.8;
  }
  if (dp < r.x) r = vec2(dp, 1.0);
  // Walls: all window between the piers, the panes set back
  float win = min(d2 - 1.05, p.y - 3.9);
  float dw = max(WX - x, win);
  dw = min(dw, max(WX + 0.4 - x, min(d2 - 1.35, p.y - 4.3)));
  dw = min(dw, length(vec2(x - WX, zl)) - 0.5);
  dw = min(dw, max(sdBox2(vec2(x - WX, p.y - 3.7), vec2(0.35, 0.14)), 0.0) - 0.03); // the sill
  // the window's own stone: a pierced slab before the panes (thin about the small round ones: they are seen from far aside)
  if (x < WX - 0.6) dw = min(dw, WX + 0.5 - x);
  else { float th = 0.11 - 0.07 * smoothstep(25.6, 26.6, p.y); vec2 k = vec2(opening(vec2(zb, p.y)) + 0.05, abs(x - WX - 0.85 + th) - th); dw = min(dw, length(max(k, 0.0)) + min(max(k.x, k.y), 0.0) - 0.05); }
  if (dw < r.x) r = vec2(dw, 4.0);
  float dg = WX + 0.85 - x;
  if (dg < r.x) r = vec2(dg, 5.0);
  return r;
}
vec3 hallNormal(vec3 p, float e) {
  vec2 k = vec2(1.0, -1.0);
  return safeNorm(k.xyy * hall(p + k.xyy * e).x + k.yyx * hall(p + k.yyx * e).x +
                  k.yxy * hall(p + k.yxy * e).x + k.xxx * hall(p + k.xxx * e).x);
}
float cloudy(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x), f.y);
}
// The roof's stones, seen from below: x how far to the nearest crack, y the stone's own number
vec2 stones(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float a = 8.0, b = 8.0, n = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), c = mod(i + g, vec2(${(HALL_PERIOD / 2.5).toFixed(1)}));
    vec2 o = g + 0.15 + 0.7 * vec2(hash21(c), hash21(c + 31.0)) - f;
    float d = dot(o, o);
    if (d < a) { b = a; a = d; n = hash21(c + 77.0); } else if (d < b) b = d;
  }
  return vec2(sqrt(b) - sqrt(a), n);
}
float beamGlow(vec3 ro, vec3 rd, vec3 o, vec3 d, float tHit, float len) {
  vec3 w = ro - o;
  float b = dot(rd, d), den = max(1e-4, 1.0 - b * b);
  float dw = dot(d, w), rw = dot(rd, w);
  float tr = clamp((b * dw - rw) / den, 0.0, tHit);
  float tb = clamp(dot(ro + rd * tr - o, d), 0.0, len);
  float dist = length(ro + rd * tr - (o + d * tb));
  float wd = 0.05 + tb * 0.016;
  float along = tb / max(len, 1.0), to = uBeamOn - 1.0;
  float run = mix((1.0 - smoothstep(0.35, 0.88, along)) * (0.35 + 0.65 * exp(-tb * 0.05)), 0.25 + 0.95 * along * along, to);
  return exp(-dist * dist / (wd * wd)) * smoothstep(3.0, 14.0, tr) * min(1.0 / sqrt(den), 4.0) * run;
}

void main() {
  vec3 rdV = normalize(vRay);
  vec2 gq; float tg;
  bool through = gateHit(rdV, gq, tg);
  if (uSide > 1.5 && !through) discard;
  vec3 ro = uHallPos, rd = uHallRot * rdV;

  float tRose = rd.z < -1e-3 ? (uRoseAt.x - ro.z) / rd.z : 1e4;
  float tMax = min(tRose, 110.0);
  bool gate = uSide > 0.5 && uSide < 1.5 && through;
  if (gate) tMax = min(tMax, tg);

  float t = 0.05;
  vec2 h = vec2(1.0, -1.0);
  bool hit = false;
  for (int i = 0; i < 100; i++) {
    h = hall(ro + rd * t);
    if (h.x < 0.0011 * t) { hit = true; break; }
    t += h.x * 0.93;
    if (t > tMax) break;
  }
  if (!hit && t < tMax && h.x < 0.4) hit = true;
  if (!hit) t = tMax;
  if (gate && !hit) discard;

  vec3 col = vec3(0.0);
  vec3 pos = ro + rd * t;
  float m = hit ? h.y : -1.0;
  bool isSky = false;
  vec3 shockC = uColCol * uShock.y * exp(-sq((length(pos - vec3(uColAt.x, 0.0, uColAt.z)) - uShock.x) * 0.35));

  if (hit && m > 4.5) {
    // Glass: the panes with the light behind them; dark lead and tracery between
    float sx = sign(pos.x);
    float zc = pos.z - uHScroll, id = floor(zc / BAY);
    vec2 uv = vec2((zc - (id + 0.5) * BAY) / 7.8 + 0.5, (pos.y - 4.0) / 34.0);
    float fp = t * uPix;
    vec4 g = textureGrad(uGlass, bayUv(uv, id, sx), vec2(1.4 * fp / max(abs(rd.x), 0.05) / 39.0, 0.0), vec2(0.0, 1.4 * fp / 34.0)); // (a little softer than sharp: the lead is fine, and the camera drifts)
    g.rgb *= GLASS * step(abs(uv.x - 0.5), 0.5) * step(uv.y, 1.0);
    float lv = winLevel(id, sx);
    float shine = 0.8 + 0.5 * smoothstep(-0.2, 0.9, dot(rd, normalize(vec3(sx, uSun.x, uSun.y)))); // brighter towards the sun
    float tw = 1.0 + 0.35 * sin(uClock * (0.6 + 2.0 * g.a) + g.a * 60.0) * (1.0 - 0.6 * uWin.w);     // each pane breathes on its own
    if (uWinBeat.z > 1.5) { // columns of light: each window filled to its own height, falling back until the next beat
      float top = (0.25 + 0.75 * hash21(vec2(mod(id, ${HALL_CELLS}.0), uWinBeat.y + sx * 70.0))) * (0.35 + 0.65 * uWinBeat.x);
      lv *= mix(1.0, 0.22 + 1.5 * (1.0 - smoothstep(top - 0.02, top + 0.02, uv.y)), uWin.w);
    }
    col = glassCol(g.rgb) * (lv * shine * tw * 1.25) + uHazeCol * 0.008;
    col += glassCol(vec3(0.33)) * lv * 0.03;
  } else if (hit) {
    vec3 n = hallNormal(pos, 0.002 * max(1.0, t * 0.35));
    float x = abs(pos.x), sx = sign(pos.x), zc = pos.z - uHScroll;
    float ao = clamp(hall(pos + n * 0.7).x / 0.7, 0.0, 1.0);
    ao = 0.3 + 0.7 * ao;
    // Light through the windows of both sides, the glow of the walls of glass, the shaft of light, the wave from its foot
    vec3 lit = vec3(0.0);
    for (int s = 0; s < 2; s++) {
      float side = s == 0 ? -1.0 : 1.0, amt = s == 0 ? uSides.x : uSides.y;
      vec3 l = normalize(vec3(side, uSun.x, uSun.y));
      float nl = dot(n, l);
      if (nl > 0.0 && amt > 0.0) lit += winLight(pos + n * 0.06, side, 3.4 + 0.02 * t) * (nl * amt * uSun.z);
    }
    float zone = smoothstep(-6.0, 8.0, pos.y) * (1.0 - 0.45 * smoothstep(26.0, 40.0, pos.y));
    float kL = winLevel(floor(zc / BAY), sx);
    vec3 glow = glassCol(vec3(0.30, 0.34, 0.30)) * (0.45 * uWin.z + 0.55 * kL);
    lit += glow * zone * (0.14 + 1.5 * max(dot(n, vec3(sx * 0.94, 0.1, -0.33)), 0.0) + 0.16 * max(-n.x * sx, 0.0) + 0.45 * max(-n.y, 0.0)) * uAir;
    vec3 lc = vec3(uColAt.x - pos.x, 0.0, uColAt.z - pos.z);
    float dc2 = dot(lc, lc);
    lit += uColCol * uCol.x * step(uCol.y, pos.y + 2.0) * (max(dot(n, lc * inversesqrt(dc2 + 1e-3)), 0.0) + 0.08) * 16.0 / (16.0 + dc2);
    lit += shockC * 3.0;
    lit += uHazeCol * 0.035;
    lit += mix(uSkyCol, uGB, 0.3) * uOpen * 0.10 * max(n.y, 0.0);

    vec3 rr = reflect(rd, n);
    float fre = fresnel(rd, n, 4.0);
    if (m < 0.5) {
      // The floor: polished stone in an eight-sided pattern, a mirror for the windows
      vec2 fp = vec2(pos.x, zc) / 2.5;
      vec2 id = floor(fp), g = abs(fract(fp) - 0.5);
      float oct = max(max(g.x, g.y), (g.x + g.y) * 0.70710678) - 0.47;
      float px = t * uPix / 2.5 / max(-rd.y, 0.08);
      float edge = 1.0 - smoothstep(0.012, 0.012 + px * 1.5, abs(oct));
      float inOct = 1.0 - smoothstep(-px, px, oct);
      vec2 cid = mod(id, vec2(${(HALL_PERIOD / 2.5).toFixed(1)}));
      float tone = hash21(cid + 3.0);
      float vein = cloudy(vec2(pos.x, mod(zc, ${HALL_PERIOD.toFixed(1)})) * 1.7 + tone * 9.0);
      float fine = 1.0 / (1.0 + px * 6.0);
      vec3 alb = vec3(mix(0.05, 0.10 + 0.05 * tone * fine, inOct)) * (0.75 + 0.5 * vein * fine) * (1.0 - 0.6 * edge * fine);
      col = alb * lit * 1.5 * ao;
      float gloss = (0.10 + 0.75 * fre) * (0.75 + 0.35 * tone * inOct * fine);
      rr = normalize(rr + vec3(0.02 * (vein - 0.5), 0.0, 0.02 * (tone - 0.5)) * fine);
      vec3 seen = hallSeen(pos, rr, 2.4 + 0.02 * t);
      vec3 L = logoAlong(pos, rr, uLogoHall, uLogoHallRot, 2.0);
      seen = mix(seen, uLogoTint * 0.8, L.x) + uEdgeCol * L.y * 0.25;
      col += seen * gloss;
      // the dance floor: tiles that light on the beat
      float pick = hash21(cid + uTile.x * 17.0);
      float lane = step(abs(pos.x), 7.5);
      col += mix(uGA, uGB, step(0.5, tone)) * inOct * lane * uDance * (step(0.62, pick) * uTile.y * 0.55 + 0.02) * exp(-t * 0.02) * (0.6 + 0.4 * smoothstep(0.0, -0.4, oct));
      col += shockC * 0.35;
    } else if (m > 1.5 && m < 2.5) {
      // The vault: rubble between the ribs, painted with small stars; it cracks, and it goes
      vec2 st = stones(vec2(pos.x, mod(zc, ${HALL_PERIOD.toFixed(1)})) / 2.5);
      float gone = smoothstep(0.0, 0.12, uOpen * 1.15 - 0.03 - 0.9 * mix(st.y, clamp(length(pos.xz - uColAt.xz) / 45.0, 0.0, 1.0), 0.6));
      vec2 sg = vec2(pos.x, zc) * 1.1;
      float star = exp(-dot(fract(sg) - 0.5, fract(sg) - 0.5) * 90.0) * step(0.35, hash21(mod(floor(sg), ${(HALL_PERIOD * 1.1).toFixed(1)})));
      col = vec3(0.11) * lit * ao * (0.8 + 0.4 * st.y);
      col += mix(uGA, uGC, 0.35) * star * (0.05 + 0.25 * lum1(lit)) * (1.0 - uCrack);
      float burst = smoothstep(0.7, 1.0, uCrack);
      float line = exp(-st.x * mix(mix(30.0, 14.0, uCrack), 3.6, burst));
      col += mix(uGA * 1.0 + 0.1, vec3(1.9), burst) * line * uCrack * (0.35 + 0.65 * cloudy(sg * 0.8 + uClock * 2.0)) * (1.0 + 0.8 * uPulse) * 1.3;
      vec3 s = sky(rd);
      col = mix(col, s, gone);
      isSky = gone > 0.5;
      col += uGA * 1.5 * exp(-st.x * 12.0) * smoothstep(0.0, 0.5, gone) * (1.0 - smoothstep(0.5, 1.0, gone));
    } else {
      // Stone: courses of blocks, worn, a little gloss on the shafts
      float along = m < 3.5 && m > 2.5 ? pos.y * 0.8 + abs(pos.x) : pos.y;
      float row = floor(along / 1.15);
      float hx = m < 1.5 ? angle(vec2(x - PX, mod(zc + 5.0, BAY) - 5.0)) * 1.2 : zc;
      vec2 bl = vec2(hx / 2.0 + 0.5 * mod(row, 2.0), along / 1.15);
      vec2 bf = abs(fract(bl) - 0.5);
      float px = t * uPix;
      float joint = smoothstep(0.5 - 0.03 - px, 0.5 - 0.005, max(bf.x + (m < 1.5 ? -1.0 : 0.0), bf.y)) / (1.0 + px * 25.0);
      float tone = hash21(vec2(mod(floor(bl.x), ${(HALL_PERIOD / 2).toFixed(1)}), row) + m * 7.0);
      vec3 alb = vec3(0.17 + 0.07 * tone) * (1.0 - 0.5 * joint);
      if (m > 3.5 && pos.y < 3.4) { // a blind arcade under the windows
        vec2 a = vec2(mod(zc, 1.25) - 0.625, pos.y - 1.9);
        float ar = a.y > 0.0 ? length(vec2(abs(a.x) + 0.35, a.y)) - 0.85 : abs(a.x) - 0.5;
        alb *= 1.0 - 0.6 * smoothstep(0.02, -0.06, ar) + 0.5 * smoothstep(0.07, 0.0, abs(ar));
      }
      col = alb * lit * ao;
      if (fre > 0.06 && m < 1.5) col += hallSeen(pos, rr, 5.0) * 0.22 * (fre - 0.06) * ao; // the shafts shine at their edges
      col += shockC * 0.10;
    }
  } else if (tRose < 1e3 && t >= tRose - 0.01) {
    col = roseSeen(pos.xy, 0.0) * (1.0 + 0.5 * uPulse * uWin.w) + uHazeCol * 0.015;
    if (pos.y > 40.0) col = mix(col, sky(rd), uOpen);
  }

  // ---- What hangs in the air ----
  float tEnd = hit ? t : tMax;
  float fog = isSky ? 1.0 : exp(-t * 0.0125);
  vec3 air = uHazeCol * 0.012 + glassCol(vec3(0.3)) * 0.028 * (0.5 * uWin.x * (1.0 - smoothstep(0.0, 60.0, uWin.y)) + uWin.z);
  col = col * fog + air * (1.0 - fog) * uAir;
  // The light of the windows in the haze: panes drawn out into the hall
  if (uAir > 0.0) {
    float T = min(tEnd, 62.0);
    float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec3 sum = vec3(0.0);
    float a0 = 0.0;
    for (int i = 0; i < 24; i++) {
      if (float(i) >= uSteps) break;
      float a1 = pow((float(i) + 1.0) / uSteps, 1.35) * T;
      float dt = a1 - a0;
      vec3 p = ro + rd * (a0 + dt * jit);
      a0 = a1;
      if (abs(p.x) > WX || p.y < 0.0) continue;
      float lod = clamp(5.0 + log2(max(dt, 0.1) * 0.8), 4.2, 7.0);
      float dens = 0.62 + 0.38 * sin(p.x * 0.45 + uClock * 0.35 + 1.3 * sin(p.y * 0.23 - uClock * 0.22)) * sin((p.z - uHScroll) * ${(Math.PI / 10).toFixed(7)} + p.y * 0.17);
      vec3 li = vec3(0.0);
      if (uSides.y > 0.02) li += winLight(p, 1.0, lod) * uSides.y;
      if (uSides.x > 0.02) li += winLight(p, -1.0, lod) * uSides.x;
      sum += li * dens * dt * exp(-(a0) * 0.018);
    }
    col += sum * 0.062 * uAir;
  }
  // The narrow beams, one from the head of each window
  if (uBeamOn > 0.0) for (int i = 0; i < 14; i++) col += uBeamC[i] * beamGlow(ro, rd, uBeamO[i].xyz, uBeamD[i].xyz, tEnd, uBeamD[i].w) * uBeamO[i].w;
  if (uSpot > 0.002) {
    vec3 w = uLogoHall - ro;
    float tl = max(dot(w, rd), 0.0);
    vec3 off = w - rd * tl;
    col += mix(uGA, vec3(1.0), 0.4) * uSpot * (exp(-dot(off, off) * 0.045) + 0.5 * exp(-dot(off, off) * 0.4)) * step(tl, tEnd + 4.0);
  }
  // The shaft of light from the open roof
  if (uCol.x > 0.001) {
    vec2 o = ro.xz - uColAt.xz, d = rd.xz;
    float dd = max(dot(d, d), 1e-3);
    float tc = clamp(-dot(o, d) / dd, 0.0, tEnd);
    vec2 q = o + d * tc;
    float y = ro.y + rd.y * tc;
    float s = (o.x * d.y - o.y * d.x) * inversesqrt(dd);      // the side it passes on: the streaks in the shaft follow it
    float str = 0.72 + 0.28 * sin(s * 2.1 + sin(uClock * 0.7)) * sin(s * 5.3 - uClock * 0.9) + 0.14 * sin(s * 13.0 + uClock * 1.7);
    float w = uCol.z;
    float core = exp(-dot(q, q) / (w * w)) + 0.10 * exp(-dot(q, q) / (w * w * 6.0));
    col += uColCol * uCol.x * core * str * smoothstep(uCol.y - 3.0, uCol.y + 3.0, y) * (0.12 + 0.88 * smoothstep(4.0, 40.0, y)) * min(inversesqrt(dd), 2.0) * 0.42;
  }
  // the logo's own glow in the haze, and a thin shadow just around the letters
  {
    vec3 L = logoAlong(ro, rd, uLogoHall, uLogoHallRot, 1.0);
    if (L.z < t) col = col * behindLogo(ro, rd, uLogoHall, uLogoHallRot, t) + uEdgeCol * L.y * L.y * 0.05 * (0.8 + 0.8 * uPulse) * exp(-L.z * 0.02);
  }
  // The bang: a burst of light behind the logo; what stands before it (the letters, the stones, the crowd) is dark on it.
  // (It is part of the picture, so all of the last steps go over it. The gate's light never has to: the bang is out before the hall can stand behind the gate)
  if (uBang > 0.004) {
    vec3 c = safeNorm(uLogoHall - ro);
    vec3 rx = safeNorm(cross(c, vec3(0.0, 1.0, 0.0))), ry = cross(rx, c);
    vec2 e = vec2(dot(rd, rx), dot(rd, ry)) / max(dot(rd, c), 0.05);
    float r = length(e), a = angle(e);
    float rays = 0.62 + 0.38 * sin(a * 11.0 + 1.0) * sin(a * 27.0) + 0.25 * sin(a * 7.0 + 2.0);
    col += mix(uColCol, vec3(1.0), 0.5) * uBang * (1.5 * exp(-e.x * e.x * 7.0) * smoothstep(-0.62, -0.1, e.y) + 0.55 * exp(-r * r * 3.0) + 0.42 * rays * exp(-r * 1.5));
  }

  gl_FragColor = vec4(lastSteps(col, gq), hit && m < 0.5 ? 1.0 : 0.0); // its alpha: how much of the floor a pixel is, for the candles' reflections
  float vz = t * rdV.z;
  float nd = (uDepthAB.x * vz + uDepthAB.y) / max(-vz, 1e-4);
  gl_FragDepth = hit && !isSky ? clamp(nd * 0.5 + 0.5, 0.0, 1.0) : 1.0;
}`;

// ---- The logo: one chrome solid in both worlds, reflecting the one it hangs in ----
const LOGO_VS = /* glsl */ `
varying vec3 vP, vN, vNl;
varying vec2 vL;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vP = mv.xyz;
  vN = normalMatrix * normal;
  vNl = normal;
  vL = position.xy / 5.0;
  gl_Position = projectionMatrix * mv;
}`;

const LOGO_FS = /* glsl */ `
uniform sampler2D uSdf;
uniform float uInHall, uSweep, uInlay, uLogoLight, uCandle;
uniform vec3 uFlame;
varying vec3 vP, vN, vNl;
varying vec2 vL;
void main() {
  vec3 rdV = safeNorm(vP), nV = safeNorm(vN), nl = safeNorm(vNl);
  vec3 rV = reflect(rdV, nV);
  vec3 refl = vec3(0.0);
  if (uInHall < 1.0) refl += corridorSeen(uCorPos + uCorRot * vP, uCorRot * rV, false) * (1.0 - uInHall);
  if (uInHall > 0.0) refl += hallSeen(uHallPos + uHallRot * vP, uHallRot * rV, 1.5) * 1.3 * uInHall;
  float fres = fresnel(rdV, nV, 3.0);
  vec3 rl = uLogoCorRot * (uCorRot * rV);
  // a studio's light on it: dark below, bright above, and a bright horizon line across the letters
  float up = smoothstep(-0.35, 0.55, rl.y);
  vec3 grad = mix(uHazeCol * 0.04, mix(vec3(1.0), uLogoTint, 0.5) * 1.15, up);
  float hy = (rl.y - 0.12) * 9.0;
  grad += uLogoTint * 1.1 * exp(-hy * hy);
  vec3 chrome = mix(refl * 0.8 + grad * 0.8, refl * 1.5 + grad * 0.42, uInHall) * mix(vec3(0.9), uLogoTint, 0.25) * (0.85 + 0.5 * fres);
  float front = smoothstep(0.6, 0.9, nl.z);
  float gx = (vL.x * 0.8 + vL.y * 1.5 - uSweep) * 3.2;
  float glint = exp(-gx * gx) * front;
  vec3 col = chrome * mix(0.3, 1.0, front) + uLogoTint * 0.06 * front;
  col += uEdgeCol * (1.0 - front) * (0.9 + 1.2 * uPulse) * mix(1.0, 0.45, uInHall);
  col += mix(vec3(1.0), uLogoTint, 0.4) * glint * (0.25 + 0.6 * uPulse);
  col += uPortalCol * fres * 0.5 * (1.0 - uInHall);
  // the shaft of light falls on its upper edges
  col += uColCol * uCol.x * uInHall * max(nl.y, 0.0) * 0.9;
  col *= uLogoLight;
  col += uFlame * uCandle * uInHall * mix(0.2, 1.0, min(uLogoLight * 1.5, 1.0)) * (0.55 * max(-nl.y, 0.0) + 0.22 * front * smoothstep(0.12, -0.22, vL.y));
  // a line of neon let into the face, following each letter's edge
  float d = (texture2D(uSdf, vec2(vL.x * 0.5 + 0.5, vL.y * 2.0 + 0.5)).r - 0.5) * 0.25;
  float w = max(fwidth(d), 1e-5);
  float line = (1.0 - smoothstep(0.0022, 0.0022 + 1.5 * w, abs(d + 0.0155))) * front * clamp(0.004 / w, 0.0, 1.0);
  col = mix(col, (uEdgeCol * 1.5 + 0.15) * (0.55 + 0.9 * uPulse) * min(uLogoLight * 1.8, 1.0), line * uInlay);
  vec4 st = steamAt(uCorRot * rdV) * (1.0 - uInHall);
  col = col * (1.0 - st.a) + st.rgb;
  col = mix(col, mix(uPortalCol, vec3(1.0), 0.2) * 0.06, flooded());
  gl_FragColor = vec4(col * uBlack, 1.0);
}`;

// Sparks: embers in the corridor's air that rush past the camera faster than the walls do;
// their streaks stretch with the shove of every beat and flare on the kick.
const SPARK_VS = /* glsl */ `
uniform float uTime, uSparkZ, uStreak, uSparkAmt, uAspect;
uniform vec3 uColA, uColB;
attribute vec4 aRand;
attribute vec2 aCorner;
varying vec3 vCol;
varying vec2 vC;
vec3 sparkPos(float back) {
  float a = aRand.x * 6.2831853 + uTime * (aRand.w - 0.5) * 0.25;
  float r = 0.7 + aRand.y * 4.2;
  float z = -mod(aRand.z * 60.0 - uSparkZ * (0.7 + 0.1 * floor(aRand.w * 7.0)), 60.0) + 0.5 - back;
  return vec3(cos(a) * r, sin(a) * r, z);
}
void main() {
  vec3 hp = sparkPos(0.0);
  float s = clamp((hp.z + 59.5) / 59.0, 0.0, 1.0); // 0 far away, 1 at the camera
  float tail = uStreak * (0.5 + aRand.w);
  vec4 h = projectionMatrix * modelViewMatrix * vec4(hp, 1.0);
  vec4 t = projectionMatrix * modelViewMatrix * vec4(sparkPos(tail), 1.0);
  vec2 hs = h.xy / max(h.w, 1e-3), ts = t.xy / max(t.w, 1e-3);
  vec2 dir = (hs - ts) * vec2(uAspect, 1.0);
  float len = length(dir);
  dir = len > 1e-5 ? dir / len : vec2(0.0, 1.0);
  vec2 perp = vec2(-dir.y, dir.x) / vec2(uAspect, 1.0);
  vec4 pos = mix(h, t, aCorner.x);
  float wpx = (1.0 + aRand.y * 1.6) * 2.0 / 1080.0;
  pos.xy += perp * aCorner.y * wpx * pos.w;
  // keep the streak at least a dot long
  pos.xy += dir / vec2(uAspect, 1.0) * (aCorner.x - 0.5) * -wpx * pos.w;
  gl_Position = (h.w < 0.2 || t.w < 0.2) ? vec4(2.0, 2.0, 2.0, 1.0) : pos;
  float fade = smoothstep(0.0, 0.35, s) * (1.0 - smoothstep(0.97, 1.0, s));
  float flick = 0.6 + 0.4 * sin(aRand.x * 80.0 + uTime * 25.0 * aRand.y);
  vCol = mix(uColA, uColB, aRand.y) * fade * flick * uSparkAmt * (1.0 - aCorner.x * 0.9);
  vC = aCorner;
}`;

const SPARK_FS = /* glsl */ `
varying vec3 vCol;
varying vec2 vC;
void main() {
  float a = exp(-vC.y * vC.y * 3.0);
  gl_FragColor = vec4(vCol * a, 1.0);
}`;

// Dust: motes hanging in the air of the corridor, glinting with the hats.
const DUST_VS = /* glsl */ `
uniform float uTime, uScroll, uSize, uHigh2, uDustAmt;
uniform vec3 uColA, uColB;
attribute vec4 aRand;
varying vec3 vCol;
void main() {
  vec3 p = position;
  p.z = -mod(-position.z - uScroll, ${DUST_LEN}.0) + 3.0;
  p.xy += vec2(sin(uTime * 0.3 + aRand.x * 6.28), cos(uTime * 0.25 + aRand.y * 6.28)) * 0.15;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.5 + aRand.z) / max(0.6, -mv.z);
  float tw = 0.4 + 0.6 * step(0.7, fract(aRand.w * 13.0 + uTime * (0.5 + aRand.x)));
  vCol = mix(uColA, uColB, aRand.y) * (0.12 + 0.45 * uHigh2 * tw) * uDustAmt * (1.0 - smoothstep(30.0, ${DUST_LEN - 6}.0, -mv.z)) * smoothstep(0.6, 2.0, -mv.z);
}`;

const DUST_FS = /* glsl */ `
varying vec3 vCol;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d);
  if (r > 0.25) discard;
  gl_FragColor = vec4(vCol * exp(-r * 16.0), 1.0);
}`;

// Motes in the hall: each shines in the colour of the light that falls on it, so the shafts are full of them.
// In a build they are grit that rains from the roof.
const MOTE_VS = /* glsl */ `
uniform float uSize, uFall, uMoteAmt, uGrit;
attribute vec4 aRand;
varying vec3 vCol;
void main() {
  vec3 p = vec3((aRand.x * 2.0 - 1.0) * 11.5, 0.0, -mod(aRand.z * 60.0 - uHScroll, 60.0) + 4.0);
  p.y = mod(aRand.y * 38.0 - uFall * (0.5 + floor(aRand.w * 8.0) / 8.0), 38.0); // eighths: uFall comes round at 80 times 38
  p.xz += vec2(sin(uClock * 0.31 + aRand.x * 40.0), cos(uClock * 0.27 + aRand.y * 40.0)) * 0.7;
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.45 + 1.1 * aRand.w * aRand.w) * mix(1.3, 1.9, uGrit) / max(0.6, -mv.z);
  float tw = 0.55 + 0.45 * sin(uClock * (1.5 + 3.0 * aRand.w) + aRand.x * 60.0);
  vec3 l = winLight(p, 1.0, 4.5) * uSides.y + winLight(p, -1.0, 4.5) * uSides.x;
  vec2 o = p.xz - uColAt.xz;
  l += uColCol * uCol.x * exp(-dot(o, o) / (uCol.z * uCol.z * 2.0)) * step(uCol.y, p.y) * 1.2;
  vCol = (l * 2.6 + uGA * (0.03 + 0.25 * uGrit)) * tw * uMoteAmt * smoothstep(0.8, 3.0, -mv.z) * (1.0 - smoothstep(35.0, 58.0, -mv.z));
}`;

// The roof's stones: they lie in the vault, and when it goes they are thrown up and out and then hang over the hall,
// turning slowly. Run backwards they find their places again.
const STONE_VS = /* glsl */ `
uniform float uFly, uHot;
attribute vec4 aSeed, aSpin;
varying vec3 vP, vW;
varying float vTone;
void main() {
  float x0 = (aSeed.x * 2.0 - 1.0) * 7.9;
  float z = -mod(aSeed.y * 80.0 - uHScroll, 80.0) + 8.0;
  vec3 p0 = vec3(x0, HS + sqrt(max(249.0 - (abs(x0) + 7.28) * (abs(x0) + 7.28), 0.0)), z);
  vec3 p1 = vec3(x0 * (0.9 + 0.5 * aSpin.w) + 2.0 * (aSpin.x - 0.5), 17.0 + 34.0 * aSeed.z, z + 12.0 * (aSpin.y - 0.5));
  float f = clamp(uFly * (0.8 + 0.4 * aSeed.w), 0.0, 1.0);
  vec3 c = mix(p0, p1, f);
  c.y += 34.0 * f * (1.0 - f) * (0.5 + aSpin.z) + 0.9 * f * sin(uClock * (0.15 + 0.2 * aSpin.x) + aSeed.x * 30.0);
  c.y += f * uLift * (16.0 + 30.0 * aSeed.w); // they rise away over a peak
  float by = step(0.86, aSpin.z); // one in seven comes past us
  float pass = by * smoothstep(0.02, 0.45, f) * (1.0 - smoothstep(0.55, 0.95, f));
  c = mix(c, vec3(sign(x0) * (4.5 + 3.0 * aSpin.x), uHallPos.y + 2.5 + 4.0 * aSpin.y, -18.0 + 24.0 * smoothstep(0.1, 0.8, f)), pass);
  float size = (0.34 + 1.4 * pow(aSeed.w, 4.0) + 0.6 * aSpin.w * aSpin.w) * mix(1.0, 0.6, by) * smoothstep(0.0, 0.03, uFly) * (1.0 - smoothstep(60.0, 71.0, -z));
  vec3 q = position * (0.62 + 0.76 * vec3(hash11(dot(position, vec3(3.1, 7.7, 5.3)) + aSeed.x * 91.0), hash11(dot(position, vec3(8.3, 2.9, 6.1)) + aSeed.y * 73.0), hash11(dot(position, vec3(4.7, 9.1, 1.9)) + aSeed.z * 57.0)));
  vec3 ax = safeNorm(aSpin.xyz - 0.5 + 1e-3);
  float th = uClock * (0.1 + 0.35 * aSpin.w) + f * 14.0 * (aSpin.x - 0.3), co = cos(th), si = sin(th);
  q = q * co + cross(ax, q) * si + ax * dot(ax, q) * (1.0 - co);
  // near the camera it shrinks away, by where its middle is: the whole stone at once, never a corner of it
  size *= smoothstep(4.0, 10.0, -(modelViewMatrix * vec4(c, 1.0)).z);
  vW = c + q * size;
  vec4 mv = modelViewMatrix * vec4(vW, 1.0);
  vP = mv.xyz;
  vTone = aSeed.w;
  gl_Position = size < 1e-3 ? vec4(3.0, 3.0, 3.0, 1.0) : projectionMatrix * mv;
}`;

const STONE_FS = /* glsl */ `
uniform float uFly, uHot;
varying vec3 vP, vW;
varying float vTone;
void main() {
  vec3 nV = safeNorm(cross(dFdx(vP), dFdy(vP)));
  vec3 n = uHallRot * nV;
  vec3 lc = vec3(uColAt.x - vW.x, 4.0, uColAt.z - vW.z);
  float d2 = dot(lc, lc);
  vec3 lit = uColCol * uCol.x * (max(dot(n, lc * inversesqrt(d2 + 1e-3)), 0.0) + 0.08) * 60.0 / (30.0 + d2);
  lit += glassCol(vec3(0.3)) * (uWin.x * 0.35 * max(-n.y, 0.0) + 0.04);
  lit += mix(uSkyCol, uGB, 0.3) * 0.22 * max(n.y, 0.0);
  vec3 col = vec3(0.09 + 0.06 * vTone) * lit * 1.4;
  col += uGA * uHot * (0.05 + 0.95 * fresnel(safeNorm(vP), nV, 3.0)) * 1.1; // still glowing along its edges
  col = mix(uHazeCol * 0.02, col, exp(min(vP.z, 0.0) * 0.012));
  gl_FragColor = vec4(col, 1.0);
}`;

// The neon rings: in the hall they hang over the nave like crowns of light; after the drop they spin round the logo
const RING_VS = /* glsl */ `
attribute vec4 aGlow; // colour, light
varying vec4 vGlow;
varying float vA;
varying vec3 vP;
void main() {
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
  vP = mv.xyz;
  vGlow = aGlow;
  vA = uv.x * 6.2831853;
  gl_Position = projectionMatrix * mv;
}`;
const RING_FS = /* glsl */ `
varying vec4 vGlow;
varying float vA;
varying vec3 vP;
void main() {
  float corner = pow(clamp(0.5 + 0.5 * cos(vA * 8.0), 0.0, 1.0), 24.0);
  vec3 c = (vGlow.rgb * (1.1 + 1.4 * corner) + 0.18 + 0.5 * corner) * vGlow.a * smoothstep(1.0, 7.0, -vP.z);
  gl_FragColor = vec4(c * exp(min(vP.z, 0.0) * 0.012), 1.0);
}`;

// Candles: small lights that rise through the hall and out under the sky
const CANDLE_VS = /* glsl */ `
uniform float uCandle, uRise, uMirror;
attribute vec4 aRand;
attribute vec2 aCorner;
varying vec2 vC;
varying vec4 vCol;
void main() {
  float x = (aRand.x * 2.0 - 1.0) * 11.0;
  float z = -mod(aRand.y * 50.0 - uHScroll, 50.0) + 2.0;
  float y = mod(aRand.z * 40.0 + uRise * (0.625 + floor(aRand.w * 6.0) / 8.0), 40.0);
  vec3 p = vec3(x + 0.7 * sin(uClock * 0.33 + aRand.w * 40.0), y * uMirror, z + 0.7 * cos(uClock * 0.27 + aRand.x * 40.0));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  float alive = smoothstep(aRand.w * 0.8, aRand.w * 0.8 + 0.2, uCandle);
  float size = (0.85 + 0.75 * aRand.w) * alive * (1.0 - smoothstep(36.0, 47.0, -z));
  mv.xy += vec2(aCorner.x, aCorner.y * uMirror) * size;
  gl_Position = size < 1e-3 ? vec4(3.0, 3.0, 3.0, 1.0) : projectionMatrix * mv;
  float flick = 0.82 + 0.18 * sin(uClock * (5.0 + 4.0 * aRand.x) + aRand.y * 90.0) * sin(uClock * 3.1 + aRand.z * 50.0);
  float ends = smoothstep(0.0, 2.0, y) * (1.0 - smoothstep(33.0, 40.0, y));
  vCol = vec4(1.0, 1.0, 1.0, flick * ends * smoothstep(6.0, 13.0, -mv.z) * exp(mv.z * 0.012) * (uMirror < 0.0 ? 0.22 : 1.0) * (0.8 + 0.5 * uPulse));
  vC = aCorner;
}`;
const CANDLE_FS = /* glsl */ `
uniform vec3 uFlame;
varying vec2 vC;
varying vec4 vCol;
void main() {
  // the wax below, lit from its own flame; the flame, a drop of light; and its glow
  // (a small quad in the page's 4-sample target reads vC far outside -1..1: held there, or the exp below runs away)
  vec2 p = clamp(vC, -1.0, 1.0);
  float wax = smoothstep(0.075, 0.055, abs(p.x)) * smoothstep(-0.50, -0.47, p.y) * smoothstep(-0.02, -0.05, p.y);
  vec2 f = p - vec2(0.0, 0.05);
  float wy = f.y > 0.0 ? f.y * 0.42 : f.y * 1.1;
  float flame = exp(-sq(length(vec2(f.x * 1.25, wy)) * 14.0));
  float glow = exp(-dot(f, f) * 9.0) * 0.16 + exp(-dot(f, f) * 60.0) * 0.3;
  vec3 c = uFlame * (glow + wax * (0.10 + 0.55 * exp(min(p.y + 0.07, 0.0) * 9.0))) + mix(uFlame, vec3(1.0), 0.6) * flame * 2.2;
  float edge = smoothstep(1.0, 0.7, max(abs(p.x), abs(p.y)));
  gl_FragColor = vec4(c * vCol.a * edge, 1.0);
}`;

// The crowd: people on the floor after the drop, each jumping with the beat and landing on it. They are eight, dressed and
// combed (live/chamber/people.bin.gz), each in three poses with the same points: arms down, a hand raised before the chest, arms up
const PERSON = /* glsl */ `
uniform float uCrowd, uStand, uHop, uCandle; // uStand: the most the crowd has been since it began to come
uniform vec3 uFlame;
attribute vec4 aRand;
float pBeat() { return fract(uPhase + 0.10 * (aRand.z - 0.5) + 1.0); }
float pHolds() { return step(0.5, fract(aRand.x * 91.0)) * uCandle; }
/** How far the arms are up: 0 down, 1 a hand before the chest (it holds the candle), 2 over the head. */
float pArms() {
  float ph = pBeat(), k = fract(aRand.x * 57.0), on = smoothstep(0.05, 0.6, uHop); // three in four dance; the others have their hands before them, or down
  return mix(on * (k > 0.25 ? 2.0 - 0.26 * sq(2.0 * ph - 1.0) : k > 0.10 ? 0.9 : 0.0), 1.0, pHolds());
}
/** How much of them is here; and how far they have come: they walk in out of the dark of the side aisles, one after another, as the floor fills, and go where they stand. */
float pIn(float crowd) { return smoothstep(aRand.z * 0.8, aRand.z * 0.8 + 0.2, crowd); }
float pHere() { return pIn(uCrowd); }
vec3 pFoot() { // where they stand, and how high off the floor
  float ph = pBeat(), x = aRand.x * 2.0 - 1.0;
  float z = -mod(aRand.y * 60.0 - uHScroll, 60.0) + 1.0, lane = 2.1 * (1.0 - smoothstep(4.0, 10.0, -z)); // they make way for us (we sway about the nave's middle): nobody walks into the lens
  return vec3((x < 0.0 ? -1.0 : 1.0) * (lane + abs(x) * (6.9 - lane)) + (x < 0.0 ? -7.0 : 7.0) * (1.0 - pIn(uStand)), uHop * (1.0 - sq(2.0 * ph - 1.0)) * (0.08 + 0.26 * aRand.w), z);
}
/** Nothing for one who is not here yet, or is beside us and past. */
float pSize(vec3 foot) {
  float ahead = -(modelViewMatrix * vec4(foot, 1.0)).z;
  return (0.94 + 0.16 * aRand.w) * smoothstep(0.0, 0.1, pHere()) * (1.0 - smoothstep(47.0, 58.0, -foot.z)) * step(0.5, ahead);
}
float pTurn() { return ${Math.PI.toFixed(6)} + (fract(aRand.z * 37.0) - 0.5) * 1.3; } // all of them look down the hall, more or less
vec3 pTurned(vec3 v) { float a = pTurn(), c = cos(a), k = sin(a); return vec3(c * v.x + k * v.z, v.y, c * v.z - k * v.x); }
/** Half of them are the mirror image of the others, some are broader (the candle stays in the hand). */
float pBuild() { return (fract(aRand.w * 71.0) < 0.5 ? -1.0 : 1.0) * (0.94 + 0.16 * fract(aRand.x * 13.0)); }
/** A point of the body, in its own metres, to where it is: turned, swaying, giving at the knees as it lands. */
vec3 pPlace(vec3 q, vec3 foot, float size) {
  float sway = sin(uClock * (1.1 + aRand.x) + aRand.y * 40.0), land = uHop * sq(sq(2.0 * pBeat() - 1.0));
  q.x *= pBuild();
  q.x *= 1.0 - 0.5 * fract(aRand.w * 23.0) * (1.0 - smoothstep(0.25, 0.95, q.y)); // each with its own stand
  q = pTurned(q);
  q.x += 0.035 * sway * q.y;
  q.y *= 1.0 - 0.05 * land;
  return foot + q * size;
}
`;
const CROWD_VS = PERSON + /* glsl */ `
attribute vec4 aP0, aP1, aP2; // the poses, 12000 to a metre; and how light its cloth, its skin, its hair is
attribute vec3 aN0, aN1, aN2;
varying vec3 vN, vP, vW;
varying float vTone, vHeld;
void main() {
  float w = pArms(), a = min(w, 1.0), b = max(w - 1.0, 0.0);
  vec3 foot = pFoot(), q = mix(mix(aP0.xyz, aP1.xyz, a), aP2.xyz, b) / 12000.0;
  float size = pSize(foot);
  vN = pTurned(mix(mix(aN0, aN1, a), aN2, b) * vec3(sign(pBuild()), 1.0, 1.0));
  vW = pPlace(q, foot, size);
  vec4 mv = modelViewMatrix * vec4(vW, 1.0);
  vP = mv.xyz;
  vTone = aP0.w / 32767.0 * (0.6 + 0.8 * fract(aRand.z * 11.0));
  vHeld = pHolds() * exp(-dot(q - vec3(-0.2, 1.36, 0.36), q - vec3(-0.2, 1.36, 0.36)) * 16.0); // its candle shines on its hand and face
  gl_Position = size < 0.02 ? vec4(3.0, 3.0, 3.0, 1.0) : projectionMatrix * mv;
}`;
const CROWD_FS = /* glsl */ `
uniform vec3 uFlame;
uniform float uHop, uDance;
uniform vec2 uTile;
varying vec3 vN, vP, vW;
varying float vTone, vHeld;
void main() {
  vec3 rd = uHallRot * safeNorm(vP), n = safeNorm(vN);
  if (dot(n, rd) > 0.0) n = safeNorm(n - rd * dot(n, rd)); // at the very edge
  // the shaft of light from over the middle, the windows of either side on the beat, the floor's tiles from below
  vec3 lc = vec3(uColAt.x - vW.x, 7.0, uColAt.z - vW.z);
  float far = -vP.z, near = smoothstep(4.0, 16.0, far);
  vec3 top = uColCol * uCol.x * 40.0 / (30.0 + dot(lc.xz, lc.xz)), beat = vec3(0.10 + 0.55 * uWinBeat.x * uWin.w);
  vec3 sides = mix(uGA, uGC, 0.6) * max(-n.x, 0.0) + mix(uGA, uGB, 0.6) * max(n.x, 0.0);
  vec3 lit = top * (max(dot(n, safeNorm(lc)), 0.0) + 0.04) + sides * beat * 0.8 + uFlame * 0.10 * (1.0 - uHop) * max(n.y, 0.0);
  lit += mix(uGA, uGB, 0.5) * uTile.y * uDance * 0.35 * max(-n.y, 0.0);
  float rim = pow(clamp(1.0 + dot(n, rd), 0.0, 1.0), 3.0) * (0.35 + 0.65 * max(n.y, 0.0));
  vec3 col = lit * vTone * 0.17 + (top + mix(uGA, n.x > 0.0 ? uGB : uGC, 0.6) * beat) * rim * 0.42 * near + uHazeCol * 0.006;
  col += uFlame * vHeld * (0.10 + 0.5 * vTone);
  col = mix(uHazeCol * 0.02, col, exp(-max(far, 0.0) * 0.016));
  gl_FragColor = vec4(col, 1.0);
}`;
// The dark under their feet, laid on the floor
const SHADE_VS = PERSON + /* glsl */ `
attribute vec2 aCorner;
varying vec3 vC;
void main() {
  vec3 foot = pFoot();
  float size = pSize(foot);
  vec4 mv = modelViewMatrix * vec4(foot.x + aCorner.x * 0.62 * size, 0.02, foot.z + aCorner.y * 0.50 * size, 1.0);
  mv.xyz *= 0.995 - 0.0015 * min(-mv.z, 40.0) / 40.0; // a little nearer, so that the floor does not swallow it
  gl_Position = size < 0.02 ? vec4(3.0, 3.0, 3.0, 1.0) : projectionMatrix * mv;
  vC = vec3(aCorner, 0.85 * (1.0 - 1.6 * foot.y) * (1.0 - smoothstep(24.0, 40.0, -mv.z)));
}`;
const SHADE_FS = /* glsl */ `
varying vec3 vC;
void main() {
  float r = dot(vC.xy, vC.xy);
  gl_FragColor = vec4(uHazeCol * 0.004, clamp(vC.z, 0.0, 1.0) * exp(-r * 3.2) * smoothstep(1.0, 0.7, r));
}`;
// The candles that some of them hold (drawn by CANDLE_FS)
const HELD_VS = PERSON + /* glsl */ `
attribute vec2 aCorner;
attribute vec3 aHand;
varying vec2 vC;
varying vec4 vCol;
void main() {
  vec3 foot = pFoot();
  float h = pHolds(), size = pSize(foot) * step(0.01, h);
  vec4 mv = modelViewMatrix * vec4(pPlace(aHand + vec3(0.02, 0.24, 0.04), foot, size), 1.0);
  mv.xy += aCorner * 0.40 * size;
  mv.z += 0.05;
  gl_Position = size < 0.02 ? vec4(3.0, 3.0, 3.0, 1.0) : projectionMatrix * mv;
  float flick = 0.82 + 0.18 * sin(uClock * (5.0 + 4.0 * aRand.x) + aRand.y * 90.0) * sin(uClock * 3.1 + aRand.z * 50.0);
  vCol = vec4(1.0, 1.0, 1.0, smoothstep(0.5, 1.0, h) * flick * exp(mv.z * 0.016)); // (lit when the hand is there)
  vC = aCorner;
}`;

/**
 * A palette colour as neon: the hue at full strength, then evened out by luminance so that a white
 * (mono, ice, inferno) does not outshine a saturated blue or violet by five times.
 */
function neon(out: THREE.Color, c: THREE.Color, k: number): THREE.Color {
  const m = Math.max(c.r, c.g, c.b, 1e-4);
  const r = c.r / m, g = c.g / m, b = c.b / m;
  const lum = Math.max(0.05, 0.2126 * r + 0.7152 * g + 0.0722 * b);
  const s = Math.min(1.8, Math.max(0.6, Math.sqrt(0.45 / lum))) * k;
  return out.setRGB(r * s, g * s, b * s);
}

function num(x: number, or: number): number { return typeof x === 'number' && isFinite(x) ? x : or; }
function clamp(x: number, a: number, b: number): number { return x < a ? a : x > b ? b : x; }
function smooth(x: number): number { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }
function mix(a: number, b: number, t: number): number { return a + (b - a) * t; }
function mod(x: number, m: number): number { return ((x % m) + m) % m; }
/** The share of a gap that closes over `x` at a rate: 0 none of it, 1 all. */
function ease(rate: number, x: number): number { return 1 - Math.exp(-rate * x); }

/**
 * How a count that keeps time with the music moves on: at its own rate, closing on the music's clock (`clock`, the same
 * again every `every`) by going faster, at most 1.6 times. It never goes back, and slows by a tenth at most.
 */
export function ride(pos: number, beats: number, rate: number, clock: number | null, every: number): number {
  const step = beats * rate, next = pos + step;
  if (clock === null) return next;
  const e = mod(clock - next + 0.15, every) - 0.15;
  return next + clamp(e, -0.1 * step, 0.6 * step);
}

/** The shove of every beat: 0 on the beat itself, so what passes on the beat still does. */
function shove(phase: number): number { return 0.9 * (1 - Math.pow(1 - phase, 3) - phase); }

/**
 * When something of the scene comes before the word, or the word is left behind, in the beats of its chapter: [it begins, is all
 * there, ends from, is over by]. It begins only where the chapter goes on until it is over, and a bar more.
 */
/** The gap between two pillars, in units after one of them was beside us; and where we float in the side aisle. */
const GAP = [1.7, 8.3], AISLE_X = 10.9;
const STEAM = [36, 44, 54, 58], WINDOW = [34, 45, 60, 71], AISLE = [94, 104, 132, 143], DARK = [18, 26, 42, 50];
/** How far such a time has come, 0..1..0; `every`: it comes again after so many beats. */
function during(at: number[], into: number, long: number | null, every = 1e9): number {
  const m = mod(into, every);
  if (long !== null && long < into - m + at[3] + 4) return 0;
  return smooth((m - at[0]) / (at[1] - at[0])) * (1 - smooth((m - at[2]) / (at[3] - at[2])));
}

/** Where the hall stands in a chapter: its camera, its logo, its lights. */
export interface HallLook {
  x: number; aisle: number; y: number; pitch: number; yaw: number; roll: number; fov: number; speed: number; // the camera
  d: number; el: number; az: number; s: number; // the logo: how far, how high, how far aside (radians), half its width
  glass: number; dark: number; left: number; right: number; air: number; rose: number;
  beams: number; to: number; col: number; candle: number; rings: number; dance: number; pattern: number; inlay: number; light: number;
  bloom: number; crowd: number;
  /** (x: how far the camera is from the middle of the nave; aisle: over a half it is to go through the pillars into the side aisle.) How far the logo is turned aside, the light of a breakdown's swell, how many windows have gone out. */
  turn: number; swell: number; gone: number;
  /** How far the stones of the roof have risen away, and how many of the rings are lit. */
  lift: number; count: number;
}
const HALL: HallLook = {
  x: 0, aisle: 0, y: 6.5, pitch: 0.03, yaw: 0, roll: 0, fov: 62, speed: 5,
  d: 8.7, el: 0.03, az: 0, s: 7.2,
  glass: 0.5, dark: 0.5, left: 0.12, right: 0.12, air: 0.6, rose: 0.9,
  beams: 1, to: 0, col: 0.3, candle: 0, rings: 1, dance: 1, pattern: 1, inlay: 1, light: 0.72, bloom: 0.3, crowd: 1,
  turn: 0, swell: 0, gone: 0,
  lift: 0, count: 2,
};
/** The peak's four places to stand, one a phrase: before the logo, down in the crowd, beside it, high over the floor; then the same from the other side. */
const STANDS: Array<Partial<HallLook>> = [
  {},
  { y: 1.6, pitch: 0.23, yaw: -0.10, roll: 0.05, el: 0.135, az: -0.09, d: 9.8, rings: 0, beams: 1.4, dance: 0.35 }, // heads and hands before the letters
  { y: 8, pitch: 0.04, yaw: 0.46, roll: -0.07, el: 0.04, az: 0.28, turn: 0.62, d: 10.6, rings: 0.45 },
  { y: 23, pitch: -0.50, yaw: -0.08, roll: 0.03, el: -0.43, az: -0.06, turn: -0.15, d: 12, rings: 0.6, glass: 0.65 },
];

/** The hall in a chapter, `p` of the way through it, `long` beats long (null: nobody knows). Pure: whatever came before. */
export function hallLook(c: Chapter, p: number, variant: number, t: number, into: number, long: number | null): HallLook {
  const e = smooth(p);
  const v = mod(Math.floor(variant), 4);
  if (c === 'build') return Object.assign({}, HALL, {
    y: 7, pitch: 0.25, fov: 62 - 9 * e, speed: 1.2 + 3 * p * p, d: 28 - 5 * e, el: 0.46, s: 4.3 + 1.2 * e,
    glass: 1.15, dark: 0.04, left: 0.45 * (1 - 0.6 * p), right: 0.45 * (1 - 0.6 * p), rose: 0.5 + 0.4 * p,
    beams: 0.35 + 1.1 * p, to: 1, col: 0, rings: 0, dance: 0, pattern: 0, inlay: 0.4 + 0.6 * p, light: 0.9 + 0.3 * p, bloom: 0.55, crowd: 0,
  });
  if (c === 'drop') return Object.assign({}, HALL, { col: 0.5, beams: 1.1, fov: 64, light: 0.78, bloom: 0.36, crowd: 0.45 });
  if (c === 'peak') {
    const l = Object.assign({}, HALL, STANDS[v]), side = mod(Math.floor(variant / 4), 2) ? -1 : 1;
    l.yaw *= side; l.az *= side; l.roll *= side; l.turn *= side;
    // it fills up on its way: people, light and rings; and the ruins rise until the hall stands open to the stars
    l.crowd = 0.45 + 0.55 * e; l.glass += 0.2 * e; l.col += 0.16 * e; l.count = 2 + 2 * p; l.lift = p;
    return l;
  }
  if (c === 'outro') return Object.assign({}, HALL, {
    y: 9 + 1.8 * Math.sin(t * 0.11), pitch: 0.07, yaw: 0.12 * Math.sin(t * 0.05), speed: 0.9,
    d: 15, el: 0.09, az: 0.05 * Math.sin(t * 0.05), s: 7.2,
    glass: 0.26, dark: 0.26, left: 0.12, right: 0.30, air: 0.85, rose: 0.32, gone: 0.9 * (1 - Math.exp(-into / 56)), // the windows go out one by one
    beams: 0, col: 0.10, candle: 1, rings: 0, dance: 0, pattern: 0, inlay: 0.5, light: 0.75 * (1 - 0.97 * during(DARK, into, long)), // for a while the word is out too, and the candles rise before its dark shape
    bloom: 0.6, crowd: 0.8, lift: 1,
  });
  // the breakdown, and what a passage out of the hall leaves behind. In a long one we turn to the windows and leave the word behind,
  // and later float up the side aisle, where one pillar after another passes before it
  const quiet = c === 'breakdown', away = quiet ? during(WINDOW, into, long) : 0, aisle = quiet ? during(AISLE, into, long) : 0;
  return Object.assign({}, HALL, {
    x: -5.2 * away + 5 * aisle, aisle, y: 4.5 + 19 * e + 0.8 * Math.sin(t * 0.17), pitch: 0.20 - 0.24 * e + 0.05 * Math.sin(t * 0.09),
    yaw: 0.26 * Math.sin(t * 0.063 + 0.6) * (1 - away) * (1 - aisle) - 1.22 * away, roll: 0.04 * Math.sin(t * 0.08), speed: 1.5 + 0.7 * away + aisle, // (in the aisle a pillar passes in every bar)
    d: 26, el: 0.14 - 0.10 * e, az: 0.05 * Math.sin(t * 0.063 + 0.6), s: 4.2,
    glass: 0.95, dark: 0.95, left: 0.30, right: 1, air: 1, rose: 0.6, swell: 0.9,
    beams: 0, col: 0, candle: 0.10, rings: 0, dance: 0, pattern: 0, inlay: 0.25, light: 1 + 0.4 * aisle, bloom: 0.6, crowd: 0,
  });
}
const LOOK_KEYS = Object.keys(HALL) as Array<keyof HallLook>;

/** Which of the two worlds a chapter is told in. */
export function inHall(c: Chapter): boolean { return c !== 'intro' && c !== 'groove'; }

/** The instanced quad a spark or a candle is drawn on. */
function quads(corners: number[], count: number): THREE.InstancedBufferGeometry {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(12), 3));
  g.setAttribute('aCorner', new THREE.BufferAttribute(new Float32Array(corners), 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.setAttribute('aRand', new THREE.InstancedBufferAttribute(random(count * 4), 4));
  g.instanceCount = count;
  return g;
}
function random(n: number): Float32Array {
  const r = new Float32Array(n);
  for (let i = 0; i < n; i++) r[i] = Math.random();
  return r;
}

function four(n: number): THREE.Vector4[] { return Array.from({ length: n }, function () { return new THREE.Vector4(); }); }
function three(n: number): THREE.Color[] { return Array.from({ length: n }, function () { return new THREE.Color(); }); }

/** This frame's music and moment, as both worlds read it (every number checked). */
interface Now {
  c: Chapter; p: number; into: number; long: number | null; drops: number; toDrop: number | null;
  /** Beats since the last frame: on the music's clock, and a steady count for what eases. */
  db: number; de: number; dt: number; t: number;
  inten: number; pulse: number; high: number;
  /** The music's beat since its last downbeat (a drop begins it anew); and the scene's own count, on that beat and bar, which a loop on the deck does not take back. */
  beat: number; run: number; since: number; phase: number; bar: number; variant: number; stand: number;
  fresh: boolean; bang: boolean;
  /** How far it has fallen into the light of its own exit or entrance. */
  fk: number;
  /** How much of the hall is on screen (0 the corridor alone, 1 the hall alone). */
  share: number;
}

export class Chamber implements Scene {
  name = 'Chamber';
  kind: Kind = 'peak';
  bloom = 0.65;
  split = 0.3;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(62, 16 / 9, 0.1, 200);
  /** It draws its own bang at the drop: the shaft of light. */
  story = { drop: 'own' as const };
  /**
   * Its own exit and entrance, from and into any chapter: it falls into the light ahead (the corridor's gate, the
   * hall's rose), which comes up to the logo and floods the frame; it comes in out of that light. Into its intro it
   * comes out of the dark: the door is there, and then the light at its edges.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, return: { own: 3, under: 'fade' }, phrase: { own: 8, under: 'fade' } },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  };

  private u = {
    uInvProj: { value: this.camera.projectionMatrixInverse }, uDepthAB: { value: new THREE.Vector2() }, uPix: { value: 0.001 },
    uCorRot: { value: new THREE.Matrix3() }, uHallRot: { value: new THREE.Matrix3() },
    uCorPos: { value: new THREE.Vector3() }, uHallPos: { value: new THREE.Vector3() },
    uLogoCor: { value: new THREE.Vector3() }, uLogoHall: { value: new THREE.Vector3() },
    uLogoCorRot: { value: new THREE.Matrix3() }, uLogoHallRot: { value: new THREE.Matrix3() },
    uLogoS: { value: 4.2 }, uPulse: { value: 0 }, uKickE: { value: 0 }, uFlood: { value: 0 }, uBlack: { value: 1 },
    uHazeCol: { value: new THREE.Color() }, uPortalCol: { value: new THREE.Color() }, uEdgeCol: { value: new THREE.Color() },
    uLogoTint: { value: new THREE.Color() }, uFrameCol: { value: new THREE.Color() }, uTubeCol: { value: new THREE.Color() }, uLampCol: { value: new THREE.Color() },
    uGateC: { value: new THREE.Vector3(0, 0, GATE_Z) }, uGateR: { value: new THREE.Matrix3() }, uGate: { value: new THREE.Vector4(0, 1, 0, 0) },
    // the corridor
    uScroll: { value: 0 }, uWave: { value: 0 }, uChase: { value: 0 }, uLive: { value: 1 },
    uDoor: { value: new THREE.Vector4(50, DOOR_OPEN, 0, 6) }, uTurn: { value: new THREE.Vector4() }, uFree: { value: new THREE.Vector4() },
    uBeamRot: { value: 0 }, uBeamAmt: { value: 0 }, uBeamSpread: { value: 0.09 }, uGateZ: { value: GATE_Z }, uGateGlow: { value: 1 },
    uHaze: { value: 1 }, uFloorGloss: { value: 0.6 }, uFlare: { value: 0.3 }, uLampStep: { value: 0 }, uFR: { value: new THREE.Vector2(1, 0) },
    // the hall
    uGlass: { value: null as THREE.Texture | null }, uRose: { value: null as THREE.Texture | null },
    uGA: { value: new THREE.Color() }, uGB: { value: new THREE.Color() }, uGC: { value: new THREE.Color() },
    uSkyCol: { value: new THREE.Color() }, uColCol: { value: new THREE.Color() },
    uSun: { value: new THREE.Vector3(1.45, -0.3, 3) }, uSides: { value: new THREE.Vector2(0.3, 1) },
    uWin: { value: new THREE.Vector4(1, -1000, 1, 0) }, uSwell: { value: new THREE.Vector3() }, uSpot: { value: 0 }, uWinBeat: { value: new THREE.Vector4() },
    uHScroll: { value: 0 }, uClock: { value: 0 }, uRoseAt: { value: new THREE.Vector4(ROSE_Z, 1, 1, 0) },
    uCol: { value: new THREE.Vector4(0, 0, 4, 0) }, uColAt: { value: new THREE.Vector3() }, uShock: { value: new THREE.Vector2() }, uOpen: { value: 0 },
    uAir: { value: 1 }, uCrack: { value: 0 }, uDance: { value: 0 }, uBang: { value: 0 }, uBeamOn: { value: 0 }, uSteps: { value: 24 },
    uBeamO: { value: four(BEAMS) }, uBeamD: { value: four(BEAMS) }, uBeamC: { value: three(BEAMS) }, uTile: { value: new THREE.Vector2() },
    // the logo, and what is in the air
    uSdf: U.uSdf, uInHall: { value: 0 }, uSweep: { value: 0 }, uInlay: { value: 0 }, uLogoLight: { value: 1 }, uSteam: { value: new THREE.Vector2() },
    uSparkZ: { value: 0 }, uStreak: { value: 0.3 }, uSparkAmt: { value: 1 }, uDustAmt: { value: 1 }, uAspect: { value: 16 / 9 }, uSize: { value: 26 }, uHigh2: { value: 0 },
    uFall: { value: 0 }, uMoteAmt: { value: 1 }, uGrit: { value: 0 }, uFly: { value: 0 }, uLift: { value: 0 }, uHot: { value: 0 },
    uCandle: { value: 0 }, uCrowd: { value: 0 }, uStand: { value: 0 }, uHop: { value: 0 }, uRise: { value: 0 }, uFlame: { value: new THREE.Color() },
  };
  // Each world's own share of the gate: the one that lies around it (1), the one seen through it (2), or no gate (0)
  private corSide = { value: 0 };
  private hallSide = { value: 0 };

  private corridor: THREE.Mesh;
  private hall: THREE.Mesh;
  private corGroup = new THREE.Group();   // what stands in the corridor's coordinates
  private hallGroup = new THREE.Group();  // and in the hall's
  private stones: THREE.Mesh;
  private candles: THREE.Mesh[] = [];
  /** The people: each of the eight twice, fine for those near us and light for those far off; and who they are (their aRand). */
  private crowd: THREE.Mesh[] = [];
  private held: THREE.Mesh;
  private shade: THREE.Mesh;
  private who = random(CROWD * 4);
  private rings: THREE.InstancedMesh;
  private ringGlow: THREE.InstancedBufferAttribute;
  private logo: THREE.Mesh;

  private h = 1080;
  private fresh = true;
  /** What of it is seen over the scene before it, and after it. */
  hint: ChamberHint;
  private lastBeat = NaN;
  private lastStep = NaN;
  private lastNotch = 0;
  private lastChapter: Chapter | null = null;
  private lastFrame = -Infinity;
  /** How far the chapter has come (a loop on the deck does not take it back), and the beats into it. */
  private p = 0;
  private into = 0;
  private ahead = 0;     // how many phrases the show's count of them is ahead of the chapter's own
  private cued = false;  // the chapter's place has jumped (a hot cue, or a loop longer than LOOP_BEATS): `ahead` stays what it was before that
  private run = 0;
  private straight = 99;
  private since = 99;
  private lastDrops = 0;
  /** The world we stand in (true: the hall), and how far we are through a passage to the other. */
  private here = false;
  private pass = 0;
  // the corridor
  private pos = 0.5;       // how many bays we have come
  private pace = 0;
  private landing = NaN;   // where the intro stops us, before its door
  private doorAt = NaN;    // and how far we had come when the door stood at DOOR_Z (NaN: there is no door)
  private open = 0;
  private free = [0, 0, 0, 0];
  private live = 1;
  private spin = 0;
  private spinRate = 0;
  private twist = 0;
  private sparkZ = 0;
  private lastScroll = 0;
  private camY = 0;
  private roll = 0;
  private beamRot = 0;
  // the hall
  private look: HallLook = Object.assign({}, HALL);
  private hpos = 0;        // how many half bays we have come
  private front = -1000;   // from how far ahead on the windows are lit
  private frontTo = -1000;
  private blast = 0;       // beats since the roof flew off; back to 0 as it finds together again
  private kickE = 0;
  private route = 0;
  private force = 0;
  private gather = 0;      // how far a build has come to its point
  private kindOf = 0;      // the kind of the windows' pattern
  private push = 0;        // how much of each beat's shove the hall takes
  private rose = 0;        // the rose's turn
  private night = 1;       // it came in through the dark of its intro (1) or through its light (0)
  private swap = 0;        // the hall in its second colours, after a drop
  private crack = 0;
  private hush = 1;        // the breath before the drop
  private dusk = 1;        // what is left of the light from before a build
  private calm = 1;
  private aisle = 0;       // in the nave (0) or in the side aisle (1), and how far on the way to the other
  private through = 0;
  private near = 0;        // how far the groove has brought the gate and the logo nearer
  private turning = [false, false, false, false];
  private tmpA = new THREE.Color();
  private tmpB = new THREE.Color();
  private euler = new THREE.Euler();
  private m3 = new THREE.Matrix3();
  private m4 = new THREE.Matrix4();
  private corQ = new THREE.Quaternion();
  private hallQ = new THREE.Quaternion();
  private qa = new THREE.Quaternion();
  private qb = new THREE.Quaternion();
  private qc = new THREE.Quaternion();
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private v3 = new THREE.Vector3();
  private v4 = new THREE.Vector3();
  private beamLight = 0;
  private dim = 1;
  private lamp = 0.85;
  private stock = new Stock('chamber');

  load(): Promise<void> { return this.stock.load(); }

  constructor() {
    this.u.uGlass.value = this.stock.picture('windows.webp');
    const rose = this.u.uRose.value = this.stock.picture('rose.webp');
    this.hint = new ChamberHint(rose);
    const all = Object.assign({}, U, this.u);
    const world = (fragment: string, side: { value: number }): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
        uniforms: Object.assign({}, all, { uSide: side }), vertexShader: QUAD_VS, fragmentShader: GLSL_COMMON + SHARED + FLOOD + GATE + fragment,
        depthTest: true, depthWrite: true, depthFunc: THREE.AlwaysDepth,
      }));
      m.frustumCulled = false;
      this.scene.add(m);
      return m;
    };
    this.corridor = world(CORRIDOR_LIB + CORRIDOR_FS, this.corSide);
    this.hall = world(HALL_LIB + HALL_FS, this.hallSide);
    this.corGroup.matrixAutoUpdate = this.hallGroup.matrixAutoUpdate = false;
    this.scene.add(this.corGroup, this.hallGroup);

    this.logo = new THREE.Mesh(logoGeometry({ depth: 0.72, bevel: 0.055 }), new THREE.ShaderMaterial({
      uniforms: all, vertexShader: LOGO_VS, fragmentShader: GLSL_COMMON + SHARED + FLOOD + 'uniform vec3 uFrameCol;\n' + CORRIDOR_LIB + HALL_LIB + LOGO_FS,
    }));
    this.logo.frustumCulled = false;
    this.logo.matrixAutoUpdate = false;
    this.scene.add(this.logo);

    // All that stands in a world is put there by this alone: it gives its material the border (what it draws goes between
    // GLSL_COMMON + SHARED and its own main)
    const put = (parent: THREE.Group, o: THREE.Mesh | THREE.Points): void => {
      const m = o.material as THREE.ShaderMaterial;
      m.fragmentShader = bordered(m.fragmentShader, m.blending !== THREE.NormalBlending);
      m.uniforms = Object.assign({}, m.uniforms, { uSide: parent === this.hallGroup ? this.hallSide : this.corSide });
      o.frustumCulled = false;
      parent.add(o);
    };
    const light = function (vertex: string, fragment: string, extra: THREE.ShaderMaterialParameters = {}): THREE.ShaderMaterial {
      return new THREE.ShaderMaterial(Object.assign({
        uniforms: all, vertexShader: vertex, fragmentShader: fragment, transparent: true, depthTest: true, depthWrite: false, blending: THREE.AdditiveBlending,
      }, extra));
    };
    const points = function (n: number, at: Float32Array): THREE.BufferGeometry {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(at, 3));
      g.setAttribute('aRand', new THREE.BufferAttribute(random(n * 4), 4));
      return g;
    };
    const H = GLSL_COMMON + SHARED + HALL_LIB;

    // Sparks and dust in the corridor (the streak quads are built in screen space and wind clockwise)
    put(this.corGroup, new THREE.Mesh(quads([0, -1, 1, -1, 1, 1, 0, 1], SPARKS), light(SPARK_VS, SPARK_FS, { side: THREE.DoubleSide })));
    const dp = new Float32Array(DUST * 3);
    for (let i = 0; i < DUST; i++) {
      const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 6.2;
      dp[i * 3] = Math.cos(a) * r; dp[i * 3 + 1] = Math.sin(a) * r; dp[i * 3 + 2] = -Math.random() * DUST_LEN;
    }
    put(this.corGroup, new THREE.Points(points(DUST, dp), light(DUST_VS, DUST_FS)));
    put(this.hallGroup, new THREE.Points(points(MOTES, new Float32Array(MOTES * 3)), light(H + MOTE_VS, DUST_FS)));

    // The roof's stones
    const sg = new THREE.InstancedBufferGeometry();
    sg.setAttribute('position', new THREE.IcosahedronGeometry(1, 0).getAttribute('position'));
    sg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(random(STONES * 4), 4));
    sg.setAttribute('aSpin', new THREE.InstancedBufferAttribute(random(STONES * 4), 4));
    sg.instanceCount = STONES;
    this.stones = new THREE.Mesh(sg, new THREE.ShaderMaterial({ uniforms: all, vertexShader: H + STONE_VS, fragmentShader: HALL_LIB + STONE_FS }));
    put(this.hallGroup, this.stones);

    // The rings
    const rg = new THREE.TorusGeometry(1, 0.008, 6, 8);
    this.ringGlow = new THREE.InstancedBufferAttribute(new Float32Array(RINGS * 4), 4);
    rg.setAttribute('aGlow', this.ringGlow);
    this.rings = new THREE.InstancedMesh(rg, light(RING_VS, RING_FS), RINGS);
    put(this.hallGroup, this.rings);

    // The crowd, and the candles in their hands
    for (const lod of ['near', 'far']) for (let i = 0; i < KINDS; i++) {
      const g = new THREE.InstancedBufferGeometry(), at = lod + i;
      g.setAttribute('aRand', new THREE.InstancedBufferAttribute(new Float32Array(Math.ceil(CROWD / KINDS) * 4), 4).setUsage(THREE.DynamicDrawUsage));
      g.instanceCount = 0;
      this.stock.model('people.bin.gz', function (p) {
        for (let k = 0; k < 3; k++) {
          g.setAttribute('aP' + k, new THREE.BufferAttribute(p.numbers(at + '.p' + k) as Int16Array, 4));
          g.setAttribute('aN' + k, new THREE.BufferAttribute(p.numbers(at + '.n' + k) as Int8Array, 4, true));
        }
        g.setIndex(new THREE.BufferAttribute(p.numbers(at + '.i') as Uint16Array, 1));
      });
      const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: all, vertexShader: H + CROWD_VS, fragmentShader: HALL_LIB + CROWD_FS, side: THREE.DoubleSide }));
      this.crowd.push(m);
      put(this.hallGroup, m);
    }
    const hg = quads([-1, -1, 1, -1, 1, 1, -1, 1], CROWD), hands = new THREE.InstancedBufferAttribute(new Float32Array(CROWD * 3), 3);
    hg.setAttribute('aRand', new THREE.InstancedBufferAttribute(this.who, 4));
    hg.setAttribute('aHand', hands);
    this.stock.model('people.bin.gz', function (p) {
      const h = p.numbers('hands');
      for (let i = 0; i < CROWD; i++) hands.setXYZ(i, h[i % KINDS * 3], h[i % KINDS * 3 + 1], h[i % KINDS * 3 + 2]);
      hands.needsUpdate = true;
    });
    this.shade = new THREE.Mesh(hg, light(H + SHADE_VS, SHADE_FS, { side: THREE.DoubleSide, blending: THREE.NormalBlending }));
    put(this.hallGroup, this.shade);
    this.held = new THREE.Mesh(hg, light(H + HELD_VS, CANDLE_FS, { side: THREE.DoubleSide }));
    put(this.hallGroup, this.held);

    // The candles, and their reflections: those are laid on what the two full pictures say is floor, before anything that
    // stands on it is drawn
    const onFloor: THREE.ShaderMaterialParameters = {
      depthTest: false, transparent: false, // (not transparent: drawn with the solid things, in their order)
      blending: THREE.CustomBlending, blendSrc: THREE.DstAlphaFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    };
    const cg = quads([-1, -1, 1, -1, 1, 1, -1, 1], CANDLES);
    for (const mirror of [1, -1]) {
      const m = new THREE.Mesh(cg, light(H + CANDLE_VS, CANDLE_FS, Object.assign({
        side: THREE.DoubleSide, uniforms: Object.assign({}, all, { uMirror: { value: mirror } }),
      }, mirror < 0 ? onFloor : {})));
      m.renderOrder = mirror > 0 ? 0 : -1;
      put(this.hallGroup, m);
      this.candles.push(m);
    }
  }

  enter(): void {
    this.fresh = true;
    this.route = Math.floor(Math.random() * 4);
  }

  /** Everything that runs on from frame to frame, back where a scene just entered has it. */
  private rest(): void {
    const u = this.u;
    this.fresh = true;
    this.lastBeat = this.lastStep = this.landing = this.doorAt = NaN;
    this.lastChapter = null;
    this.p = this.into = this.pass = this.lastDrops = 0;
    this.kickE = this.spin = this.beamRot = this.sparkZ = this.hpos = this.blast = this.crack = 0;
    this.hush = this.night = 1;
    this.straight = this.since = 99;
    this.push = this.rose = this.gather = 0;
    this.turning = [false, false, false, false];
    u.uFall.value = u.uRise.value = u.uGrit.value = u.uStand.value = 0;
    u.uBeamSpread.value = 0.09;
  }

  resize(w: number, h: number): void {
    this.h = Math.max(1, h);
    this.camera.aspect = w / this.h;
    this.camera.updateProjectionMatrix();
    this.u.uAspect.value = this.camera.aspect;
    this.u.uSize.value = 26 * this.h / 1080;
  }

  update(f: Frame): void {
    const a = f.audio, s = midway(f.story, 0.5), u = this.u;   // (out of a groove into the hall: half its windows are lit already, not none)
    const dt = clamp(num(f.dt, 0), 0, 0.1), t = num(f.t, 0);
    const inten = clamp(num(a.intensity, 0), 0, 1);
    const phase = clamp(num(a.beatPhase, 0), 0, 1), beat = Math.floor(num(a.beatIndex, 0)), raw = num(a.beatPos, 0), bar = clamp(num(a.barPhase, 0), 0, 1);
    const heard = s.chapter === 'build' && s.toDrop === null ? 1.4 : 1; // from the sound alone a build stands at about two thirds when its drop comes: it runs ahead
    const pNow = clamp(num(s.p, 0) * heard, 0, 1), intoNow = Math.max(0, num(s.beatsIn, 0)), drops = Math.max(0, num(s.drops, 0));
    const long = s.beatsLeft === null || !Number.isFinite(s.beatsLeft) ? null : intoNow + s.beatsLeft; // how many beats the chapter has
    const variant = num(f.variant, 0), c = s.chapter;
    // Not seen on the page's last frame, or at the start of a new story: it begins as a scene just entered does. The
    // count of the frames says so, not the time: when the page itself stood still, all goes on where it was
    const count = f.frame ?? this.lastFrame + 1, unseen = count - this.lastFrame > 1;
    this.lastFrame = count;
    if (this.fresh || unseen || (s.entered && s.from === null)) this.rest();
    let db = this.lastBeat === this.lastBeat ? raw - this.lastBeat : 0;
    const back1 = db < 0;
    if (!(db >= 0 && db < 1)) db = 0; // a jump of the deck moves nothing
    this.lastBeat = raw;
    const de = dt * clamp(num(a.bpm, 126), 60, 200) / 60;
    const fresh = this.fresh, bang = c === 'drop' && (this.lastChapter !== 'drop' || drops > this.lastDrops);
    // A loop on the deck goes back a few beats again and again: the chapter stays as far as it had come, and one bang is
    // one bang. A longer way back is a jump, and the story follows it
    const back = fresh || bang || c !== this.lastChapter ? Infinity : this.into - intoNow, held = back < LOOP_BEATS;
    this.into = held ? Math.max(this.into, intoNow) : intoNow;
    // The show's count of the phrases runs on through a hot cue. After one inside a chapter its places to stand go by the
    // chapter's own beats, as they come where it simply plays
    const at = Math.floor(this.into / 16), inn = this.into - 16 * at;
    if (back === Infinity) this.cued = false; else if (back >= LOOP_BEATS || -back - de > 2) this.cued = true;
    if (!this.cued && (back === Infinity || (inn > 2 && inn < 14))) this.ahead = variant - at;   // (round a line the two may turn some frames apart)
    const stand = this.cued ? this.ahead + at : variant;
    this.p = held ? Math.max(this.p, pNow) : pNow;
    const p = this.p, into = this.into;

    // After a loop it keeps the beat alone; once the deck has played on for two bars, the bar too
    this.straight = back1 ? 0 : this.straight + de;
    if (fresh || bang) this.run = beat + phase;
    else this.run = ride(this.run, db, 1, beat + phase, this.straight > 8 ? 4 : 1);
    this.since = c === 'drop' ? into : fresh ? 99 : this.since + de; // beats since the bang
    const run = this.run;
    this.force = fresh ? inten : this.force + (inten - this.force) * ease(1.2, de); // how hard each beat shoves us on

    // ---- Which world, and the passage between them ----
    const want = inHall(c);
    if (fresh || c === 'drop') { this.here = want; this.pass = 0; }
    if (want !== this.here) {
      if (this.pass === 0 && want) { // it stands ready as it comes into sight
        Object.assign(this.look, hallLook(c, p, stand, t, into, long));
        this.aisle = this.look.aisle > 0.5 ? 1 : 0; this.through = 0;
      }
      this.pass += de / (c === 'breakdown' ? 8 : c === 'intro' ? 2 : 4);
    } else this.pass = Math.max(0, this.pass - de / 2); // called off
    if (this.pass >= 1) { this.here = want; this.pass = 0; }
    const g = this.pass, hallShare = this.here ? 1 - smooth(g) : smooth(g);

    // Its own exit and entrance: how far into the light (a pure function of the value, so a change that runs
    // backwards undoes it). It comes into its intro out of the dark
    const out = f.own ? clamp(num(f.exit, 0), 0, 1) : 0, come = f.own ? 1 - clamp(num(f.arrive, 1), 0, 1) : 0;
    const dark = c === 'intro' ? 1 : 0;
    this.night = fresh ? dark : this.night + (dark - this.night) * ease(1.5, de);
    const fk = smooth(out > 0 ? out : c === 'drop' ? 0 : come * (1 - this.night)); // (brought in on its own drop, the bang is its entrance)
    u.uFlood.value = fk * fk * fk;
    u.uBlack.value = out > 0 ? 1 : 1 - 0.35 * smooth(come) * this.night;

    // The beat: what steps or pulses with it counts on the music's beats from the last downbeat (a.beatIndex: a drop is one)
    const pulse = clamp(num(a.beat, 0), 0, 1.5) * inten;
    this.kickE = Math.max(this.kickE * Math.exp(-dt * 6), clamp(num(a.kick, 0), 0, 1.5) * inten);
    u.uPulse.value = pulse;
    u.uKickE.value = this.kickE;
    u.uClock.value = t;
    u.uWave.value = phase;
    u.uChase.value = mod(run * 0.5, 1);
    u.uLampStep.value = mod(beat, 4);
    u.uSweep.value = -2.2 + bar * 4.4;

    const n: Now = { c, p, into, long, drops, toDrop: s.toDrop, db, de, dt, t, inten, pulse, high: num(a.high, 0), beat, run, since: this.since, phase, bar, variant, stand, fresh, bang, fk,
      share: hallShare };
    this.colours(f, n);
    this.moveCorridor(n);
    this.moveHall(n);
    this.view(n, g, hallShare, clamp(num(a.dropFlash, 0), 0, 1));
    this.placeRings(n);

    // In the room: through the build the heads' beams meet over the DJ, as the windows' do under the roof; and there the shaft of light comes
    // down at the drop, one white column out of all of them. In the drop's last bar they let go of it
    const meet = (c === 'build' ? smooth(1.4 * p) : c === 'drop' ? 1 - smooth((into - 12) / 4) : 0) * hallShare;
    stageLights.look(0, 1, 0, meet);
    if (c === 'drop') stageLights.wash(0.9 * meet, this.u.uColCol.value, 'heads');
    stageLights.flash(1.2 * Math.sqrt(this.u.uBang.value) * hallShare, this.u.uColCol.value);

    this.fresh = false;
    this.lastChapter = c;
    this.lastDrops = drops;
  }

  /** Who of the crowd is near and drawn fine, who is far and drawn light. */
  private people(there: boolean): void {
    for (const m of this.crowd) { m.visible = there; (m.geometry as THREE.InstancedBufferGeometry).instanceCount = 0; }
    this.shade.visible = there;
    this.held.visible = there && this.u.uCandle.value > 0.01;
    if (!there) return;
    const w = this.who, at = this.u.uHScroll.value;
    for (let i = 0; i < CROWD; i++) {
      const g = this.crowd[(mod(w[i * 4 + 1] * 60 - at, 60) < NEAR ? 0 : KINDS) + i % KINDS].geometry as THREE.InstancedBufferGeometry, a = g.getAttribute('aRand') as THREE.InstancedBufferAttribute;
      a.setXYZW(g.instanceCount++, w[i * 4], w[i * 4 + 1], w[i * 4 + 2], w[i * 4 + 3]);
    }
    for (const m of this.crowd) (m.geometry.getAttribute('aRand') as THREE.InstancedBufferAttribute).needsUpdate = true;
  }

  /** Which palette colour lights what: in the corridor it changes with the phrase, in the hall with the drops. */
  private colours(f: Frame, n: Now): void {
    const u = this.u, A = f.colors.a, B = f.colors.b, C = f.colors.c, white = this.tmpB;
    const r = inHall(n.c) ? 0 : mod(Math.floor(n.variant) + this.route, 4), k = n.fresh ? 1 : ease(1.6, n.de), to = this.tmpA;
    u.uFrameCol.value.lerp(neon(to, r === 1 ? B : r === 2 ? C : A, 1), k);
    u.uTubeCol.value.lerp(neon(to, r === 0 ? B : r === 3 ? C : A, 1), k);
    u.uLampCol.value.lerp(neon(to, r === 0 ? C : B, 1), k);
    u.uEdgeCol.value.lerp(neon(to, r === 1 ? A : B, 1), k);
    u.uHazeCol.value.lerp(neon(to, C, 1).lerp(neon(this.tmpB, B, 1), r === 1 ? 0.6 : 0.25), k);
    u.uPortalCol.value.lerp(neon(to, r === 2 ? C : r === 3 ? B : A, 1).lerp(white.setRGB(1, 1, 1), 0.15), k);
    u.uLogoTint.value.copy(A).lerp(white.setRGB(1, 1, 1), 0.4);
    // After a drop the light falls in through other colours than before it (from its next breakdown on, over a few beats)
    const other = n.drops % 2;
    if (n.fresh) this.swap = other; else if (n.c === 'breakdown') this.swap += (other - this.swap) * ease(0.5, n.de);
    neon(u.uGA.value, A, 1);
    // (the palettes' darker colours keep some of their own darkness in the glass, so the panes stand apart in one hue)
    const pane = (out: THREE.Color, c: THREE.Color, least: number, k: number): THREE.Color =>
      neon(out, c, k * (least + (1 - least) * Math.sqrt(clamp(Math.max(c.r, c.g, c.b), 0, 1))));
    pane(u.uGB.value, B, 0.4, 1).lerp(pane(this.tmpA, C, 0.4, 1), this.swap);
    pane(u.uGC.value, C, 0.25, 0.9).lerp(pane(this.tmpA, B, 0.25, 0.9), this.swap);
    neon(u.uSkyCol.value, C, 1).lerp(neon(this.tmpA, B, 1), 0.3);
    neon(u.uColCol.value, A, 1).lerp(white.setRGB(1, 1, 1), 0.35);
    neon(u.uFlame.value, A, 1).lerp(white.setRGB(1.0, 0.55, 0.2), 0.62);
  }

  private moveCorridor(n: Now): void {
    const u = this.u, { c, p, de, dt, fk, inten } = n;
    const v = mod(Math.floor(n.variant) + this.route, 4), intro = c === 'intro';
    // ---- How far we have come. In the groove a ring passes on every beat, the heavier one on the bar's first ----
    const pace = c === 'groove' ? 1 : intro ? 0 : 0.6, clock = n.run - 0.5;
    this.pace = n.fresh ? pace : this.pace + (pace - this.pace) * ease(1.2, de);
    if (intro) {
      if (n.fresh) this.pos = 0.5;
      if (this.landing !== this.landing) { // it stops before its door
        this.landing = n.fresh ? this.pos : Math.floor(this.pos + 1.5) + 0.5;
        this.doorAt = this.landing;
        this.open = n.fresh ? 0 : DOOR_OPEN;
      }
      this.pos += (this.landing - this.pos) * ease(1.8, de);
    } else {
      this.landing = NaN;
      if (n.fresh) { this.pos = mod(clock, 4); this.doorAt = NaN; }
      this.pos = ride(this.pos, n.db * (1 + 5 * fk), this.pace, c === 'groove' && fk === 0 ? clock : null, 4);
    }
    const come = this.pos + shove(n.phase) * this.force * this.pace, scroll = come * S;
    u.uScroll.value = mod(scroll, PERIOD);
    const gone = n.fresh ? 0 : clamp(scroll - this.lastScroll, 0, 20);
    this.lastScroll = scroll;

    // ---- The door: it unlocks ring by ring from the middle out as its rods draw back, then the rings slide out behind each other ----
    const doorZ = this.doorAt === this.doorAt ? DOOR_Z + S * (come - this.doorAt) : 50;
    if (doorZ > 4) this.doorAt = NaN;
    let to = DOOR_OPEN;
    if (intro) {
      const stage = Math.floor(clamp((p - 0.66) / 0.085 + 1, 0, 4));
      to = Math.min(DOOR_OPEN, [0, 1.36, 2.72, 4.1, DOOR_OPEN][stage] + clamp(fk * 2.5, 0, 1) * DOOR_OPEN); // an exit throws it open
    }
    this.open = n.fresh ? to : this.open + (to - this.open) * ease(this.open < to ? 2.2 : 3.2, de);
    for (let i = 0; i < 4; i++) {
      const free = !intro || p > 0.10 + 0.14 * i ? 1 : 0;
      this.free[i] = n.fresh ? free : this.free[i] + (free - this.free[i]) * ease(2.5, de);
    }
    // A ring that is free turns a notch every second beat, in turn with its neighbours, each the other way round
    const turn = (i: number): number => {
      const x = (n.run + i) / 2, k = Math.floor(x);
      if (x - k > 0.3) this.turning[i] = this.free[i] > 0.5; // it starts and stops at rest, on a notch
      return this.turning[i] ? (i % 2 ? 1 : -1) * (Math.PI / 4) * (mod(k, 8) + smooth((x - k) / 0.28)) : 0;
    };
    u.uTurn.value.set(turn(0), turn(1), turn(2), turn(3));
    u.uFree.value.set(this.free[0], this.free[1], this.free[2], this.free[3]);
    const rods = 0.7 + 1.36 * (this.free[0] + this.free[1] + this.free[2] + this.free[3]);
    u.uDoor.value.set(doorZ, this.open, 0.05 * n.pulse * (1 - smooth(this.open / DOOR_OPEN)), rods);
    // before the door it is dark: the neon there comes on as we go
    const wide = intro || this.doorAt === this.doorAt ? smooth(this.open / DOOR_OPEN) : 1, live = intro ? 0.02 + 0.10 * wide : 1;
    this.live = n.fresh ? live : this.live + (live - this.live) * ease(intro ? 1.5 : 0.9, de);
    u.uLive.value = this.live;

    // Frames spin in some phrases (alternate bays each way), stand still in others
    const rateTo = v === 1 ? 0.35 : v === 3 ? -0.22 : 0, twistTo = v === 2 ? Math.PI / 16 : 0;
    this.spinRate = n.fresh ? rateTo : this.spinRate + (rateTo - this.spinRate) * ease(1.5, dt);
    this.spin = (this.spin + dt * (this.spinRate * (0.4 + 1.2 * n.pulse) + 1.6 * fk)) % (Math.PI / 4);
    this.twist = n.fresh ? twistTo : this.twist + (twistTo - this.twist) * ease(1.2, dt);
    u.uFR.value.set(Math.cos(this.spin + this.twist), Math.sin(this.spin + this.twist));
    u.uFloorGloss.value = v === 2 ? 1 : 0.6;

    // Beams out of the gate
    this.beamRot = (this.beamRot + dt * (0.08 + 0.25 * inten) * (v % 2 === 0 ? 1 : -1)) % (Math.PI * 2);
    u.uBeamRot.value = this.beamRot;
    u.uBeamAmt.value = (0.25 + 0.75 * inten) * (0.4 + 1.2 * this.kickE) * wide;
    u.uBeamSpread.value += ((v === 3 ? 0.14 : 0.09) - u.uBeamSpread.value) * ease(1, dt);
    // Steam: once in sixty-four beats of a groove it fills the way ahead, and tears open again
    const thick = c === 'groove' ? during([STEAM[0], STEAM[1], STEAM[3], STEAM[3] + 1], n.into, n.long, 64) : 0;
    const torn = c === 'groove' && thick > 0 ? smooth((mod(n.into, 64) - STEAM[2]) / (STEAM[3] - STEAM[2])) : 0, st = u.uSteam.value;
    st.x = n.fresh ? thick : st.x + clamp(thick - st.x, -de / 2, de / 2);
    st.y = n.fresh || st.x === 0 ? torn : st.y + clamp(torn - st.y, -de / 2, de / 2);
    u.uHaze.value = 0.9 + 0.3 * (1 - inten);
    u.uFlare.value = (0.12 + 0.3 * this.kickE) * (0.4 + 0.6 * inten);

    // Sparks: they ride the journey, and burst faster on every kick
    this.sparkZ = (this.sparkZ + gone * 1.2 + dt * (0.6 + 1.2 * inten)) % 600;
    u.uSparkZ.value = this.sparkZ;
    u.uStreak.value = 0.25 + Math.min(3, gone / Math.max(dt, 1e-3) * 0.06) * inten + 1.2 * this.kickE;
    const air = 0.10 + 0.9 * wide;
    u.uSparkAmt.value = (0.25 + 0.75 * inten) * (0.8 + 0.8 * this.kickE) * air;
    u.uDustAmt.value = air;
    u.uHigh2.value = clamp(0.3 + n.high, 0, 1.5);
  }

  private moveHall(n: Now): void {
    const u = this.u, { c, p, de, t, fk } = n, L = this.look;
    // ---- Its camera, its logo and its lights glide from chapter to chapter; the drop takes them at once ----
    const snap = n.fresh || n.bang;
    if (inHall(c) || n.fresh) {
      const to = hallLook(c, p, n.stand, t, n.into, n.long), k = snap ? 1 : ease(c === 'outro' ? 0.22 : c === 'peak' ? 0.5 : 0.6, de);
      for (const key of LOOK_KEYS) L[key] += (to[key] - L[key]) * k;
    }
    // On the peak's beat it passes half a bay; elsewhere it drifts
    // Into the side aisle and back: the way leads between two pillars, so it waits for a gap (and hurries to it)
    const over = L.aisle > 0.5 ? 1 : 0;
    if (snap) { this.aisle = over; this.through = 0; }
    const rate = (L.speed + (over !== this.aisle && this.through === 0 ? 2.5 : 0)) / (BAY / 2);
    if (n.fresh) this.hpos = 0;
    this.hpos = ride(this.hpos, n.db * (1 + 5 * fk), rate, fk > 0 ? null : c === 'peak' && rate > 0.8 ? n.run : c === 'breakdown' && over === 1 && this.aisle === 1 && this.through === 0 ? n.run / 2 + 1.16 : null, 2); // (in the aisle: the pillar stands before the word on the bar)
    const kicked = c === 'peak' || c === 'drop' ? 1 : 0;
    this.push = snap ? kicked : this.push + (kicked - this.push) * ease(1, de);
    u.uHScroll.value = mod((this.hpos + shove(n.phase) * this.force * clamp(rate, 0, 1) * this.push) * BAY / 2, HALL_PERIOD);
    const past = mod(u.uHScroll.value, BAY); // since a pillar was beside us
    if (this.through > 0 || (over !== this.aisle && past > GAP[0] && past < GAP[0] + 1)) {
      const k = (past - GAP[0]) / (GAP[1] - GAP[0]);
      this.through = k >= 0 && k < 1 ? Math.max(this.through, k, 1e-6) : 0;
      if (this.through === 0) this.aisle = 1 - this.aisle;
    }

    // ---- The windows. In the build they go dark, and light up one after another, on the beat ----
    const known = n.toDrop === null ? 99 : Math.max(0, num(n.toDrop, 99));
    this.hush += ((c === 'build' && known < 1 ? 0.08 : 1) - this.hush) * (n.fresh || n.bang ? 1 : ease(3, de)); // a breath before the drop
    const hush = this.hush;
    this.dusk = n.fresh || n.bang ? (c === 'build' ? 0 : 1) : this.dusk + ((c === 'build' ? 0 : 1) - this.dusk) * ease(1.2, de);
    const lit = 80 * Math.pow(1 - p, 1.3) - 14 * p; // the nearest pair comes on at four fifths
    if (c === 'build') {
      if (this.lastChapter !== 'build') this.front = this.frontTo = n.fresh ? lit : 90;
      if (n.beat !== this.lastStep) this.frontTo = lit; // one more on the beat
      this.front += (this.frontTo - this.front) * ease(5, de);
    } else this.front = n.fresh || n.bang || this.front < -300 ? -1000 : this.front - 70 * de; // a build called off: the light runs on up the hall
    this.lastStep = n.beat;
    u.uWin.value.set(L.glass * hush, this.front, L.dark * hush, L.pattern);
    if (c === 'peak' || n.fresh) this.kindOf = c === 'peak' ? mod(Math.floor(n.variant), 3) : 0; // (it keeps its kind while it fades)
    u.uWinBeat.value.set(Math.exp(-n.phase * 3.2), mod(n.beat, 64), this.kindOf, n.phase);
    u.uSides.value.set(L.left * hush, L.right * hush);
    u.uSun.value.set(1.35 + 0.35 * Math.sin(t * 0.043), -0.35 + 0.35 * Math.sin(t * 0.031 + 0.5), 3);
    u.uAir.value = L.air;
    const notch = Math.floor(n.run / 2) + smooth((n.run / 2 - Math.floor(n.run / 2)) * 3); // a petal every second beat
    if (!snap) this.rose = mod(this.rose + Math.max(0, notch - this.lastNotch) * (Math.PI / 16) * L.pattern + de * 0.004, Math.PI * 2);
    this.lastNotch = notch;
    // Something passes through a breakdown every 16 beats: a slow swell of light from the rose, window by window, and over us
    const wave = mod(n.run, 16) / 16;
    u.uSwell.value.set(86 - 150 * wave, L.swell * smooth(wave * 8) * smooth((0.75 - wave) * 6), L.gone);
    const gathered = c === 'build' ? p * p : 0; // the beams have met: the hot spot, and the roof that shakes
    this.gather = n.fresh ? gathered : n.bang ? 0 : this.gather + (gathered - this.gather) * ease(3, de);
    u.uSpot.value = L.to * L.beams * this.hush * this.gather * (0.35 + 0.35 * n.pulse);
    u.uRoseAt.value.set(mix(ROSE_Z, -L.d - 9, fk), L.rose * mix(1, hush, 0.8) * (1 + 2 * fk), Math.cos(this.rose), Math.sin(this.rose));
    this.beamLight = L.beams * hush * mix(0.45 + 0.75 * n.pulse, 0.6 + 0.5 * n.pulse, clamp(L.to, 0, 1));
    u.uSteps.value = Math.round(clamp(24 * Math.sqrt(Math.max(L.left, L.right)), 12, 24));
    u.uTile.value.set(mod(n.beat, 64), Math.exp(-n.phase * 3));
    u.uDance.value = L.dance;

    // ---- The roof: it cracks through the build, flies off at the drop, and finds together again for the next one ----
    const gone = c === 'drop' || c === 'peak' || (c === 'outro' && n.drops > 0);
    if (c === 'drop') this.blast = n.into;
    else if (gone) this.blast = n.fresh ? 24 : Math.min(24, this.blast + de);
    else if (n.fresh) this.blast = 0;
    else this.blast = Math.max(0, this.blast - de * (c === 'build' ? (this.blast > 4 ? 3 : 0.8) : this.blast > 6 ? 1.5 : 0.2));
    u.uFly.value = 1 - Math.exp(-this.blast / 2.4);
    u.uHot.value = Math.exp(-n.since * 0.8);
    u.uLift.value = L.lift;
    u.uOpen.value = clamp(this.blast / 1.2, 0, 1);
    this.stones.visible = this.blast > 0;
    const crack = c === 'build' ? 0.15 * smooth(p * 6) + 0.85 * p * p : 0;
    this.crack = n.fresh || n.bang ? crack : this.crack + (crack - this.crack) * ease(4, de);
    u.uCrack.value = this.crack;
    u.uGrit.value += ((c === 'build' ? p : 0) - u.uGrit.value) * ease(1, de);
    u.uFall.value = mod(u.uFall.value + de * (0.12 + 7 * u.uGrit.value * u.uGrit.value), 3040);

    // ---- The shaft of light, and the wave of light from its foot ----
    const hit = n.since;
    u.uBang.value = Math.exp(-hit * 3.4);
    this.dim = 0.06 + 0.94 * smooth((hit - 0.2) / 0.6); // the logo is a black shape on the burst, then it lights up
    u.uCol.value.set(L.col * (1 + 2.5 * Math.exp(-hit * 1.4)) * (0.8 + 0.35 * n.pulse), 46 * Math.pow(1 - clamp(hit / 0.4, 0, 1), 2) - 3, 3.4 + 3 * Math.exp(-hit * 1.2), 0);
    if (hit < 12) u.uShock.value.set(3 + hit * 24, 0.8 * Math.exp(-hit * 0.45));
    else u.uShock.value.set(3 + n.bar * 80, 0.35 * Math.exp(-n.bar * 3.5) * L.pattern);

    u.uCandle.value = L.candle;
    u.uCrowd.value = L.crowd;
    u.uStand.value = L.crowd > 0.01 ? Math.max(u.uStand.value, L.crowd) : 0;
    u.uHop.value = L.pattern * n.inten; // the crowd dances as long as the windows beat
    this.people(L.crowd > 0.01);
    this.candles.forEach(function (m) { m.visible = L.candle > 0.01; });
    u.uRise.value = mod(u.uRise.value + de * 0.42 + n.db * 0.25 * n.pulse, 3200);
    // The page's colour split tears thin lights apart: a little of it, all of it only as the drop hits
    this.split = mix(mix(0.3, 0.12, clamp(L.candle, 0, 1) * n.share), 1, Math.exp(-hit * 1.6));
    u.uMoteAmt.value = 0.75 + 0.5 * n.pulse;
  }

  /** The two cameras (the page's own stands still, and each world moves round it), the gate between the worlds, and the logo. */
  private view(n: Now, g: number, hallShare: number, flash: number): void {
    const u = this.u, { c, p, t, fk, pulse } = n, L = this.look, one = this.v3;
    const v = mod(Math.floor(n.variant) + this.route, 4);
    const camY = v === 2 && c === 'groove' ? -1.6 : 0, roll = c !== 'groove' ? 0 : v === 1 ? 0.25 : v === 3 ? -0.18 : 0;
    this.camY = n.fresh ? camY : this.camY + (camY - this.camY) * ease(0.8, n.dt);
    this.roll = n.fresh ? roll : this.roll + (roll - this.roll) * ease(0.6, n.dt);
    const still = c === 'intro' ? 0.25 : 1; // before the door we stand
    this.calm = n.fresh ? still : this.calm + (still - this.calm) * ease(0.8, n.de);
    const calm = this.calm;
    if (n.fresh) this.near = c === 'groove' ? p : 0; else if (g === 0) this.near += ((c === 'groove' ? p : 0) - this.near) * ease(0.4, n.de);
    const sway = Math.sin(t * 0.21) * 0.9 * calm;
    u.uCorPos.value.set(sway, this.camY + Math.cos(t * 0.17) * 0.5 * calm, 0);
    this.corQ.setFromEuler(this.euler.set(Math.sin(t * 0.13) * 0.04 * calm + 0.04 * clamp(-this.camY / 1.6, 0, 1), Math.sin(t * 0.11) * 0.06 * calm - sway * 0.03,
      Math.sin(t * 0.09) * 0.25 * calm + this.roll, 'XYZ'));
    u.uCorRot.value.setFromMatrix4(this.m4.makeRotationFromQuaternion(this.corQ));
    this.corGroup.matrix.compose(u.uCorPos.value, this.corQ, one.set(1, 1, 1)).invert();

    const shake = this.gather + 1.2 * Math.exp(-n.since * 0.9), way = smooth(this.through), aisle = this.aisle ? 1 - way : way;
    u.uHallPos.value.set(mix(L.x + 0.9 * Math.sin(t * 0.13) * (1 - Math.min(1, Math.abs(L.x) / 5)), AISLE_X, aisle) + 0.10 * shake * Math.sin(t * 41), Math.max(1.2, L.y + 0.12 * shake * Math.sin(t * 47 + 1)), 0);
    this.hallQ.setFromEuler(this.euler.set(L.pitch + 0.010 * shake * Math.sin(t * 37 + 2), L.yaw + 0.40 * aisle, L.roll + 0.012 * shake * Math.sin(t * 31), 'YXZ'));
    u.uHallRot.value.setFromMatrix4(this.m4.makeRotationFromQuaternion(this.hallQ));
    this.hallGroup.matrix.compose(u.uHallPos.value, this.hallQ, one.set(1, 1, 1)).invert();

    const cam = this.camera;
    cam.fov = mix(62, L.fov, hallShare) + 3 * pulse + 10 * flash + 16 * fk;
    cam.updateProjectionMatrix();
    u.uPix.value = 2 * Math.tan(cam.fov * Math.PI / 360) / this.h;
    const pe = cam.projectionMatrix.elements;
    u.uDepthAB.value.set(pe[10], pe[14]);

    // ---- The gate: far ahead in the corridor; a passage brings it up to us, straight ahead at its end, so that nothing
    // of the world we leave is left at an edge ----
    const far = -GATE_Z * (1 - 0.45 * this.near), near = 1.1, gs = g * g * (2 - g);
    const gz = g > 0 ? -far * Math.pow(near / far, gs) : mix(-far, -13, fk);
    const rot = this.here ? u.uHallRot.value : u.uCorRot.value, at = this.here ? u.uHallPos.value : u.uCorPos.value;
    u.uGateZ.value = gz;
    u.uGateC.value.set(this.here ? 0 : -at.x, this.here ? 0 : -at.y, gz).applyMatrix3(this.back(rot));
    // ... and turned to face us, on a wide screen too
    const facing = g > 0 ? smooth(gs * 1.3) : 0;
    u.uGateC.value.lerp(this.v1.set(0, 0, gz), facing);
    u.uGateR.value.setFromMatrix4(this.m4.makeRotationFromQuaternion(this.qa.copy(this.here ? this.hallQ : this.corQ).slerp(this.qb.identity(), facing)));
    u.uGate.value.set(g > 0 ? 1 : 0, 1 - smooth(g * 2.2), u.uScroll.value * 48 / PERIOD, 0.5 + 0.5 * pulse);
    this.corSide.value = g > 0 ? (this.here ? 2 : 1) : 0;
    this.hallSide.value = g > 0 ? (this.here ? 1 : 2) : 0;
    this.corridor.visible = !this.here || g > 0;
    this.hall.visible = this.here || g > 0;
    this.corridor.renderOrder = this.here ? -3 : -2; // the world seen through the gate first, the one around it over it
    this.hall.renderOrder = this.here ? -2 : -3;
    this.corGroup.visible = hallShare < 1;
    this.hallGroup.visible = hallShare > 0;

    // ---- The logo: where each world has it (in view space), and between the two in a passage ----
    const cd = mix(19.5 - 5.5 * this.near, 9.5, fk) - pulse * 0.6;
    this.v1.set(0, 0, -cd).sub(u.uCorPos.value).applyMatrix3(this.back(u.uCorRot.value));
    this.qa.setFromEuler(this.euler.set(Math.sin(t * 0.33) * 0.12 - 0.04, Math.sin(t * 0.27) * 0.28, Math.sin(t * 0.09) * 0.25 + this.roll * 0.8, 'XYZ'))
      .premultiply(this.qc.copy(this.corQ).invert());
    const hd = mix(L.d + 3 * aisle, 10.5, fk) - pulse * 0.035 * L.s - 1.6 * Math.exp(-n.since * 2.2);
    const el = mix(L.el, L.pitch, fk), az = mix(L.az + 0.52 * aisle, L.yaw, fk); // (seen from the side aisle it hangs across the nave: a pillar covers it whole, and lets it go)
    this.v2.set(-Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)).multiplyScalar(hd);
    this.qb.setFromEuler(this.euler.set(0.35 * el + Math.sin(t * 0.33) * 0.05, az * 0.6 + L.turn + Math.sin(t * 0.27) * 0.12, L.roll * 0.6 + Math.sin(t * 0.19) * 0.02, 'YXZ'));
    // it hangs between the two rows of pillars, as wide as the hall and never in a pillar's way: half its width and its
    // thickness as it is turned now
    const q = this.qb, wide = L.s * (Math.abs(1 - 2 * (q.y * q.y + q.z * q.z)) + 0.09 * Math.abs(2 * (q.x * q.z + q.w * q.y)));
    const room = Math.max(0, NAVE - wide), x = u.uHallPos.value.x + this.v2.x;
    this.v2.x += clamp(x, -room, room) - x;
    this.v2.applyMatrix3(this.back(u.uHallRot.value));
    q.premultiply(this.qc.copy(this.hallQ).invert());
    this.v1.lerp(this.v2, hallShare);
    this.qa.slerp(this.qb, hallShare);
    const size = mix(4.2, L.s, hallShare);
    this.logo.matrix.compose(this.v1, this.qa, one.set(size / 5, size / 5, size / 5));
    this.m4.makeRotationFromQuaternion(this.qa).transpose(); // view space to the logo's own
    u.uLogoS.value = size;
    u.uLogoCor.value.copy(this.v1).applyMatrix3(u.uCorRot.value).add(u.uCorPos.value);
    u.uLogoHall.value.copy(this.v1).applyMatrix3(u.uHallRot.value).add(u.uHallPos.value);
    u.uLogoCorRot.value.setFromMatrix4(this.m4).multiply(this.back(u.uCorRot.value));
    u.uLogoHallRot.value.setFromMatrix4(this.m4).multiply(this.back(u.uHallRot.value));
    u.uInHall.value = hallShare;
    u.uInlay.value = mix(0.5, L.inlay, hallShare);
    const lamp = c === 'intro' ? mix(0.12, 0.85, smooth((this.open - 2.6) / 3)) : 0.85; // a dark shape in the first light, lit as the door opens
    this.lamp = n.fresh ? lamp : this.lamp + (lamp - this.lamp) * ease(1, n.de);
    u.uLogoLight.value = mix(this.lamp, L.light * this.dim, hallShare);
    this.bloom = mix(0.6, L.bloom, hallShare);
    u.uColAt.value.copy(u.uLogoHall.value);
    this.placeBeams(n);
  }
  /** The narrow beams, one from the head of each window near us: they swing to the logo, or sweep the hall on the music's clock. */
  private placeBeams(n: Now): void {
    const u = this.u, L = this.look, to = clamp(L.to, 0, 1), scroll = u.uHScroll.value, first = Math.floor(-scroll / BAY);
    u.uBeamOn.value = this.beamLight > 0.004 ? 1 + to : 0;
    const a8 = mod(n.run, 8) / 8, a16 = mod(n.run, 16) / 16 * Math.PI * 2;
    for (let i = 0; i < BEAMS; i++) {
      const side = i % 2 ? 1 : -1, k = first - Math.floor(i / 2), z = (k + 0.5) * BAY + scroll, turn = (a8 + mod(k, 4) * 0.25 + (side > 0 ? 0 : 0.125)) * Math.PI * 2;
      const from = this.v2.set(side * (WALL_X - 0.3), 24, z), at = this.v3.copy(u.uLogoHall.value).sub(from), far = at.length();
      const way = this.v4.set(-side * (0.75 + 0.45 * Math.sin(turn)), -0.55 + 0.75 * Math.sin(a16 + mod(k, 8) * Math.PI / 4 + side * 0.35), 0.55 * Math.cos(turn) + 0.15).normalize().lerp(at.normalize(), to).normalize();
      // in the build a window has to be lit first; in the peak every second one flares, in turn
      const lit = mix(smooth((side * 2.5 - z - this.front) / 5), 1, this.dusk), flare = mix(1, 0.5 + 0.9 * (mod(k + (side > 0 ? 1 : 0) + n.beat, 2) < 0.5 ? n.pulse : 0), L.pattern);
      // a window passes out of the row behind us and comes into it far ahead: its beam fades with it
      u.uBeamO.value[i].set(from.x, from.y, from.z, this.beamLight * lit * flare * smooth((5 - z) / 4) * smooth((z + 65) / 9));
      u.uBeamD.value[i].set(way.x, way.y, way.z, mix(46, far, to));
      const col = mod(k + (side > 0 ? 1 : 0), 3);
      u.uBeamC.value[i].copy(col < 0.5 ? u.uGA.value : col < 1.5 ? u.uGB.value : u.uGC.value);
    }
  }
  /** A camera's turn undone (its transpose). */
  private back(m: THREE.Matrix3): THREE.Matrix3 { return this.m3.copy(m).transpose(); }

  /** The rings: they open behind the logo at the drop and spin round it, a notch on every beat, each tilted its own way. */
  private placeRings(n: Now): void {
    const u = this.u, L = this.look, light = smooth(L.rings), at = u.uLogoHall.value;
    const burst = 1 - Math.exp(-n.since * 1.6);
    const fwd = this.v1.set(-Math.sin(L.az) * Math.cos(L.el), Math.sin(L.el), -Math.cos(L.az) * Math.cos(L.el));
    const phrase = mod(n.run, 16) / 16 * Math.PI * 2, notch = mod(Math.floor(n.run), 48) + smooth(mod(n.run, 1) / 0.45);
    this.rings.visible = light > 0.01;
    for (let i = 0; i < RINGS; i++) {
      const R = Math.max(0.01, (6.4 + i * 1.8) * burst * (1 + 0.04 * n.pulse)), away = 5 + 0.9 * i;
      const tilt = Math.min(0.35 + 0.16 * i, 0.9 * Math.asin(Math.min(1, (away - 0.8) / Math.max(1, R)))); // never as far as the letters
      this.qa.setFromEuler(this.euler.set(tilt * Math.sin(phrase + i * 0.9), tilt * Math.cos(phrase + i * 0.9), (i % 2 ? 1 : -1) * notch * Math.PI / 4 / (i % 3 + 1), 'XYZ'));
      this.m4.compose(this.v2.copy(at).addScaledVector(fwd, away), this.qa, this.v3.set(R, R, R));
      this.rings.setMatrixAt(i, this.m4);
      const col = i % 3 === 0 ? u.uGA.value : i % 3 === 1 ? u.uGB.value : u.uGC.value;
      this.ringGlow.setXYZW(i, col.r, col.g, col.b, (0.25 + 0.5 * n.pulse) * light * clamp(L.count - i, 0, 1));
    }
    this.rings.instanceMatrix.needsUpdate = true;
    this.ringGlow.needsUpdate = true;
  }
}
