// The press kit (/press/): every file the page offers is in the repo, the zip holds exactly the page's other files
// under their download names, byte for byte, each PNG has the pixel size its link names, and the white and black
// logos are /aphex-logo.svg's shapes in one colour.
//
// The zip is a committed file; after a change to any of the page's files, make it again from the repo root:
//   d=$(mktemp -d) && cp press/aphex-logo-white.svg press/aphex-logo-white.png press/aphex-logo-black.svg \
//     press/aphex-logo-black.png "$d"/ && cp aphex-logo-black.png "$d"/aphex-logo-white-on-black.png && \
//     (cd "$d" && zip -X -D -q aphex-logos.zip aphex-logo-white.svg aphex-logo-white.png aphex-logo-black.svg \
//     aphex-logo-black.png aphex-logo-white-on-black.png) && cp "$d"/aphex-logos.zip press/
import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { inflateRawSync } from 'node:zlib';

const ROOT = path.join(__dirname, '..', '..');
const PRESS = path.join(ROOT, 'press');
const PAGE = fs.readFileSync(path.join(PRESS, 'index.html'), 'utf8');

interface Download { href: string; name: string; label: string; file: string }

/** The page's download links, in page order. */
function downloads(): Download[] {
  const out: Download[] = [];
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(PAGE)) !== null) {
    const name = /\bdownload="([^"]+)"/.exec(m[1]);
    if (name === null) continue;
    const href = /\bhref="([^"]+)"/.exec(m[1])![1];
    out.push({ href, name: name[1], label: m[2].replace(/<[^>]*>/g, '').trim(), file: path.join(PRESS, href) });
  }
  return out;
}

/** A zip's entries (stored or deflated), read through its central directory. */
function unzip(buf: Buffer): Map<string, Buffer> {
  const end = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end >= 0, 'the zip has an end of central directory');
  const count = buf.readUInt16LE(end + 10);
  let at = buf.readUInt32LE(end + 16);
  const out = new Map<string, Buffer>();
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(at), 0x02014b50, 'central directory entry ' + i);
    const method = buf.readUInt16LE(at + 10);
    const size = buf.readUInt32LE(at + 20);
    const nameLen = buf.readUInt16LE(at + 28);
    const local = buf.readUInt32LE(at + 42);
    const name = buf.toString('utf8', at + 46, at + 46 + nameLen);
    at += 46 + nameLen + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    assert.ok(method === 0 || method === 8, name + ': stored or deflated, not method ' + method);
    out.set(name, method === 0 ? Buffer.from(data) : inflateRawSync(data));
  }
  return out;
}

/** An SVG's shapes as their numbers in document order (rect: x y width height; polygon: points; path: d). */
function shapeNumbers(svg: string): number[] {
  const out: number[] = [];
  const re = /<(rect|polygon|path)\b([^>]*)>/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(svg)) !== null) {
    const attrs = m[2];
    const names = m[1] === 'rect' ? ['x', 'y', 'width', 'height'] : [m[1] === 'polygon' ? 'points' : 'd'];
    for (const n of names) {
      const v = new RegExp('\\s' + n + '="([^"]*)"').exec(attrs)![1];
      for (const num of v.match(/-?\d+(?:\.\d+)?/g)!) out.push(Number(num));
    }
  }
  return out;
}

const LINKS = downloads();
const ZIP = LINKS.filter(function (d) { return d.href.endsWith('.zip'); });
const FILES = LINKS.filter(function (d) { return !d.href.endsWith('.zip'); });

test('the page offers five logo files and one zip, each in the repo', function () {
  assert.equal(FILES.length, 5);
  assert.equal(ZIP.length, 1);
  for (const d of LINKS) assert.ok(fs.statSync(d.file).isFile(), d.href);
  assert.equal(new Set(LINKS.map(function (d) { return d.name; })).size, LINKS.length, 'download names are unique');
});

test('the zip holds exactly the page\'s files, under their download names, byte for byte', function () {
  const entries = unzip(fs.readFileSync(ZIP[0].file));
  assert.deepEqual([...entries.keys()].sort(), FILES.map(function (d) { return d.name; }).sort());
  for (const d of FILES) assert.ok(entries.get(d.name)!.equals(fs.readFileSync(d.file)), d.name + ' is ' + d.href);
});

test('each PNG has the pixel size its link names', function () {
  const pngs = FILES.filter(function (d) { return d.href.endsWith('.png'); });
  assert.equal(pngs.length, 3);
  for (const d of pngs) {
    const size = /(\d+) × (\d+)/.exec(d.label);
    assert.ok(size !== null, d.href + ': its link names a size');
    const png = fs.readFileSync(d.file);
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [Number(size![1]), Number(size![2])], d.href);
  }
});

for (const colour of ['white', 'black']) {
  test('the ' + colour + ' logo is /aphex-logo.svg\'s shapes, all in ' + colour + ', its A\'s cut-out open', function () {
    const svg = fs.readFileSync(path.join(PRESS, 'aphex-logo-' + colour + '.svg'), 'utf8');
    const original = fs.readFileSync(path.join(ROOT, 'aphex-logo.svg'), 'utf8');
    assert.deepEqual(shapeNumbers(svg), shapeNumbers(original));
    assert.deepEqual(svg.match(/\bfill="[^"]*"/g), ['fill="' + colour + '"'], 'one fill, on the group');
    assert.match(svg, /<path fill-rule="evenodd" d="M[^"]*Z M[^"]*Z"\/>/, 'the A is its two triangles, even-odd');
  });
}
