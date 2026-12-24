// The plain story (src/visualizer/plain.ts): what the page does over a show with no story of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AS_IT_IS, chapterLook, hush, paceOf, PlainLook, PlainStory, punch, rushSeen } from '../src/visualizer/plain';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';
import { AudioFrame } from '../src/visualizer/audio';
import { Director } from '../src/visualizer/director';
import { Scene } from '../src/visualizer/scene';

const FRAME = 128 / 3600; // beats a frame
function audio(beatPos: number, o: Partial<AudioFrame> = {}): AudioFrame {
  return Object.assign({ beatPos, beat: Math.exp(-5 * (beatPos % 1)), kick: 0.5, intensity: 1, breakdown: false, onDrop: false } as AudioFrame, o);
}
function story(chapter: Chapter, p: number, o: Partial<Story> = {}): Story { return Object.assign({}, STORY_AT_REST, { chapter, p, beatsIn: p * 32 }, o); }

test('the peak pumps harder than the groove, and harder still after a second drop', function () {
  const g = chapterLook(story('groove', 0.5)), p1 = chapterLook(story('peak', 0.5, { drops: 1 })), p2 = chapterLook(story('peak', 0.5, { drops: 2 }));
  assert.ok(p1.pump > g.pump && p1.glow > g.glow && p1.pace > g.pace);
  assert.ok(p2.glow > p1.glow && p2.pace > p1.pace);
  const a = audio(8);
  assert.equal(punch(story('groove', 0.5), a), 0);
  assert.ok(punch(story('peak', 0.5, { drops: 2 }), a) > punch(story('peak', 0.5, { drops: 1 }), a));
  assert.ok(punch(story('drop', 0.1, { drops: 1 }), a) > punch(story('peak', 0.5, { drops: 1 }), a));
});

test('through a build everything rises, and the light draws in only when the drop is known to be a beat away', function () {
  let last = chapterLook(story('build', 0));
  for (let p = 0.05; p <= 1.0001; p += 0.05) {
    const l = chapterLook(story('build', p));
    for (const k of ['pump', 'energy', 'pace', 'zoom', 'split', 'rush', 'close', 'glow', 'light'] as const) assert.ok(l[k] > last[k], k + ' rises at ' + p.toFixed(2));
    last = l;
  }
  assert.ok(hush(story('build', 0.99, { toDrop: 0.1 })) < 0.5);
  for (const s of [story('build', 0.99, { toDrop: 8 }), story('build', 0.99), story('groove', 0.99, { toDrop: 0.1 })]) assert.equal(hush(s), 1);
});

test('the drop is the fastest and the biggest moment, from its first frame, whatever the detector\'s slow intensity says', function () {
  const pl = new PlainStory();
  let was = 0, travel = 0;
  const at = function (s: Story, beat: number, intensity: number): { speed: number; hears: number; zoom: number; light: number; punch: number } {
    const a = audio(beat, { intensity });
    travel = pl.travel;
    pl.update(s, a, FRAME, FRAME * paceOf(intensity));
    return { speed: (pl.travel - travel) / FRAME + paceOf(intensity), hears: pl.heard.intensity, zoom: pl.look.zoom, light: pl.look.light, punch: punch(s, a) };
  };
  let end = at(story('build', 0, { entered: true }), 0, 0.18), lastPunch = 0;
  for (let b = 0; b < 16; b += FRAME) { end = at(story('build', b / 16), b, 0.18); if (b > 15) lastPunch = Math.max(lastPunch, end.punch); }
  for (let b = 0; b < 4; b += FRAME) {
    const d = at(story('drop', b / 16, { beatsIn: b, entered: b === 0, drops: 1 }), b, 0.2 + 0.2 * b); // as audio.ts eases it
    const where = b.toFixed(2) + ' beats in';
    assert.ok(d.speed >= (b < 2 ? end.speed * 0.95 : 1), where + ': it brakes, ' + d.speed.toFixed(2) + ' after ' + end.speed.toFixed(2));
    assert.ok(d.hears >= 0.95, where + ': the show hears ' + d.hears);
    if (b === 0) { assert.ok(d.zoom > end.zoom, 'the picture comes closer: ' + end.zoom.toFixed(3) + ' -> ' + d.zoom.toFixed(3)); assert.ok(d.light > end.light); assert.ok(d.punch > 2 * lastPunch, 'the first beat punches: ' + d.punch); }
    else if (b > 1) assert.ok(d.zoom / (1 + d.punch) < was, where + ': then it falls back into place');
    was = d.zoom / (1 + d.punch);
  }
});

