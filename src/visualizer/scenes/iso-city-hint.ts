// Iso City's hint over another scene (Scene.hint, hints.ts): a corner of its toy city, seen as the scene sees it. At the
// lower left a roof with a neon rim comes up, and the scene's dancers on it, one more on every beat of their own track; they
// hop on it. Across the lower right corner a wooden track is laid, a piece on every beat. In turn, eight beats apart and
// always from a bar line, the toy train comes down that track, and the wooden plane with its pilot flies by low along the
// foot of the picture. All of it stays under the largest word a scene shows.
// As the hint leaves the dancers go one by one, the roof sinks, and the track is taken up again.

import * as THREE from 'three';
import { Hint, HintFrame } from '../scene';
import { clamp01, Inset, landing, numbers, PARTS } from './hint-parts';

type Uni = { [name: string]: THREE.IUniform };
/** The eye is this far off, so far that nothing grows smaller into the picture: a unit is a height of the picture. How steeply it looks down (radians). */
const FAR = 40, DOWN = 0.60, SIN = Math.sin(DOWN), COS = Math.cos(DOWN), HALF = Math.SQRT1_2;
// All of it stays under the lowest word there is (test/hint-words.ts: Horizon's), and but for the plane, that flies by, in the corners
/** The roof: half its width, its middle from the lower left corner; the part of the screen; the dancers: where on it (shares of its half), their seed; and how large a metre of them is. */
export const ROOF = 0.062;
const ROOF_X = 0.098, ROOF_Y = 0.036, CLUB = { w: 0.20, h: 0.177 }, METRE = 0.024;
const MEN: ReadonlyArray<readonly [number, number, number]> = [[0.42, 0.40, 0.83], [-0.45, 0.62, 0.31], [0.66, -0.42, 0.57], [-0.02, -0.08, 0.93], [-0.62, -0.30, 0.44], [0.20, -0.68, 0.71]];
/** The track: a point of it from the lower right corner, the length and half the width of a piece, how many; the part of the screen. */
const LINE_X = -0.080, LINE_Y = 0.028, PIECES = 4, YARD = { w: 0.24, h: 0.175 };
export const PIECE = 0.0775, BROAD = 0.017;
/** The toys: how large one of the city's units is; the train's beats on its way, how far it goes in one, and from one wagon to the next. */
const TOY = 0.085, RIDE = 8, PACE = 0.085, NEXT = 1.35 * 0.424 * TOY;
/** The plane: its size, its beats on its way, the part of the screen about it. */
export const PLANE = 0.150;
const FLIGHT = 7.5, SKY = { w: 0.14, h: 0.118 };
/** How much higher it is in the middle of its way. */
const LIFT = 0.014;
/** Beats from the train to the plane, and to the next train. */
const APART = 7.5;

const ISO = PARTS + /* glsl */ `
uniform vec3 uFrom;   // where the thing's own middle stands on the screen
const vec3 AX = vec3(${HALF.toFixed(5)}, ${(-SIN * HALF).toFixed(5)}, ${(COS * HALF).toFixed(5)}), AY = vec3(0.0, ${COS.toFixed(5)}, ${SIN.toFixed(5)}), AZ = vec3(${(-HALF).toFixed(5)}, ${(-SIN * HALF).toFixed(5)}, ${(COS * HALF).toFixed(5)});
/** The city's ways (x, y up, z) as the eye sees them. */
vec3 iso(vec3 w) { return AX * w.x + AY * w.y + AZ * w.z; }
`;
const LIGHT = /* glsl */ `
varying vec3 vN, vW;
/** How brightly its lamps may burn: over a dark scene they are not the brightest thing on the wall. */
float burn() { return mix(0.40, 1.0, smoothstep(0.01, 0.20, lum(min(behind(vec2(0.5), 7.0), 1.0)))) * mix(0.40, 1.0, smoothstep(0.20, 0.65, uHint)); }
/** What the show behind it throws on a painted thing: from the middle of the picture, and from above; a little of its own over a dark one. */
vec3 shone(vec3 paint, vec3 n, float gloss) {
  vec3 room = min(behind(vec2(0.5), 7.0), 1.5), show = min(behind(vec2(0.5, 0.45), 5.0), 2.5), key = room * 0.6 + show * 0.5 + 0.44 * mix(vec3(1.0), hue(uHintA) * 2.0, 0.35);
  vec3 l = unit(vec3(vW.x < 0.0 ? 0.55 : -0.55, 0.70, 0.55)); float d = max(dot(n, l), 0.0);
  return paint * (key * (0.05 + 1.55 * d) + (room * 0.35 + 0.05) * (0.5 + 0.5 * n.y)) + key * pow(max(dot(n, unit(l + vec3(0.0, 0.0, 1.0))), 0.0), 36.0) * gloss;
}
`;

