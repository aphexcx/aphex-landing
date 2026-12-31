// Where the deck bridge (bridge/) is, for every page of this site that talks to it; whether the browser lets the page reach it; and whether
// the two are of one build.
//
// The bridge runs on the Mac at the decks. The page comes from the bridge itself (http://127.0.0.1:17352/live/: then all of it is one
// server), or from https://aphex.cx, and then the bridge is another server, on the Mac the page is open on. Anywhere else there is none.
//
// Before a page of https://aphex.cx may reach a program on this Mac, Chrome asks: "aphex.cx wants to access other apps and services on this
// device". It keeps the answer for the site. The question comes with the first request, which waits until it is answered. /live/ is a public
// page, and whoever just looks at it must not be asked: so nothing is asked of this Mac before that is allowed, but when the stats are
// opened, which only the one who runs the show does. Once it is allowed, the page connects as it opens.

export interface Bridge {
  /** It serves this page. */
  own: boolean;
  /** What stands before an address of the bridge ('/local/rig.json'), and before one of its sockets ('/deck'). */
  http: string;
  ws: string;
}

const SITE = 'https://aphex.cx', PORT = '127.0.0.1:17352';

export function bridgeOf(at: { protocol: string; hostname: string; host: string }): Bridge | null {
  if (at.protocol === 'http:' && (at.hostname === '127.0.0.1' || at.hostname === 'localhost')) return { own: true, http: '', ws: 'ws://' + at.host };
  return at.protocol + '//' + at.host === SITE ? { own: false, http: 'http://' + PORT, ws: 'ws://' + PORT } : null;
}

/** Chrome's word on it: 'prompt' is not asked yet; 'unknown': a browser without such a permission, for which there is no bridge. */
export type May = 'granted' | 'prompt' | 'denied' | 'unknown';

/** Says whether the page may reach the bridge, and says it again when that changes. At once, and nobody is asked, on the bridge's own page. */
export function mayReach(bridge: Bridge, tell: (may: May) => void): void {
  if (bridge.own) { tell('granted'); return; }
  const no = function (): void { tell('unknown'); };
  if (!navigator.permissions) { no(); return; }
  navigator.permissions.query({ name: 'loopback-network' as PermissionName }).then(function (p) {
    const say = function (): void { tell(p.state); };
    p.onchange = say;
    say();
  }, no);
}

// ---- Is it up to date ----

/** What a page or a bridge was built from: the commit, and when that was made (seconds). */
export interface Build { commit: string; at: number }

/** Of the words git writes (`git log -1 --format='%H %ct'`); null: built outside a checkout. */
export function buildOf(text: unknown): Build | null {
  const m = /^([0-9a-f]{40}) (\d+)$/.exec(String(text));
  return m ? { commit: m[1], at: Number(m[2]) } : null;
}

declare const PAGE_BUILD: string; // put in by `npm run build`; the tests have none
export const PAGE: Build | null = buildOf(typeof PAGE_BUILD === 'string' ? PAGE_BUILD : '');

/** How the page stands with its bridge now: may it reach it, is it connected, and what build the bridge says it is. `unheard`: its words when it finds decks and hears nothing of what they play ('': all is well). `ask`: the stats are opened: Chrome may put its question, if it has no answer yet. */
export interface Link { may: May; open: boolean; build: Build | null; unheard: string; ask(): void }

/** The stats' bar on it: what it says, and whether that is good, can wait, or leaves the show without its decks. `host`: this page's address, which nothing shows in full screen. Null for a page that has no bridge. */
export function linkText(l: Link | null, page: Build | null, host: string): { state: 'good' | 'wait' | 'bad'; text: string } | null {
  if (!l) return null;
  const wait = function (text: string): { state: 'wait'; text: string } { return { state: 'wait', text }; }, bad = function (text: string): { state: 'bad'; text: string } { return { state: 'bad', text }; };
  if (l.may === 'prompt') return wait('NO DECKS YET: Chrome is asking if aphex.cx may "access other apps and services on this device": click Allow. No question in sight? Leave full screen (Esc) and open aphex.cx/live/?hud: it asks there');
  if (l.may === 'denied') return bad('NO DECKS: Chrome blocks the bridge. Esc out of full screen, click the icon left of aphex.cx in the address bar, then Site settings, "Apps on device": Allow. The decks then come by themselves');
  if (l.may === 'unknown') return bad('NO DECKS: only Chrome can reach the bridge from this address');
  if (!l.open) return bad('NO BRIDGE ON THIS MAC, or one too old for this page. Start it from the newest main');
  if (l.unheard) return bad(l.unheard);
  const name = function (b: Build | null): string { return b ? b.commit.slice(0, 8) : 'of an unknown build'; }, b = l.build, at = 'the page at ' + host;
  if (!b || !page) return wait('BRIDGE CONNECTED: it is ' + name(b) + ', ' + at + ' ' + name(page));
  if (b.commit === page.commit) return { state: 'good', text: 'BRIDGE CONNECTED: it and ' + at + ' are the same version, ' + name(b) };
  return wait(b.at <= page.at ? 'BRIDGE CONNECTED, BUT OLDER than ' + at + ': bridge ' + name(b) + ', page ' + name(page) + '. The show goes on; start it again from the newest main when there is time'
    : 'BRIDGE CONNECTED, BUT NEWER than ' + at + ': bridge ' + name(b) + ', page ' + name(page) + '. Reload the page (for ten minutes a reload can still bring the old one)');
}
