// Hears a build: the way up from a breakdown to its drop, from the band energies the detector (audio.ts) measures.
// It reads the detector's facts and changes none of them. It listens all the time and speaks only inside a breakdown.
//
// What a build sounds like at a microphone, measured on real tracks:
//   - the FLOOR of the highs climbs. In a riser, a swelling chord or a roll that gets denser, the quietest moments
//     between the hits get louder, steadily, over 6 to 16 seconds and more. A voice, a melody or hats have gaps, so their
//     floor jumps about or stays where it was; something that comes in at once is a step, not a climb.
//   - the hits get denser: a roll, or the drums coming back without their bass.
// What is none: drums. The detector can rest on into a groove whose kicks it does not hear, and a hat that opens over
// it climbs as a riser does, so a groove is told by its bass (grooving). A build that is missed costs the show nothing,
// a build in a groove would be wrong: in doubt it says nothing.

/** Everything here is counted in slots of half a second, by the hops' own time: a breakdown's beat clock can wander. */
const SLOT_SEC = 0.5;
const FLOOR_SLOTS = 4;       // the floor is read over the last 2 s: about a bar, so a bar's own pattern is not a climb
const FLOOR_AT = 0.25;       // the level a quarter of those moments stay under
/** The lengths (slots) of the climbs it looks for, and the least rise over one (dB). */
const CLIMBS: readonly number[] = [12, 20, 32];
const CLIMB_RISE = 2.5;
const CLIMB_FREE = 1.5;      // dB: and this much of it since the groove's bass went: what a kick hid, or a rise that led into the
                             // breakdown, is no build in it
const CLIMB_FIT = 0.9;       // how straight a climb is: the correlation of its line
const CLIMB_STEP = 0.7;      // the largest share of the rise that may come within a quarter of its length, or within the 2 s
                             // the floor is read over: what comes in at once is smeared over those, and is no climb
const CLIMB_LEVEL = -6;      // dB: the floor by then, against the room's loud level of the highs
const HIT_DB = 5;            // a hit: its band jumps this far over its last 30 ms
// Hits a slot (mids and highs, each counted) over 2 s: HITS_MORE times the most of the 12 s before, where HITS_BASE were
// playing 4 s ago already: a rhythm gets faster, one that starts from nothing does not
const HITS_MORE = 1.5, HITS_BASE = 1;
// A groove's bass (dB), for GROOVE_SLOTS slots: at the room's loud level; or as far down as its mids are, for a turn of
// the master or a quieter track moves both, where a breakdown's bass is gone from under its mids; or back from the
// breakdown's lowest to near the loud level, a limited master's groove, which has less bass for its mids
const BASS_LOUD = -3;
const BASS_KEEPS = -2, BASS_FAR = -12;
const BASS_BACK = 8, BASS_NEAR = -9;
const GROOVE_SLOTS = 3, FREE_SLOTS = 3; // a build starts after as long without it
// Given up: the floor this far (dB) under its highest for 5 s (the bar or two of nothing before a drop is shorter),
// or 12 s in which it rose less than NEW_HIGH (dB) and the hits got no faster (a plateau is the breakdown's own music)
const FALLEN = 8, FALLEN_SLOTS = 10, NEW_HIGH = 1, PLATEAU_SLOTS = 24;
// How it rises: from START, a half of what is left to 1 in every HALF beats. Real builds last 2 to 56 beats (half of
// them 6 to 29), and nothing says how long this one is
const START = 0.05, HALF = 6;

function dB(e: number): number { return 10 * Math.log10(e + 1e-10); }

/** Whether the last `n` floors climb: at least CLIMB_RISE dB along a line that fits them, not in one step. */
export function climbs(floors: readonly number[], n: number): boolean {
  if (floors.length < n) return false;
  const from = floors.length - n, mid = (n - 1) / 2;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += floors[from + i] / n;
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < n; i++) {
    const x = i - mid, y = floors[from + i] - mean;
    xy += x * y; xx += x * x; yy += y * y;
  }
  const up = xy / xx * (n - 1);
  if (up < CLIMB_RISE || xy < CLIMB_FIT * Math.sqrt(xx * yy)) return false;
  const part = Math.max(FLOOR_SLOTS, Math.floor(n / 4));
  for (let i = part; i < n; i++) if (floors[from + i] - floors[from + i - part] > CLIMB_STEP * up) return false;
  return true;
}

/** The onsets of one band: a jump over its own last 30 ms, at its peak. */
class Hits {
  private a = 0; private b = 0;
  /** One hop's jump (dB): whether the hop before it was a hit. */
  hop(jump: number): boolean {
    const hit = this.b > HIT_DB && this.b >= jump && this.b > this.a;
    this.a = this.b;
    this.b = jump;
    return hit;
  }
}

/**
 * Whether the bass is a groove's, from its level and the mids' (dB, each against the room's loud level of its band) and
 * the bass's lowest in this breakdown.
 */
export function grooving(bass: number, mid: number, lowest: number): boolean {
  return bass > BASS_LOUD || (bass > BASS_FAR && bass - mid > BASS_KEEPS) || (bass > BASS_NEAR && bass - lowest > BASS_BACK);
}

/** The room's loud levels as the detector keeps them (mean squares). */
export interface Room { bassRef: number; midRef: number; highRef: number }

export class BuildEar {
  /** 0 outside a build; from its start it only rises, towards 1. */
  value = 0;
  /** True for the frame a build starts. */
  started = false;