const ROOF_VS = ISO + /* glsl */ `
varying vec3 vN, vW, vL; flat varying int vTop;
void main() { vL = position; vTop = normal.y > 0.5 ? 1 : normal.x > 0.5 ? 2 : 0; vN = iso(normal); vW = uFrom + iso(vec3(position.x, position.y - 1.0, position.z) * vec3(${ROOF.toFixed(3)}, 0.30, ${ROOF.toFixed(3)})); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`;
const ROOF_FS = ISO + LIGHT + /* glsl */ `
uniform sampler2D uGrain;       // the grain of maple
uniform vec4 uMen[${MEN.length}];   // where each dancer stands, how much of it there is, how high it is in its hop
varying vec3 vL; flat varying int vTop;
void main() {
  vec3 n = unit(vN), B = hue(uHintB), A = hue(uHintA), C = hue(uHintC), col; float px = 1.5 / (uHintRes.y * ${ROOF.toFixed(3)}), beat = floor(uHintBeats), on = exp(-2.2 * uHintPhase), lamps = burn();
  if (vTop == 1) {   // the dance floor: panes that change on every beat, a rail of neon round them
    vec2 q = vL.xz * 3.0 / 0.86 + 0.5, id = floor(q), f = abs(fract(q) - 0.5); float h = hash21(id + 3.0 * mod(beat, 16.0)), was = hash21(id + 3.0 * mod(beat + 15.0, 16.0)), e = max(abs(vL.x), abs(vL.z));
    float pane = smoothstep(0.46, 0.40 - px, max(f.x, f.y)), lit = max(step(0.55, h), step(0.55, was) * (1.0 - smoothstep(0.0, 0.25, uHintPhase))) * (0.45 + 0.75 * on);
    vec3 tint = hash21(id + 9.0) < 0.45 ? B : hash21(id + 9.0) < 0.75 ? C : A;
    col = shone(vec3(0.045, 0.045, 0.060), n, 0.0) + tint * pane * (0.10 + 1.35 * lit) * lamps;
    float dark = 1.0; for (int i = 0; i < ${MEN.length}; i++) dark *= 1.0 - 0.75 * uMen[i].z * smoothstep(0.17 + 0.10 * uMen[i].w, 0.05, length(vL.xz - uMen[i].xy));
    col *= dark;
    col = mix(col, shone(vec3(0.10, 0.10, 0.13), n, 0.1), smoothstep(0.87, 0.87 + px, e));
    col += (B * 2.3 + 0.08) * smoothstep(0.035 + px, 0.022, abs(e - 0.935)) * (0.70 + 0.45 * uHintBeat) * lamps;
  } else {           // the walls: painted wood with windows, some of them lit
    vec2 q = vec2((vTop == 2 ? vL.z : vL.x) * 4.0, vL.y * 9.0), id = floor(q), f = fract(q); float grain = texture2D(uGrain, q * vec2(0.05, 0.11)).r * 2.0;
    vec3 paint = mix(vec3(0.16, 0.17, 0.22), C * 0.7, 0.45) * grain;
    float pane = smoothstep(0.16, 0.20, f.x) * smoothstep(0.84, 0.80, f.x) * smoothstep(0.24, 0.30, f.y) * smoothstep(0.80, 0.74, f.y), h = hash21(id + (vTop == 2 ? 17.0 : 5.0));
    col = shone(mix(paint, vec3(0.03, 0.04, 0.06), pane), n, 0.05) + pane * step(0.45, h) * mix(vec3(0.95, 0.60, 0.28), B * 2.4, step(0.8, h)) * (0.35 + 0.5 * h) * lamps;
    col += B * (0.75 + 0.45 * uHintBeat) * lamps * (1.7 * smoothstep(0.955, 0.965, vL.y) + 0.35 * exp(-(1.0 - vL.y) * 14.0));   // (the rail's light runs down them)
  }
  gl_FragColor = vec4(col, 1.0);
}`;

