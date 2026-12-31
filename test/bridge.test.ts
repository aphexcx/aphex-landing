// Where the deck bridge is, for every page of the site; what Chrome lets a page of https://aphex.cx do; and what the stats say of it.

import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { Bridge, bridgeOf, Build, buildOf, Link, linkText, May } from '../src/bridge';
import { defaultRig, rigText } from '../src/rig/rig';
import { findStore } from '../src/rig/store';
import { AudioEngine, AudioFrame } from '../src/visualizer/audio';
import { Lights, openLights } from '../src/visualizer/lights/road';
import { openDecks } from '../src/visualizer/story/rehearse';
import { decode } from '../src/visualizer/story/decks';

type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

test('the bridge is the page\'s own server on this Mac, and 127.0.0.1:17352 for https://aphex.cx, letter for letter; nowhere else is there one', function () {
  const own = function (host: string): Bridge { return { own: true, http: '', ws: 'ws://' + host }; }, site: Bridge = { own: false, http: 'http://127.0.0.1:17352', ws: 'ws://127.0.0.1:17352' };
  const table: [string, Bridge | null][] = [
    ['http://127.0.0.1:17352/live/', own('127.0.0.1:17352')],
    ['http://localhost:17352/live/', own('localhost:17352')],
    ['http://localhost:8080/live/rig/', own('localhost:8080')],
    ['https://aphex.cx/live/', site],
    ['https://aphex.cx:443/live/?hud', site],
    ['http://aphex.cx/live/', null],
    ['https://www.aphex.cx/live/', null],
    ['https://aphex.cx:8443/live/', null],
    ['https://aphex.cx.evil.example/live/', null],
    ['https://aphexcorp.github.io/aphex.cx/live/', null],
    ['https://127.0.0.1:17352/live/', null],
    ['http://127.0.0.1.evil.example/live/', null],
    ['http://192.168.4.3:17352/live/', null],
    ['file:///live/index.html', null],
  ];
  for (const [href, is] of table) assert.deepEqual(bridgeOf(new URL(href)), is, href);
});

