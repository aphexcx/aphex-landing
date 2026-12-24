// Hears a build: the way up from a breakdown to its drop, from the band energies the detector (audio.ts) measures.
// It reads the detector's facts and changes none of them. It listens all the time and speaks only inside a breakdown.
//
// What a build sounds like at a microphone, measured on real tracks:
//   - the FLOOR of the highs climbs. In a riser, a swelling chord or a roll that gets denser, the quietest moments
//     between the hits get louder, steadily, over 6 to 24 seconds. A voice, a melody or hats have gaps, so their
//     floor jumps about or stays where it was; something that comes in at once is a step, not a climb.
//   - the hits get denser: a roll, or the drums coming back without their bass.
// What is none: a bass at the room's loud level (the drums are playing, whatever the detector says of the breakdown),
// and a kick and its bass coming back, which ends a build. A build that is missed costs the show nothing, a build in a
// groove would be wrong: in doubt it says nothing.

/** Everything here is counted in slots of half a second, by the hops' own time: a breakdown's beat clock can wander. */
const SLOT_SEC = 0.5;
const FLOOR_SLOTS = 4;       // the floor is read over the last 2 s: about a bar, so a bar's own pattern is not a climb
const FLOOR_AT = 0.25;       // the level a quarter of those moments stay under
/** The climbs it looks for: the length (slots) and the least rise over it (dB), steeper when shorter. */
const CLIMBS: readonly (readonly [number, number])[] = [[12, 4], [16, 3.5], [24, 3.5], [32, 3.5], [48, 3.5]];
const HISTORY = 48;
const CLIMB_FIT = 0.9;       // how straight a climb is: the correlation of its line
const CLIMB_STEP = 0.65;     // the largest share of the rise that may come within a quarter of its length, or within the 2 s
                             // the floor is read over: what comes in at once is smeared over those, and is no climb
const CLIMB_LEVEL = -6;      // dB: the floor by then, against the room's loud level of the highs
const HIT_DB = 5;            // a hit: its band jumps this far over its last 30 ms
const HIT_GAP = 0.05;        // s: and this long after the hit before it
// Hits a slot (mids and highs, each counted) over 2 s: at least HITS, and HITS_MORE times the most of the 12 s before,
// where HITS_BASE were playing 4 s ago already: a rhythm gets faster, one that starts from nothing does not
const HITS = 2, HITS_MORE = 1.5, HITS_BASE = 1;
const BASS_IN = 0.5;         // the bass over this share of the room's loud bass level: no breakdown's bass
// The groove is back, whatever the detector says: the bass is near its loud level with kicks standing out of it (dB) for
// a second; or for 1.5 s it is at that level, its kicks flattened by a limiter or under a rolling bass, or, quieter
// than it was, far over the bass that lay under the build once the build's highs fell away
const BACK_LEVEL = -4, BACK_PEAK = 1, BACK_KICK = 6, BACK_SLOTS = 2;
const LOUD_LEVEL = -3, LOUD_OVER = 8, LOUD_SLOTS = 3;
// Given up: the floor this far (dB) under its highest for 5 s (the bar or two of nothing before a drop is shorter),
// or 12 s without a new high (a plateau is the breakdown's own music)
const FALLEN = 8, FALLEN_SLOTS = 10, NEW_HIGH = 0.3, PLATEAU_SLOTS = 24;
// How it rises: from START, a half of what is left to 1 in every HALF beats, fewer the nearer the highs are to the
// room's loud level. Real builds last 2 to 56 beats (half of them 6 to 29) and nothing says how long this one is
const START = 0.05, HALF_LOW = 10, HALF_HIGH = 5, LEVEL_LOW = -6, LEVEL_HIGH = -1;

function dB(e: number): number { return 10 * Math.log10(e + 1e-10); }
function byValue(a: number, b: number): number { return a - b; }

