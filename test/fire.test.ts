// The fire on the word (scenes/fire.ts): where its flames stand, that no two of them flicker together, and what drives them.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LETTERS } from '../src/visualizer/logo';
import { Burning, FIRE_AT, flames, HEAD, WordFire } from '../src/visualizer/scenes/fire';

interface Set1 { of: ReturnType<typeof flames>; at: THREE.InstancedBufferAttribute; how: THREE.InstancedBufferAttribute }
/** The flames as the GPU gets them: foot, size, frame and heat. */
function drawn(fire: WordFire, b: Burning): Array<{ x: number; y: number; w: number; h: number; frame: number; heat: number; letter: number; start: number }> {
  fire.draw(b, true); // (no page in a test: it only places them)
  const out: ReturnType<typeof drawn> = [];
  (fire as unknown as { sets: Set1[] }).sets.forEach(function (s) {
    s.of.forEach(function (f, i) {
      out.push({ x: s.at.getX(i), y: s.at.getY(i), w: s.at.getZ(i), h: s.at.getW(i), frame: s.how.getX(i) + s.how.getY(i), heat: s.how.getZ(i), letter: f.letter, start: f.start });
    });
  });
  return out;
}
const FULL = [1, 1, 1, 1, 1];

test('every flame stands on an edge that looks up, and every such edge burns', function () {
  const inside = function (x: number, y: number): boolean { // in the logo's own polygons (halves of the word to the SVG's units)
    const px = x * 600 + 600, py = 150 - y * 600;
    return LETTERS.some(function (l) {
      return l.some(function (p) {
        let c = false;
        for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > py) !== (p[j][1] > py) && px < (p[j][0] - p[i][0]) * (py - p[i][1]) / (p[j][1] - p[i][1]) + p[i][0]) c = !c;
        return c;
      });
    });
  };
  const all = flames();
  assert.ok(all.length > 80 && all.length < 260, all.length + ' flames');
  all.forEach(function (f) {
    assert.ok(inside(f.x, f.y - 0.004) && !inside(f.x, f.y + 0.004), 'a flame at ' + f.x.toFixed(3) + ', ' + f.y.toFixed(3) + ' has its letter under it and the air above it');
    assert.ok(f.start >= 0 && f.start < 160 && f.size >= 0.7 && f.size <= 1.05 && f.pace > 0.8 && f.pace < 1.2);
  });
  // the tops of the five letters: a flame every few steps, no gap a flame could not close
  for (const [from, to] of [[248, 458], [495, 537], [663, 705], [742, 952]]) {
    const row = all.filter(function (f) { return Math.abs(f.y - 0.2) < 1e-6 && f.x * 600 + 600 >= from - 1 && f.x * 600 + 600 <= to + 1; }).map(function (f) { return f.x * 600 + 600; }).sort(function (a, b) { return a - b; });
    assert.ok(row.length >= 1, 'the bar from ' + from + ' burns');
    row.concat([to]).reduce(function (was, x) { assert.ok(x - was < 48, 'no gap of ' + (x - was).toFixed(0) + ' on the bar from ' + from); return x; }, from);
  }
});

test('no two flames flicker together: neighbours stand far apart in their sequence, and the word\'s flames are spread over all of it', function () {
  const all = flames(), apart = function (a: number, b: number): number { const d = Math.abs(a - b) % 160; return Math.min(d, 160 - d); };
  for (let i = 1; i < all.length; i++) assert.ok(apart(all[i].start, all[i - 1].start) > 20, 'flame ' + i + ' and the one before it');
  const tenths = new Array(10).fill(0);
  all.forEach(function (f) { tenths[Math.floor(f.start / 16)]++; });
  tenths.forEach(function (n, i) { assert.ok(Math.abs(n - all.length / 10) <= 3, 'the sequence\'s tenth number ' + i + ' has ' + n + ' of ' + all.length); });
  // and it stays so: after a minute, five and an hour of burning no tenth of the sequence holds many more than its share
  const fire = new WordFire();
  for (const t of [60, 300, 3600]) {
    const now = new Array(10).fill(0);
    drawn(fire, { t, tall: 0.3, power: FULL, low: 0.5 }).forEach(function (f) { now[Math.floor(f.frame / 16) % 10]++; });
    now.forEach(function (n) { assert.ok(n < all.length * 0.22, 'at ' + t + ' s ' + n + ' of ' + all.length + ' flames are in one tenth'); });
  }
});

test('a letter\'s fire goes with its power, and nothing else moves in a step', function () {
  const fire = new WordFire(), whole = drawn(fire, { t: 10, tall: 0.3, power: FULL, low: 0.5 });
  const one = drawn(fire, { t: 10, tall: 0.3, power: [1, 1, 0, 1, 1], low: 0.5 });
  one.forEach(function (f, i) { if (f.letter === 2) assert.ok(f.heat === 0); else assert.deepEqual(f, whole[i]); });
  for (const bad of [0, 0.37, 1]) drawn(fire, { t: 86400, tall: 0.45, power: [bad, bad, bad, bad, bad], low: bad }).forEach(function (f) {
    for (const v of [f.x, f.y, f.w, f.h, f.frame, f.heat]) assert.ok(Number.isFinite(v));
    assert.ok(f.frame >= 0 && f.frame <= 160 && f.h > 0 && f.h < 0.75 && f.heat <= 1);
  });
  // from frame to frame a flame goes on by less than one picture of its sequence, also where that begins anew
  let was = whole;
  for (let i = 1; i < 400; i++) {
    const now = drawn(fire, { t: 10 + i / 60, tall: 0.3, power: FULL, low: 0.5 });
    now.forEach(function (f, k) { const on = (f.frame - was[k].frame + 160) % 160; assert.ok(on > 0 && on < 1 && Math.abs(f.h - was[k].h) < 0.003, 'flame ' + k + ' goes on by ' + on); });
    was = now;
  }
});

test('the highest tip stays inside the fire\'s own picture: no flame has a flat lid, however hard the kick', function () {
  const fire = new WordFire(); // (0.45: more than either scene asks for, on a kick at the end of the peak)
  for (let t = 0; t < 120; t += 0.25) drawn(fire, { t, tall: 0.45, power: FULL, low: 1 }).forEach(function (f) { assert.ok(f.y + f.h < HEAD, 'a tip at ' + (f.y + f.h).toFixed(3)); });
});

test('fireAt reads inside its picture only', function () {
  assert.match(FIRE_AT, /if \(abs\(u\.x - 0\.5\) > 0\.5 \|\| abs\(u\.y - 0\.5\) > 0\.5\) return 0\.0;/);
  assert.match(FIRE_AT, /textureLod\(/, 'a level of its own: it is asked for inside branches');
});
