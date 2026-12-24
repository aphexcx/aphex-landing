// The story over the page's own detector (test/harness), on made-up tracks: the chapters an audience gets from what the
// microphone really says, not from hand-made events.
import test from 'node:test';
import assert from 'node:assert/strict';
import { run } from './harness/run';
import { setRate, Track } from './harness/synth';
import { Chapter } from '../src/visualizer/story';

const T0 = 0.5;
interface Row {
  name: string;
  bpm: number;
  /** The kick's bass comes late (tech trance): the kick test does not hear it, the detector only counts its beats. */
  late?: boolean;
  /** Bars of breakdown; a lone impact 8 bars into it. */
  bars: number;
  lone?: boolean;
  chapters: Chapter[];
  /** The drop chapter begins this many beats after the kick is back, at most. */
  within: number;
  event: boolean;
}
const ROWS: Row[] = [
  { name: 'a kick the kick test hears', bpm: 138, bars: 16, chapters: ['intro', 'groove', 'breakdown', 'drop', 'peak'], within: 0.3, event: true },
  { name: 'a kick whose bass comes late: the detector calls no drop', bpm: 150, late: true, bars: 16, chapters: ['intro', 'groove', 'breakdown', 'drop', 'peak'], within: 3, event: false },
  { name: 'the commonest short breakdown, 8 bars, on a late-bass track at 126 BPM', bpm: 126, late: true, bars: 8, chapters: ['intro', 'groove', 'breakdown', 'drop', 'peak'], within: 5, event: false },
  { name: 'the commonest short breakdown, 8 bars, on a late-bass track at 150 BPM', bpm: 150, late: true, bars: 8, chapters: ['intro', 'groove', 'breakdown', 'drop', 'peak'], within: 3, event: false },
  { name: 'a dip of 6 bars on a late-bass track: no drop', bpm: 138, late: true, bars: 6, chapters: ['intro', 'groove', 'breakdown', 'groove'], within: NaN, event: false },
  { name: 'a lone impact in a long breakdown: its drop is taken back, the real one is the first', bpm: 138, bars: 32, lone: true,
    chapters: ['intro', 'groove', 'breakdown', 'drop', 'breakdown', 'drop', 'peak'], within: 0.3, event: true },
];

for (const row of ROWS) {
  test('the story over the real detector: ' + row.name, function () {
    const bs = 60 / row.bpm, stop = T0 + 24 * 4 * bs, back = stop + row.bars * 4 * bs, end = back + 24 * bs;
    setRate(48000);
    const tr = new Track(end + 0.5, 157);
    const groove = function (from: number, to: number): void {
      for (let t = from; t < to - 1e-6; t += bs) {
        if (row.late) { tr.lateKick(t, 0.6, 0.085, 50, 0.3); tr.rollNote(t + bs / 4, bs * 0.62, 0.15, 55, 0.04); }
        else { tr.kick(t, 0.6); tr.bassNote(t + bs / 2, bs * 0.4, 0.3); }
        for (let s = 1; s < 4; s++) tr.hat(t + s * bs / 4, s === 2 ? 0.12 : 0.05);
      }
    };
    groove(T0, stop);
    tr.pad(stop, back, 0.05);
    if (row.late) tr.sub(stop, end, 0.25, 50);
    if (row.lone) tr.impact(stop + 32 * bs, 0.8);
    groove(back, end);

    const chapters: Chapter[] = [];
    let dropAt = NaN, drops = 0, slowest = Infinity, travel = NaN, before = 0;
    const scenes = new Set<string>();
    const r = run(tr, { probe: function (t, _e, d, f) {
      const fr = d.cur.frame, s = fr.story;
      scenes.add(d.cur.scene.name);
      if (s.entered) { chapters.push(s.chapter); if (s.chapter === 'drop') dropAt = t; }
      drops = s.drops;
      const speed = (fr.travel - travel) / (f.dt * f.bpm / 60);
      travel = fr.travel;
      if (s.chapter === 'breakdown') before = speed;
      if (s.chapter === 'drop' && s.beatsIn < 2 && !s.entered) slowest = Math.min(slowest, speed);
    } });
    assert.deepEqual(chapters, row.chapters);
    assert.equal(scenes.size, 1, 'one show');
    assert.equal(drops, row.chapters.indexOf('drop') < 0 ? 0 : 1);
    if (!drops) return;
    assert.ok(dropAt >= back - 0.05 && (dropAt - back) / bs <= row.within, 'the drop ' + ((dropAt - back) / bs).toFixed(2) + ' beats after the kick');
    assert.equal(r.drops.some(function (x) { return x >= back - 0.05; }), row.event, 'the detector\'s own event');
    assert.ok(slowest > 1.7 && before < 0.4, 'the drop takes off: ' + before.toFixed(2) + ' -> ' + slowest.toFixed(2));
  });
}
