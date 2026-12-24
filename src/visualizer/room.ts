// Hears a reverberant room, and the kick in it. Far from the speakers a room's tail fills the bass between the kicks:
// a kick no longer jumps out of it as the detector (audio.ts) asks, and the show would rest through the groove. The
// bass still swells and sinks with the beat, over many beats, at its full level, where a breakdown's bass seldom does.
//
// On a dry signal (a line, or the microphone beside the speakers) this says nothing: there a held bass under a
// sidechain pulses with the beat too, and is a breakdown.

const FALL_SEC = 0.1;      // a fall of the highs is counted from their loudest in the last tenth of a second
const FALL_HOPS = 4;       // on their mean over this many hops
const FALL_DB = 6;         // a dry hat or click falls further than this in that time, a room's tail does not let it
const FALLS_DRY = 0.01;    // the share of the time they are that far fallen: 0.03 and more on a dry track, under this in a room
const FALLS_SEC = 300;     // over the last five minutes: a room does not change, and a long breakdown has no hats to tell by
const FALLS_FIRST = 90;    // s of highs before it says anything: a dry track can open on a pad, with nothing to fall
const HEARD_DB = 20;       // counted only while the highs are this near their loud level: silence has no falls either
const PULSE_SEC = 4;       // the bass's swell with the beat is read over about this long
const PULSE_DB = 1;        // and is this deep (the amplitude of its once-a-beat part)
const LEVEL = 0.7;         // the bass at this share of the room's loud level: the groove's, not a breakdown's
/** The beats it may swell with (Hz: 85 to 170 BPM). The beat clock's own can be wrong for minutes after a breakdown in a room. */
const TEMPOS: readonly number[] = Array.from({ length: 24 }, function (_, i) { return (85 + i * 85 / 23) / 60; });

function dB(e: number): number { return 10 * Math.log10(e + 1e-10); }

export class RoomPulse {
  private last: number[] = [];   // the highs' last hops (mean square)
  private tops: number[] = [];   // their means of the last FALL_SEC (dB)
  private heard = 0;             // s of highs heard
  private falls = 0;             // the share of them far fallen
  private t = 0;
  private mean = NaN;            // the bass's mean level (dB)
  private c = TEMPOS.map(function () { return 0; });
  private s = TEMPOS.map(function () { return 0; }); // its part at each tempo

  /** One hop: its length (s), the bass's and the highs' energy, the highs' loud level. */
  hop(dt: number, eB: number, eH: number, highRef: number): void {
    this.last.push(eH);
    if (this.last.length > FALL_HOPS) this.last.shift();
    let sum = 0;
    for (const e of this.last) sum += e;
    const now = dB(sum / this.last.length);
    this.tops.push(now);
    if (this.tops.length > Math.round(FALL_SEC / dt)) this.tops.shift();
    const top = Math.max(...this.tops);
    if (top > dB(highRef) - HEARD_DB) {
      this.heard += dt;
      this.falls += dt / Math.min(this.heard, FALLS_SEC) * ((top - now > FALL_DB ? 1 : 0) - this.falls);
    }

    this.t += dt;
    const k = 1 - Math.exp(-dt / PULSE_SEC), level = dB(eB);
    this.mean = this.mean === this.mean ? this.mean + k * (level - this.mean) : level;
    for (let i = 0; i < TEMPOS.length; i++) {
      const a = 2 * Math.PI * TEMPOS[i] * this.t;
      this.c[i] += k * ((level - this.mean) * Math.cos(a) - this.c[i]);
      this.s[i] += k * ((level - this.mean) * Math.sin(a) - this.s[i]);
    }
  }

  /** The sound broke off: the bass's swell is read anew. The room is the same. */
  broke(): void {
    this.last = [];
    this.tops = [];
    this.mean = NaN;
    this.c.fill(0);
    this.s.fill(0);
  }

  /** Whether the sound comes with a room's tail. */
  get reverberant(): boolean { return this.heard > FALLS_FIRST && this.falls < FALLS_DRY; }

  /** How deep the bass swells with a beat (dB). */
  get swell(): number {
    let most = 0;
    for (let i = 0; i < TEMPOS.length; i++) most = Math.max(most, this.c[i] * this.c[i] + this.s[i] * this.s[i]);
    return 2 * Math.sqrt(most);
  }

  /** Whether the kick is in although no kick stands out: in a room, a full bass (`level` of the loud level) that swells with a beat. */
  kick(level: number): boolean { return this.reverberant && level > LEVEL && this.swell > PULSE_DB; }
}
