// The check for the day (tools/mic-check.ts): what it reads from a recording's own bass, and its one answer. The command
// around it (tools/mic-check.mjs) is run here on a made-up recording, as a person would run it.

import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { sections, Sections, verdict, Did } from '../tools/mic-check';
import { Track } from './harness/synth';

const STEP = 0.1;
/** Bass energies from [seconds, dB] parts. */
function bass(parts: [number, number][]): number[] {
  return ([] as number[]).concat(...parts.map(function (p) { return new Array(Math.round(p[0] / STEP)).fill(Math.pow(10, p[1] / 10)); }));
}
const near = function (a: number, b: number): boolean { return Math.abs(a - b) < 1.2; };

interface Read { name: string; parts: [number, number][]; grooves: [number, number][]; breaks: [number, number][] }
const READS: Read[] = [
  { name: 'a groove, a breakdown, a groove', parts: [[60, -20], [30, -35], [60, -20]], grooves: [[0, 60], [90, 150]], breaks: [[60, 90]] },
  { name: 'a bar\'s hole in the groove is groove', parts: [[60, -20], [2, -50], [60, -20]], grooves: [[0, 122]], breaks: [] },
  { name: 'a stretch only 4 dB down is neither', parts: [[60, -20], [30, -24], [60, -20]], grooves: [[0, 60], [90, 150]], breaks: [] },
  { name: 'a breakdown with no groove after it has no drop', parts: [[60, -20], [60, -35]], grooves: [[0, 60]], breaks: [] },
  { name: 'a short burst of bass in a breakdown does not split it', parts: [[60, -20], [20, -35], [4, -20], [20, -35], [60, -20]], grooves: [[0, 60], [104, 164]], breaks: [[60, 104]] },
];
for (const c of READS) test('mic-check reads: ' + c.name, function () {
  const s = sections(bass(c.parts), STEP);
  assert.ok(s.grooves.length === c.grooves.length && s.grooves.every(function (g, i) { return near(g[0], c.grooves[i][0]) && near(g[1], c.grooves[i][1]); }), JSON.stringify(s));
  assert.ok(s.breaks.length === c.breaks.length && s.breaks.every(function (b, i) { return near(b.from, c.breaks[i][0]) && near(b.drop, c.breaks[i][1]); }), JSON.stringify(s));
});

const MUSIC: Sections = { grooves: [[0, 70], [100, 170]], breaks: [{ from: 70, drop: 100 }] };
interface Answer { name: string; music?: Sections; did: Did; answer: string; why?: RegExp }
const ANSWERS: Answer[] = [
  { name: 'rests in the breakdown, back on the drop', did: { rests: [[74, 100.1]], drops: [100.1] }, answer: 'yes' },
  { name: 'back without the flash', did: { rests: [[74, 101]], drops: [] }, answer: 'yes' },
  { name: 'a short rest in the groove and one false drop', did: { rests: [[30, 38], [74, 100.1]], drops: [38, 100.1] }, answer: 'yes' },
  { name: 'rests through a quarter of the groove', did: { rests: [[25, 55], [74, 100.1]], drops: [100.1] }, answer: 'no', why: /24 % of the groove/ },
  { name: 'false drops in the groove', did: { rests: [[74, 100.1]], drops: [30, 40, 55, 100.1] }, answer: 'no', why: /3 false drops/ },
  { name: 'false drops in the breakdown', did: { rests: [[74, 100.1]], drops: [78, 84, 90, 100.1] }, answer: 'no', why: /3 false drops/ },
  { name: 'never comes back', did: { rests: [[74, Infinity]], drops: [] }, answer: 'no', why: /groove|stays at rest/ },
  { name: 'comes back nine seconds after the drop', did: { rests: [[74, 109]], drops: [] }, answer: 'no', why: /stays at rest after 1 of 1/ },
  { name: 'never rests', did: { rests: [], drops: [] }, answer: 'cannot tell', why: /none of its breakdowns/ },
  { name: 'a recording without a breakdown', music: { grooves: [[0, 170]], breaks: [] }, did: { rests: [], drops: [] }, answer: 'cannot tell', why: /no breakdown stands out.*hum/ },
  { name: 'a recording with little groove', music: { grooves: [[0, 20], [60, 80]], breaks: [{ from: 20, drop: 60 }] }, did: { rests: [[24, 60]], drops: [60] }, answer: 'cannot tell', why: /of groove/ },
];
for (const c of ANSWERS) test('mic-check answers "' + c.answer + '": ' + c.name, function () {
  const v = verdict(c.music || MUSIC, c.did);
  assert.equal(v.answer, c.answer, v.why);
  if (c.why) assert.match(v.why, c.why);
});

/** A made-up recording as a 16-bit WAV. */
function wav(file: string, tr: Track): void {
  const n = tr.length, b = Buffer.alloc(44 + 2 * n), x = new Float32Array(4096);
  b.write('RIFF', 0); b.writeUInt32LE(36 + 2 * n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(2 * n, 40);
  for (let at = 0; at < n; at += x.length) { tr.render(x, at); for (let i = 0; i < x.length && at + i < n; i++) b.writeInt16LE(Math.round(32767 * Math.max(-1, Math.min(1, x[i]))), 44 + 2 * (at + i)); }
  fs.writeFileSync(file, b);
}
test('the command on a made-up recording says the microphone can be trusted, and refuses what it cannot use', function () {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mic-check-test-')), file = path.join(dir, 'room.wav');
  try {
    const bpm = 128, q = 60 / bpm, tr = new Track(150, 3);
    for (let b = 0; b * q < 149; b++) {
      const t = 0.5 + b * q;
      if (b >= 128 && b < 192) continue;
      tr.kick(t, 0.5).bassNote(t + q / 2, q * 0.35, 0.25);
      for (const s of [1, 2, 3]) tr.hat(t + s * q / 4, 0.05);
    }
    tr.pad(0.5, 149, 0.04);
    wav(file, tr);
    const run = function (...a: string[]): { status: number | null; out: string } { const r = spawnSync(process.execPath, ['tools/mic-check.mjs', ...a], { encoding: 'utf8' }); return { status: r.status, out: r.stdout + r.stderr }; };
    const yes = run(file);
    assert.match(yes.out, /Breakdown 1:00 to 1:3[01]: found after \d s\. Its drop: found, with the flash\./);
    assert.match(yes.out, /THE MICROPHONE CAN BE TRUSTED HERE\.\n$/);
    assert.equal(yes.status, 0);
    assert.match(run(file, '--room', 'cellar').out, /no room named cellar/);
    assert.match(run(file, '--for', '0:30').out, /under a minute/);
    assert.match(run(path.join(dir, 'none.m4a')).out, /no such file/);
    fs.writeFileSync(path.join(dir, 'text.m4a'), 'not a sound');
    const before = fs.readdirSync(os.tmpdir()).filter(function (f) { return /^mic-check-(?!test)/.test(f); }).length;
    assert.match(run(path.join(dir, 'text.m4a')).out, /cannot read/);
    assert.equal(fs.readdirSync(os.tmpdir()).filter(function (f) { return /^mic-check-(?!test)/.test(f); }).length, before, 'it leaves nothing behind');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
