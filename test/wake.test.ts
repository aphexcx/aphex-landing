// The wake lock, against a fake of the Screen Wake Lock API.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Sentinel, Wake } from '../src/visualizer/wake';

class FakeSentinel implements Sentinel {
  released = false;
  private fns: Array<() => void> = [];
  addEventListener(_t: 'release', fn: () => void): void { this.fns.push(fn); }
  release(): void { if (this.released) return; this.released = true; this.fns.forEach(function (f) { f(); }); }
}

class FakeApi {
  requests = 0;
  /** Sentinels granted and not yet let go. */
  live: FakeSentinel[] = [];
  answer: 'grant' | 'refuse' | 'wait' = 'grant';
  private waiting: Array<() => void> = [];
  request(_t: 'screen'): Promise<Sentinel> {
    this.requests++;
    const self = this;
    if (this.answer === 'refuse') return Promise.reject(new Error('NotAllowedError'));
    return new Promise(function (resolve) {
      const grant = function (): void { const s = new FakeSentinel(); self.live.push(s); resolve(s); };
      if (self.answer === 'wait') self.waiting.push(grant); else grant();
    });
  }
  /** The system lets the lock go (a power setting, the tab hiding). */
  drop(): void { const s = this.live.shift(); if (s) s.release(); }
  grantWaiting(): void { const w = this.waiting; this.waiting = []; w.forEach(function (g) { g(); }); }
}

const tick = function (): Promise<void> { return new Promise(function (r) { setTimeout(r, 0); }); };

interface Row {
  name: string;
  act: (w: Wake, api: FakeApi, page: { visible: boolean }) => Promise<void>;
  requests: number;
  live: number;
  state: 'held' | 'pending' | 'none';
}

const ROWS: Row[] = [
  {
    name: 'load: one request, one sentinel',
    act: async function (w) { w.keep(); await tick(); },
    requests: 1, live: 1, state: 'held',
  },
  {
    name: 'the minute timer, a return to the page and clicks while held: no second request',
    act: async function (w) { w.keep(); await tick(); for (let i = 0; i < 10; i++) { w.keep(); await tick(); } },
    requests: 1, live: 1, state: 'held',
  },
  {
    name: 'calls while the request is on its way: no second request',
    act: async function (w, api) { api.answer = 'wait'; w.keep(); w.keep(); await tick(); w.keep(); api.grantWaiting(); await tick(); w.keep(); await tick(); },
    requests: 1, live: 1, state: 'held',
  },
  {
    name: 'the system lets go while the page is visible: taken again at once',
    act: async function (w, api) { w.keep(); await tick(); api.drop(); await tick(); },
    requests: 2, live: 1, state: 'held',
  },
  {
    name: 'let go again and again while visible: always one held',
    act: async function (w, api) { w.keep(); await tick(); for (let i = 0; i < 5; i++) { api.drop(); await tick(); } },
    requests: 6, live: 1, state: 'held',
  },
  {
    name: 'let go because the page hid: nothing asked while hidden, taken again when it shows',
    act: async function (w, api, page) {
      w.keep(); await tick();
      page.visible = false; api.drop(); await tick(); w.keep(); await tick();
      assert.equal(api.requests, 1, 'no request while hidden');
      page.visible = true; w.keep(); await tick();
    },
    requests: 2, live: 1, state: 'held',
  },
  {
    name: 'refused: the next call asks again, and holds when granted',
    act: async function (w, api) { api.answer = 'refuse'; w.keep(); await tick(); assert.equal(w.state, 'none'); api.answer = 'grant'; w.keep(); await tick(); },
    requests: 2, live: 1, state: 'held',
  },
  {
    name: 'granted after the page hid: let go of, and asked again when it shows',
    act: async function (w, api, page) {
      api.answer = 'wait'; w.keep(); await tick();
      page.visible = false; api.grantWaiting(); // granted as the page hides: the browser lets it go at once
      await tick();
      api.answer = 'grant'; page.visible = true; w.keep(); await tick();
    },
    requests: 2, live: 1, state: 'held',
  },
];

for (const row of ROWS) {
  test('wake lock: ' + row.name, async function () {
    const api = new FakeApi();
    const page = { visible: true };
    const w = new Wake(api, function () { return page.visible; });
    // a sentinel granted while hidden comes back already let go, as the browser does
    const req = api.request.bind(api);
    api.request = function (t) { return req(t).then(function (s) { if (!page.visible) (s as FakeSentinel).release(); return s; }); };
    await row.act(w, api, page);
    assert.equal(api.requests, row.requests, 'requests');
    assert.equal(api.live.filter(function (s) { return !s.released; }).length, row.live, 'sentinels held');
    assert.equal(w.state, row.state);
  });
}

test('wake lock: no API (an older browser): nothing happens', function () {
  const w = new Wake(undefined, function () { return true; });
  w.keep();
  assert.equal(w.state, 'none');
});
