// lowSince (round 5): the count towards a breakdown has ONE owner, lowNext, called once a frame after
// the return's verdict; no other line writes it. Four rounds of review found four holes in its life
// (a level cut, a proof window arming it, a clearing branch that never ran at a reduced level), each
// where one of several writers forgot a case. Its truth table, over every combination of the frame's
// facts, first matching row wins (prev: the count so far, -1 for none; "-" = any):
//
//   #  hearing waiting inBreakdown signal kickless quiet kicking all | lowSince      why
//   1  no      -       -           -      -        -     -       -   | -1            nothing arrives: time without input never counts (main's rule)
//   2  yes     yes     -           -      -        -     -       -   | -1            a return waits for its proof: the wait settles it (round 4)
//   3  yes     no      yes         -      -        -     -       -   | -1            in a breakdown nothing counts towards one; it keeps its own start (breakSince)
//   4  yes     no      no          no     -        -     -       -   | prev, or now  silence: the kick is gone
//   5  yes     no      no          yes    yes      -     -       -   | prev, or now  no kick for 3.5 beats (at least 1.6 s): the kick is gone
//   6  yes     no      no          yes    no       yes   no      -   | prev, or now  the bass fell away (quiet: under 0.22 of the room's loud level) and no kicks go on (a quiet room, a voice now and then)
//   7  yes     no      no          yes    no       yes   yes     no  | prev, or now  kicks go on but the bass alone fell away (the mids or the highs kept theirs): snares or claps heard as kicks, a bass kill (M1)
//   8  yes     no      no          yes    no       yes   yes     yes | -1            three kicks in 2.5 s and every band fell together: a turn of the master, not a breakdown (round 2; M1)
//   9  yes     no      no          yes    no       no    -       -   | -1            a kick within 3.5 beats and the bass up: the drums (round 5: whatever the ratio, the count ends)
//
// waiting = a return waits for its proof (backKick >= 0). Row 9 is the round 5 fix: main ended the count
// only with the bass over 0.4 of the loud level and three kicks in 2.5 s, so at a reduced level a count
// begun by a one-bar dropout never ended and the next dropout was a breakdown on its first frame. Rows 7
// and 8 are M1 (the gate's round 5): round 2 to 5 told a turn of the master by three kicks in 2.5 s alone,
// but a snare's body passes the kick test, so a breakdown carried by snares read as the master turned
// down; a turn of the master lowers the mids and the highs with the bass, and such a breakdown keeps them.

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import { lowNext } from '../src/visualizer/audio';
import { rows } from './harness/rows';
import { run } from './harness/run';
import { setRate } from './harness/synth';

type Cell = boolean | null; // null: any
interface TableRow { n: number; hearing: Cell; waiting: Cell; inBreakdown: Cell; signal: Cell; kickless: Cell; quiet: Cell; kicking: Cell; all: Cell; counts: boolean; why: string }

const T = true, F = false, _ = null;
const TABLE: TableRow[] = [
  { n: 1, hearing: F, waiting: _, inBreakdown: _, signal: _, kickless: _, quiet: _, kicking: _, all: _, counts: false, why: 'nothing arrives' },
  { n: 2, hearing: T, waiting: T, inBreakdown: _, signal: _, kickless: _, quiet: _, kicking: _, all: _, counts: false, why: 'a return waits for its proof' },
  { n: 3, hearing: T, waiting: F, inBreakdown: T, signal: _, kickless: _, quiet: _, kicking: _, all: _, counts: false, why: 'in a breakdown already' },
  { n: 4, hearing: T, waiting: F, inBreakdown: F, signal: F, kickless: _, quiet: _, kicking: _, all: _, counts: true, why: 'silence' },
  { n: 5, hearing: T, waiting: F, inBreakdown: F, signal: T, kickless: T, quiet: _, kicking: _, all: _, counts: true, why: 'no kick for 3.5 beats' },
  { n: 6, hearing: T, waiting: F, inBreakdown: F, signal: T, kickless: F, quiet: T, kicking: F, all: _, counts: true, why: 'the bass fell away and no kicks go on' },
  { n: 7, hearing: T, waiting: F, inBreakdown: F, signal: T, kickless: F, quiet: T, kicking: T, all: F, counts: true, why: 'kicks go on but the bass alone fell away' },
  { n: 8, hearing: T, waiting: F, inBreakdown: F, signal: T, kickless: F, quiet: T, kicking: T, all: T, counts: false, why: 'kicks go on and every band fell together (a turn of the master)' },
  { n: 9, hearing: T, waiting: F, inBreakdown: F, signal: T, kickless: F, quiet: F, kicking: _, all: _, counts: false, why: 'a kick within 3.5 beats and the bass up' },
];
const KEYS = ['hearing', 'waiting', 'inBreakdown', 'signal', 'kickless', 'quiet', 'kicking', 'all'] as const;
type Facts = Record<typeof KEYS[number], boolean>;