test('any chapter after any other, at any beat: finite numbers in bounds, no jump but a drop\'s, never backwards', function () {
  for (const from of CHAPTERS) for (const to of CHAPTERS) for (const intensity of [0, 0.18, 1.3]) {
    const pl = new PlainStory();
    let beat = 0.4, travel = 0, last = NaN;
    for (let i = 0; i < 400; i++) {
      const second = i >= 200, c = second ? to : from, at = (second ? i - 200 : i) * FRAME;
      const s = story(c, Math.min(1, at / 7), { beatsIn: at, entered: i === 0 || (i === 200 && from !== to), drops: 3 });
      beat += FRAME;
      const a = audio(beat, { intensity });
      const travelled = FRAME * Math.min(1, 0.12 + 0.9 * intensity);
      const before = Object.assign({}, a);
      pl.update(s, a, FRAME, travelled);
      const l = pl.look, where = from + ' -> ' + to + ' frame ' + i;
      for (const k of Object.keys(l) as Array<keyof typeof l>) assert.ok(isFinite(l[k]) && (l[k] >= 0 || k === 'roll'), where + ' ' + k + ' ' + l[k]);
      assert.ok(l.zoom >= 1 && l.zoom < 1.4, where + ': the edge of the picture never shows, zoom ' + l.zoom);
      assert.ok(l.rush < 0.45, where + ': the streaks swallow the picture, ' + l.rush);
      assert.ok(l.pump <= 1 && pl.heard.beat <= a.beat && pl.heard.kick <= a.kick, where + ': no beat over the page\'s own');
      const step = pl.travel - travel + travelled;
      assert.ok(step >= 0 && step <= 2.2 * FRAME + 1e-9, where + ': travelled ' + step);
      const base = l.zoom / (1 + punch(s, a));
      if (i > 0 && !(s.entered && c === 'drop')) assert.ok(Math.abs(base - last) < 0.012, where + ': the camera jumped ' + last + ' -> ' + base);
      assert.deepEqual(a, before, 'the page\'s own sound is not touched');
      travel = pl.travel; last = base;
    }
  }
  assert.equal(AS_IT_IS.zoom, 1);
});

