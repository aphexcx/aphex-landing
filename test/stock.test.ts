// How the files a scene is made of come in (stock.ts): each scene's from its own folder, many scenes' at once; a request
// that hangs is asked again, all of it ends inside the round's LOAD_WAIT and says what is missing, and nothing is put into
// the scene once it has ended.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { LOAD_WAIT, WarmGpu, Warmup } from '../src/visualizer/warmup';
import { Scene } from '../src/visualizer/scene';
import { RainWindow } from '../src/visualizer/scenes/rain-window';
import { Stock } from '../src/visualizer/stock';

const FROM = '/live/window/';
/** What was promised comes true (nothing here waits for more than a few promises on end). */
async function settle(): Promise<void> { for (let i = 0; i < 30; i++) await Promise.resolve(); }

interface Ask { file: string; at: number; came(): void; answer(): void; fail(): void; stop?: AbortSignal }
interface Load { state: string; why: string }
/** A stock with these pictures and a net played by hand, on a clock played by hand. `decode`: how a picture is read (node has no createImageBitmap). */
async function played(files: string[], body: (o: { stock: Stock; asks: Ask[]; at(file: string): Ask[]; has(file: string): boolean; run(sec: number, each?: () => void): Promise<void>; load(s?: Stock): Load }) => Promise<void>,
  decode: () => Promise<unknown> = function () { return Promise.resolve({ width: 1, height: 1 }); }): Promise<void> {
  const g = globalThis as unknown as { createImageBitmap?: unknown };
  g.createImageBitmap = decode;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  let now = 0;
  try {
    const stock = new Stock('window'), pictures: { [file: string]: THREE.Texture } = {}, asks: Ask[] = [];
    files.forEach(function (f) { pictures[f] = stock.picture(f); });
    const get = function (url: string, stop?: AbortSignal, came?: () => void): Promise<Blob> {
      return new Promise(function (yes, no) {
        asks.push({ file: url.replace(FROM, ''), at: now, stop, came: came || function () { /* */ }, answer: function () { yes(new Blob(['x'])); }, fail: function () { no(new Error('status 404')); } });
      });
    };
    await body({
      stock, asks,
      at: function (file) { return asks.filter(function (a) { return a.file === file; }); },
      has: function (file) { return !!pictures[file].image; },
      run: async function (sec, each) { for (let i = 0; i < sec; i++) { now++; mock.timers.tick(1000); await settle(); if (each) { each(); await settle(); } } },
      load: function (s = stock) {
        const r = { state: 'loading', why: '' };
        s.load(get).then(function () { r.state = 'in'; }, function (e: Error) { r.state = 'failed'; r.why = e.message; });
        return r;
      },
    });
  } finally { mock.timers.reset(); delete g.createImageBitmap; }
}

test('the files: a fetch that answers after the time is over puts nothing in, and the error names what was missing', async function () {
  await played(['a.webp', 'b.webp', 'c.webp'], async function (p) {
    const r = p.load();
    await settle();
    p.at('a.webp')[0].answer();
    await p.run(LOAD_WAIT - 1);
    assert.equal(r.state, 'loading');
    await p.run(2);
    assert.equal(r.state, 'failed', 'it ends by itself');
    assert.ok(r.why.includes(FROM + 'b.webp') && r.why.includes(FROM + 'c.webp'), r.why);
    assert.ok(!r.why.includes('a.webp'), 'a is in: ' + r.why);
    p.asks.forEach(function (a) { a.answer(); });
    await p.run(20);
    assert.deepEqual(['a.webp', 'b.webp', 'c.webp'].map(p.has), [true, false, false], 'too late: thrown away');
  });
});

test('the files: a picture that is read only after the time is over is not put in', async function () {
  const read: Array<() => void> = [];
  await played(['a.webp'], async function (p) {
    const r = p.load();
    await settle();
    p.at('a.webp')[0].answer();
    await p.run(LOAD_WAIT + 1);
    assert.equal(r.state, 'failed');
    assert.ok(r.why.includes(FROM + 'a.webp'), r.why);
    read.forEach(function (go) { go(); });
    await p.run(5);
    assert.equal(p.has('a.webp'), false);
  }, function () { return new Promise(function (yes) { read.push(function () { yes({ width: 1, height: 1 }); }); }); });
});

