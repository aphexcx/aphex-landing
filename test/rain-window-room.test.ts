// Rain Window's room (src/visualizer/scenes/rain-window/room.ts), without a GPU: its shapes, and the file they come from.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import * as zlib from 'node:zlib';
import * as THREE from 'three';
import { BAR, POST, WIN } from '../src/visualizer/scenes/rain-window/contract';
import { Curtains, RINGS } from '../src/visualizer/scenes/rain-window/curtains';
import { CUPS, POT } from '../src/visualizer/scenes/rain-window/indoors';
import { FACE, frame, metal, panes, plaster, RAIL, section, sill } from '../src/visualizer/scenes/rain-window/joinery';
import { Packed } from '../src/visualizer/scenes/rain-window/stock';
import { RainWindow } from '../src/visualizer/scenes/rain-window';

const raw = zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', '..', 'live', 'rain-window', 'room.bin.gz')));
const file = new Packed(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
const each = function (g: THREE.BufferGeometry, name: string, f: (x: number, y: number, z: number, i: number) => void): void { const a = g.getAttribute(name); for (let i = 0; i < a.count; i++) f(a.getX(i), a.getY(i), a.getZ(i), i); };

test('Rain Window, the room: every place is a number, every normal is one long, every face has its corners', function () {
  const all: { [k: string]: THREE.BufferGeometry } = { frame: frame(), sill: sill(), plaster: plaster(), metal: metal(RINGS), panes: panes() };
  Object.keys(all).forEach(function (k) {
    const g = all[k], n = g.getAttribute('position').count;
    each(g, 'position', function (x, y, z) { assert.ok(Number.isFinite(x + y + z), k); });
    each(g, 'normal', function (x, y, z, i) { assert.ok(Math.abs(Math.hypot(x, y, z) - 1) < 1e-3, k + ' ' + i + ': ' + Math.hypot(x, y, z)); });
    each(g, 'uv', function (x, y) { assert.ok(Number.isFinite(x + y), k); });
    for (const i of Array.from(g.index!.array)) assert.ok(i < n, k);
  });
});

test('Rain Window, the room: a moulding faces outwards, and knows what stands out from what lies back', function () {
  const c = section([[0, 0, 0], [0, 1, 0.2], [1, 1, 0]], 1), top = c.filter(function (q) { return q.worn > 0.5; });
  assert.ok(c[0].na === -1 && Math.abs(c[c.length - 1].nb - 1) < 1e-9 && top.length > 0 && c.every(function (q) { return q.dirt === 0; }));
  assert.ok(section([[0, 1, 0], [0, 0, 0.2], [1, 0, 0]], 1).every(function (q) { return q.worn === 0 || q.dirt === 0; }));
});

test('Rain Window, the room: no wood in front of the glass, but where the glass says there is some', function () {
  each(frame(), 'position', function (x, y, z) {
    const middle = Math.abs(x) < POST - 0.2 - 1e-6 && y > WIN[2] + RAIL + 1e-6 && y < WIN[3] - 1e-6 && Math.abs(y - BAR) > 0.14 + 1e-6;
    assert.ok(!middle, 'wood at ' + [x, y, z].map(function (q) { return q.toFixed(3); }).join(', '));
    assert.ok(z < FACE + 0.12, 'and none of it leans into the room');
  });
});

test('Rain Window, the room: the linen hangs from its rings to the sill, and no breeze brings it before the middle pane', function () {
  [0, 1].forEach(function (k) {
    const P = file.places('curtain' + k + '.p'), W = file.places('curtain' + k + '.w'), [nx, ny] = Array.from(file.numbers('curtain' + k + '.size')), gain = (k ? 9 : 11.5) * 1.75;
    assert.equal(P.length, nx * ny * 3);
    let low = 1, out = 99, sag = 0;
    for (let i = 0; i < P.length; i += 3) { low = Math.min(low, P[i + 1]); assert.ok(P[i] > -0.02 && P[i] < 0.40 && Math.abs(P[i + 2]) < 0.2); }
    for (let i = 0; i < W.length / 3; i++) {
      const u = i % 25, v = Math.floor(i / 25) % 25, at = Math.round(v / 24 * (ny - 1)) * nx + Math.round(u / 24 * (nx - 1));
      out = Math.min(out, 6.72 + 10 * P[at * 3] + W[i * 3] * gain); sag = Math.max(sag, Math.hypot(W[i * 3], W[i * 3 + 1], W[i * 3 + 2]) * gain);
    }
    assert.ok(low > -0.01 && low < 0.05, 'its hem is at the sill: ' + low);
    assert.ok(out > POST + 0.2, 'blown in it still hangs before the casement: ' + out.toFixed(2));
    assert.ok(sag > 0.8, 'and it does move: ' + sag.toFixed(2));
    // each ring hangs over the thread that is pinned to it
    RINGS.slice(k * 10, k * 10 + 10).forEach(function (r) { let near = 9; for (let i = 0; i < nx; i++) near = Math.min(near, Math.abs(6.72 + 10 * P[i * 3] - Math.abs(r[0]))); assert.ok(near < 0.05, r[0] + ': ' + near); });
  });
});

test('Rain Window, the room: what stands on the sill stands on it, and nothing stands in another', function () {
  const at = CUPS.map(function (c) { return [c[0], c[1], 0.745]; }).concat([[POT[0], POT[1], 0.9]]);
  at.forEach(function (a, i) {
    assert.ok(a[1] - a[2] > FACE && a[1] + a[2] < 4.8, 'on the board');
    at.slice(i + 1).forEach(function (b) { assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) > a[2] + b[2] - 0.02, i + ' stands free: ' + Math.hypot(a[0] - b[0], a[1] - b[1])); });
  });
  for (const n of ['cup', 'saucer', 'spoon', 'pot', 'lid']) { const P = file.places(n + '.p'); let low = 9; for (let i = 1; i < P.length; i += 3) low = Math.min(low, P[i]); assert.ok(low > -0.02 && low < (n === 'lid' ? 1.2 : 0.15), n + ' ' + low); }
});