/** Whether the last `n` floors climb: at least `rise` dB along a line that fits them, not in one step. Exported for its test. */
export function climbs(floors: readonly number[], n: number, rise: number): boolean {
  if (floors.length < n) return false;
  const at = floors.length - n, mid = (n - 1) / 2;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += floors[at + i] / n;
  let xy = 0, xx = 0, yy = 0;
  for (let i = 0; i < n; i++) {
    const x = i - mid, y = floors[at + i] - mean;
    xy += x * y; xx += x * x; yy += y * y;
  }
  const up = xy / xx * (n - 1);
  if (up < rise || xy < CLIMB_FIT * Math.sqrt(xx * yy)) return false;
  const part = Math.max(FLOOR_SLOTS, Math.floor(n / 4));
  for (let i = part; i < n; i++) if (floors[at + i] - floors[at + i - part] > CLIMB_STEP * up) return false;
  return true;
}

/** The onsets of one band: a jump over its own last 30 ms, at its peak. */
class Hits {
  private a = 0; private b = 0;
  private since = 1e9;
  /** One hop's jump (dB): whether the hop before it was a hit. */
  hop(jump: number, dt: number): boolean {
    const hit = this.b > HIT_DB && this.b >= jump && this.b > this.a && this.since > HIT_GAP;
    this.since = hit ? dt : this.since + dt;
    this.a = this.b;
    this.b = jump;
    return hit;
  }
}

/** The room's levels as the detector keeps them (mean squares): the bass now, and the loud levels of the bass and the highs. */
export interface Room { bass: number; bassRef: number; highRef: number }

export class BuildEar {
  /** 0 outside a build; from its start it only rises, towards 1. */
  value = 0;
  /** True for the frame a build starts. */
  started = false;

  // The slot being filled
  private bass: number[] = [];
  private highs: number[] = [];
  private last4: number[] = [];
  private hits = 0;
  private hitsMid = new Hits();
  private hitsHigh = new Hits();
  // The slots behind it
  private recent: number[][] = [];  // the highs of the last FLOOR_SLOTS slots
  private floors: number[] = [];
  private counts: number[] = [];    // hits a slot
  private dense: number[] = [];     // hits a slot over 2 s
  // What the last slot said
  private slots = 0;                // slots since the last frame
  private rising = false;
  private level = -100;             // the floor against the room's loud level of the highs (dB)
  private back = 0;                 // slots in a row with the groove back
  private loud = 0;                 // slots in a row with the bass at its loud level
  // The build that goes on
  private top = 0;                  // the highest floor (dB)
  private unders: number[] = [];    // the bass of the last slots before its highs fell away (dB): the first is 2 s old
  private fallen = 0;
  private plateau = 0;

  /** One hop of the detector's: its length (s), the band energies, and how far the mids and highs jumped (dB). */
  hop(dt: number, eB: number, eH: number, jumpM: number, jumpH: number, room: Room): void {
    this.bass.push(dB(eB));
    this.last4.push(eH);
    if (this.last4.length > 4) this.last4.shift();
    let sum = 0;
    for (const e of this.last4) sum += e;
    this.highs.push(dB(sum / this.last4.length));
    if (this.hitsMid.hop(jumpM, dt)) this.hits++;
    if (this.hitsHigh.hop(jumpH, dt)) this.hits++;
    if (this.bass.length >= Math.round(SLOT_SEC / dt)) this.slot(room);
  }