test('no file of the page names one of the bridge\'s addresses without asking bridge.ts where it is', function () {
  const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter(function (f) { return f.endsWith('.ts') && f !== 'bridge.ts'; });
  assert.ok(files.length > 50);
  const code = function (f: string): string { return readFileSync(join('src', f), 'utf8').split('\n').filter(function (l) { return !/^\s*(\/\/|\*|\/\*)/.test(l); }).join('\n'); };
  assert.deepEqual(files.filter(function (f) { return /\b17352\b|127\.0\.0\.1|localhost\b|wss?:\/\//.test(code(f)); }), []);
  assert.deepEqual(files.filter(function (f) { return /'\/local\/|'\/deck'|'\/lights'/.test(code(f)); }).sort(), ['rig/store.ts', 'visualizer/lights/road.ts', 'visualizer/story/decks.ts']);
});

// ---- A page as it opens ----

/** Chrome's word on aphex.cx reaching this Mac, in a test's hand; null: a browser that knows no such permission. */
class Permission {
  private told: { state: May; onchange: (() => void) | null }[] = []; // every question for it gets an answer of its own, as from Chrome
  constructor(public state: May | null) {}
  query(): unknown { const p = { state: this.state!, onchange: null }; this.told.push(p); return p; }
  change(to: May): void { this.state = to; for (const p of this.told) { p.state = to; if (p.onchange) p.onchange(); } }
}

/** Opens the page's decks, its lights and the rig room at an address, with the bridge's answers, and writes down all that is asked, in order. */
async function opens(href: string, permission: Permission, run: (h: { asked: string[]; sockets: Any[]; link: Link | null; settle: () => Promise<void>; second: () => Promise<void>; lamps: () => Promise<void> }) => Promise<void>, room = false, stats = false): Promise<void> {
  const g = globalThis as Any, had = ['location', 'navigator', 'window', 'fetch', 'WebSocket', 'setTimeout', 'setInterval', 'sessionStorage', 'localStorage'].map(function (k) { return [k, Object.getOwnPropertyDescriptor(g, k)] as const; });
  const asked: string[] = [], sockets: Any[] = [], waits: (() => void)[] = [], beats: (() => void)[] = [];
  const settle = async function (): Promise<void> { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  const put = function (k: string, value: unknown): void { Object.defineProperty(g, k, { value, configurable: true, writable: true }); };
  put('location', new URL(href));
  put('window', { addEventListener: function () { /* */ } });
  put('navigator', { permissions: { query: async function (what: { name: string }) {
    asked.push('may ' + what.name);
    if (permission.state === null) throw new TypeError('not a valid enum value of type PermissionName');
    return permission.query();
  } } });
  put('fetch', async function (url: string, o?: { method?: string; cache?: string; body?: string }) {
    asked.push((o && o.method || 'GET') + ' ' + url + (o && o.cache ? ' ' + o.cache : ''));
    if (o && o.method === 'PUT') return new Response('', { status: 405 });
    return url.endsWith('/local/rig.json') ? new Response(rigText(defaultRig()), { headers: { 'content-type': 'application/json' } }) : url.endsWith('/local/ceiling.json') ? new Response(null, { status: 204 }) : new Response('{}');
  });
  put('WebSocket', class { readyState = 0; constructor(public url: string) { asked.push(url); sockets.push(this); } send(): void { /* */ } });
  put('setTimeout', function (fn: () => void) { waits.push(fn); return 0; });
  put('setInterval', function (fn: () => void) { beats.push(fn); return 0; });
  put('sessionStorage', { getItem: function () { return null; }, setItem: function () { /* */ } });
  put('localStorage', { getItem: function () { return null; }, setItem: function () { /* */ } });
  try {
    let link: Link | null = null, lights: Lights | null = null;
    if (room) await findStore(function () { return false; }, bridgeOf(g.location));
    else {
      link = openDecks(new URL(href).searchParams, { useSource: function () { /* */ } } as unknown as AudioEngine).link;
      if (stats && link) link.ask(); // before Chrome's word is here
      lights = openLights(g.location, { hidden: false, addEventListener: function () { /* */ } } as unknown as Document);
    }
    await settle();
    await run({
      asked, sockets, link, settle, second: async function () { for (const w of waits.splice(0)) w(); await settle(); },
      /** The lights' socket opens, the page draws a frame, and the first one for the lamps is due. */
      lamps: async function () {
        for (const s of sockets) if (s.url.endsWith('/lights')) s.readyState = 1;
        lights!.step({} as AudioFrame, { open: false, cur: { unseen: false }, prev: null } as never, null);
        for (const b of beats) b();
        await settle();
      },
    });
  } finally { for (const [k, d] of had) if (d) Object.defineProperty(g, k, d); else delete g[k]; }
}
const HERE = 'http://127.0.0.1:17352', WS = 'ws://127.0.0.1:17352';

test('the bridge\'s own page asks for what it always has, in the same words and order, and asks Chrome for nothing', async function () {
  await opens(HERE + '/live/', new Permission('denied'), async function (h) {
    assert.deepEqual(h.asked, [WS + '/deck', 'GET /local/rig.json no-store', 'GET /local/ceiling.json no-store', WS + '/lights']);
    h.asked.length = 0;
    h.sockets[0].onopen();
    await h.settle();
    assert.deepEqual(h.asked, ['GET /local/pairing.json no-store', 'GET /local/corrections.json no-store']);
    h.asked.length = 0;
    await h.lamps();
    assert.deepEqual(h.asked, ['GET /local/dmx.json no-store']);
    h.asked.length = 0;
    h.sockets[0].onclose();
    await h.second(); // the lights' files are read again every two seconds, and a socket that closed is opened again
    assert.deepEqual(h.asked.sort(), ['GET /local/ceiling.json no-store', 'GET /local/rig.json no-store', WS + '/deck']);
  });
  await opens(HERE + '/live/rig/', new Permission('denied'), async function (h) { assert.deepEqual(h.asked, ['GET /local/rig.json no-store', 'PUT /local/dmx.json']); }, true);
});

test('https://aphex.cx, allowed: the same seven, on this Mac', async function () {
  const at = function (x: string): string { return x.replace(' /', ' ' + HERE + '/'); };
  await opens('https://aphex.cx/live/', new Permission('granted'), async function (h) {
    assert.deepEqual(h.asked.filter(function (x) { return !/^may/.test(x); }).sort(), [at('GET /local/ceiling.json no-store'), at('GET /local/rig.json no-store'), WS + '/deck', WS + '/lights'].sort());
    h.asked.length = 0;
    h.sockets.filter(function (s) { return s.url === WS + '/deck'; })[0].onopen();
    await h.settle();
    assert.deepEqual(h.asked, [at('GET /local/pairing.json no-store'), at('GET /local/corrections.json no-store')]);
    h.asked.length = 0;
    await h.lamps();
    assert.deepEqual(h.asked, [at('GET /local/dmx.json no-store')]);
  });
  await opens('https://aphex.cx/live/rig/', new Permission('granted'), async function (h) { assert.deepEqual(h.asked, ['may loopback-network', at('GET /local/rig.json no-store'), at('PUT /local/dmx.json')]); }, true);
});

test('https://aphex.cx, not asked yet: a visitor is asked nothing; the stats raise Chrome\'s question with one socket, and the rest waits for Allow', async function () {
  const rest = ['GET ' + HERE + '/local/ceiling.json no-store', 'GET ' + HERE + '/local/rig.json no-store', WS + '/lights'];
  const to = function (h: { asked: string[] }): string[] { return h.asked.splice(0).filter(function (x) { return !/^may/.test(x); }).sort(); };
  await opens('https://aphex.cx/live/', new Permission('prompt'), async function (h) { await h.second(); assert.deepEqual(to(h), []); });
  const chrome = new Permission('prompt');
  await opens('https://aphex.cx/live/', chrome, async function (h) {
    h.link!.ask();
    h.link!.ask(); // (the key pressed again, while the question stands)
    await h.settle();
    assert.deepEqual(to(h), [WS + '/deck']);
    h.sockets[0].onclose(); // the X of the question: it does not come back by itself, but with the stats
    await h.second(); await h.second();
    assert.deepEqual(to(h), []);
    h.link!.ask();
    assert.deepEqual(to(h), [WS + '/deck']);
    chrome.change('granted'); // Allow: the socket that waits goes on, and there is no second
    await h.settle();
    assert.deepEqual(to(h), rest);
    h.sockets[1].onclose();
    await h.second();
    assert.equal(to(h).filter(function (x) { return x === WS + '/deck'; }).length, 1, 'and from now on a socket that closed is opened again');
  });
  await opens('https://aphex.cx/live/?hud', new Permission('prompt'), async function (h) { assert.deepEqual(to(h), [WS + '/deck']); }, false, true);
  const settings = new Permission('prompt');
  await opens('https://aphex.cx/live/', settings, async function (h) { settings.change('granted'); await h.settle(); assert.deepEqual(to(h), [WS + '/deck'].concat(rest).sort()); });
  await opens('https://aphex.cx/live/rig/', new Permission('prompt'), async function (h) { assert.deepEqual(to(h), []); }, true);
});

test('the page: the stats raise the question as they are opened, by their key or by ?hud', function () {
  const main = readFileSync('src/visualizer/main.ts', 'utf8');
  assert.match(main, /const opened = function \(\): void \{ if \(stats\.on && link\) link\.ask\(\); \};[^\n]*\n\s*opened\(\);/);
  assert.match(main, /if \(a === 'hud'\) \{ stats\.key\(\); opened\(\); return; \}/);
  assert.equal(main.split('link.ask()').length, 2, 'nowhere else');
});

test('https://aphex.cx, blocked, or in a browser that knows no such permission: nothing is asked of this Mac, until it is allowed', async function () {
  for (const state of ['denied', null] as const) {
    const chrome = new Permission(state);
    await opens('https://aphex.cx/live/', chrome, async function (h) {
      await h.second();
      assert.deepEqual(h.asked.filter(function (x) { return !/^may/.test(x); }), []);
      assert.equal(h.link!.may, state === null ? 'unknown' : 'denied');
      if (state === null) return;
      chrome.change('granted');
      await h.settle();
      assert.ok(h.asked.indexOf(WS + '/deck') >= 0 && h.asked.indexOf(WS + '/lights') >= 0);
    });
    await opens('https://aphex.cx/live/rig/', new Permission(state), async function (h) { assert.deepEqual(h.asked, ['may loopback-network']); }, true);
  }
});

test('a page anywhere else asks for nothing', async function () {
  for (const href of ['http://aphex.cx/live/', 'https://preview.example/live/']) await opens(href, new Permission('granted'), async function (h) { assert.deepEqual(h.asked, []); assert.equal(h.link, null); });
});

// The drum loop is the show without a deck, and so without the decks' three addresses. The lamps play to it: on the bridge's own page they always have
test('the drum loop has the lights and no deck, on both pages alike; on aphex.cx only once the page may reach the bridge, and it never raises the question', async function () {
  for (const [href, http] of [[HERE + '/live/?demo', ''], ['https://aphex.cx/live/?demo', HERE]]) await opens(href, new Permission('granted'), async function (h) {
    await h.lamps();
    assert.deepEqual(h.asked.filter(function (x) { return !/^may/.test(x); }), ['GET ' + http + '/local/rig.json no-store', 'GET ' + http + '/local/ceiling.json no-store', WS + '/lights', 'GET ' + http + '/local/dmx.json no-store']);
    assert.equal(h.link, null);
  });
  for (const state of ['prompt', 'denied', null] as const) await opens('https://aphex.cx/live/?demo', new Permission(state), async function (h) {
    await h.lamps(); await h.second();
    assert.deepEqual([h.asked.filter(function (x) { return !/^may/.test(x); }), h.link], [[], null]);
  });
  assert.match(readFileSync('src/visualizer/main.ts', 'utf8'), /\n  const lights = openLights\(location, document\);\n/, 'whatever the options say');
});

// ---- Is it up to date ----

const OLD: Build = { commit: '1111aaaa' + '0'.repeat(32), at: 1000 }, NEW: Build = { commit: '2222bbbb' + '0'.repeat(32), at: 2000 };

test('a build is a commit and its time, as git writes them; anything else is none', function () {
  assert.deepEqual(buildOf(OLD.commit + ' 1000'), OLD);
  for (const x of ['', ' ', undefined, null, 7, 'main 1000', OLD.commit, OLD.commit + ' soon', OLD.commit + ' 1000 x']) assert.equal(buildOf(x), null, String(x));
});

test('the bridge\'s first message names its build; a page from before it was told skips it', function () {
  assert.deepEqual(decode(JSON.stringify({ t: 'build', build: OLD.commit + ' 1000' })), { t: 'build', build: OLD.commit + ' 1000' });
});

test('that the decks are found and not heard is a message of its own, which a page from before it skips', function () {
  assert.deepEqual(decode(JSON.stringify({ t: 'unheard', say: 'why' })), { t: 'unheard', say: 'why' });
  assert.equal(decode(JSON.stringify({ t: 'something newer', say: 'why' })), null);
});

test('the page keeps the bridge\'s words on decks that are not heard until it takes them back or is gone', async function () {
  await opens('https://aphex.cx/live/', new Permission('granted'), async function (h) {
    const link = h.link!, deck = h.sockets.filter(function (s) { return s.url === WS + '/deck'; })[0];
    const says = async function (say: string | null): Promise<string> { deck.onmessage({ data: JSON.stringify({ t: 'unheard', say }) }); await h.settle(); return link.unheard; };
    assert.equal(link.unheard, '');
    deck.onopen();
    assert.equal(await says('NOT HEARD: do this'), 'NOT HEARD: do this');
    assert.equal(await says(null), '');
    await says('NOT HEARD: do this');
    deck.onclose();
    assert.equal(link.unheard, '');
  });
});

test('the stats say whether the bridge is up to date, or why there is none and what to click', function () {
  const link = function (o: Partial<Link>): Link { return Object.assign({ may: 'granted', open: true, build: OLD, unheard: '', ask: function () { /* */ } }, o) as Link; };
  const table: [Link | null, Build | null, string, RegExp | string][] = [
    [link({}), OLD, 'good', 'BRIDGE CONNECTED: it and the page at aphex.cx are the same version, 1111aaaa'],
    [link({}), NEW, 'wait', 'BRIDGE CONNECTED, BUT OLDER than the page at aphex.cx: bridge 1111aaaa, page 2222bbbb. The show goes on; start it again from the newest main when there is time'],
    [link({ build: NEW }), OLD, 'wait', 'BRIDGE CONNECTED, BUT NEWER than the page at aphex.cx: bridge 2222bbbb, page 1111aaaa. Reload the page (for ten minutes a reload can still bring the old one)'],
    [link({ build: null }), NEW, 'wait', 'BRIDGE CONNECTED: it is of an unknown build, the page at aphex.cx 2222bbbb'],
    [link({}), null, 'wait', 'BRIDGE CONNECTED: it is 1111aaaa, the page at aphex.cx of an unknown build'],
    [link({ unheard: 'DECKS FOUND BUT NOT HEARD: do this' }), OLD, 'bad', 'DECKS FOUND BUT NOT HEARD: do this'],
    [link({ unheard: 'DECKS FOUND BUT NOT HEARD: do this' }), NEW, 'bad', 'DECKS FOUND BUT NOT HEARD: do this'],
    [link({ open: false, build: null }), NEW, 'bad', /^NO BRIDGE ON THIS MAC.*Start it/],
    [link({ open: false, build: null, may: 'prompt' }), NEW, 'wait', /^NO DECKS YET: Chrome is asking.*click Allow\..*aphex\.cx\/live\/\?hud/],
    [link({ open: false, build: null, may: 'denied' }), NEW, 'bad', /^NO DECKS: Chrome blocks.*Site settings.*Apps on device.*Allow/],
    [link({ open: false, build: null, may: 'unknown' }), NEW, 'bad', /^NO DECKS: only Chrome/],
  ];
  assert.equal(linkText(null, NEW, 'aphex.cx'), null);
  for (const [l, page, state, says] of table) {
    const got = linkText(l, page, 'aphex.cx')!;
    assert.equal(got.state, state);
    if (typeof says === 'string') assert.equal(got.text, says); else assert.match(got.text, says);
  }
  assert.match(linkText(link({}), OLD, '127.0.0.1:17352')!.text, /the page at 127\.0\.0\.1:17352 are/, 'and which page it is: in full screen nothing else says it');
});

test('the stats have a bar for it, between the decks and the small lines, with a colour for each of its three states', function () {
  const page = readFileSync('live/index.html', 'utf8');
  assert.match(page, /<div id="decks"><\/div><div id="hud-bridge"><\/div><div id="hud">/);
  for (const rule of ['#hud-bridge:empty { display: none; }', '#hud-bridge.good {', '#hud-bridge.wait {']) assert.ok(page.includes(rule), rule);
});

test('the socket tells the page the bridge\'s build, and a socket that closes takes it back', async function () {
  await opens('https://aphex.cx/live/', new Permission('granted'), async function (h) {
    const link = h.link!, deck = h.sockets.filter(function (s) { return s.url === WS + '/deck'; })[0];
    assert.deepEqual([link.may, link.open, link.build], ['granted', false, null]);
    deck.onopen();
    deck.onmessage({ data: JSON.stringify({ t: 'build', build: OLD.commit + ' 1000' }) });
    await h.settle();
    assert.deepEqual([link.may, link.open, link.build], ['granted', true, OLD]);
    deck.onclose();
    assert.deepEqual([link.may, link.open, link.build], ['granted', false, null]);
  });
});