  // The slot being filled
  private bass = 0;
  private mid = 0;
  private highs: number[] = [];     // dB, each over the last 4 hops
  private last4: number[] = [];
  private hits = 0;
  private hitsMid = new Hits();
  private hitsHigh = new Hits();
  // The slots behind it
  private recent: number[][] = [];  // the highs of the last FLOOR_SLOTS slots
  private floors: number[] = [];
  private mids: number[] = [];      // the mids' level (mean square) of the last 4 slots: a chord's gaps are no breakdown's
  private counts: number[] = [];    // hits a slot
  private dense: number[] = [];     // hits a slot over 2 s
  // What the last slot said
  private slots = 0;                // slots since the last frame
  private rising = false;
  private drums = 0;                // slots in a row with a groove's bass
  private free = 0;                 // slots in a row without
  private since = 0;                // slots since GROOVE_SLOTS of them in a row: since the groove went
  private lowest = Infinity;        // the bass's lowest in this breakdown (dB, against the loud level)
  // The build that goes on
  private top = 0;                  // its highest floor (dB)
  private mark = 0;                 // the floor its last NEW_HIGH was counted from
  private fallen = 0;
  private plateau = 0;

  /** One hop of the detector's: its length (s), the band energies, and how far the mids and highs jumped (dB). */
  hop(dt: number, eB: number, eM: number, eH: number, jumpM: number, jumpH: number, room: Room): void {
    this.bass += eB;
    this.mid += eM;
    push(this.last4, eH, 4);
    this.highs.push(dB(sum(this.last4) / this.last4.length));
    if (this.hitsMid.hop(jumpM)) this.hits++;
    if (this.hitsHigh.hop(jumpH)) this.hits++;
    if (this.highs.length >= Math.round(SLOT_SEC / dt)) this.slot(room);
  }

  /** A slot is full: is there a climb or a roll in what came before, and is the bass a groove's? */
  private slot(room: Room): void {
    const n = this.highs.length, loud = dB(room.highRef);
    push(this.recent, this.highs, FLOOR_SLOTS);
    const floor = at(([] as number[]).concat(...this.recent), FLOOR_AT);
    push(this.floors, floor, 32);

    push(this.counts, this.hits, 4);
    push(this.dense, sum(this.counts) / 4, 24);
    const k = this.dense.length - 1, now = this.dense[k];
    const roll = k >= 8 && this.dense[k - 8] >= HITS_BASE && now >= HITS_MORE * Math.max(...this.dense.slice(0, k - 3)) &&
      at(this.highs, 0.9) >= loud + CLIMB_LEVEL;
    push(this.mids, this.mid / n, 4);
    const bass = dB(this.bass / n) - dB(room.bassRef), mid = dB(sum(this.mids) / this.mids.length) - dB(room.midRef);
    this.lowest = Math.min(this.lowest, bass);
    const groove = grooving(bass, mid, this.lowest);
    this.drums = groove ? this.drums + 1 : 0;
    this.free = groove ? 0 : this.free + 1;
    this.since = this.drums >= GROOVE_SLOTS ? 0 : this.since + 1;

    // Of a climb that began in the groove, only what came since counts: from the first floor read wholly without it
    const floors = this.floors, last = floors.length - 1, alone = Math.max(0, this.since - FLOOR_SLOTS);
    const climb = floor >= loud + CLIMB_LEVEL && CLIMBS.some(function (len) {
      return climbs(floors, len) && floor - floors[last - Math.min(len - 1, alone)] >= CLIMB_FREE;
    });
    this.rising = (climb || roll) && this.free >= FREE_SLOTS;
    if (this.value > 0) {
      this.top = Math.max(this.top, floor);
      this.fallen = at(this.highs, FLOOR_AT) < this.top - FALLEN ? this.fallen + 1 : 0;
      this.plateau++;
      if (roll || floor > this.mark + NEW_HIGH) { this.plateau = 0; this.mark = Math.max(this.mark, floor); }
    }
    this.slots++;
    this.bass = this.mid = this.hits = 0;
    this.highs = [];
  }

  /**
   * Once a frame, after the detector's verdict: `beats` since the last frame, and whether the show is in a breakdown.
   * A build that a return cuts short goes on as a new one if the return is called off and the climb is still going on.
   */
  frame(beats: number, breakdown: boolean): void {
    const slots = this.slots;
    this.slots = 0;
    this.started = false;
    if (!breakdown) { this.value = 0; this.lowest = Infinity; return; }
    if (this.value > 0) {
      if (this.drums >= GROOVE_SLOTS || this.fallen >= FALLEN_SLOTS || this.plateau >= PLATEAU_SLOTS) {
        this.value = 0;
        return;
      }
      this.value = 1 - (1 - this.value) * Math.pow(2, -beats / HALF);
    } else if (slots > 0 && this.rising) {
      this.value = START;
      this.started = true;
      this.top = this.mark = this.floors[this.floors.length - 1];
      this.fallen = this.plateau = 0;
    }
  }
}

function push<T>(list: T[], x: T, keep: number): void {
  list.push(x);
  if (list.length > keep) list.shift();
}
function sum(list: readonly number[]): number {
  let s = 0;
  for (const x of list) s += x;
  return s;
}
/** The value a share `k` of a list stays under. */
function at(list: readonly number[], k: number): number {
  return list.slice().sort(function (a, b) { return a - b; })[Math.floor(list.length * k)];
}