  /** A slot is full: is there a climb or a roll in what came before, and is the groove back? */
  private slot(room: Room): void {
    const n = this.bass.length;
    const highRef = dB(room.highRef), bassRef = dB(room.bassRef);
    this.recent.push(this.highs);
    if (this.recent.length > FLOOR_SLOTS) this.recent.shift();
    const heard = ([] as number[]).concat(...this.recent).sort(byValue);
    const floor = heard[Math.floor(heard.length * FLOOR_AT)];
    push(this.floors, floor, HISTORY);
    this.level = floor - highRef;

    push(this.counts, this.hits, 4);
    let sum = 0;
    for (const c of this.counts) sum += c;
    push(this.dense, sum / 4, 24);
    const dense = this.dense, k = dense.length - 1, now = dense[k];
    let most = 0;
    for (let i = 0; i <= k - 4; i++) most = Math.max(most, dense[i]);
    const tops = this.highs.slice().sort(byValue);
    const roll = k >= 8 && dense[k - 8] >= HITS_BASE && now >= HITS && now >= HITS_MORE * most && tops[Math.floor(n * 0.9)] >= highRef + CLIMB_LEVEL;

    const floors = this.floors;
    const climb = this.level >= CLIMB_LEVEL && CLIMBS.some(function (c) { return climbs(floors, c[0], c[1]); });

    let mean = 0;
    for (const b of this.bass) mean += Math.pow(10, b / 10) / n;
    const bass = this.bass.sort(byValue), peak = bass[n - 3];
    const level = dB(mean), falling = this.value > 0 && tops[Math.floor(n * FLOOR_AT)] < this.top - FALLEN;
    const kicks = peak > bassRef + BACK_PEAK && peak - bass[n >> 2] > BACK_KICK;
    this.back = kicks && level > bassRef + BACK_LEVEL ? this.back + 1 : 0;
    this.loud = level > bassRef + LOUD_LEVEL || (falling && level > this.unders[0] + LOUD_OVER) ? this.loud + 1 : 0;

    this.rising = (climb || roll) && !this.over() && room.bass < BASS_IN * room.bassRef;
    if (this.value > 0) {
      this.fallen = falling ? this.fallen + 1 : 0;
      if (!falling) push(this.unders, level, FLOOR_SLOTS);
      this.plateau = floor > this.top + NEW_HIGH ? 0 : this.plateau + 1;
      this.top = Math.max(this.top, floor);
    }
    this.slots++;
    this.bass = [];
    this.highs = [];
    this.hits = 0;
  }

  /** The groove is back, whatever the detector says of its breakdown. */
  private over(): boolean { return this.back >= BACK_SLOTS || this.loud >= LOUD_SLOTS; }

  /**
   * Once a frame, after the detector's verdict: `beats` since the last frame, whether the show is in a breakdown a
   * build can rise from. A build that a return cut short starts again only on what is heard after it: a return the
   * detector calls off can be the drop itself, its kicks unheard.
   */
  frame(beats: number, breakdown: boolean): void {
    const slots = this.slots;
    this.slots = 0;
    this.started = false;
    if (!breakdown) { this.value = 0; return; }
    if (this.value > 0) {
      if (this.over() || this.fallen >= FALLEN_SLOTS || this.plateau >= PLATEAU_SLOTS) { this.value = 0; return; }
      const near = Math.max(0, Math.min(1, (this.top - this.floors[this.floors.length - 1] + this.level - LEVEL_LOW) / (LEVEL_HIGH - LEVEL_LOW)));
      this.value = 1 - (1 - this.value) * Math.pow(2, -beats / (HALF_LOW + (HALF_HIGH - HALF_LOW) * near));
    } else if (slots > 0 && this.rising) {
      this.value = START;
      this.started = true;
      this.top = this.floors.length ? this.floors[this.floors.length - 1] : -100;
      this.unders = [];
      this.fallen = this.plateau = 0;
    }
  }

  /** Nothing arrives, or a new input: what was heard before is not what is heard next. */
  clear(): void {
    this.value = 0;
    this.started = false;
    this.bass = []; this.highs = []; this.last4 = []; this.recent = [];
    this.floors = []; this.counts = []; this.dense = [];
    this.hits = 0;
    this.hitsMid = new Hits();
    this.hitsHigh = new Hits();
    this.slots = 0;
    this.rising = false;
    this.level = -100;
    this.back = this.loud = 0;
  }
}

function push(list: number[], x: number, keep: number): void {
  list.push(x);
  if (list.length > keep) list.shift();
}
