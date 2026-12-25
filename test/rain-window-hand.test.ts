// Rain Window's writing and the hand under it (src/visualizer/scenes/rain-window/writing.ts, hand.ts, water.ts), without a GPU.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LETTERS } from '../src/visualizer/logo';
import { LEDGES, MORE, STROKES, strokeTexture } from '../src/visualizer/scenes/rain-window/writing';
import { HAND, HAND_LEDGES, HAND_WIDE, handTexture } from '../src/visualizer/scenes/rain-window/hand';
import { Water } from '../src/visualizer/scenes/rain-window/water';
import { WORD_W, WORD_Y } from '../src/visualizer/scenes/rain-window/contract';

const num = THREE.DataUtils.fromHalfFloat;
/** The stroke map at a place of the logo: [distance, when] in both layers. */
function strokes(x: number, y: number): number[][] {
  const t = strokeTexture(), w = t.image.width, h = t.image.height / 2, i = Math.floor((x + MORE[0]) / (1200 + 2 * MORE[0]) * w), j = Math.floor((300 + MORE[1] - y) / (300 + 2 * MORE[1]) * h);
  return [0, 1].map(function (l) { const o = ((l * h + j) * w + i) * 4, d = t.image.data as Uint16Array; return [num(d[o]), num(d[o + 1])]; });
}
function inPolygon(b: number[][], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = b.length - 1; i < b.length; j = i++) if ((b[i][1] > y) !== (b[j][1] > y) && x < (b[j][0] - b[i][0]) * (y - b[i][1]) / (b[j][1] - b[i][1]) + b[i][0]) inside = !inside;
  return inside;
}
function hand(gx: number, gy: number): number[] {
  const t = handTexture(), w = t.image.width, h = t.image.height, i = Math.floor(((gx - HAND[0]) / HAND[2] * 0.5 + 0.5) * w), j = Math.floor(((gy - HAND[1]) / HAND[3] * 0.5 + 0.5) * h), o = (j * w + i) * 4, d = t.image.data as Uint16Array;
  return i < 0 || j < 0 || i >= w || j >= h ? [1, 1, 0, 0] : [num(d[o]), num(d[o + 1]), num(d[o + 2]), num(d[o + 3])];
}

test('Rain Window: the A is written in two strokes, each from the top down, and together they have the logo\'s outline', function () {
  assert.equal(STROKES, LETTERS.reduce(function (n, l) { return n + l.length; }, 0) + 1, 'one stroke more than the logo has polygons');
  const a = LETTERS[0][0] as number[][];
  let off = 0, all = 0;
  for (let y = 24; y <= 276; y += 3) for (let x = -5; x <= 217; x += 3) { all++; const d = Math.min(...strokes(x, y).map(function (l) { return l[0]; })); if (inPolygon(a, x, y) !== d < 0 && Math.abs(d) > 7) off++; }
  assert.ok(off / all < 0.004, off + ' of ' + all + ' places are more than 7 units off the logo\'s A');   // (its corners are round)
  const left = [100, 70, 46, 22].map(function (x, i) { return strokes(x, [70, 140, 200, 255][i])[0]; }), right = [112, 142, 166, 190].map(function (x, i) { return strokes(x, [70, 140, 200, 255][i])[1]; });
  for (const [leg, n] of [[left, 0], [right, 1]] as Array<[number[][], number]>) leg.forEach(function (p, i) {
    assert.ok(p[0] < 0, 'leg ' + n + ' is there, ' + i);
    assert.ok(p[1] * STROKES > n && p[1] * STROKES < n + 1 && (!i || p[1] > leg[i - 1][1]), 'leg ' + n + ' goes down in its own turn: ' + (p[1] * STROKES).toFixed(2));
  });
  assert.ok(strokes(106, 75).every(function (l) { return l[0] < 0; }), 'at the top both went over the same glass');
  assert.equal(new Set(LEDGES.map(function (l) { return l[3]; })).size, STROKES, 'every stroke has a lower edge its water drips from');
});

test('Rain Window: the hand under the word is a hand\'s size, below the word, comes at the fingertips and the heel first, and its hollow never touches', function () {
  let low = 9, high = -9, left = 9, right = -9, early = 0, tips = 0, skin = 0;
  for (let y = HAND[1] - HAND[3]; y < HAND[1] + HAND[3]; y += 0.01) for (let x = HAND[0] - HAND[2]; x < HAND[0] + HAND[2]; x += 0.01) {
    const s = hand(x, y);
    assert.ok(s.every(Number.isFinite));
    if (s[0] >= 0) continue;
    skin++; low = Math.min(low, y); high = Math.max(high, y); left = Math.min(left, x); right = Math.max(right, x);
    if (s[1] < 0.12) { early++; if (y > -0.75 || y < -1.35) tips++; }
  }
  assert.ok(high - low > 1.5 && high - low < 1.9, 'it is ' + (10 * (high - low)).toFixed(1) + ' cm long');
  assert.ok(high < WORD_Y - 120 * WORD_W / 600 - 0.05, 'it lies below the word');
  assert.ok(high > -0.35 && low > -2.1, 'the first drop\'s camera has its fingers');
  assert.ok(HAND_WIDE[0] <= left + 0.35 && HAND_WIDE[1] >= right - 0.1, 'no run of the word\'s goes through its fingers');
  assert.ok(early > 100 && tips / early > 0.75, 'what is there first is its fingertips and its heel');
  assert.ok(skin * 1e-4 > 0.45 && skin * 1e-4 < 1.1, 'so much of it touches: ' + (skin * 0.01).toFixed(0) + ' cm2');
  assert.ok(hand(0.42, -1.33)[0] > 0.05, 'the hollow of the palm');
});

test('Rain Window: the hand\'s water runs from its heel, and while it is there none of the word\'s runs through its fingers', function () {
  for (const g of HAND_LEDGES) assert.ok(Math.abs(hand(g[0], g[1])[0]) < 0.06, 'a drop hangs at the edge of the skin: ' + g);
  assert.ok(HAND_LEDGES[0][1] < -1.6 && HAND_LEDGES[1][1] < -1.6, 'the first two at the heel');
  const w = new Water(); w.begin(5); w.hand = true;
  for (let i = 0; i < 400; i++) { const n = w.n; w.drip(STROKES); if (w.n > n) assert.ok(w.x[n] < HAND_WIDE[0] || w.x[n] > HAND_WIDE[1]); }
});
