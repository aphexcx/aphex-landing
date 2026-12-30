// The files the scenes are made of (live/<scene>/), every folder of them: each file is named in its folder's CREDITS.md with
// where it comes from and a licence that lets it be published, nothing is named there that is not there, no folder is
// larger than its limit, and the scenes ask for exactly what is there. The repository is public and every push to main
// publishes it.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SCENES } from './scenes';

/** Megabytes a folder may hold. A scene that needs more says so here, on purpose, with its own number. */
const LIMIT = 25;
const MORE: { [folder: string]: number } = {};
/** Megabytes of all the folders together: the page fetches them all as it opens and has a minute for it (300 MB: a line of 40 Mbit/s). */
const ALL = 300;

/** What is wrong with the folders under `live`, one line each. */
function faults(live: string, more: { [folder: string]: number } = MORE, limit = LIMIT, all = ALL): string[] {
  const out: string[] = [];
  let sum = 0;
  for (const d of fs.readdirSync(live, { withFileTypes: true })) {
    if (!d.isDirectory() || d.name === 'rig') continue; // the rig room, a page of its own (rig.test.ts)
    const dir = path.join(live, d.name), say = function (what: string): void { out.push(d.name + ': ' + what); };
    const files = (fs.readdirSync(dir, { recursive: true }) as string[]).filter(function (f) { return !path.basename(f).startsWith('.') && fs.statSync(path.join(dir, f)).isFile(); });
    const there = files.filter(function (f) { return f !== 'CREDITS.md'; });
    const bytes = there.reduce(function (n, f) { return n + fs.statSync(path.join(dir, f)).size; }, 0);
    sum += bytes;
    if (bytes > (more[d.name] || limit) * 1e6) say((bytes / 1e6).toFixed(1) + ' MB, its limit is ' + (more[d.name] || limit));
    if (there.length === files.length) { say('no CREDITS.md'); continue; }
    // | `file` | what it is | source | licence | what was done |
    const rows = fs.readFileSync(path.join(dir, 'CREDITS.md'), 'utf8').split('\n').filter(function (l) { return /^\|\s*`/.test(l); }).map(function (l) { return l.split('|').slice(1).map(function (c) { return c.trim(); }); });
    const named = rows.map(function (r) { return r[0].replace(/`/g, ''); });
    there.forEach(function (f) { if (named.filter(function (n) { return n === f; }).length !== 1) say(f + ' has ' + (named.includes(f) ? 'more than one row' : 'no row') + ' in CREDITS.md'); });
    rows.forEach(function (r, i) {
      if (!there.includes(named[i])) say(named[i] + ' is in CREDITS.md and not in the folder');
      if (!/https:\/\/\S+/.test(r[2] || '')) say(named[i] + ' has no address of its source');
      if (!/\bCC0\b|\bpublic domain\b|^CC-BY 4\.0 \([^)]+\)$/i.test(r[3] || '')) say(named[i] + ' has no licence that is CC0 or public domain');
    });
  }
  if (sum > all * 1e6) out.push('all folders together: ' + (sum / 1e6).toFixed(1) + ' MB, the limit is ' + all);
  return out;
}

test('the scenes\' files: every one is credited, nothing else is, and every folder keeps to its size', function () {
  assert.deepEqual(faults('live'), []);
  assert.ok(fs.existsSync('live/rain-window/CREDITS.md'), 'and the folders were found');
});

test('the scenes\' files: every file a scene asks for is there, and every file there is asked for by a scene', async function () {
  const g = globalThis as unknown as { fetch: unknown }, was = g.fetch, asked = new Set<string>();
  g.fetch = function (url: string) { asked.add(url); return new Promise(function () { /* never */ }); };
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  try {
    SCENES.forEach(function (s) { if (s.load) s.load().catch(function () { /* */ }); });
    for (let i = 0; i < 30; i++) await Promise.resolve();
  } finally { mock.timers.reset(); g.fetch = was; }
  const there = (fs.readdirSync('live', { recursive: true }) as string[]).filter(function (f) { return f.includes(path.sep) && !/^rig\/|(^|\/)(\.[^/]*|CREDITS\.md)$/.test(f) && fs.statSync(path.join('live', f)).isFile(); }).map(function (f) { return '/live/' + f; });
  assert.ok(asked.size > 10, asked.size + ' asked for');
  assert.deepEqual(Array.from(asked).filter(function (u) { return !there.includes(u); }), [], 'asked for and not there');
  assert.deepEqual(there.filter(function (u) { return !asked.has(u); }), [], 'there and nobody asks for it');
});

