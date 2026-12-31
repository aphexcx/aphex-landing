// Where the rig is kept. Where the page has a server on this Mac that it may reach (bridge.ts), it is a file there; anywhere else it
// stays in this browser. Both hold the same text (rig.ts), and neither ever throws away a rig it cannot read.

import { Bridge, May, mayReach } from '../bridge';
import { Line, Values } from './dmx';

/** What is kept, as text (null: nothing yet), and a way to keep a new one. `line`: the DMX line there, where there is one; `mayLight`: this page may light a light on it. `ceiling`: the ceiling file there (ceiling.ts), which this page only reads; null: there is none. */
export interface Store { where: string; line: Line | null; mayLight: boolean; read(): Promise<string | null>; write(text: string): Promise<void>; ceiling(): Promise<string | null> }

const FILE = '/local/rig.json';
const LINE = '/local/dmx.json';
const CEILING = '/local/ceiling.json';
const KEY = 'aphex-rig';

function file(at: string, mayLight: boolean): Store {
  return {
    where: 'on this Mac',
    line: line(at),
    mayLight,
    read: async function () {
      const r = await fetch(at + FILE, { cache: 'no-store' });
      if (r.status === 204) return null;
      if (!r.ok) throw new Error('the server answered ' + r.status);
      return r.text();
    },
    write: async function (text) {
      const r = await fetch(at + FILE, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: text });
      if (!r.ok) throw new Error(await r.text() || 'the server answered ' + r.status);
    },
    ceiling: async function () {
      const r = await fetch(at + CEILING, { cache: 'no-store' });
      if (r.status === 204 || r.status === 404) return null;
      if (!r.ok) throw new Error('the server answered ' + r.status);
      return r.text();
    },
  };
}

export function browser(at: Pick<Storage, 'getItem' | 'setItem'>, bad: (text: string) => boolean): Store {
  return {
    where: 'in this browser',
    line: null,
    mayLight: false,
    read: async function () { return at.getItem(KEY); },
    write: async function (text) {
      const was = at.getItem(KEY);
      if (was !== null && was !== text) at.setItem(KEY + (bad(was) ? '-unreadable' : '-before'), was);
      at.setItem(KEY, text);
    },
    ceiling: async function () { return null; },
  };
}

/** The Mac's own file where the page has a server that has it (it answers 204 while there is none) and may reach it, else the browser. (On aphex.cx it is the show's page that raises Chrome's question, not this one.) In a show the lights are the show's, and its server takes no values from anybody else (405): that is asked once, with nothing in it, which no server takes for values. */
export async function findStore(bad: (text: string) => boolean, bridge: Bridge | null): Promise<Store> {
  if (bridge && await new Promise<May>(function (say) { mayReach(bridge, say); }) === 'granted') try {
    const at = bridge.http, r = await fetch(at + FILE, { cache: 'no-store' });
    if (r.status === 204 || r.ok && /json/.test(r.headers.get('content-type') || '')) return file(at, (await fetch(at + LINE, { method: 'PUT', body: '' })).status === 400);
  } catch (e) { /* no server there at all */ }
  return browser(localStorage, bad);
}

/** The values on the DMX line, from the same server; only there. */
function line(at: string): Line {
  return {
    read: async function () {
      const r = await fetch(at + LINE, { cache: 'no-store' });
      if (r.status === 204) return {};
      if (!r.ok) throw new Error('the server answered ' + r.status);
      return await r.json() as Values;
    },
    write: async function (values, last) {
      const r = await fetch(at + LINE, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(values), keepalive: last });
      if (!r.ok) throw new Error(await r.text() || 'the server answered ' + r.status);
    },
  };
}
