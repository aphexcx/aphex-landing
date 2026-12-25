// Hears a reverberant room, and the kick in it. Far from the speakers a room's tail fills the bass between the kicks:
// a kick no longer jumps out of it as the detector (audio.ts) asks, and the show would rest through the groove. The
// bass still swells and sinks with the beat, over many beats, at its full level, where a breakdown's bass seldom does.
//
// On a dry signal (a line, or the microphone beside the speakers) this says nothing: there a held bass under a
// sidechain pulses with the beat too, and is a breakdown. A dry hat or click falls away at once, a room's tail does not
// let it. That is asked of grooves alone, where hats and clicks are: talk before the show, a quiet room, a breakdown's
// pads and voices tell nothing of the place.

const FALL_SEC = 0.1;      // a fall of the highs is counted from their loudest in the last tenth of a second
const FALL_HOPS = 4;       // on their mean over this many hops
const FALL_DB = 6;         // and is one from here on
const FALLS_DRY = 0.01;    // the share of the time they are that far fallen: under this in a room
const BLOCK_SEC = 10;      // counted in blocks of so much groove,
const BLOCKS = 18;         // over the last three minutes of it (a dense dry track can go a minute without a fall),
const FIRST = 6;           // from the first minute on
const PULSE_SEC = 4;       // the bass's swell with the beat is read over about this long
const PULSE_DB = 0.5;      // and is this deep (the amplitude of its once-a-beat part)
const GROOVE_DB = 1;       // and this deep where it tells of the place: a dry pad trembles by less, and has nothing in it to fall
const PULSE_MOST = 6;      // dB from its mean that count at most: a boom or a bass that comes in, one big step, passes for a beat for less than three beats (audio.ts KB_ROOM)
const SILENT_DB = -72;     // a hop whose bass is under this is silence (audio.ts asks the same of a signal)
const LEVEL = 0.7;         // the bass at this share of the room's loud level: the groove's, not a breakdown's
/** The beats it may swell with (Hz: 85 to 170 BPM). The beat clock's own can be wrong for minutes after a breakdown in a room. */
const TEMPOS: readonly number[] = Array.from({ length: 24 }, function (_, i) { return (85 + i * 85 / 23) / 60; });

function dB(e: number): number { return 10 * Math.log10(e + 1e-10); }

export class RoomPulse {
  /** A full bass that swells with a beat: a groove's, or in a breakdown a sidechain's. */
  swells = false;

  private last: number[] = [];   // the highs' last hops (mean square)
  private tops: number[] = [];   // their means of the last FALL_SEC (dB)
  private blocks: number[] = []; // of each block of groove the share of the time the highs were far fallen
  private n = 0; private fell = 0; // the block being filled: its hops, and those far fallen
  private t = 0;                 // since the sound began (s)
  private mean = 0;              // the bass's mean level (dB)
  private c = TEMPOS.map(function () { return 0; });
  private s = TEMPOS.map(function () { return 0; }); // its part at each tempo

  /** One hop: its length (s), the bass's and the highs' energy, and the bass's level (1: the room's loud level). */
  hop(dt: number, eB: number, eH: number, level: number): void {
    const k = 1 - Math.exp(-dt / PULSE_SEC), bass = dB(eB);
    // A new stream in Chrome begins with a silent hop, or one 40 dB short, and is 16 dB short on the next. A mean that began
    // on those would climb for ten seconds: it begins on sound, and is at first the plain mean of all it has heard
    if (this.t === 0 && bass < SILENT_DB) return;
    this.t += dt;
    this.mean += Math.max(k, dt / this.t) * (bass - this.mean);
    const off = Math.max(-PULSE_MOST, Math.min(PULSE_MOST, bass - this.mean));
    let most = 0;
    for (let i = 0; i < TEMPOS.length; i++) {
      const a = 2 * Math.PI * TEMPOS[i] * this.t;
      this.c[i] += k * (off * Math.cos(a) - this.c[i]);
      this.s[i] += k * (off * Math.sin(a) - this.s[i]);
      most = Math.max(most, this.c[i] * this.c[i] + this.s[i] * this.s[i]);
    }
    const swell = level > LEVEL ? 2 * Math.sqrt(most) : 0;
    this.swells = swell > PULSE_DB;

    this.last.push(eH);
    if (this.last.length > FALL_HOPS) this.last.shift();
    let sum = 0;
    for (const e of this.last) sum += e;
    const now = dB(sum / this.last.length);
    this.tops.push(now);
    if (this.tops.length > Math.round(FALL_SEC / dt)) this.tops.shift();
    if (swell <= GROOVE_DB) return;
    this.n++;
    if (Math.max(...this.tops) - now > FALL_DB) this.fell++;
    if (this.n * dt < BLOCK_SEC) return;
    this.blocks.push(this.fell / this.n);
    if (this.blocks.length > BLOCKS) this.blocks.shift();
    this.n = this.fell = 0;
  }

  /** The sound broke off: the bass's swell is read anew. The room is the same. */
  broke(): void {
    this.swells = false;
    this.last = [];
    this.tops = [];
    this.t = 0;
    this.c.fill(0);
    this.s.fill(0);
  }

  /** Whether the sound comes with a room's tail. */
  get reverberant(): boolean {
    return this.blocks.length >= FIRST && this.blocks.reduce(function (n, x) { return n + x; }, 0) < FALLS_DRY * this.blocks.length;
  }

  /** Whether the kick is in although no kick stands out: in a room, a full bass that swells with a beat. */
  get kick(): boolean { return this.swells && this.reverberant; }
}
