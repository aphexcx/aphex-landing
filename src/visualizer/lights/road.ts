// The way to the lamps: the rig file and the lights' socket of the deck bridge (bridge/README.md), on the page that the bridge itself
// serves on this Mac. Anywhere else, and where no rig is saved, there are no lights: nothing is worked out, asked or sent.
//
//   GET /local/rig.json   which lights there are and where (README, "The rig room"); read again every few seconds: he may still move one
//   socket /lights        a binary message of 512 bytes, forty times a second: the whole DMX line, channel 1 first; and once for every
//                         connection and every new rig {"t":"rest","dmx":"<512 bytes as base64>"}: what to show when the page is gone
//
// The bridge shows the newest frame, whichever page sent it. So a page that nobody sees says nothing: of two open ones only the one that is
// looked at has the lamps, and one that comes to the front again begins with its rest look.
//
// The lamps have a clock of their own: forty frames a second also while a heavy picture draws thirty. Each is worked out from what the page's last
// frame said, its beat run on by the time since. A page that stands still soon falls silent, and the bridge brings the rest look.
//
// Every time the sending begins (the page opens, is reloaded, comes to the front, finds the bridge again, or stood still for long) it begins from what the
// bridge is sending: GET /local/dmx.json, {"<channel>": <1 to 255>}. Before that is known nothing is sent (Engine.begin).

import { parseRig } from '../../rig/rig';
import { AudioFrame } from '../audio';
import { Colors } from '../scene';
import { Story } from '../story';
import { bridgeUrl } from '../story/decks';
import { Accents, stageLights } from './accents';
import { Engine, Key, Moment, RATE } from './engine';

const FILE = '/local/rig.json', LINE = '/local/dmx.json';
const READ_SEC = 5, RETRY_SEC = 1;
/** The beat is run on for so long after the page's last frame; and after so long without one nothing is sent (seconds). */
const RUN_ON = 0.1, STILL = 0.5;
/** After so long without a frame the bridge is about to leave the last one (it does after two seconds): the sending begins anew. */
const PAUSE = 1.5;
/** Where a reload finds the master level and the blackout again (sessionStorage). */
const HAND = 'aphex-lights';

/** What the lights need of the director. */
interface Show {
  readonly open: boolean;
  readonly cur: Slot;
  readonly prev: Slot | null;
}
interface Slot { readonly unseen: boolean; readonly clock: { readonly story: Readonly<Story> }; readonly frame: { readonly colors: Colors } }

/** The page as it is seen: the document. */
type Page = Pick<Document, 'hidden' | 'addEventListener'>;

export class Lights {
  private engine: Engine | null = null;
  private text = '';
  private wrong = '';
  private ws: WebSocket | null = null;
  /** The page's last frame: what it said (null: the show is not on yet), what its scenes did, and when. */
  private told: { m: Moment | null; heard: Accents['heard']; at: number } | null = null;
  private last = NaN;           // when the last frame for the lamps was
  private sent = 0;             // frames sent; and in the last whole second
  private second = { from: 0, sent: 0, rate: 0 };
  private begun = false;        // this page's frames follow on what the bridge sends
  private asked = 0;            // what it sends has been asked for: a number for each time (0: it has not)
  private times = 0;
  private rested = false;       // the rest look has been said: on this connection, of this rig, since the page came to the front

  /** `host`: the bridge's; null: this page has none. `clock`: the page's, in seconds. */
  constructor(private host: string | null, private page: Page, private clock: () => number = function () { return performance.now() / 1000; }) {
    if (host === null) return;
    setInterval(() => {
      try { this.tick(); } catch (e) { // (nothing of the lights stops the picture, and one fault is said once)
        const why = 'the lights failed: ' + (e instanceof Error ? e.message : String(e));
        if (why !== this.wrong) console.error(this.wrong = why, e);
      }
    }, 1000 / RATE);
    page.addEventListener('visibilitychange', () => { this.anew(); });
    const read = (): void => { this.read().then(function (on) { if (on) setTimeout(read, READ_SEC * 1000); }); };
    read();
  }

  /** One frame of the page: what the lamps go by until the next. */
  step(a: AudioFrame, show: Show): void {
    if (!this.engine) return;
    // While only the leaving show is on the screen, the story is its own
    const slot = show.cur.unseen && show.prev ? show.prev : show.cur;
    const m = show.open ? { story: slot.clock.story, beatPos: a.beatPos, bar: a.beatInBar + a.beatPhase, bpm: a.bpm, energy: a.intensity, colors: slot.frame.colors } : null;
    this.told = { m, heard: stageLights.heard, at: this.clock() };
  }