test('the files: one that cannot be had ends the load, and the others still on their way are given up', async function () {
  await played(['a.webp', 'b.webp'], async function (p) {
    const r = p.load();
    await p.run(10, function () { p.at('a.webp').forEach(function (a) { a.fail(); }); });
    assert.equal(r.state, 'failed');
    assert.ok(/a\.webp could not be had.*404/.test(r.why), r.why);
    assert.equal(p.at('a.webp').length, 3);
    p.at('b.webp').forEach(function (a) { a.answer(); });
    await p.run(5);
    assert.equal(p.has('b.webp'), false, 'the show has started without the scene');
    assert.ok(p.at('b.webp').every(function (a) { return a.stop && a.stop.aborted; }), 'its request is taken back');
  });
});

test('the files: a request that hangs is asked again once nothing has come in for ten seconds', async function () {
  await played(['a.webp', 'b.webp'], async function (p) {
    const r = p.load();
    await settle();
    p.at('a.webp')[0].answer();
    await p.run(8);
    assert.equal(p.at('b.webp').length, 1);
    await p.run(5);
    assert.equal(p.at('b.webp').length, 2, 'asked again');
    assert.ok(p.at('b.webp')[0].stop!.aborted, 'and the first request is taken back');
    p.at('b.webp')[1].answer();
    await settle();
    assert.equal(r.state, 'in');
    assert.ok(p.has('a.webp') && p.has('b.webp'));
    assert.equal(p.at('a.webp').length, 1, 'what is in is not asked for again');
  });
});

test('the files: a slow line is no hang: nothing is asked for twice while anything still comes in', async function () {
  await played(['a.webp', 'b.webp'], async function (p) {
    const r = p.load();
    await settle();
    // b waits its turn all the while (a browser asks a host for a few files at a time)
    await p.run(LOAD_WAIT - 10, function () { if (p.asks.length === 2) p.at('a.webp')[0].came(); });
    assert.equal(p.asks.length, 2);
    p.asks.forEach(function (a) { a.answer(); });
    await settle();
    assert.equal(r.state, 'in');
  });
});

test('the files: one that hangs every time is asked for three times inside the minute, the last time to its end', async function () {
  await played(['a.webp'], async function (p) {
    const r = p.load();
    await p.run(LOAD_WAIT - 1);
    assert.equal(r.state, 'loading');
    assert.equal(p.asks.length, 3);
    assert.ok(p.asks[2].at < LOAD_WAIT - 25, 'the last one has time: asked at ' + p.asks[2].at + ' s');
    assert.equal(p.asks[2].stop!.aborted, false);
    await p.run(2);
    assert.equal(r.state, 'failed');
    assert.ok(r.why.includes(FROM + 'a.webp'), r.why);
    assert.ok(p.asks[2].stop!.aborted);
    await p.run(60);
    assert.equal(p.asks.length, 3, 'and never again');
  });
});

test('the files: what the page fetches with: whole, with its kind, and taken back when it is told to stop', async function () {
  const g = globalThis as unknown as { fetch: unknown }, was = g.fetch, seen: Array<{ url: string; stop: AbortSignal }> = [], kinds: string[] = [], sizes: number[] = [];
  g.fetch = function (url: string, o: { signal: AbortSignal }): Promise<Response> {
    seen.push({ url, stop: o.signal });
    if (url.endsWith('gone.webp')) return Promise.resolve(new Response('', { status: 404 }));
    return Promise.resolve(new Response(new Blob(['abc', 'defg']), { headers: { 'content-type': 'image/webp' } }));
  };
  const b = globalThis as unknown as { createImageBitmap?: unknown };
  b.createImageBitmap = async function (x: Blob) { kinds.push(x.type); sizes.push(x.size); return { width: 1, height: 1 }; };
  try {
    const whole = new Stock('window'), t = whole.picture('a.webp');
    await whole.load();
    assert.ok(t.image);
    assert.deepEqual([kinds, sizes], [['image/webp'], [7]]);
    const s = new Stock('window');
    s.picture('gone.webp');
    await assert.rejects(s.load(undefined, function () { return Promise.resolve(); }), /gone\.webp could not be had.*404/);
    assert.equal(seen.filter(function (x) { return x.url === FROM + 'gone.webp'; }).length, 3);
    assert.ok(seen.every(function (x) { return x.stop instanceof AbortSignal; }));
  } finally { g.fetch = was; delete b.createImageBitmap; }
});