// ---- The plain story reaches the show and the page (the director) ----
function show(name: string, own?: boolean): Scene {
  return { name, kind: 'both', scene: null as never, camera: null as never, bloom: 1, story: own ? { drop: 'own' } : undefined,
    enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
}
/** One minute-long track at 128 BPM, a build in it; `each` sees every frame. */
function track(d: Director, beats: number, each: (b: number, raw: AudioFrame) => void, after = 1): void {
  let prev = 0;
  for (let i = 1; i * FRAME < beats; i++) {
    const b = i * FRAME, bi = Math.floor(b), on = bi > Math.floor(prev), calm = b >= 64 && b < 96;
    prev = b;
    const raw = audio(b, { time: i / 60, dt: 1 / 60, bpm: 128, beatPhase: b - bi, breakdown: calm, intensity: calm ? 0.18 : b >= 96 ? after : 1, onDrop: on && bi === 96, hasSignal: true, onBar: on && bi % 4 === 0,
      onPhrase: on && bi % 16 === 0, dropFlash: 0 });
    (raw as AudioFrame & { build: number }).build = b >= 80 && b < 96 ? Math.min(1, 0.01 + (b - 80) / 16) : 0;
    d.update(raw);
    each(b, raw);
  }
}

test('a show without its own story hears the plain one and travels by it, and the page draws it; one with its own gets the sound as it is', function () {
  for (const own of [false, true]) {
    const d = new Director([show('a', own)], 0, 1);
    const speed: { [c: string]: number } = {}, look: { [c: string]: PlainLook } = {}, pump: { [c: string]: number } = {}, hears: { [c: string]: number } = {};
    let last = NaN;
    track(d, 140, function (b, raw) {
      const f = d.cur.frame, c = f.story.chapter;
      speed[c] = (f.travel - last) / FRAME; last = f.travel; // each chapter's last frame
      look[c] = d.page; pump[c] = f.audio.beat / raw.beat; assert.ok(own || Math.abs(f.audio.kick / raw.kick - pump[c]) < 1e-9, 'the kick as the beat'); hears[c] = f.audio.intensity;
      if (own) { assert.equal(f.audio, raw); assert.deepEqual(d.page, AS_IT_IS); }
    });
    assert.deepEqual(Object.keys(look), ['intro', 'groove', 'breakdown', 'build', 'drop', 'peak']);
    if (own) { assert.ok(Math.abs(speed.build - paceOf(0.18)) < 1e-6 && Math.abs(speed.peak - 1) < 1e-6); continue; }
    assert.ok(pump.groove < 0.85 && pump.peak > 0.99, 'the groove is held back: ' + pump.groove.toFixed(2) + ', the peak not: ' + pump.peak.toFixed(2));
    assert.ok(speed.breakdown < 0.4 && speed.build > 1.5 && speed.peak > 1.05, 'pace: ' + JSON.stringify(speed));
    assert.ok(hears.breakdown < 0.2 && hears.build > 0.7, 'a build wakes the show: ' + hears.build.toFixed(2));
    assert.ok(look.build.zoom > 1.1 && look.build.rush > 0.2 && look.build.rush < 0.4 && look.build.close > 0.8, 'the page closes in: ' + JSON.stringify(look.build));
    assert.ok(look.peak.zoom < 1.03 && look.peak.close < 0.05);
  }
});

test('at a hand-over out of a drop the page\'s own passes hear both shows, by their share: no step of light in one frame', function () {
  const d = new Director([show('a'), show('b')], 0, 1);
  const from = d.cur.scene, to = d.scenes.filter(function (s) { return s !== from; })[0];
  from.moves = { exit: { phrase: { own: 8, under: 'fade' } } };
  let was = NaN, handed = false, seen = 0;
  track(d, 118, function (b, raw) {
    if (b > 100 && !handed) { handed = true; d.handOver(to.name, raw); }
    const now = d.heard.intensity;
    if (b > 98) { seen++; assert.ok(Math.abs(now - was) < 0.03, 'intensity ' + was.toFixed(3) + ' -> ' + now.toFixed(3) + ' at beat ' + b.toFixed(2)); }
    was = now;
    if (d.mix === 0 && d.prev) assert.deepEqual(d.heard, { beat: d.prev.frame.audio.beat, kick: d.prev.frame.audio.kick, intensity: d.prev.frame.audio.intensity }, 'the leaving show is the whole picture');
    if (!d.change) assert.equal(d.heard.beat, d.cur.frame.audio.beat);
  }, 0.4);
  assert.ok(handed && seen > 100);
});

test('the rush is drawn only where it can be seen: not through the tail of a peak\'s beat, not in the calm chapters', function () {
  const share = function (c: Chapter, p: number, drops: number): number {
    const pl = new PlainStory();
    let on = 0, n = 0;
    for (let b = 0; b < 8; b += FRAME) {
      pl.update(story(c, p, { drops, beatsIn: c === 'drop' ? b : 40 + b }), audio(b), FRAME, FRAME);
      if (b >= 4) { n++; if (rushSeen(pl.look.rush) > 0) on++; }
    }
    return on / n;
  };
  for (const c of ['intro', 'groove', 'breakdown', 'outro'] as Chapter[]) assert.equal(share(c, 0.5, 1), 0, c);
  for (const drops of [1, 2, 3]) { const s = share('peak', 0.5, drops); assert.ok(s > 0.05 && s < 0.35, 'a peak after drop ' + drops + ': ' + (100 * s).toFixed(0) + '% of the beat'); }
  assert.equal(share('build', 0.6, 0), 1, 'all through a build');
  // the gate opens and closes without a step, and the page has this one gate
  for (let r = 0; r < 0.4; r += 0.0005) assert.ok(rushSeen(r + 0.0005) - rushSeen(r) < 0.0006 && rushSeen(r) >= 0 && rushSeen(r) <= r);
  const main = readFileSync('src/visualizer/main.ts', 'utf8');
  assert.equal(main.split('page.rush').length - 1, 1); assert.ok(main.indexOf('rushSeen(page.rush)') > 0);
  // and the warm-up draws the pass all the same: its program is not compiled in the first build of the night
  assert.ok(/shared: function \(\): void \{[^}]*composite\([^)]*, true\)/.test(main) && main.indexOf('if (fu.uRush.value > 0 || all)') > 0);
});

test('at a hand-over the page\'s look goes from the one show\'s to the other\'s without a jump, and the leaving story runs on', function () {
  const d = new Director([show('a', true), show('b')], 0, 1);
  d.lock(d.scenes[1], true);
  let was: PlainLook | null = null, handed = false, seen = 0, inside = -1;
  track(d, 97.5, function (b, raw) { // the drop at 96 is the arriving show's, not the leaving one's
    if (b > 1) d.lock(null, false);
    if (b > 90 && !handed) { handed = true; assert.equal(d.cur.scene.name, 'b'); assert.equal(d.handOver('a', raw), true); was = d.page; return; } // out of a build's close edges
    if (!handed) return;
    assert.ok(Math.abs(d.page.close - was!.close) < 0.05 && Math.abs(d.page.glow - was!.glow) < 0.05, 'a jump at ' + b.toFixed(2));
    was = d.page;
    if (d.prev) { const s = d.prev.frame.story; assert.equal(s.chapter, 'build'); assert.ok(s.beatsIn > inside && !s.entered); inside = s.beatsIn; seen++; }
  });
  assert.ok(seen > 60 && was!.close > 0 && was!.close < 0.9, 'on the way: ' + was!.close);
});
