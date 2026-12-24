#!/usr/bin/env node
// Pictures of the track maps, for his eyes:
//
//   node tools/map-picture.mjs <analysis.json>... --out <folder> [--corrections <corrections.json>]
//
// One picture per track (<nr>.png, in the order given) and one sheet of all of them (sheet.png), each with the SVG it
// was made from. The analyses are the files the deck bridge's `library` writes. rsvg-convert makes the PNGs.
//
// THE REPO IS PUBLIC AND HIS MUSIC IS NOT: <folder> must lie outside the repo, and the tool refuses one that does not.

import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const repo = realpathSync(join(dirname(fileURLToPath(import.meta.url)), '..'));
const args = process.argv.slice(2), files = [];
let out = '', corrections = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') out = args[++i];
  else if (args[i] === '--corrections') corrections = JSON.parse(readFileSync(args[++i], 'utf8'));
  else files.push(args[i]);
}
if (!files.length || !out) {
  console.error('node tools/map-picture.mjs <analysis.json>... --out <folder> [--corrections <corrections.json>]');
  process.exit(2);
}
mkdirSync(resolve(out), { recursive: true });
const folder = realpathSync(resolve(out));
if ((folder + sep).startsWith(repo + sep)) {
  console.error('The pictures show his music, and the repo is public: choose a folder outside ' + repo);
  process.exit(2);
}

const bundle = await build({
  stdin: { contents: "export * from './tools/map-drawing'; export * from './src/visualizer/story/map';", resolveDir: repo, loader: 'ts' },
  bundle: true, format: 'esm', write: false,
});
const { buildMap, readAnalysis, picture, sheet } = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64'));

function write(name, svg) {
  const at = join(folder, name);
  writeFileSync(at + '.svg', svg);
  execFileSync('rsvg-convert', ['--unlimited', at + '.svg', '-o', at + '.png']);
}
const tracks = files.map(function (file, i) {
  const a = readAnalysis(JSON.parse(readFileSync(file, 'utf8')));
  return { a, m: buildMap(a, corrections), nr: i + 1 };
});
for (const t of tracks) write(String(t.nr).padStart(2, '0'), picture(t));
write('sheet', sheet(tracks));
console.log(`${tracks.length} pictures and sheet.png in ${folder}`);