test('the files and the warm-up: the round lets a hung scene go when LOAD_WAIT is over, the console names the file, and what comes after that changes nothing', async function () {
  const said: string[] = [], was = console.error;
  console.error = function (...a: unknown[]) { said.push(a.map(String).join(' ')); };
  try {
    await played(['a.webp', 'b.webp'], async function (p) {
      const drops: string[] = [], late: Array<() => void> = [];
      const get = function (url: string): Promise<Blob> {
        return new Promise(function (yes) { const go = function (): void { yes(new Blob(['x'])); }; if (url.endsWith('a.webp')) go(); else late.push(go); });
      };
      const s = { name: 'Window', kind: 'both', scene: null, camera: null, bloom: 1, enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ },
        load: function () { return p.stock.load(get); } } as unknown as Scene;
      const broken = new Map<Scene, string>(), w = new Warmup({ scenes: [s], broken });
      const gpu: WarmGpu = { compile: function () { /* */ }, compiled: function () { return true; }, draw: function () { return true; }, shared: function () { /* */ }, drop: function (x, why) { drops.push(x.name); broken.set(x, why); } };
      let t = 0.4; // the page's first frame comes a little after the files are asked for
      w.step(t, gpu);
      await p.run(LOAD_WAIT, function () { t++; w.step(t, gpu); });
      w.step(t + 0.1, gpu);
      assert.ok(w.done, 'the round is over');
      assert.deepEqual(drops, ['Window']);
      assert.ok(said.some(function (l) { return l.includes('Window') && l.includes(FROM + 'b.webp') && !l.includes('a.webp'); }), said.join('\n'));
      late.forEach(function (go) { go(); });
      await p.run(5);
      assert.equal(p.has('b.webp'), false);
    });
  } finally { console.error = was; }
});

// The minute is over: a frame of the page may come before the timer that says so, or after it, and a picture may be read
// in between. Whichever comes first, the scene is whole and plays, or it is out, the console names the file, and nothing
// is put in any more.
for (const first of ['the frame', 'the timer'] as const) for (const read of ['before the timer', 'after it', 'never'] as const) {
  test('the files and the warm-up: at the end of the minute ' + first + ' comes first, and a picture is read ' + read, async function () {
    const said: string[] = [], was = console.error, reads: Array<() => void> = [];
    console.error = function (...a: unknown[]) { said.push(a.map(String).join(' ')); };
    try {
      await played(['a.webp'], async function (p) {
        const broken = new Map<Scene, string>();
        const s = { name: 'Window', kind: 'both', scene: null, camera: null, bloom: 1, enter: function () { /* */ }, update: function () { /* */ }, resize: function () { /* */ },
          load: function () { return p.stock.load(function () { return Promise.resolve(new Blob(['x'])); }); } } as unknown as Scene;
        const w = new Warmup({ scenes: [s], broken });
        const gpu: WarmGpu = { compile: function () { /* */ }, compiled: function () { return true; }, draw: function () { return true; }, shared: function () { /* */ }, drop: function (x, why) { assert.equal(p.has('a.webp'), false); broken.set(x, why); } };
        const frame = async function (t: number): Promise<void> { w.step(t, gpu); await settle(); };
        const readNow = async function (): Promise<void> { reads.forEach(function (go) { go(); }); await settle(); };
        await frame(0);
        await p.run(LOAD_WAIT - 1);
        await frame(LOAD_WAIT - 1);
        if (first === 'the frame') { await frame(LOAD_WAIT + 0.01); await frame(LOAD_WAIT + 0.02); }
        if (read === 'before the timer') await readNow();
        await p.run(1);
        for (let i = 3; i < 8; i++) await frame(LOAD_WAIT + i / 100);
        if (read === 'after it') await readNow();
        await p.run(5);
        assert.ok(w.done);
        if (broken.size) {
          assert.equal(p.has('a.webp'), false, 'out: nothing of it is put in');
          assert.ok(said.some(function (l) { return l.includes('Window') && l.includes(FROM + 'a.webp'); }), 'and the console names the file: ' + said.join('\n'));
        } else assert.ok(p.has('a.webp') && w.ready === 1, 'it plays: it is whole');
        assert.equal(broken.size, read === 'before the timer' ? 0 : 1);
      }, function () { return new Promise(function (yes) { reads.push(function () { yes({ width: 1, height: 1 }); }); }); });
    } finally { console.error = was; }
  });
}

