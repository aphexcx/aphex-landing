// npm run detect -- recording.wav
// Runs a recording through the page's own detector and director (as the
// table's rows are run) and prints what the show decides.

import { readWav } from './harness/wav';
import { buildsOf, drops, intervals, run } from './harness/run';

const path = process.argv[2];
if (!path) { console.error('usage: npm run detect -- recording.wav'); process.exit(2); }
const src = readWav(path);
const r = run(src, { sampleRate: src.sampleRate });
const mmss = function (x: number): string { return x === Infinity ? 'end' : Math.floor(x / 60) + ':' + ('0' + (x % 60).toFixed(1)).slice(-4); };
console.log(path + ': ' + mmss(r.seconds) + ' at ' + src.sampleRate + ' Hz');
console.log('filters: ' + r.filters.join(' | '));
for (let t = 30; t <= r.seconds; t += 30) {
  const i = Math.min(r.times.length - 1, Math.floor(t * r.fps) - 1);
  console.log('  ' + mmss(t) + '  ' + r.bpm[i].toFixed(1) + ' BPM ' + (r.locked[i] ? 'locked' : 'searching') + (r.breakdown[i] ? '  BREAKDOWN' : ''));
}
const iv = intervals(r);
console.log('breakdowns: ' + (iv.map(function (b) { return mmss(b[0]) + '-' + mmss(b[1]); }).join(', ') || 'none'));
console.log('builds: ' + (buildsOf(r).map(function (b) { return mmss(b.from) + '-' + mmss(b.to) + ' to ' + b.top.toFixed(2); }).join(', ') || 'none'));
console.log('drops: ' + (drops(r).map(function (d) {
  return mmss(d.t) + (d.off >= 0 ? ' (a lone hit: called off ' + mmss(d.off) + ')' : '');
}).join(', ') || 'none'));
console.log('scenes: ' + (r.scenes.map(function (c) { return mmss(c.t) + ' ' + c.kind + ' ' + c.how; }).join(', ') || 'none'));