test('Rain Window, the room: it is there as soon as the scene is made, and its cloth is finer once the file is in', function () {
  const s = new RainWindow() as unknown as { inside: { room: THREE.Mesh[]; curtains: Curtains } };
  assert.ok(s.inside.room.length >= 9);
  s.inside.curtains.hang(file);
  const g = s.inside.room[7].geometry, side = g.getAttribute('aU');
  assert.ok(g.getAttribute('position').count > 50000, String(g.getAttribute('position').count));
  each(g, 'position', function (x, y, z, i) { assert.ok(Number.isFinite(x + y + z) && Math.sign(x) === side.getW(i)); });
});

test('Rain Window, the room: the breeze goes through every frame of its file and round again, and where it begins anew the cloth does not jerk', function () {
  const s = new RainWindow() as unknown as { inside: { curtains: Curtains } }, c = s.inside.curtains;
  c.hang(file);
  const blow = (c as unknown as { uBlow: { value: THREE.Vector3 } }).uBlow.value, W = [0, 1].map(function (k) { return file.places('curtain' + k + '.w'); }), frames = W[0].length / (25 * 25 * 3);
  assert.ok(frames > 40, 'frames in the file: ' + frames);
  assert.equal(blow.z, frames, 'and the scene knows how many');
  /** Where the cloth is at x of the breeze (frames), at place i: the shader's own line through four frames. */
  const cloth = function (w: ArrayLike<number>, i: number, x: number): number {
    const f = Math.floor(x), k = x - f, at = function (n: number): number { return w[(((n % frames) + frames) % frames) * 25 * 25 * 3 + i]; };
    return 0.5 * (at(f - 1) * (-k * k * k + 2 * k * k - k) + at(f) * (3 * k * k * k - 5 * k * k + 2) + at(f + 1) * (-3 * k * k * k + 4 * k * k + k) + at(f + 2) * (k * k * k - k * k));
  };
  for (const [open, wind] of [[0, 1], [1, 0.12]]) {
    const now = { look: { open, wind }, dt: 1 / 60 } as unknown as Parameters<Curtains['update']>[0], seen = new Set<number>();
    let was = blow.x, rounds = 0, most = 0, turn = 0;
    for (let i = 0; i < 60 * 14; i++) {
      c.update(now);
      assert.ok(blow.x >= 0 && blow.x < frames, 'frame ' + blow.x);
      seen.add(Math.floor(blow.x));
      let step = 0;
      for (let p = 0; p < 25 * 25 * 3; p += 37) for (const w of W) step = Math.max(step, Math.abs(cloth(w, p, blow.x) - cloth(w, p, was)));
      if (blow.x < was) { rounds++; turn = Math.max(turn, step); } else most = Math.max(most, step);
      was = blow.x;
    }
    assert.ok(rounds >= 1 && seen.size === frames, rounds + ' times round, ' + seen.size + ' frames seen');
    assert.ok(turn <= 1.05 * most, 'where it begins anew: ' + turn.toFixed(4) + ' in a frame, elsewhere at most ' + most.toFixed(4));
  }
});