test('the files: Rain Window\'s load() ends by itself within LOAD_WAIT when no request is ever answered (the round has no clock of its own for it)', async function () {
  const g = globalThis as unknown as { fetch: unknown }, was = g.fetch;
  g.fetch = function () { return new Promise(function () { /* never */ }); };
  const s = new RainWindow(), files = (s as unknown as { stock: Stock }).stock.files;
  mock.timers.enable({ apis: ['setTimeout', 'setInterval'] });
  try {
    let why = '';
    s.load().then(function () { why = 'in'; }, function (e: Error) { why = e.message; });
    for (let i = 0; i < LOAD_WAIT - 1; i++) { mock.timers.tick(1000); await settle(); }
    assert.equal(why, '');
    mock.timers.tick(1000);
    await settle();
    assert.ok(files.length > 10);
    files.forEach(function (f) { assert.ok(why.includes('/live/rain-window/' + f), f + ' is named'); });
  } finally { mock.timers.reset(); g.fetch = was; }
});

// ---- Many scenes, each with its own folder, on one page
test('the files: every scene has its own folder: the same name in two of them is two files', async function () {
  await played(['a.webp'], async function (p) {
    const other = new Stock('chamber'), its = other.picture('a.webp'), one = p.load(), two = p.load(other);
    await settle();
    assert.deepEqual(p.asks.map(function (a) { return a.file; }), ['a.webp', '/live/chamber/a.webp']);
    p.at('/live/chamber/a.webp')[0].answer();
    await settle();
    assert.deepEqual([one.state, two.state, p.has('a.webp'), !!its.image], ['loading', 'in', false, true]);
    await p.run(10, function () { p.at('a.webp').forEach(function (a) { a.fail(); }); });
    assert.equal(one.state, 'failed', 'and the one that is lost takes no other with it');
    assert.ok(one.why.includes(FROM + 'a.webp') && !one.why.includes('chamber'), one.why);
  });
});

test('the files: a scene that waits its turn behind the other scenes\' files is not asked for again; once the whole page is silent it is', async function () {
  await played(['a.webp'], async function (p) {
    const others = ['chamber', 'horizon'].map(function (f) { const s = new Stock(f); s.picture('big.webp'); return s; }), all = [p.load(), p.load(others[0]), p.load(others[1])];
    await settle();
    // for half a minute only one file of another scene comes in
    await p.run(30, function () { p.at('/live/chamber/big.webp')[0].came(); });
    assert.deepEqual(p.asks.map(function (a) { return a.file; }), ['a.webp', '/live/chamber/big.webp', '/live/horizon/big.webp'], 'nothing is asked for twice');
    p.at('/live/chamber/big.webp')[0].answer();
    await p.run(12);
    assert.deepEqual([p.at('a.webp').length, p.at('/live/horizon/big.webp').length, p.at('/live/chamber/big.webp').length], [2, 2, 1], 'ten seconds of silence: what is missing is asked for again');
    p.at('a.webp')[1].answer(); p.at('/live/horizon/big.webp')[1].answer();
    await settle();
    assert.deepEqual(all.map(function (r) { return r.state; }), ['in', 'in', 'in']);
  });
});

test('the files: a file that is here and takes long to be read, behind the pictures of all the other scenes, is not fetched again', async function () {
  const read: Array<() => void> = [];
  await played(['a.webp', 'b.webp'], async function (p) {
    const r = p.load();
    await settle();
    p.asks.forEach(function (a) { a.answer(); });
    await p.run(40);
    assert.equal(p.asks.length, 2);
    read.forEach(function (go) { go(); });
    await settle();
    assert.equal(r.state, 'in');
  }, function () { return new Promise(function (yes) { read.push(function () { yes({ width: 1, height: 1 }); }); }); });
});

test('the files: one that is asked for after load() would never come in: that is an error, not an empty picture', async function () {
  await played(['a.webp'], async function (p) {
    p.load();
    assert.ok(p.stock.picture('a.webp'), 'one it has already is given');
    assert.throws(function () { p.stock.picture('late.webp'); }, /late\.webp is asked for after load/);
    assert.throws(function () { p.stock.model('late.bin.gz', function () { /* */ }); }, /late\.bin\.gz is asked for after load/);
  });
});
