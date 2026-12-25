#!/usr/bin/env node
// Can the microphone be trusted where the laptop stands? One plain line, from a few minutes recorded there:
//
//   node tools/mic-check.mjs <recording>
//
// HOW TO RECORD. Put the laptop where it will stand, lid open, at the volume of the night, with music from the PA:
//   1. QuickTime Player, File, New Audio Recording. The arrow beside the red button: the microphone the show will use
//      (for the laptop's own: MacBook Pro Microphone), quality High.
//   2. Play one track from about a minute before its breakdown until a minute after its drop, and record all of it:
//      3 to 5 minutes. Leave the volume alone while it records.
//   3. File, Save. Give that file to this command.
// Any sound file macOS can read will do (m4a, aif, wav, mp3): afconvert, which every Mac has, opens it.
//
// To try it without a PA, put a clean track through a made-up room first (test/harness/room.ts):
//
//   node tools/mic-check.mjs <track> --room far [--from 1:30] [--for 4:00]      rooms: booth, floor, far, boomy
//
// The show's own detector hears the recording (src/visualizer/audio.ts, as the page runs it), and is held against the
// grooves, breakdowns and drops read from the recording's own bass (tools/mic-check.ts). Nothing is written or sent.

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const USAGE = 'node tools/mic-check.mjs <recording> [--room booth|floor|far|boomy] [--from m:ss] [--for m:ss]';
function stop(text) { console.error(text); process.exit(2); }
const seconds = function (s) { const m = /^(?:(\d+):)?(\d+(?:\.\d+)?)$/.exec(s || ''); if (!m) stop('not a time: ' + s + '\n' + USAGE); return Number(m[1] || 0) * 60 + Number(m[2]); };
let file = '', room = '', from = 0, length = Infinity;
for (let a = process.argv.slice(2); a.length;) {
  const x = a.shift();
  if (x === '--room') room = a.shift();
  else if (x === '--from') from = seconds(a.shift());
  else if (x === '--for') length = seconds(a.shift());
  else if (x.startsWith('--') || file) stop(USAGE);
  else file = x;
}
if (!file) stop(USAGE);
if (!existsSync(file)) stop('no such file: ' + file);

const repo = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..'));
const bundle = await build({
  stdin: { contents: "export * from './tools/mic-check'; export { run, drops, intervals } from './test/harness/run'; export { readWav } from './test/harness/wav'; export { inRoom, ROOMS } from './test/harness/room';", resolveDir: repo, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', write: false, logLevel: 'error',
});
const T = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));
if (room && !T.ROOMS[room]) stop('no room named ' + room + '\n' + USAGE);

const RATE = 48000, tmp = mkdtempSync(join(tmpdir(), 'mic-check-'));
let wav = null, fault = '';
try {
  execFileSync('afconvert', ['-f', 'WAVE', '-d', 'LEI16@' + RATE, file, join(tmp, 'a.wav')], { stdio: ['ignore', 'ignore', 'pipe'] });
  wav = T.readWav(join(tmp, 'a.wav'));
} catch (e) { fault = String(e.stderr || e.message).trim(); }
rmSync(tmp, { recursive: true, force: true });
if (!wav) stop('macOS cannot read ' + file + ' as sound: ' + fault);

const start = Math.round(from * RATE), size = Math.min(wav.length - start, Math.round(Math.min(length, 1e6) * RATE));
if (size < 60 * RATE) stop('that is under a minute of sound: record 3 to 5 minutes');
let src = { length: size, render: function (out, at) { wav.render(out, start + at); } };
if (room) src = T.inRoom(src, RATE, room);
let clipped = 0, peak = 0;
const chunk = new Float32Array(4096);
for (let at = 0; at < size; at += chunk.length) { src.render(chunk, at); for (const v of chunk) { const a = Math.abs(v); if (a > peak) peak = a; if (a > 0.999) clipped++; } }

// Heard twice, and judged the second time: on the night the page has listened for hours and knows the room
const HOP = 512, once = Math.floor(size / HOP) * HOP, half = once / RATE;
const twice = { length: 2 * once, render: function (out, at) {
  for (let i = 0; i < out.length;) {
    const from = (at + i) % once, n = Math.min(out.length - i, once - from);
    if (at + i >= 2 * once) { out.fill(0, i); break; }
    src.render(out.subarray(i, i + n), from);
    i += n;
  }
} };
const r = T.run(twice, { sampleRate: RATE, keepHops: true });
const bass = [];
for (let i = once / HOP; 3 * i < r.hops.length; i++) bass.push(r.hops[3 * i]);
const v = T.verdict(T.sections(bass, HOP / RATE), {
  rests: T.intervals(r).map(function (x) { return [x[0] - half, x[1] - half]; }).filter(function (x) { return x[1] > 0; }),
  drops: r.drops.map(function (t) { return t - half; }).filter(function (t) { return t > 0; }),
});

const mmss = function (t) { const s = Math.round(t); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
console.log(basename(file) + ', ' + mmss(size / RATE) + (from ? ' from ' + mmss(from) : '') + (room ? ', ' + T.ROOMS[room].what + ' (a made-up room)' : ''));
if (!room && peak < 0.01) console.log('It is very quiet (its loudest is ' + (20 * Math.log10(peak + 1e-9)).toFixed(0) + ' dB): is it the right microphone?');
if (!room && clipped > size / 10000) console.log('It is overdriven: ' + (100 * clipped / size).toFixed(2) + ' % of it is at the ceiling. Turn the input down if you can (System Settings, Sound, Input); the answer below holds for the recording as it is.');
console.log('Groove: ' + mmss(v.groove) + '. The show would have rested through ' + mmss(v.rested) + ' of it' + (v.groove ? ' (' + Math.round(100 * v.rested / v.groove) + ' %)' : '') + ', and flashed ' + (v.falseDrops || 'no') + ' false drop' + (v.falseDrops === 1 ? '' : 's') + '.');
for (const b of v.breaks) {
  console.log('Breakdown ' + mmss(from + b.from) + ' to ' + mmss(from + b.drop) + ': ' + (b.restedAfter === null ? 'not found' : 'found after ' + b.restedAfter.toFixed(0) + ' s') +
    '. Its drop: ' + (b.flash ? 'found, with the flash' : b.backAfter === null ? 'NOT found, the show rests on' : b.restedAfter === null ? 'no flash' : 'the show comes back without the flash') + '.');
}
console.log(v.answer === 'yes' ? '\nTHE MICROPHONE CAN BE TRUSTED HERE.' : v.answer === 'no' ? '\nTHE MICROPHONE CANNOT BE TRUSTED HERE: ' + v.why + '.\nA single track can fool this check (on a clean signal 1 in 7 does): record one more. If that says the same, move the laptop nearer to a speaker, or take a line from the mixer.' :
  '\nTHIS RECORDING CANNOT TELL: ' + v.why + '. Record another passage: a minute of groove, a breakdown, its drop, a minute of groove.');
process.exit(v.answer === 'yes' ? 0 : 1);