  /** One frame of the lamps. */
  private tick(): void {
    const e = this.engine, told = this.told, now = this.clock();
    if (!e || !told || this.page.hidden || now - told.at > STILL) return;
    if (this.begun && now - this.last > PAUSE) this.anew();
    if (!this.begun) { this.ask(); return; }
    const m = told.m && Object.assign({}, told.m, { old: Math.min(RUN_ON, now - told.at) });
    const frame = e.step(now, this.last === this.last ? now - this.last : 0, m, told.heard);
    this.last = now;
    if (this.ws && this.ws.readyState === 1) {
      if (!this.rested) { this.rested = true; this.ws.send(JSON.stringify({ t: 'rest', dmx: btoa(String.fromCharCode.apply(null, Array.from(e.rest()))) })); }
      this.ws.send(frame);
      this.sent++;
    }
    if (now - this.second.from >= 1) this.second = { from: now, sent: this.sent, rate: (this.sent - this.second.sent) / (now - this.second.from) };
  }

  /** The sending begins anew, from what the bridge sends by then. */
  private anew(): void { this.begun = this.rested = false; this.asked = 0; this.last = NaN; }

  /** Asks what the bridge sends now, and begins from there. An answer that comes after another beginning is dropped; without one it is asked again in a second. */
  private ask(): void {
    if (this.asked || !this.ws || this.ws.readyState !== 1) return;
    const mine = this.asked = ++this.times;
    fetch(LINE, { cache: 'no-store' }).then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.text(); }).then((text) => {
      if (this.asked !== mine || !this.engine) return;
      const values = JSON.parse(text) as { [channel: string]: number }, frame = new Uint8Array(512);
      for (const c of Object.keys(values)) frame[Number(c) - 1] = values[c];
      this.engine.begin(this.clock(), frame);
      this.begun = true;
    }).catch(() => { setTimeout(() => { if (this.asked === mine) this.asked = 0; }, RETRY_SEC * 1000); });
  }

  key(k: Key): void {
    const e = this.engine;
    if (!e) return;
    e.key(k);
    if (k === 'blackout' || k === 'up' || k === 'down') this.rested = false; // (what rests is as dark)
    try { sessionStorage.setItem(HAND, JSON.stringify({ blackout: e.blackout, master: e.master })); } catch (x) { /* a reload then begins at full */ }
  }

  /** What is wrong with the rig file, for the setup screen and the stats. */
  trouble(): string { return this.wrong; }
  /** The lights in a line, for the stats; empty where there are none. */
  line(): string {
    const e = this.engine;
    return !e ? '' : 'lights ' + e.plot.rig.fixtures.length + ' · ' + (this.ws && this.ws.readyState === 1 ? Math.round(this.second.rate) + ' a second' : 'NOT SENT: no bridge') + ' · master ' + Math.round(e.master * 100) + '%' +
      (e.blackout ? ' · BLACKOUT' : '') + (e.hold ? ' · HELD' : '');
  }

  /** Reads the rig file. False when this server has none to give, now or later (a bridge without lights): it is not asked again. */
  private async read(): Promise<boolean> {
    let text = '';
    try {
      const r = await fetch(FILE, { cache: 'no-store' });
      if (r.status === 404) return false;
      if (r.ok) text = await r.text();
    } catch (e) { /* the bridge is away: what was read stands */ }
    if (!text || text === this.text) return true;
    this.text = text;
    try { this.take(new Engine(parseRig(text))); this.wrong = ''; } catch (e) { this.wrong = 'rig.json cannot be used, ' + (this.engine ? 'the lights stay as they were' : 'no lights') + ': ' + (e instanceof Error ? e.message : String(e)); }
    return true;
  }

  private take(e: Engine): void {
    if (this.engine) e.follow(this.engine);
    else try {
      const was = JSON.parse(sessionStorage.getItem(HAND) || '{}');
      e.blackout = was.blackout === true;
      if (typeof was.master === 'number') e.master = Math.min(1, Math.max(0, was.master));
    } catch (x) { /* nothing was kept */ }
    this.engine = e;
    this.rested = false;
    if (e.plot.overlaps.length) console.warn('rig.json: lights that lie on one another: ' + e.plot.overlaps.join(', ') + '. A strobe or an unknown channel stays 0 all the same.');
    if (!this.ws) this.connect();
  }

  private connect(): void {
    const ws = this.ws = new WebSocket('ws://' + this.host + '/lights');
    this.anew();
    ws.onclose = () => { setTimeout(() => this.connect(), RETRY_SEC * 1000); };
  }
}

/** The page's lights: those of the bridge that serves it, or none. */
export function openLights(at: { protocol: string; hostname: string; host: string }, page: Page, clock?: () => number): Lights { return new Lights(bridgeUrl(at) ? at.host : null, page, clock); }
