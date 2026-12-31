// What the LED ceiling does in each chapter (src/visualizer/lights/ceiling.ts), a row for each: which way its waves go and that they go with the stage's
// bars, the lighthouse, the breath, the stars, the build's ring, the drop's colours, the outro. The looks by themselves, on a made-up map.
import test from 'node:test';
import assert from 'node:assert/strict';
import { defaultRig } from '../src/rig/rig';
import { Strikes } from '../src/visualizer/accent';
import { Chapter, Story, STORY_AT_REST } from '../src/visualizer/story';
import { ahead } from '../src/visualizer/lights/engine';
import { lookOf, noLook, struck } from '../src/visualizer/lights/language';
import { Cell, plotOf } from '../src/visualizer/lights/plot';
import { mapped, moment } from './lights-player';

const MAP = plotOf(defaultRig(), mapped()), ZONES = MAP.cells.slice(MAP.stage), BARS = MAP.cells.filter(function (c) { return c.kind === 'bar'; });

function mean(xs: number[]): number { return xs.reduce(function (a, b) { return a + b; }, 0) / xs.length; }
/** The whole look `b` beats into a chapter of `length`; the music's clock stood at `clock` when that began. `hit`: with the accent of its lines over it. */
function light(chapter: Chapter, b: number, length: number, clock = 64, more: Partial<Story> = {}, palette = 2, hit = false): Float32Array {
  const s = Object.assign({}, STORY_AT_REST, { chapter, beatsIn: b, p: b / length, beatsLeft: length - b, drops: 1 }, more) as Story;
  const m = moment(s, clock + b, 140, palette), n = ahead(m, 0, false, new Strikes().step(m.beatPos, m.between, s, m.energy)), l = lookOf(n, MAP, noLook(MAP)).light;
  if (hit) struck(n, MAP, l);
  return l;
}
/** How bright each of these is, 0 to 1 as the eye sees it. */
function levels(l: Float32Array, of: Cell[] = ZONES): number[] { return of.map(function (c) { const i = 3 * MAP.cells.indexOf(c); return Math.sqrt(Math.max(l[i], l[i + 1], l[i + 2])); }); }
/** Where the light is: the mean of `by` over the ones that are nearly as bright as the brightest. */
function where(l: number[], of: Cell[], by: (c: Cell) => number): number { const top = Math.max(...l), low = Math.min(...l); return mean(of.filter(function (_, i) { return l[i] >= low + 0.7 * (top - low); }).map(by)); }

const right = function (c: Cell): number { return c.u; }, far = function (c: Cell): number { return c.far; }, rim = function (c: Cell): number { return c.rim; };
/** Chapter, beats into it, and which way the light goes in the bar there: 1 up, -1 down. */
const GOES: Array<[string, Chapter, number, (c: Cell) => number, 1 | -1]> = [
  ['the groove begins from the left to the right', 'groove', 0, right, 1], ['and comes back in the bar after', 'groove', 4, right, -1], ['its second four bars go out from the booth', 'groove', 16, far, 1],
  ['the third in from the back', 'groove', 32, far, -1], ['the fourth across to the right', 'groove', 48, right, 1], ['in every bar', 'groove', 52, right, 1],
  ['the peak begins from the left to the right', 'peak', 0, right, 1], ['and back', 'peak', 4, right, -1], ['its second four bars go out from the booth', 'peak', 16, far, 1], ['the fourth in from the back', 'peak', 48, far, -1], ['the sixth in rings from the middle', 'peak', 80, rim, 1],
];
for (const [what, chapter, b, by, way] of GOES) test('the ceiling\'s waves: ' + what, function () {
  const at = [0.1, 1.4, 2.8].map(function (x) { return where(levels(light(chapter, b + x, 256)), ZONES, by); });
  assert.ok(way * (at[1] - at[0]) > 0.12 && way * (at[2] - at[1]) > 0.12, 'it stands at ' + at.map(function (x) { return x.toFixed(2); }));
  const first = levels(light(chapter, b + 0.1, 256));
  assert.ok(Math.max(...first) > Math.min(...first) + 0.15, 'it is there on the bar\'s first beat');
});

test('the ceiling goes the way the stage\'s bars go: across with the peak\'s chase and the groove\'s run, outwards and inwards with theirs', function () {
  const out = function (c: Cell): number { return c.out; };
  const rows: Array<[string, Chapter, number, (c: Cell) => number, (c: Cell) => number]> = [
    ['the chase to the right', 'peak', 0, right, right], ['the chase back', 'peak', 4, right, right], ['the chase out from the booth', 'peak', 16, out, far], ['the chase in to it', 'peak', 48, out, far], ['the groove\'s run', 'groove', 48, right, right],
  ];
  for (const [what, chapter, b, bars, zones] of rows) {
    const go = function (of: Cell[], by: (c: Cell) => number): number { const at = [0.6, 2.9].map(function (x) { return where(levels(light(chapter, b + x, 256), of), of, by); }); return at[1] - at[0]; };
    const stage = go(BARS, bars), ceiling = go(ZONES, zones);
    assert.ok(Math.abs(stage) > 0.2 && Math.abs(ceiling) > 0.2 && stage * ceiling > 0, what + ': the bars go by ' + stage.toFixed(2) + ', the ceiling by ' + ceiling.toFixed(2));
  }
});

