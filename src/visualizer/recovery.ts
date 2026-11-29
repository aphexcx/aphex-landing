// The last resort when the page cannot show its picture: a reload, guarded so that it can never loop.
// The page first waits for the picture to come back where it stands (a lost GPU context is given back by
// the browser); only frames that have shown nothing for a while lead to a reload, each one of the hour
// after a longer wait, and none after the last. The count is kept in the tab's sessionStorage, which a
// reload keeps; a page that cannot write it does not reload at all.

/** Reloads within this long count against the next one (ms). */
export const WINDOW_MS = 60 * 60 * 1000;
/** Seconds of frames without a picture before the first, second and third reload of the hour; none after. */
export const WAITS = [10, 60, 300];
/** A page opened this soon after a recovery reload goes straight to the show: no intro (ms). */
export const FRESH_MS = 60 * 1000;

const KEY = 'aphex-live-reloads';

export interface Store { getItem(k: string): string | null; setItem(k: string, v: string): void }

/** The reloads this tab has made (epoch ms), or null when the log cannot be read. */
export function readLog(store: Store | null): number[] | null {
  try {
    if (!store) return null;
    const v = JSON.parse(store.getItem(KEY) || '[]');
    return Array.isArray(v) ? v.filter(function (x) { return typeof x === 'number' && isFinite(x); }) : [];
  } catch (e) { return null; }
}

/** Seconds of frames without a picture to wait before reloading, or null: no reload. */
export function reloadAfter(log: number[] | null, now: number): number | null {
  if (!log) return null; // the count cannot be kept: never reload
  const n = log.filter(function (t) { return t <= now && now - t < WINDOW_MS; }).length;
  return n < WAITS.length ? WAITS[n] : null;
}

/** Counts a reload about to be made; false when it could not be counted (then do not reload). */
export function countReload(store: Store | null, log: number[], now: number): boolean {
  try {
    if (!store) return false;
    const next = log.filter(function (t) { return t <= now && now - t < WINDOW_MS; }).concat([now]);
    store.setItem(KEY, JSON.stringify(next));
    const back = readLog(store);
    return !!back && back.length === next.length;
  } catch (e) { return false; }
}

/** This page was opened by a recovery reload a moment ago: it goes straight to the picture. */
export function cameBack(log: number[] | null, now: number): boolean {
  return !!log && log.some(function (t) { return t <= now && now - t < FRESH_MS; });
}
