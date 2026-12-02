// The kick test at the onset (PR 77's class 1: a breakdown carried by percussion). Main's kick test hears a kick in
// every onset that is also a jump in the bass band; a snare's or a clap's body and a DJ's bass-killed kick jump there
// too, so a breakdown carried by them reads as the drums going on: the show rests late or not at all and its return
// gets no drop. One table on the real engine (test/harness/run.ts): 16 bars of groove (kick, sixteenth hats, the
// offbeat bass, a pad) set the room's levels, then 8 bars of a stretch; what the kick test hears there (the engine's
// lastKick), from the stretch's second bar on.
//
//   #   the stretch                                                     | the kick test hears   why
//   H1  the groove goes on                                              | its kicks             main the same
//   H2  the groove, a clap on 2 and 4 on the kicks                      | its kicks             a kick under a clap is a kick (main the same)
//   H3  the groove, a snare on 2 and 4 on the kicks                     | its kicks             a kick under a snare is a kick (main the same)
//   H4  the groove, the master cut 9 dB                                 | its kicks             a cut moves no band against another (class 2)
//   H5  the kick with its bass filtered out, one high-pass at 150 Hz     | its kicks             enough of its bass is left (main the same)
//   N1  snares on 2 and 4, sixteenth hats, a pad (no kick, no bass)      | nothing               a snare's body (main: the snares)
//   N2  claps on 2 and 4, sixteenth hats, no pad                         | nothing               a clap (main: the claps, with no pad under them)
//   N3  quarter snares, no pad                                           | nothing               (main: the snares)
//   N4  eighth snares, a pad                                             | nothing               hits faster than a quarter second (class 3; main: the snares)
//   N5  the groove's kicks through a DJ's bass kill, sixteenth hats      | nothing               two high-passes at 300 Hz leave a kick no bass (main: the kicks)
//   T1  the kick with its bass filtered out, one high-pass at 300 Hz     | a third at most       THE TRADE (LIM_KICK_ONLY; main: the kicks)
//   T2  the kick with its bass filtered out, two high-passes at 250 Hz   | nothing               THE TRADE (LIM_KICK_ONLY; main: the kicks)
// T1 and T2 are the price of N1 to N5: a kick cut that deep has no more bass under its mids than a snare. The show
// then goes calm through such a stretch, as through a breakdown (test/harness/rows.ts TRADES, LIM_KICK_ONLY).

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { run } from './harness/run';
import { SR, setRate, Track } from './harness/synth';

const BPM = 128;
const T0 = 0.5;
const GROOVE_BARS = 16, STRETCH_BARS = 8;
/** A kick the engine heard counts as a hit of the stretch from this long before it to this long after (s). */
const EARLY = 0.03, LATE = 0.1;
/** Of the stretch's kicks from its second bar, the share a must-hear row needs heard. */
const MUST_HEAR = 0.9;
/** Of a trade row's hits, the most it may hear: now and then, too seldom to hold the show up (a 300 Hz cut sits at the edge). */
const SELDOM = 1 / 3;

type Stretch = 'the groove' | 'the groove, claps on 2 and 4' | 'the groove, snares on 2 and 4' | 'the groove, the master cut 9 dB' |
  'kicks, one high-pass at 150 Hz' | 'snares on 2 and 4, hats, a pad' | 'claps on 2 and 4, hats, no pad' | 'quarter snares' |
  'eighth snares, a pad' | 'bass-killed kicks, hats' | 'kicks, one high-pass at 300 Hz' | 'kicks, two high-passes at 250 Hz';
/** all: at least MUST_HEAR of the stretch's kicks; none: no kick in the stretch; seldom: at most SELDOM of its hits. */
type Hears = 'all' | 'none' | 'seldom';
interface OnsetRow { n: string; what: Stretch; hears: Hears; why: string }
const ROWS: OnsetRow[] = [
  { n: 'H1', what: 'the groove', hears: 'all', why: 'the groove goes on' },
  { n: 'H2', what: 'the groove, claps on 2 and 4', hears: 'all', why: 'a kick under a clap is a kick' },
  { n: 'H3', what: 'the groove, snares on 2 and 4', hears: 'all', why: 'a kick under a snare is a kick' },
  { n: 'H4', what: 'the groove, the master cut 9 dB', hears: 'all', why: 'a cut of the master moves no band against another' },
  { n: 'H5', what: 'kicks, one high-pass at 150 Hz', hears: 'all', why: 'a kick filtered at 150 Hz keeps enough of its bass' },
  { n: 'N1', what: 'snares on 2 and 4, hats, a pad', hears: 'none', why: 'a snare\'s body is no kick' },
  { n: 'N2', what: 'claps on 2 and 4, hats, no pad', hears: 'none', why: 'a clap is no kick, with no pad under it' },
  { n: 'N3', what: 'quarter snares', hears: 'none', why: 'quarter snares with no pad are no kicks' },
  { n: 'N4', what: 'eighth snares, a pad', hears: 'none', why: 'snares faster than a quarter second are no kicks' },
  { n: 'N5', what: 'bass-killed kicks, hats', hears: 'none', why: 'a kick through a DJ\'s bass kill is no kick' },
  { n: 'T1', what: 'kicks, one high-pass at 300 Hz', hears: 'seldom', why: 'the trade: a kick filtered at 300 Hz is seldom a kick (LIM_KICK_ONLY)' },
  { n: 'T2', what: 'kicks, two high-passes at 250 Hz', hears: 'none', why: 'the trade: a kick filtered twice at 250 Hz is no kick (LIM_KICK_ONLY)' },
];