const HEAD = '| File | What it is | Source | Licence | What was done |\n| --- | --- | --- | --- | --- |\n';
const row = function (f: string, from = 'https://polyhaven.com/a/rock', licence = 'CC0'): string { return '| `' + f + '` | a rock | ' + from + ' | ' + licence + ' | packed |\n'; };
interface Row { name: string; files: { [name: string]: string | number }; more?: { [folder: string]: number }; says: string[] }
const ROWS: Row[] = [
  { name: 'a folder in order', files: { 'moon/CREDITS.md': '# The Moon\n\n' + HEAD + row('a.webp') + row('b.bin.gz', 'https://svs.gsfc.nasa.gov/4720', 'public domain (NASA)') + '\nNASA.\n', 'moon/a.webp': 10, 'moon/b.bin.gz': 10 }, says: [] },
  { name: 'no CREDITS.md', files: { 'moon/a.webp': 10 }, says: ['moon: no CREDITS.md'] },
  { name: 'a file without a row', files: { 'moon/CREDITS.md': HEAD + row('a.webp') + '\n`b.webp` is ours\n', 'moon/a.webp': 10, 'moon/b.webp': 10 }, says: ['moon: b.webp has no row in CREDITS.md'] },
  { name: 'a file with two rows', files: { 'moon/CREDITS.md': HEAD + row('a.webp') + row('a.webp'), 'moon/a.webp': 10 }, says: ['moon: a.webp has more than one row in CREDITS.md'] },
  { name: 'a row without its file', files: { 'moon/CREDITS.md': HEAD + row('a.webp') + row('old.webp'), 'moon/a.webp': 10 }, says: ['moon: old.webp is in CREDITS.md and not in the folder'] },
  { name: 'no source', files: { 'moon/CREDITS.md': HEAD + row('a.webp', 'the internet'), 'moon/a.webp': 10 }, says: ['moon: a.webp has no address of its source'] },
  { name: 'a licence that does not let it be published', files: { 'moon/CREDITS.md': HEAD + row('a.webp', undefined, 'CC BY-NC'), 'moon/a.webp': 10 }, says: ['moon: a.webp has no licence that is CC0 or public domain'] },
  { name: 'too large', files: { 'moon/CREDITS.md': HEAD + row('a.webp'), 'moon/a.webp': 1.2e6 }, says: ['moon: 1.2 MB, its limit is 1'] },
  { name: 'as large, and its limit raised', files: { 'moon/CREDITS.md': HEAD + row('a.webp'), 'moon/a.webp': 1.2e6 }, more: { moon: 1.5 }, says: [] },
  { name: 'each within its limit, all of them too large together', files: { 'moon/CREDITS.md': HEAD + row('a.webp'), 'moon/a.webp': 0.9e6, 'sun/CREDITS.md': HEAD + row('a.webp'), 'sun/a.webp': 0.9e6 }, says: ['all folders together: 1.8 MB, the limit is 1.7'] },
];
for (const r of ROWS) test('the scenes\' files, a made-up folder: ' + r.name, function () {
  const live = fs.mkdtempSync(path.join(os.tmpdir(), 'live-'));
  try {
    for (const f of Object.keys(r.files)) {
      const c = r.files[f];
      fs.mkdirSync(path.dirname(path.join(live, f)), { recursive: true });
      fs.writeFileSync(path.join(live, f), typeof c === 'string' ? c : Buffer.alloc(c));
    }
    fs.writeFileSync(path.join(live, 'index.html'), 'the page');
    assert.deepEqual(faults(live, r.more || {}, 1, 1.7), r.says);
  } finally { fs.rmSync(live, { recursive: true }); }
});
