// The mixer's LOW knobs, by MIDI over its USB cable: who has the bass (decks.ts: the bass swap moves the lead).
//
// The network of the decks says which channels are on the air and nothing of a knob. A Pioneer DJ mixer sends every knob as a MIDI
// control change over its USB port, once its MIDI button is lit, and only when the knob is turned: what was not touched since the
// page began to listen is not known. It is listened to, and nothing is ever sent to it.
//
// The page asks the browser for MIDI once, with the click that starts the show, and only a page of the deck bridge does. Where that was
// allowed before, it listens from the start, and nobody is asked. Not allowed, no cable, MIDI off: no knob is known, and the lead goes by the faders.

import { Decks } from './decks';

/** The numbers of the LOW knobs, and the mixer channel of each: Pioneer DJ's MIDI lists of the DJM-900NXS2 and the DJM-A9 have the same four. */
const LOW: { [control: number]: number } = { 4: 1, 9: 2, 21: 3, 82: 4 };

/** The input is a mixer whose list has these numbers. (The DJM-V10's was not to be found: its four-band EQ may have others.) */
export function known(input: string | null): boolean { return /DJM-?(900NXS2|A9)/i.test(input || ''); }

/** The LOW knob a MIDI message is about, and where it stands (0 to 127); null for any other message. Any MIDI channel: that is a setting of the mixer. */
export function lowOf(data: ArrayLike<number>): { channel: number; low: number } | null {
  return data.length === 3 && (data[0] & 0xf0) === 0xb0 && LOW[data[1]] ? { channel: LOW[data[1]], low: data[2] } : null;
}

/** What it needs of the browser. */
export interface Midi {
  requestMIDIAccess?(): Promise<MIDIAccess>;
  permissions?: { query(what: { name: PermissionName }): Promise<{ state: string }> };
}

/** Listens for the page's decks. `ask`: may the browser put its question to the user? Called with the click that starts the show; only the first call counts. */
export function openKnobs(nav: Midi, decks: Pick<Decks, 'turned' | 'unplugged'>): { ask(): void } {
  let asked = false;
  const ask = function (): void {
    if (asked || !nav.requestMIDIAccess) return;
    asked = true;
    nav.requestMIDIAccess().then(function (midi) {
      const hook = function (): void {
        let there = false;
        midi.inputs.forEach(function (i) {
          if (!known(i.name)) return;
          if (i.state === 'connected') there = true;
          i.onmidimessage = function (e) { const k = e.data && lowOf(e.data); if (k) decks.turned(k.channel, k.low); };
        });
        if (!there) decks.unplugged();
      };
      midi.onstatechange = hook;
      hook();
    }).catch(function (e) { console.warn('the mixer\'s knobs are not heard, the lead goes by the faders: ' + String(e)); });
  };
  // Allowed on an earlier day (or before a reload in the show): nobody has to be asked
  if (nav.permissions) nav.permissions.query({ name: 'midi' as PermissionName }).then(function (p) { if (p.state === 'granted') ask(); }).catch(function () { /* the click asks */ });
  return { ask };
}