/** The track: the groove, then the stretch; and the stretch's hits from its second bar (where a kick may be heard). */
function track(what: Stretch): { tr: Track; from: number; to: number; hits: number[] } {
  const bs = 60 / BPM, bar = 4 * bs;
  const stop = T0 + GROOVE_BARS * bar, end = stop + STRETCH_BARS * bar, secs = end + 1;
  const tr = new Track(secs, 83);
  const groove = what.indexOf('the groove') === 0;
  const hits: number[] = [];
  for (let b = 0; b < (GROOVE_BARS + STRETCH_BARS) * 4; b++) {
    const t = T0 + b * bs, inStretch = b >= GROOVE_BARS * 4, two4 = b % 2 === 1;
    const kickHere = !inStretch || groove;
    if (kickHere) tr.kick(t, 0.6);
    if (kickHere || what.indexOf('hats') >= 0 || what.indexOf('kicks,') === 0) for (let s = 1; s < 4; s++) tr.hat(t + s * bs / 4, 0.05);
    if (kickHere) tr.bassNote(t + bs / 2, bs * 0.35, 0.3);
    if (!inStretch) continue;
    if (what === 'the groove, claps on 2 and 4' && two4) tr.clap(t, 0.3);
    if (what === 'the groove, snares on 2 and 4' && two4) tr.snare(t, 0.35);
    if (what === 'kicks, one high-pass at 150 Hz') tr.cutKick(t, 0.6, 150, 1);
    if (what === 'kicks, one high-pass at 300 Hz') tr.cutKick(t, 0.6, 300, 1);
    if (what === 'kicks, two high-passes at 250 Hz') tr.cutKick(t, 0.6, 250, 2);
    if (what === 'bass-killed kicks, hats') tr.killedKick(t, 0.6);
    if ((what === 'snares on 2 and 4, hats, a pad' && two4) || what === 'quarter snares') tr.snare(t, 0.3);
    if (what === 'claps on 2 and 4, hats, no pad' && two4) tr.clap(t, 0.3);
    if (what === 'eighth snares, a pad') { tr.snare(t, 0.3); tr.snare(t + bs / 2, 0.3); }
    if (b >= (GROOVE_BARS + 1) * 4) {
      if (groove || what.indexOf('kicks') >= 0) hits.push(t);
      else if (what === 'eighth snares, a pad') hits.push(t, t + bs / 2);
      else if (what === 'quarter snares' || two4) hits.push(t);
    }
  }
  // The groove's pad; in the stretch a pad only where the row says so, and under the filtered kicks (as the
  // kick-only guard rows of test/harness/rows.ts have it)
  tr.pad(T0, groove || what.indexOf('kicks,') === 0 ? end : stop, 0.04);
  if (what.indexOf('a pad') >= 0) tr.pad(stop, end, 0.05);
  if (what === 'the groove, the master cut 9 dB') tr.gainAt(stop, -9);
  return { tr: tr, from: stop + bar - EARLY, to: end, hits: hits };
}

for (const r of ROWS) {
  test('the kick test at the onset, row ' + r.n + ': ' + r.why, function () {
    const was = SR;
    setRate(48000);
    let x: ReturnType<typeof track>, got: ReturnType<typeof run>;
    try {
      x = track(r.what);
      got = run(x.tr);
    } finally { setRate(was); }
    const heard = got.heard.filter(function (t) { return t >= x.from && t < x.to; });
    const on = x.hits.filter(function (h) { return heard.some(function (t) { return t >= h - EARLY && t <= h + LATE; }); });
    if (r.hears === 'all') {
      assert.ok(on.length >= MUST_HEAR * x.hits.length, r.n + ': heard ' + on.length + ' of the stretch\'s ' + x.hits.length + ' kicks');
    } else if (r.hears === 'seldom') {
      assert.ok(heard.length <= SELDOM * x.hits.length, r.n + ': heard ' + heard.length + ' kicks in the stretch, of its ' + x.hits.length + ' hits');
    } else {
      assert.deepEqual(heard.map(function (t) { return +t.toFixed(3); }), [], r.n + ': kicks heard in the stretch (of its ' + x.hits.length + ' hits, ' + on.length + ' on a hit)');
    }
  });
}
