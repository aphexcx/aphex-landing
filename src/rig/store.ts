// Where the rig is kept. Served by the small server on the Mac at the lights, it is a file there; anywhere else it stays in
// this browser. Both hold the same text (rig.ts), and neither ever throws away a rig it cannot read.

/** What is kept, as text (null: nothing yet), and a way to keep a new one. */
export interface Store { where: string; read(): Promise<string | null>; write(text: string): Promise<void> }

const FILE = '/local/rig.json';
const KEY = 'aphex-rig';

function file(): Store {
  return {
    where: 'on this Mac',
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
  };
}

export function browser(at: Pick<Storage, 'getItem' | 'setItem'>, bad: (text: string) => boolean): Store {
  return {
    where: 'in this browser',
    read: async function () { return at.getItem(KEY); },
    write: async function (text) {
      const was = at.getItem(KEY);
      if (was !== null && was !== text) at.setItem(KEY + (bad(was) ? '-unreadable' : '-before'), was);
      at.setItem(KEY, text);
    },
  };
}

/** The Mac's own file when the page comes from the server that has it (it answers 204 while there is none), else the browser. */
export async function findStore(bad: (text: string) => boolean): Promise<Store> {
  try {
    const r = await fetch(FILE, { cache: 'no-store' });
    if (r.status === 204 || r.ok && /json/.test(r.headers.get('content-type') || '')) return file();
  } catch (e) { /* no server there at all */ }
  return browser(localStorage, bad);
}
