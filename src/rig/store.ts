// Where the rig is kept. Served by the small server on the Mac at the lights, it is a file there; anywhere else it stays in
// this browser. Both hold the same text (rig.ts), and neither ever throws away a rig it cannot read.

import { Line, Values } from './dmx';

/** What is kept, as text (null: nothing yet), and a way to keep a new one. `line`: the DMX line there, where there is one; `mayLight`: this page may light a light on it. `ceiling`: the ceiling file there (ceiling.ts), which this page only reads; null: there is none. */
export interface Store { where: string; line: Line | null; mayLight: boolean; read(): Promise<string | null>; write(text: string): Promise<void>; ceiling(): Promise<string | null> }

const FILE = '/local/rig.json';
const LINE = '/local/dmx.json';
const CEILING = '/local/ceiling.json';
const KEY = 'aphex-rig';

function file(mayLight: boolean): Store {
  return {
    where: 'on this Mac',
    line,
    mayLight,
    read: async function () {
      const r = await fetch(FILE, { cache: 'no-store' });
      if (r.status === 204) return null;
      if (!r.ok) throw new Error('the server answered ' + r.status);
      return r.text();
    },
    write: async function (text) {
      const r = await fetch(FILE, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: text });
      if (!r.ok) throw new Error(await r.text() || 'the server answered ' + r.status);
    },
    ceiling: async function () {
      const r = await fetch(CEILING, { cache: 'no-store' });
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

/** The Mac's own file when the page comes from the server that has it (it answers 204 while there is none), else the browser. In a show the lights are the show's, and its server takes no values from anybody else (405): that is asked once, with nothing in it, which no server takes for values. */
export async function findStore(bad: (text: string) => boolean): Promise<Store> {
  try {
    const r = await fetch(FILE, { cache: 'no-store' });
    if (r.status === 204 || r.ok && /json/.test(r.headers.get('content-type') || '')) return file((await fetch(LINE, { method: 'PUT', body: '' })).status === 400);
  } catch (e) { /* no server there at all */ }
  return browser(localStorage, bad);
}

/** The values on the DMX line, from the same server; only there. */
export const line: Line = {
  read: async function () {
    const r = await fetch(LINE, { cache: 'no-store' });
    if (r.status === 204) return {};
    if (!r.ok) throw new Error('the server answered ' + r.status);
    return await r.json() as Values;
  },
  write: async function (values, last) {
    const r = await fetch(LINE, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(values), keepalive: last });
    if (!r.ok) throw new Error(await r.text() || 'the server answered ' + r.status);
  },
};
