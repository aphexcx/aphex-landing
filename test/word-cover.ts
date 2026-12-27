// How far each of seven scenes covers its word, and where the word stands in the picture, worked out as their shaders draw it:
// Dancing Cubes, Sign and Logo Tunnel (logo-away.test.ts), Shaderlamp, Letters and Lattice (logo-covered.test.ts), Flythrough
// (flythrough-word.test.ts), and all seven in the table of forward cues (forward-cue.test.ts). And Rain Window's clouds up in the storm (word-in-the-scene.test.ts).
import * as THREE from 'three';
import { Scene } from '../src/visualizer/scene';
import { DancingCubes, NE, STRIDE } from '../src/visualizer/scenes/dancing-cubes';
import { Flythrough } from '../src/visualizer/scenes/flythrough';
import { Lattice } from '../src/visualizer/scenes/lattice';
import { LogoTunnel } from '../src/visualizer/scenes/logo-tunnel';
import { DECK, riseAt } from '../src/visualizer/scenes/rain-window/way';
import { GEOM, Sign } from '../src/visualizer/scenes/sign';

const c01 = function (x: number): number { return Math.max(0, Math.min(1, x)); };
const fall = function (a: number, b: number, x: number): number { const t = c01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Rain Window, up in the storm: how much of the word, which stands 6.5 units ahead of us, the cloud in our way hides: by how deep in it the sight line runs (its edge is soft), once the hollow it stands in has closed (sky.ts, massAt). */
export function cloudHides(sky: { uBody: { value: THREE.Vector4 }; uHollow: { value: number } }): number {
  const B = sky.uBody.value, deep = Math.max(0, Math.min(B.y, 6.5) - Math.max(B.x, 0));
  return (1 - Math.exp(-1.1 * B.z * deep * deep / (deep + 0.5))) * (1 - fall(0.42, 0.67, sky.uHollow.value));
}
/** And the deck between the land and the storm, on the way up: from under it by how far off the sight line meets it (`up`: how steeply that rises), from over it by how far it is below us. */
export function deckHides(aloft: number, up: number): number {
  const under = DECK[0] - riseAt(aloft), over = DECK[1] - riseAt(aloft);
  return aloft > 0 ? fall(16, 8, Math.max(0, under) / Math.max(0.05, up)) * fall(-0.9, 0.1, over) : 0;
}

/** What of the logo a frame shows: its middle in the picture (-1..1 both ways), its width there, and how much of it is hidden (0..1). */
export interface Seen { x: number; y: number; wide: number; hidden: number; /** The lamps that go out with it (Logo Tunnel). */ lamps?: number }

/** The share of the logo's box that nearer cubes hide, on a raster of 60 x 15 (one that the logo is just passing through, by how far it is through). */
export function behindCubes(s: DancingCubes): Seen {
  const v = s.camera.matrixWorldInverse.elements, A = s.cubes, c = new THREE.Vector3().copy(s.u.uLogoPos.value).applyMatrix4(s.camera.matrixWorldInverse);
  const hw = s.pose.lw / 2 / -c.z, hh = hw / 5, left = c.x / -c.z - hw, low = c.y / -c.z - hh, g = new Float32Array(900), tan = Math.tan(s.camera.fov * Math.PI / 360);
  for (let i = 0; i < NE; i++) {
    const o = i * STRIDE, X = A[o], Y = A[o + 1], Z = A[o + 2], h = A[o + 3], z = -(v[2] * X + v[6] * Y + v[10] * Z + v[14]);
    const over = Math.min(1, (-c.z - z) / (2.4 * h) + 0.5);
    if (h < 0.004 || z < 0.05 || !(over > 0)) continue;
    const x = (v[0] * X + v[4] * Y + v[8] * Z + v[12]) / z - left, y = (v[1] * X + v[5] * Y + v[9] * Z + v[13]) / z - low, r = h * 1.15 / z;
    const x1 = Math.min(59, Math.floor((x + r) / hw * 30)), y1 = Math.min(14, Math.floor((y + r) / hh * 7.5));
    for (let b = Math.max(0, Math.floor((y - r) / hh * 7.5)); b <= y1; b++) for (let a = Math.max(0, Math.floor((x - r) / hw * 30)); a <= x1; a++) g[b * 60 + a] = Math.max(g[b * 60 + a], over);
  }
  return { x: c.x / -c.z / tan / s.camera.aspect, y: c.y / -c.z / tan, wide: hw / tan / s.camera.aspect, hidden: g.reduce(function (n, x) { return n + x; }, 0) / 900 };
}

type Guts = { totem: THREE.Group; ground: THREE.Mesh; tunnelShown: boolean; u: Record<string, { value: number & THREE.Vector4 }> };
/** The sign's panel in points: hidden is one that is down among the people (below their heads), behind the field, or behind the ball. */
export function onPole(s: Sign): Seen {
  const g = s as unknown as Guts, F = g.u.uFld.value, T = g.u.uToss.value, cam = s.camera, eye = cam.position, p = new THREE.Vector3(), q = new THREE.Vector3(), ball = new THREE.Vector3(F.x + T.x / F.w, F.y + T.y / F.w, F.z + T.z / F.w), R = T.w / F.w;
  let hidden = 0, n = 0;
  if (g.tunnelShown) return { x: 9, y: 9, wide: 0, hidden: 1 };
  for (let i = -7; i <= 7; i++) for (let j = -1; j <= 1; j++) {
    p.set(GEOM.WIN_X * i / 7, 0.06 * j, 0).applyMatrix4(g.totem.matrixWorld); n++;
    const d = q.copy(p).sub(eye), far = d.length(), u = ball.clone().sub(eye).dot(d) / far;
    const over = R > 0 && u > 0 && u < far ? Math.min(1, Math.max(0, (R - ball.clone().sub(eye).addScaledVector(d, -u / far).length()) / 0.03 + 0.5)) : 0;
    const high = (p.y - F.y) * F.w, low = F.w > 2 ? 0 : 1.65;
    hidden += Math.max(over, Math.min(1, Math.max(0, (low - high) / (F.w > 2 ? 0.4 : 0.1) + 0.5)));
  }
  const c = new THREE.Vector3().setFromMatrixPosition(g.totem.matrixWorld).project(cam), a = new THREE.Vector3(-GEOM.WIN_X, 0, 0).applyMatrix4(g.totem.matrixWorld).project(cam), z = new THREE.Vector3(GEOM.WIN_X, 0, 0).applyMatrix4(g.totem.matrixWorld).project(cam);
  return { x: c.x, y: c.y, wide: Math.abs(z.x - a.x) / 2, hidden: hidden / n };
}

type Tunnel = { u: Record<string, { value: number & THREE.Vector4 & THREE.Matrix3 }>; deep: { whales: Array<{ mesh: { visible: boolean }; pose: THREE.Matrix4; glow: THREE.Vector4 }> } };
/** The logo of the tunnel in points: hidden is one behind the wall of the bend, in the dark water, or behind the whale that crosses. */
export function inTunnel(s: LogoTunnel): Seen {
  const g = s as unknown as Tunnel, u = g.u, C = u.uLogoPos.value, cam = u.uCamPos.value, bend = u.uBend.value, R = u.uCamRot.value.elements, tan = u.uTanHalf.value as number;
  const w = g.deep.whales[g.deep.whales.length - 1], body = w.pose.elements, size = Math.hypot(body[8], body[9], body[10]), W = u.uWalls.value;
  let hidden = 0, n = 0;
  for (let i = -3; i <= 3; i++) for (let j = -1; j <= 1; j++) {
    const X = C.x + (u.uLogoSize.value as number) * i / 3, Y = C.y + (u.uLogoSize.value as number) * 0.18 * j;
    let out = 0, over = 0;
    // (the shaft is seen from inside: a sight line meets its wall where it first leaves it, if a wall stands there)
    for (let k = 1, left = false; k < 48; k++) {
      const q = k / 48, z = C.z * q, r = Math.hypot(cam.x + (X - cam.x) * q - bend.x * z * z, cam.y + (Y - cam.y) * q - bend.y * z * z);
      if (r > 3 && !left) { left = true; if (!(z > W.x && z < W.y)) break; }
      out = Math.max(out, r);
    }
    if (out <= 3 && !(C.z > W.x && C.z < W.y)) out = 0;
    if (w.mesh.visible) { const q = body[14] / C.z, dx = cam.x + (X - cam.x) * q - body[12], dy = cam.y + (Y - cam.y) * q - body[13], along = (dx * body[8] + dy * body[9]) / size / size, off = Math.hypot(dx, dy) ** 2 - (along * size) ** 2; over = Math.min(1, w.glow.x) * Math.min(1, Math.max(0, (0.42 - Math.abs(along)) / 0.06)) * Math.min(1, Math.max(0, (0.1 - Math.sqrt(Math.max(0, off)) / size) / 0.03)); }
    hidden += Math.max(Math.min(1, Math.max(0, (out - 3) / 0.3 + 0.5)), over, u.uMurk.value as number); n++;
  }
  const d = [C.x - cam.x, C.y - cam.y, C.z], x = d[0] * R[0] + d[1] * R[1] + d[2] * R[2], y = d[0] * R[3] + d[1] * R[4] + d[2] * R[5], z = d[0] * R[6] + d[1] * R[7] + d[2] * R[8];
  return { x: x / z / tan * 9 / 16, y: y / z / tan, wide: (u.uLogoSize.value as number) / z / tan * 9 / 16, hidden: hidden / n, lamps: u.uLamps.value.x };
}

export type Look = Record<string, number>;
export const uni = (s: unknown, group: string, name: string): any => (s as Record<string, Record<string, THREE.IUniform>>)[group][name].value;

/** How far the camera has turned, and gone, since the scene began: added up frame by frame. And how far off its line the word is (radians). */
const ways = new WeakMap<object, { p: THREE.Vector3; f: THREE.Vector3; turned: number; went: number }>();
export function camera(s: Scene): Look {
  const c = s.camera, f = new THREE.Vector3(0, 0, -1).applyQuaternion(c.quaternion), k = ways.get(s) || { p: c.position.clone(), f: f.clone(), turned: 0, went: 0 };
  k.turned += f.angleTo(k.f); k.went += c.position.distanceTo(k.p);
  k.p.copy(c.position); k.f.copy(f);
  ways.set(s, k);
  return { turned: k.turned, went: k.went, off: f.angleTo(c.position.clone().negate()) };
}
/** How wide the hole of Shaderlamp's valve is, against the frame at its place or the tube it hangs in (1: nothing of the leaves is in the picture). */
export function hole(s: any): number {
  const V = s.uValve.value as THREE.Vector4, high = V.x / (s.uFocal.value as number), wide = high * 16 / 9;
  return V.z > 0 ? Math.max(0, Math.min(1, V.y / Math.min(0.866 * wide + 0.5 * high, 1.2 * s.uBody.value.x))) : 1;
}
/** What hides the big logo of Lattice: how much of its letters small ones cover; and, added up frame by frame, how much of them came or went by growing and shrinking alone, and the farthest any flew. */
const sums = new WeakMap<object, { size: Float32Array; pos: Float32Array; grown: number; gone: number }>();
export function hides(s: Lattice): Look {
  const c = s.camera, v = new THREE.Vector3(), R = c.position.length(), H = uni(s, 'u', 'uHero').x as number, k = sums.get(s) || { size: s.size.slice(), pos: s.pos.slice(), grown: 0, gone: 0 };
  c.updateMatrixWorld(true);
  const m = c.matrixWorldInverse;
  let hidden = 0, grown = 0, gone = 0;
  for (let i = 0, o = 0; i < s.size.length; i++, o += 3) {
    // (the outro's rows come round by two: a seat then stands where the one two rows on stood, and is compared with that)
    const off = (q: number): number => q * 3 < k.pos.length ? Math.hypot(s.pos[o] - k.pos[q * 3], s.pos[o + 1] - k.pos[q * 3 + 1], s.pos[o + 2] - k.pos[q * 3 + 2]) : 1e9;
    const was = off(i) > 3 && off(i + 4 * 61) < 1 ? i + 4 * 61 : i, a = s.size[i], b = k.size[was];
    if (a < 0.02 && b < 0.02) continue;
    v.set(s.pos[o], s.pos[o + 1], s.pos[o + 2]).applyMatrix4(m);
    const f = -R / v.z, w = a * 1.4 * f;
    if (v.z > -1 || v.z < 1 - R || Math.abs(v.x * f) > H + w || Math.abs(v.y * f) > H * 0.25 + w * 0.25) continue;
    hidden += Math.min(1, w * w / (H * H));
    const w0 = b * 1.4 * f; grown += Math.abs(Math.min(1, w * w / (H * H)) - Math.min(1, w0 * w0 / (H * H)));
    if (a > 0.25 && b > 0.25) gone = Math.max(gone, off(was));
  }
  k.size.set(s.size); k.pos.set(s.pos); k.grown += grown; k.gone += gone;
  sums.set(s, k);
  return { hidden: Math.min(1, hidden), grown: k.grown, gone: k.gone };
}

// ---- Flythrough: its far logo, and the tunnels that go before it
type U1<T> = { value: T };
export type Fly = { path: Float32Array; u: { uLight: U1<THREE.Vector3> }; shellU: { uTunnel: U1<number>; uShell?: U1<number> }; bgU: { uDest: U1<THREE.Vector4>; uBank: U1<THREE.Vector2> } };
const Z0 = 40, DZ = 4, WALL = 25.2, ROOF = 18.2;   // the road's path (a texel every 4 units, from 40 behind us on), half a tunnel's width and its height

/** How much of a tunnel is there to be seen, 0 to 1. */
function tunnelThere(s: Flythrough): number { const u = (s as unknown as Fly).shellU; return u.uTunnel.value > 0.01 ? u.uShell ? u.uShell.value : 1 : 0; }
/** Does a look from the camera, so far to the right and up for each unit ahead, meet a tunnel's wall, its roof or its road (from inside or out)? */
function meets(s: Flythrough, right: number, up: number): boolean {
  const I = s as unknown as Fly, eye = s.camera.position, under = (1 - I.shellU.uTunnel.value) * 24;
  let was: boolean | null = null;
  for (let z = 0; z < 760; z += z < 48 ? 0.5 : DZ) { // (near us in short steps: a tunnel's mouth rushes past)
    const i = Math.floor((z + Z0) / DZ), q = (z + Z0) / DZ - i, at = function (k: number): number { return I.path[i * 4 + k] * (1 - q) + I.path[i * 4 + 4 + k] * q; };
    if (at(2) < 0.5) { was = null; continue; }
    const y = eye.y + up * z - at(1) + under, within = Math.abs(eye.x + right * z - at(0)) < WALL && y < ROOF && y > 0;
    if (was !== null && within !== was) return true;
    was = within;
  }
  return false;
}
/** What a tunnel covers of the picture, 0 to 1 at each of 13 places across it and 9 up. */
export function tunnelCovers(s: Flythrough): number[] {
  const out: number[] = [], v = new THREE.Vector3(), k = tunnelThere(s);
  for (let y = -4; y <= 4; y++) for (let x = -6; x <= 6; x++) {
    v.set(x / 6.2, y / 4.2, 0.5).unproject(s.camera).sub(s.camera.position);
    out.push(k > 0 && v.z < 0 && meets(s, v.x / -v.z, v.y / -v.z) ? k : 0);
  }
  return out;
}
/** How much of the far logo is seen, 0 to 1: at 25 places across it and 9 up. */
export function farLogoSeen(s: Flythrough): number {
  const I = s as unknown as Fly, d = I.bgU.uDest.value, L = I.u.uLight.value, eye = s.camera.position, bank = I.bgU.uBank.value, tunnel = tunnelThere(s);
  let n = 0;
  for (let k = 0; k < 25; k++) for (let row = 0; row < 9; row++) {
    const across = (k / 12 - 1) * d.x, up = 0.02 + row * 0.05, slope = (L.x - eye.x) / 900 + across;
    const open = tunnel > 0 && meets(s, slope, up * d.x) ? 1 - tunnel : 1;
    // (bankOf(): at half a slope from its middle it is as high as the letters)
    const q = Math.min(1, Math.max(0, (0.75 - Math.abs(across - bank.x)) / 0.3));
    n += open * (1 - bank.y * q * q * (3 - 2 * q));
  }
  return n / 225 * d.y;
}