test('the ceiling\'s lighthouse goes round the room once in two bars', function () {
  const side = function (c: Cell): number { return Math.sin(2 * Math.PI * c.turn) * c.rim; }, front = function (c: Cell): number { return Math.cos(2 * Math.PI * c.turn) * c.rim; };
  const at = [0, 1, 2, 3, 4, 5, 6, 7].map(function (x) { const l = levels(light('peak', 32 + 8 + x, 256)); return Math.atan2(where(l, ZONES, side), where(l, ZONES, front)) / (2 * Math.PI); });
  at.forEach(function (a, i) { if (!i) return; const step = ((a - at[i - 1]) % 1 + 1) % 1; assert.ok(step > 0.05 && step < 0.22, 'a beat takes it ' + step.toFixed(2) + ' of the way round'); });
  assert.ok(mean(at.map(function (_, i) { const a = at[(i + 1) % 8] - at[i]; return (a % 1 + 1) % 1; })) > 0.115, 'all of the way');
});

test('the ceiling holds its breath with the stage before every line of a peak (the first is 32 beats after the drop), and is hit on it', function () {
  const decks = { source: 'decks' as const };
  for (const line of [16, 48, 80]) {
    assert.equal(Math.max(...levels(light('peak', line - 0.5, 256, 64, decks))), 0, 'line ' + line);
    assert.ok(Math.min(...levels(light('peak', line - 1.5, 256, 64, decks))) > 0.25, 'line ' + line);
    assert.ok(Math.min(...levels(light('peak', line + 0.05, 256, 64, decks, 2, true))) > 0.7, 'line ' + line);
  }
});

test('the breakdown has a few stars at a time and not a rash of them, and they come up all over the ceiling', function () {
  const near = ZONES.map(function (c, i) { return ZONES.map(function (d, k) { return { k, d: Math.hypot(c.at[0] - d.at[0], c.at[2] - d.at[2]) }; }).filter(function (x) { return x.k !== i; }).sort(function (x, y) { return x.d - y.d; }).slice(0, 8).map(function (x) { return x.k; }); });
  const seen = new Set<number>(), many: number[] = [];
  for (let b = 40; b < 200; b += 0.5) { // (a star: well over all but one of the eight zones round it)
    const l = levels(light('breakdown', b, 240)), stars = l.map(function (_, i) { return i; }).filter(function (i) { return l[i] > near[i].map(function (k) { return l[k]; }).sort(function (x, y) { return y - x; })[1] + 0.12; });
    stars.forEach(function (i) { seen.add(i); });
    many.push(stars.length);
  }
  assert.ok(mean(many) > 1 && mean(many) < 6 && Math.max(...many) < 14 && seen.size > 50, 'on average ' + mean(many).toFixed(1) + ', at most ' + Math.max(...many) + ', over ' + seen.size + ' zones');
});

test('the build\'s ring closes from the walls to the middle', function () {
  const at = [6, 18, 30, 38].map(function (b) { return where(levels(light('build', b, 48, 64, { toDrop: 48 - b })), ZONES, rim); });
  assert.ok(at[0] > at[1] + 0.05 && at[1] > at[2] + 0.1 && at[0] > 0.8, 'it stands at ' + at.map(function (x) { return x.toFixed(2); }));
});
test('the build\'s waves go on evenly where they double, sixteen beats before the drop, whatever the music\'s clock said when the build began', function () {
  for (const clock of [64, 65, 64.5, 67]) for (const cross of [16, 8]) {
    const at = function (toDrop: number): number[] { return levels(light('build', 48 - toDrop, 48, clock, { toDrop })); }, before = at(cross + 0.03), after = at(cross - 0.03);
    before.forEach(function (v, i) { assert.ok(Math.abs(v - after[i]) < 0.06, 'zone ' + (i + 1) + ' steps by ' + Math.abs(v - after[i]).toFixed(2) + ', ' + cross + ' beats before the drop, clock ' + clock); });
  }
});

test('every beat of a drop rolls out a colour that is another one than the last, in every palette', function () {
  for (let palette = 0; palette < 8; palette++) {
    const hue = function (b: number): number[] { const l = light('drop', b, 16, 64, {}, palette), i = 3 * (MAP.stage + 27), top = Math.max(l[i], l[i + 1], l[i + 2]); return [l[i] / top, l[i + 1] / top, l[i + 2] / top]; };
    const one = hue(6.98), two = hue(7.98);
    assert.ok(Math.max(...one.map(function (x, i) { return Math.abs(x - two[i]); })) > 0.25, 'palette ' + palette + ': ' + one.map(function (x) { return x.toFixed(2); }) + ' and ' + two.map(function (x) { return x.toFixed(2); }));
  }
});

test('the outro goes out from the back to the booth', function () {
  const l = levels(light('outro', 26, 64)), of = function (yes: (c: Cell) => boolean): number { return mean(l.filter(function (_, i) { return yes(ZONES[i]); })); };
  const booth = of(function (c) { return c.far < 0.35; }), end = of(function (c) { return c.far > 0.8; });
  assert.ok(booth > end + 0.1, 'over the booth ' + booth.toFixed(2) + ', at the back ' + end.toFixed(2));
});
