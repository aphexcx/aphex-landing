// The plain story (src/visualizer/plain.ts): what the page does over a show with no story of its own.
import test from 'node:test';
import assert from 'node:assert/strict';
import { AS_IT_IS, chapterLook, hush, PlainStory, punch } from '../src/visualizer/plain';
import { Chapter, CHAPTERS, Story, STORY_AT_REST } from '../src/visualizer/story';
import { AudioFrame } from '../src/visualizer/audio';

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

test('any chapter after any other, at any beat: finite numbers in bounds, no jump but a drop\'s, never backwards', function () {
  for (const from of CHAPTERS) for (const to of CHAPTERS) for (const intensity of [0, 0.18, 1.3]) {
    const pl = new PlainStory();
    let beat = 0.4, travel = 0, last = 1, drop = 0;
    for (let i = 0; i < 400; i++) {
      const second = i >= 200, c = second ? to : from, at = (second ? i - 200 : i) * FRAME;
      const s = story(c, Math.min(1, at / 7), { beatsIn: at, entered: i === 0 || (i === 200 && from !== to), drops: 3 });
      beat += FRAME;
      const a = audio(beat, { intensity });
      const travelled = FRAME * Math.min(1, 0.12 + 0.9 * intensity);
      const before = Object.assign({}, a);
      pl.update(s, a, FRAME, travelled);
      const l = pl.look, where = from + ' -> ' + to + ' frame ' + i;
      for (const k of Object.keys(l) as Array<keyof typeof l>) assert.ok(isFinite(l[k]) && l[k] >= 0, where + ' ' + k + ' ' + l[k]);
      assert.ok(l.zoom >= 1 && l.zoom < 1.25, where + ': the edge of the picture never shows, zoom ' + l.zoom);
      assert.ok(l.pump <= 1 && pl.heard.beat <= a.beat && pl.heard.kick <= a.kick, where + ': no beat over the page\'s own');
      const step = pl.travel - travel + travelled;
      assert.ok(step >= 0 && step <= 2.2 * FRAME + 1e-9, where + ': travelled ' + step);
      const base = l.zoom / (1 + punch(s, a));
      if (i > 0 && !(s.entered && c === 'drop')) assert.ok(Math.abs(base - last) < 0.01, where + ': the camera jumped ' + last + ' -> ' + base);
      else if (i > 0) drop = Math.abs(base - 1);
      assert.deepEqual(a, before, 'the page\'s own sound is not touched');
      travel = pl.travel; last = base;
    }
    assert.ok(drop < 1e-9, 'a drop lets the picture go at once');
  }
  assert.equal(AS_IT_IS.zoom, 1);
});