/** Every combination of the seven facts. */
function combos(): Facts[] {
  const out: Facts[] = [];
  for (let m = 0; m < 1 << KEYS.length; m++) {
    const f = {} as Facts;
    KEYS.forEach(function (k, i) { f[k] = (m >> i & 1) === 1; });
    out.push(f);
  }
  return out;
}
const matches = function (r: TableRow, f: Facts): boolean { return KEYS.every(function (k) { return r[k] === null || r[k] === f[k]; }); };
const first = function (f: Facts): TableRow { return TABLE.filter(function (r) { return matches(r, f); })[0]; };

test('the table covers every combination of the facts, each by exactly its first matching row', function () {
  for (const f of combos()) assert.ok(first(f), 'no row for ' + JSON.stringify(f));
});

for (const row of TABLE) {
  test('lowNext, row ' + row.n + ': ' + row.why + (row.counts ? ' (counts: kept, or from now)' : ' (no count)'), function () {
    const now = 9;
    let seen = 0;
    for (const f of combos()) {
      if (first(f) !== row) continue;
      seen++;
      for (const prev of [-1, 4.5]) {
        const got = lowNext(prev, now, f.hearing, f.waiting, f.inBreakdown, f.signal, f.kickless, f.quiet, f.kicking, f.all);
        const want = row.counts ? (prev >= 0 ? prev : now) : -1;
        assert.equal(got, want, 'prev ' + prev + ', ' + JSON.stringify(f));
      }
    }
    assert.ok(seen > 0, 'the row decides some combination');
  });
}

test('the engine writes lowSince in one place, from lowNext', function () {
  const src = fs.readFileSync('src/visualizer/audio.ts', 'utf8');
  const writes = src.split('\n').filter(function (l) { return /this\.lowSince\s*(=[^=]|\+=|-=)/.test(l); });
  assert.equal(writes.length, 1, 'writes: ' + writes.join(' | '));
  assert.match(writes[0], /this\.lowSince = lowNext\(this\.lowSince, /);
});

// On the engine, over the rows that broke it: at the end of every frame a count runs only outside a
// breakdown (or on the frame one begins) and never while a return waits
for (const re of [/^round 5 table: the kick and its bass out one bar in four, an offbeat bass, the master cut 9 dB in the groove/,
  /^round 5 table: steady four on the floor, kick and hats, the master cut 9 dB inside a breakdown/]) {
  const row = rows().filter(function (r) { return re.test(r.name); })[0];
  test('the count on the engine, every frame: ' + row.name, function () {
    setRate(48000);
    let bad = '';
    run(row.track, {
      probe: function (t, e, d, f) {
        const x = e as unknown as Record<string, number | boolean>;
        const ls = x.lowSince as number;
        if (bad || ls < 0) return;
        if ((x.backKick as number) >= 0) bad = 'a count while a return waits at ' + t.toFixed(2);
        else if (x.inBreakdown && !f.onBreakdown) bad = 'a count in a breakdown at ' + t.toFixed(2);
        else if (ls > t) bad = 'a count from the future at ' + t.toFixed(2);
      },
    });
    assert.equal(bad, '');
  });
}
