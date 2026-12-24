// The page's drop flash and a show's own bang on the drop: the bang must be seen in every palette, the palest
// included; the flash cut over a show that stays is a bang that lets the show through inside the beat.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { Director } from '../src/visualizer/director';
import { Kind, Moves, OwnStory, PALETTES, Scene } from '../src/visualizer/scene';
import { AudioFrame } from '../src/visualizer/audio';
import { flashLevel, OVER_DROP_FLASH, OWN_DROP_FLASH } from '../src/visualizer/transitions';

function show(name: string, kind: Kind, moves?: Moves): Scene {
  return { name, kind, moves, scene: null as never, camera: null as never, bloom: 1,
    enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ } };
}
/** main.ts's final pass on the flash alone (over black): ACES of the flash colour times the flash level. */
function aces(x: number): number { return Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14))); }
const palest = PALETTES.map(function (p) { const c = new THREE.Color(p.a); return { name: p.name, lum: 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b }; })
  .sort(function (x, y) { return y.lum - x.lum; })[0];

/** The share of the drop's first beat in which the flash alone holds the frame over half white (palest palette). */
function whiteShare(drop: OwnStory['drop']): { share: number; flash: number } {
  const p = show('p', 'peak');
  p.story = { drop };
  const d = new Director([p], 0, 1);
  const bpm = 128;
  let t = 0, b = 0;
  for (; b < 150; b += bpm / 3600) { t += 1 / 60; d.update(frame(t, bpm, b > 100, b, 0, false)); }
  let env = 1, over = 0, n = 0;
  const beatSec = 60 / bpm;
  for (let s = 0; s < beatSec; s += 1 / 60, n++) {
    t += 1 / 60; b += bpm / 3600;
    d.update(frame(t, bpm, false, b, env, s === 0));
    if (aces(palest.lum * flashLevel(env, d.flash)) > 0.5) over++;
    env *= Math.exp(-(1 / 60) / 0.7); // audio.ts: the drop's envelope
  }
  return { share: over / n, flash: d.flash };
}
function frame(time: number, bpm: number, bd: boolean, beatPos: number, dropFlash: number, onDrop: boolean): AudioFrame {
  const bi = Math.floor(beatPos);
  return { time, dt: 1 / 60, bpm, beatPos, beatPhase: beatPos - bi, beatIndex: bi, beatInBar: bi % 4, barPhase: 0, beat: 0, kick: 0,
    bass: 0, mid: 0, high: 0, level: 0, intensity: bd ? 0.18 : 1, dropFlash, micState: 'live', hasSignal: true, locked: true,
    confidence: 1, breakdown: bd, onBeat: false, onKick: false, onBar: false, onPhrase: false, onDrop, onBreakdown: false } as AudioFrame;
}

test('a show\'s own bang on the drop is seen: the page adds no flash to it, so its blacks stay black in the palest palette', function () {
  const r = whiteShare('own');
  assert.equal(r.flash, 0);
  assert.ok(r.share === 0, palest.name + ': over half white for ' + (100 * r.share).toFixed(0) + '% of the bang\'s beat (flash share ' + r.flash + ')');
});

test('a drop with the flash cut over the show: a bang in the palest palette, and the show is seen again inside the beat', function () {
  const r = whiteShare('flash-cut');
  assert.equal(r.flash, OVER_DROP_FLASH);
  assert.ok(r.share > 0.15 && r.share < 0.6, 'the bang: over half white for ' + (100 * r.share).toFixed(0) + '% of the beat');
});

test('a rehearsal of a drop (?look=drop) just after a real drop: an own entrance keeps its share of the flash', function () {
  const r = show('r', 'break'), p = show('p', 'peak', { arrive: { drop: { own: 1, under: 'cut' } } });
  const d = new Director([r, p], 0, 1);
  assert.equal(d.rehearse('drop', [r, p]), true);
  const bpm = 128;
  let t = 0, prev = -1e-9, began = false;
  for (let b = bpm / 3600; b < 17 && !began; b += bpm / 3600) {
    t += 1 / 60;
    const bi = Math.floor(b), onBeat = bi > Math.floor(prev);
    const realDrop = prev < 15.9 && b >= 15.9; // a real drop a tenth of a beat before the rehearsal's phrase line
    d.update(Object.assign(frame(t, bpm, false, b, realDrop ? 1 : 0, realDrop), { onBeat, onBar: onBeat && bi % 4 === 0, onPhrase: onBeat && bi % 16 === 0 }));
    prev = b;
    if (d.change && d.change.plan.moment === 'drop' && d.cur.scene === p) began = true;
  }
  assert.ok(began, 'the rehearsal brought p in on its drop');
  assert.equal(d.flash, OWN_DROP_FLASH);
});