const TRACK_VS = ISO + /* glsl */ `
uniform float uLaid[${PIECES}];   // how far each piece has been laid
varying vec3 vN, vW, vL; flat varying float vPiece;
void main() {
  int i = gl_InstanceID; float k = uLaid[i], at = (float(i) - ${((PIECES - 1) / 2).toFixed(1)}) * ${PIECE.toFixed(3)};
  vL = position * vec3(${BROAD.toFixed(3)}, 0.003, ${(PIECE * 0.488).toFixed(4)}); vPiece = float(i); vN = iso(normal);
  vec3 p = vL * k + vec3(0.0, 0.03 * (1.0 - k), 0.0); vW = uFrom + iso(p + vec3(0.0, -0.003, -at)); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const TRACK_FS = ISO + LIGHT + /* glsl */ `
uniform sampler2D uGrain;
uniform vec2 uTrain;      // where the train's head is on the track, and its end
varying vec3 vL; flat varying float vPiece;
void main() {
  vec3 n = unit(vN); float px = 1.0 / uHintRes.y, grain = texture2D(uGrain, vec2(vL.x * 2.8 + vPiece * 0.37, vL.z * 0.9 + vPiece * 0.21)).r * 2.0, x = abs(vL.x), a = (vPiece - ${((PIECES - 1) / 2).toFixed(1)}) * ${PIECE.toFixed(3)} - vL.z;
  // beech, two grooves for the wheels, the light on their edges; the shadow the train throws
  float groove = smoothstep(0.0036 + px, 0.0036 - px, abs(x - 0.0079)); vec3 wood = mix(vec3(0.40, 0.235, 0.115), vec3(0.56, 0.37, 0.205), clamp(grain - 0.5, 0.0, 1.0)) * (0.25 + 0.75 * grain * grain);
  vec3 col = shone(wood * (1.0 - 0.62 * groove), n, 0.10);
  col += wood * smoothstep(1.5 * px, 0.0, abs(x - 0.0117)) * 0.10;
  float under = smoothstep(uTrain.x + 0.006, uTrain.x - 0.01, a) * smoothstep(uTrain.y - 0.006, uTrain.y + 0.01, a) * smoothstep(0.017, 0.0095, x);
  gl_FragColor = vec4(col * (1.0 - 0.72 * under), 1.0);
}`;

const TRAIN_VS = ISO + /* glsl */ `
uniform vec3 uRide;      // how far on it is, its size, how it rocks
varying vec3 vN, vW, vL; varying vec2 vT;
void main() {
  vL = position; vT = uv; vec3 b = position * uRide.y, n = normal; b.x += b.y * uRide.z;   // (its nose looks down the track, to us)
  vN = iso(n); vW = uFrom + iso(b + vec3(0.0, 0.0, -uRide.x)); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`;
const TOY_FS = ISO + LIGHT + /* glsl */ `
uniform sampler2D uToys;   // the scanned toys' own paint
varying vec3 vL; varying vec2 vT;
void main() {
  vec3 n = unit(vN), room = min(behind(vec2(0.5), 7.0), 1.2);   // (a rim of light: its engine is black, and so may the scene be)
  gl_FragColor = vec4(shone(texture2D(uToys, vT).rgb * 0.95 + 0.004, n, 0.22) + (hue(uHintB) * 0.40 + room * 0.35 + 0.06) * pow(clamp(1.0 - abs(n.z), 0.0, 1.0), 3.0), 1.0);
}`;

const planeVs = function (propellers: string): string { return ISO + propellers + /* glsl */ `
uniform mat4 uPlane;
uniform float uTurns;   // the propellers, in beats
varying vec3 vN, vW, vL; varying vec2 vT;
void main() { vec3 b = position, n = normal; propellers(b, n, uTurns); vL = position; vT = uv; vN = iso(mat3(uPlane) * n); vW = uFrom + iso(mat3(uPlane) * b * ${PLANE.toFixed(3)}); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0); }`; };

const manVs = function (figure: string): string { return ISO + '#define uHa hue(uHintA)\n#define uHb hue(uHintB)\n#define uHc hue(uHintC)\n' + figure + /* glsl */ `
uniform vec4 uMan;         // where on the roof, a number of its own, how much of it there is
uniform vec2 uHop;         // how high it is in its hop, which way it looks
varying vec3 vN, vW, vC;
void main() {
  float who = fract(uMan.z * 57.0), hop = uHop.x; vec3 n, p = figure(who > 0.25 ? 2.0 - 0.45 * (1.0 - hop) : who > 0.1 ? 1.0 : 0.3 * hop, n);   // (as on the scene's roofs)
  p.y *= 1.0 - 0.07 * max(1.0 - 3.0 * hop, 0.0);                                                                                      // the knees give as they land
  float s = sin(uHop.y), c = cos(uHop.y); p.xz = vec2(p.x * c + p.z * s, p.z * c - p.x * s); n.xz = vec2(n.x * c + n.z * s, n.z * c - n.x * s);
  float shirt = fract(uMan.z * 11.0); vC = paint(uMan.z, shirt < 0.35 ? uHa * 0.9 : shirt < 0.7 ? uHb * 1.1 : uHc * 0.9 + 0.08);
  vN = iso(n); vW = uFrom + iso(vec3(uMan.x, 0.0, uMan.y) * ${ROOF.toFixed(3)} + (p * ${METRE.toFixed(3)} + vec3(0.0, 0.008 * hop, 0.0)) * uMan.w); gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
}`; };
const MAN_FS = ISO + LIGHT + /* glsl */ `
varying vec3 vC;
void main() {
  // (at a figure's very edge the colour its corners hand over can fall under nothing: one such pixel darkens the picture about it)
  vec3 n = unit(vN), cloth = max(vC, 0.0), floor_ = mix(hue(uHintB), hue(uHintA), 0.4) * (0.55 + 0.75 * exp(-3.0 * uHintPhase)) * burn();
  gl_FragColor = vec4(shone(cloth * 1.5 + 0.02, n, 0.06) + (cloth * 1.3 + 0.05) * floor_ * (0.75 - 0.55 * n.y), 1.0);   // (the floor lights them from below)
}`;

/** What of the scene's the hint is made of: its toys and three of its people (there once the files are in), its pictures, and its shaders' way with a figure and with the propellers. */
export interface CityParts { toys: { [name: string]: THREE.BufferGeometry }; people: THREE.BufferGeometry[]; uToys: THREE.IUniform; uGrain: THREE.IUniform; figure: string; propellers: string }

function soft(x: number): number { const k = clamp01(x); return k * k * (3 - 2 * k); }

export class IsoCityHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private club = new Inset(600, 530);
  private yard = new Inset(780, 568);
  private sky = new Inset(520, 440);
  private uClub = { value: new THREE.Vector3() };
  private uYard = { value: new THREE.Vector3() };
  private uSky = { value: new THREE.Vector3() };
  private uMen = { value: MEN.map(function (m) { return new THREE.Vector4(m[0], m[1], 0, 0); }) };
  private uLaid = { value: new Array<number>(PIECES).fill(0) };
  private uTrain = { value: new THREE.Vector2(-9, -9) };
  private uPlane = { value: new THREE.Matrix4() };
  private uTurns = { value: 0 };
  private men: { uMan: { value: THREE.Vector4 }; uHop: { value: THREE.Vector2 }; mesh: THREE.Mesh }[];
  private cars: { uRide: { value: THREE.Vector3 }; mesh: THREE.Mesh }[];
  private there = new Array<number>(MEN.length).fill(0);   // how much of each dancer there is
  private here = 0; private laid = 0;                      // how many dancers there are and pieces lie: they change on a beat
  // Beats since each set off from a bar line, counted on: they go on through a hot cue
  private ride = NaN;
  private flight = NaN;
  private went = 0;                                        // how far the train has come, in beats
  private calm = 0;
  private run = 0;                                         // beats in all, for what sways and turns
  private odd = 0;                                         // every other beat the roof gives a little
  private trains = true;                                   // whose turn it is
  private turned = 0;                                      // the plane flies now this way, now that
  private rnd = numbers(613);
  private fresh = true;
  private size: THREE.Vector2;

  constructor(city: CityParts) {
    const box = new THREE.BoxGeometry(2, 2, 2);
    this.club.add(box, ROOF_VS, ROOF_FS, { uFrom: this.uClub, uMen: this.uMen, uGrain: city.uGrain });
    const vs = manVs(city.figure);
    this.men = MEN.map((m, i) => {
      const u = { uMan: { value: new THREE.Vector4(m[0], m[1], m[2], 0) }, uHop: { value: new THREE.Vector2() } };
      return Object.assign({ mesh: this.club.add(city.people[i % city.people.length], vs, MAN_FS, Object.assign({ uFrom: this.uClub } as Uni, u)) }, u);
    });
    const track = new THREE.InstancedBufferGeometry();
    for (const k of ['position', 'normal']) track.setAttribute(k, box.getAttribute(k));
    track.setIndex(box.index); track.instanceCount = PIECES;
    this.yard.add(track, TRACK_VS, TRACK_FS, { uFrom: this.uYard, uLaid: this.uLaid, uTrain: this.uTrain, uGrain: city.uGrain });
    this.cars = ['engine', 'wagonA', 'wagonB', 'wagonA', 'wagonB'].map((name) => {
      const u = { uRide: { value: new THREE.Vector3(0, 1.35 * TOY, 0) } };
      return Object.assign({ mesh: this.yard.add(city.toys[name], TRAIN_VS, TOY_FS, Object.assign({ uFrom: this.uYard, uToys: city.uToys } as Uni, u)) }, u);
    });
    this.sky.add(city.toys.plane, planeVs(city.propellers), TOY_FS, { uFrom: this.uSky, uPlane: this.uPlane, uTurns: this.uTurns, uToys: city.uToys });
    [this.sky, this.yard, this.club].forEach((s, i) => { s.lay.renderOrder = i; this.scene.add(s.lay); });
    this.size = (this.club.lay.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    this.enter();
  }

  enter(): void {
    this.there.fill(0); this.uLaid.value.fill(0); this.here = this.laid = this.calm = this.turned = this.run = this.odd = this.went = 0; this.ride = this.flight = NaN; this.trains = true; this.fresh = true; this.rnd = numbers(613);
  }

  update(h: HintFrame): void {
    const o = h.own, wide = 0.5 * this.size.x / Math.max(1, this.size.y), beats = h.dt * o.bpm / 60, warm = h.dt <= 0;
    // one dancer more, or less, on a beat, and one piece of the track
    const men = h.level <= 0.16 ? 0 : Math.min(MEN.length, Math.ceil((h.level - 0.16) * 1.5 * MEN.length)), pieces = h.level <= 0.42 ? 0 : Math.min(PIECES, Math.ceil((h.level - 0.42) * 3 * PIECES));
    if (this.fresh) { this.here = men; this.laid = pieces; for (let i = 0; i < MEN.length; i++) this.there[i] = i < men ? 1 : 0; for (let i = 0; i < PIECES; i++) this.uLaid.value[i] = i < pieces ? 1 : 0; }
    else if (o.onBeat) { this.here += Math.sign(men - this.here); this.laid += Math.sign(pieces - this.laid); }
    this.fresh = false;

    // (the train pulls on its own track's beat, three times as hard as it rolls at the end of one: a cue changes how hard, never where it is)
    this.went += beats * (0.55 + 1.35 * Math.pow(1 - o.beatPhase, 2));
    this.calm -= beats; this.ride += beats; this.flight += beats; this.run += beats;
    if (o.onBeat) this.odd = 1 - this.odd;
    if (!(this.ride < RIDE)) this.ride = NaN;
    if (!(this.flight < FLIGHT)) this.flight = NaN;
    if (o.onBar && this.calm <= 0) {
      if (this.trains && this.laid === PIECES && h.level > 0.7) { this.ride = this.went = 0; this.trains = false; this.calm = APART; }
      else if (!this.trains && h.level > 0.5) { this.flight = 0; this.turned++; this.trains = true; this.calm = APART; }
    }

    // The roof comes up out of the foot of the picture, and gives a little on every other beat, as the city's blocks do
    const up = landing(h.level / 0.74), give = 0.006 * Math.sin(Math.PI * clamp01(o.beatPhase * 1.6)) * this.odd;
    this.uClub.value.set(ROOF_X - wide, -0.5 + ROOF_Y - 0.20 * (1 - up) + give, -FAR);
    for (let i = 0; i < MEN.length; i++) {
      const m = this.men[i], [x, z, own] = MEN[i], ph = o.beatPhase + (((own * 7) % 1) - 0.5) * 0.14, hop = Math.abs(Math.sin(Math.PI * ph)) * (0.55 + 0.45 * Math.min(1, o.low * 1.4 + 0.3));
      this.there[i] += ((i < this.here ? 1 : 0) - this.there[i]) * (1 - Math.exp(-h.dt * 9));
      m.uMan.value.set(x, z, own, this.there[i]); m.mesh.visible = this.there[i] > 0.01;
      m.uHop.value.set(hop, own * 6.28 * 5 + 0.45 * Math.sin(this.run * Math.PI / 2 + own * 20));
      this.uMen.value[i].set(x, z, this.there[i], hop);
    }
    this.club.draw(-wide, -0.5, CLUB.w, CLUB.h, 1 / FAR, up > 0 ? 1 : 0);

    // The track, and the train on it (all of it slides in and out over the corner). The train sets off beyond the picture's side, comes down with a little pull on every beat, and leaves below
    const out = 1 - soft((h.level - 0.30) / 0.38);
    this.uYard.value.set(wide + LINE_X + 0.15 * out, -0.5 + LINE_Y - 0.15 * out, -FAR);
    let lies = 0;
    for (let i = 0; i < PIECES; i++) { const k = this.uLaid.value[i] + ((i < this.laid ? 1 : 0) - this.uLaid.value[i]) * (1 - Math.exp(-h.dt * 10)); this.uLaid.value[i] = k < 1e-3 && i >= this.laid ? 0 : k; lies = Math.max(lies, k); }
    const ride = warm ? 3.6 : this.ride, runs = ride >= 0, head = -0.23 + PACE * (warm ? 3.7 : this.went);
    this.cars.forEach(function (c, i) { c.mesh.visible = runs; c.uRide.value.set(runs ? i * NEXT - head : -9, 1.35 * TOY, 0.030 * Math.sin((runs ? ride : 0) * Math.PI * 2 + i * 1.9)); });
    this.uTrain.value.set(runs ? NEXT * 4.5 - head : -9, runs ? -head - NEXT * 0.5 : -9);
    this.yard.draw(wide - YARD.w, -0.5, YARD.w, YARD.h, 1 / FAR, lies > 0.004 || runs ? 1 : 0);

    // The plane: a low pass along the foot of the picture, behind the roof and the train, in at one side and out at the other; its wings lie level, so that one sees it from above with its pilot
    const flight = warm ? 2 : this.flight, flies = flight >= 0, u = flies ? flight / FLIGHT : 0, way = this.turned % 2 ? -1 : 1, x = way * (wide + 0.12) * (2 * u - 1), y = -0.460 + LIFT * 4 * u * (1 - u) - 0.30 * (1 - soft(h.level / 0.30));
    const vx = way * 2 * (wide + 0.12), vy = LIFT * 4 * (1 - 2 * u) / SIN, gx = (vx - vy) * HALF, gz = (-vx - vy) * HALF, l = Math.hypot(gx, gz), nx = gx / l, nz = gz / l, lean = way * 0.04, c = Math.cos(lean), s = Math.sin(lean), ux = -nz * s, uz = nx * s;
    // (its own axes, as the scene's plane has them: x to its left, y up, z along its nose)
    this.uTurns.value = flies ? flight : 0;
    this.uPlane.value.set(c * nz, ux, nx, 0, uz * nx - ux * nz, c, 0, 0, -c * nx, uz, nz, 0, 0, 0, 0, 1);
    this.uSky.value.set(x, y, -FAR);
    this.sky.draw(x - SKY.w / 2, y - SKY.h / 2, SKY.w, SKY.h, 1 / FAR, flies ? 1 : 0);
  }
}
