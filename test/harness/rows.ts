// The rows of the detector's table: named signals, each with what the
// show must decide on it. Times are in seconds; a beat grid starts at 0.5 s.

import { SR, setRate, Track } from './synth';
import { hopPhase } from './phase';
import limitTable from './limit-table.json';

export interface Expect {
  /** The tempo read at the end of the row, within 1 BPM. */
  bpm?: number;
  /** Double or half `bpm` is right too (a pattern whose hats or kicks make the octave a matter of taste). */
  octave?: boolean;
  /** Kicks in this window: the picture's beat within PHASE_MS of the kick (median). */
  phase?: [number, number];
  /** No breakdown anywhere in these windows. */
  peak?: [number, number][];
  /** A breakdown throughout these windows. */
  rest?: [number, number][];
  /** The drops that stand, each within DROP_LATE s after these times; no other drop stands. */
  drops?: number[];
  /** No drop flash at all, not even one called off. */
  noFlash?: boolean;
  /** At most this many drop flashes over the whole row. */
  maxFlashes?: number;
  /** No kick effects (onKick) from this time on. */
  noKicksFrom?: number;
  /** A drop may come this late after the return (default DROP_LATE): a return soon after a called-off hit waits for its proof. */
  dropLate?: number;
  /**
   * A lone hit at these times may flash (the cut stays on the first kick
   * back) but must be called off within callOff(bpm) s: the show goes back to
   * its breakdown and the drop is still to come.
   */
  lone?: number[];
  /**
   * Steady drums play from the first to the last time of each window (invariant B: the show is out of
   * its breakdown within B_BEATS of the window's start and stays out to its end). Default: the runs of
   * the row's kicks no more than 3.5 beats apart, at least 8 kicks long.
   */
  drums?: [number, number][];
  /** The share of the row's kicks the engine must hear (every kick of the row). */
  heard?: number;
  /** The kicks the beat should land on, for the phase test (default: every kick); a broken beat's kicks between beats are not among them. */
  onBeat?: number[];
  /**
   * From this time the show makes one return: no frame says onBreakdown or calls a return off (the proof
   * window's way out when its proof comes).
   */
  oneReturn?: number;
  /**
   * The builds the show must hear (AudioFrame.build): each begins from `from` on and `by` at the latest, goes on
   * without a break until `until` (the drop, or where the rise falls away), and is over BUILD_OVER s after it (or `over` s: a rise that falls away takes
   * longer to give up, since the highs may stop for a bar or two just before a drop). No other build may begin. Unset: the row says nothing of builds inside its breakdowns (no row has one in its drums: every
   * row is held to that, test/detector.test.ts).
   */
  builds?: { from: number; by: number; until: number; over?: number }[];
  /** The phase check's bound (ms; default PHASE_MS). */
  phaseMs?: number;
}

export interface Row {
  name: string;
  /** Built and run at this sample rate (default 48 kHz). */
  sampleRate?: number;
  /** Heard in this room (test/harness/room.ts), from the spot its seed picks. */
  room?: { name: string; seed: number };
  /** The gate's finding whose class this row proves red on main, if any. */
  finding?: 'B1' | 'B2' | 'B3';
  /** A marked limit (main gets it wrong too): what the audience sees. The row is shown, not failed, while it fails only the checks of limitKinds. */
  limit?: string;
  /** The kinds of check the limit excuses (default: every check). Any other check failing fails the row. */
  limitKinds?: string[];
  /** A limit of the limit table at this run's hop phase (applyLimitTable): the checks main fails here, and only those. */
  phaseLimit?: { limit: string; kinds: string[] };
  /** The limit of a trade the row is on (TRADES): made worse on purpose; the sweep takes it where it is worse than the base. */
  trade?: string;
  track: Track;
  expect: Expect;
  /** Drops the row's built signal once it has been judged (sweep rows are built when first run). */
  done?: () => void;
}

export const PHASE_MS = 30;
export const DROP_LATE = 0.25;
/** A return stands when another kick follows its first within two bars; a lone hit is called off then. */
export const PROOF_BEATS = 8;
/** After a return was called off, returns wait this long for their proof (no flash until a second kick). */
export const DOUBT_SEC = 20;
/** By when a lone hit's flash is called off: two bars at the row's tempo, and the time to see it. */
export function callOff(bpm: number): number { return PROOF_BEATS * 60 / bpm + 0.3; }
/** A drop that waits for its proof (kicks at a tempo) comes this late at most. */
export const PROVED_LATE = 1.3;
/** A room silent from the start rests from here: no breakdown until hops arrive and 10 s have passed, then 3 s low. */
export const REST_FROM = 14;

/** A build is over this long after its drop, and none is heard in the drums from here on: a bar and a beat at 140 BPM. */
export const BUILD_OVER = 2.1;

const T0 = 0.5;

// ---- The marked limits: what the audience sees where main and plan A both get it wrong ----

const LIM_COMPRESSED = 'a limited master where the kick lifts a held bass by 6 dB or less at the mic: main\'s onset gate does not hear most kicks, so the show rests through the drums and the beat sits off the kick (main the same; a kick step relative to the band\'s spread could not fix it without breaking rows main gets right)';
const LIM_HITS = 'two lone hits within two bars of each other prove each other as a return, as a broken beat\'s kicks do: the first flashes and the drop stands (main the same, and main spends the drop on any one lone hit)';
const LIM_TALK = 'a voice near the microphone passes main\'s kick test now and then: the show flashes drops on syllables (main the same)';
const LIM_SWELL = 'after a breakdown on two equal tones beating at 4 Hz and nothing else, the drop comes a beat late (main the same)';
const LIM_BEATING_SUBS = 'a breakdown carried by two sub tones beating at 2.5 Hz and nothing else (with or without a pad): at some phases of the hop the kick beats count the beating as kicks and the show leaves its breakdown for about 5 s, with no flash and no change of show, its energy back at the drums\' level meanwhile, then rests again; the drop comes on time (the detector before the kick beats rests through it)';
// The table at the 8 hop phases (scripts/detector-phases.mjs): where the engine's hops fall against the music
const LIM_HOP_PHASE = 'where the engine\'s 512-sample hops fall against the music (a new place at every page start; the table tests 8) decides at some phases what the kick test hears near its threshold (main the same at those phases): bass notes at the threshold (a build\'s offbeat notes after a long breakdown has let the room level fall) flash the drop 0.2 to 1.3 s before the downbeat, or on it (about one start in four), and after an early drop the beat runs half a beat off the kicks for a bar or two; a drop whose first kicks the kick test misses comes 1 to 4 beats late; a late sub\'s kicks go unheard, so the show rests in the groove or calls its return off; a rolling, sidechained or kickless bass is heard as kicks, so the show does not rest or flashes a false drop; an offbeat bass note at 120 BPM fires the kick effects; the beat sits 30 to 45 ms off the kick at 170 BPM';
/**
 * The limits of the limit table (test/harness/limit-table.json): each excuses only the checks main fails on a row, at
 * the hop phases where it fails them (applyLimitTable); test/detector.test.ts fails a row whose excuse is spare.
 */
// The groove unheard (PR 102): the kick beats read on the clock's beat and its offbeat, a little more loosely
const LIM_LANE_TRADE = 'a breakdown with no kick carried by a pumping (sidechained) pad or bass with hats on the beats, by two sub tones beating at 1.5 to 4 Hz, or by a rolling bass in sixteenths at full level with hats on the eighths: at some phases of the hop the kick beats (read on the clock\'s beat and its offbeat, the place within 40 ms, a peak far over the room standing from -1 dB) count its swells as kicks, so that breakdown plays under the full show instead of the calm one, and its return comes without a flash (main rests in it). The trade: on real tracks whose beat clock sits on the offbeat, or whose kick stands under a dB over a full-level rolling bass, the show stays up through the groove instead of resting in its calm shows for minutes';
// PR 77 round 2 (c2, Afik 12-01 23:45 '77: c2'): the kick test's kick needs a kick's bass at its onset
const LIM_KICK_ONLY = 'a stretch where the kick plays on with its bass filtered out (a high-pass at 300 Hz, or two at 250 Hz; at 150 Hz it is still a kick), with or without hats: the kick test hears no kick\'s bass under its click, as under a snare, so the show goes calm through it as through a breakdown and flashes the drop when the full groove comes back (main holds its peak scenes through it). The trade (PR 77, c2): a breakdown carried by snares, claps, hats or a DJ\'s bass kill now rests and its return drops, where main rests late or not at all; on ten real tracks the kick-only stretches cost about 80 s of calm a play on one, 15 to 31 s on another, up to 13 s on two more (and 28 s at one hop phase of eight on a fifth)';
export const TABLE_LIMITS: { [name: string]: string } = { LIM_HOP_PHASE: LIM_HOP_PHASE, LIM_BEATING_SUBS: LIM_BEATING_SUBS, LIM_LANE_TRADE: LIM_LANE_TRADE, LIM_KICK_ONLY: LIM_KICK_ONLY };
/**
 * THE TRADES: rows a detector change makes worse on purpose, each list under the limit of the table that says what the
 * audience sees. Under --base the sweep (scripts/phase-judge.mjs) takes a listed row where it is worse than the base as
 * a cell of that limit at that phase, an accepted trade; a row not on a list that gets worse is a regression, as ever;
 * a listed row worse at no phase is a problem (a spare acceptance). A name that is no row of the table is an error.
 * The list is a PR's own: only the rows THAT PR makes worse against main (its length is in the PR's first lines).
 * Once merged, its rows live on as cells of their limit in limit-table.json, and the next PR empties the list.
 * Empty now: PR 77's (LIM_KICK_ONLY, 16 rows) is merged; hearing a build changes no decision the table had.
 */
export const TRADES: { [limit: string]: string[] } = {};
const LIM_SNARE = 'a snare\'s body (190 Hz) passes main\'s kick test when nothing else sits in the bass band: the kick effects fire on the snare as well as the kick (main fires them on every onset)';
const LIM_BREAK = 'on a breakbeat (kicks on 1, 1.75 and 3.5) the beat lands 40 to 200 ms off the downbeat kick, pulled by the off-beat kicks and the snares, and the tempo can read 5/4 (main the same)';
const LIM_HALF = 'half time (the kick on 1 and 3): the beat lands 30 to 65 ms off the kick under a lead or a limiter, and without the mic model (main the same)';
const LIM_SLOW = 'at 85 BPM with eighth hats the tempo reads 170, so a kick gap over 1.6 s counts as 3.5 beats without a kick: on a broken beat or half time the show dips into its breakdown between kicks, at times with a false drop; the beat can sit up to 35 ms late (main the same)';
const LIM_CLOCK_SLOW = 'after silence main\'s clock starts at 124 BPM and is slow to believe 2/3 or 3/4 of it (its guard against reading a track by its offbeats): from 85 to 96 BPM the beat is off the kick for the first 12 to 16 s, and at 85 BPM the tempo can stay at 124 (main the same)';
const LIM_CLOCK = 'main\'s beat clock after a silent opening: at 160 to 167 BPM it can settle half a beat off the kick once the tempo moves from 124, and at some tempos and phases of the hop it runs 30 to 47 ms late (main the same)';
const LIM_QUIET_RETURN = 'a return 3.5 dB or more quieter than the room\'s loud level of the last minutes (a quieter next track, or the master turned down during the breakdown or shortly before it): its kicks do not pass the drop test against that level, so the drop comes on a later kick, or the show rests on in its break scenes until the level has decayed, for a minute or more at 9 dB and below (main the same). When its first kick does pass the drop test and the next ones fall short of it, that flash is taken back as a lone hit (the proof of a return wants a kick with the full bass, round 5\'s M2), and the show rests on through the drums until a kick passes again Two ways out were measured and left out: ending a breakdown on three kicks at any level ends it on a snare build over a pad (in the bass band the build\'s snares are as loud as the kicks of a track 12 dB down), and letting the bass reference follow a cut while kicks play puts two more called-off flashes into a real track\'s long breakdown and its drop 1.8 s late'
const BREAKDOWN_KINDS = ['peak', 'B', 'falsedrop', 'drop', 'rest'];
/** The quieter return's kinds: a breakdown's, and a flash taken back when the kicks after it fall short of a drop's bass. */
const QUIET_RETURN_KINDS = BREAKDOWN_KINDS.concat(['lone']);
// The kick beats (the kick test, step 2b): what stays as main
const LIM_LATE_DROP = 'a late-bass return whose bass passes the drop test 130 ms after its click (150 BPM, hats on the offbeats): the drop re-anchors the beat clock a third of a beat off the kick, the third steady kick beat comes a beat after the two bars of proof, and the return is called off (main the same: it calls off every late-bass return); the show rests on until the kick beats leave the breakdown (main rests on through the drums)';
const LIM_BASS_NOTES = 'a breakdown whose bass notes rise in 40 ms or less passes main\'s kick test: the show rests late or not at all, and the drop comes late or not at all (main the same; the kick test\'s fault, which the kick beats leave as it is)';
const LIM_HELD_SUB = 'a late-bass return over a held sub about a third of its kick\'s level, at 140 BPM: neither the kick test nor the kick beats hear its kicks (the sub fills the dip a kick beat rises from), so the show rests on through it (main the same; at 150 BPM the kick beats hear it)';
const LIM_SLOW_OFFBEAT = 'at 90 and 100 BPM the groove\'s offbeat bass note passes main\'s kick test: the kick effects fire on it (half a beat after the kick) as well as on the kick (main the same; the kick test\'s own fault, as under a kick without its fundamental)';
const LIM_PUNCH_BASS = 'under a kick without its fundamental, the offbeat bass note passes main\'s kick test: the kick effects fire on it as well as on the kick (main the same)';

function beat(bpm: number, n: number): number { return T0 + n * 60 / bpm; }

interface GrooveOpts {
  kick?: number;        // kick amplitude (0 = no kick)
  kickEvery?: number;   // a kick on every Nth beat (1: four on the floor, 2: half-time, 4: once a bar)
  hats?: boolean;       // closed 16th hats
  loudHat?: boolean;    // an open hat on every offbeat, louder than the kick at the mic
  bass?: boolean;       // a plucked bass note on every offbeat
  pad?: boolean;
  sub?: number;         // a held sub under it all (the bass band of a loud room is never empty)
}

/** Bars of four-on-the-floor from beat b0 (inclusive) to b1 (exclusive). */
function groove(tr: Track, bpm: number, b0: number, b1: number, o: GrooveOpts = {}): void {
  const kick = o.kick === undefined ? 0.6 : o.kick;
  const bs = 60 / bpm;
  for (let b = b0; b < b1; b++) {
    const t = beat(bpm, b);
    if (kick > 0 && b % (o.kickEvery || 1) === 0) tr.kick(t, kick);
    if (o.hats !== false) for (let s = 1; s < 4; s++) if (s !== 2 || !o.loudHat) tr.hat(t + s * bs / 4, 0.05);
    if (o.loudHat) tr.hat(t + bs / 2, 0.8, 0.15, 1000);
    if (o.bass) tr.bassNote(t + bs / 2, bs * 0.35, 0.3);
  }
  if (o.pad !== false) tr.pad(beat(bpm, b0), beat(bpm, b1), 0.04);
  if (o.sub) tr.sub(beat(bpm, b0), beat(bpm, b1), o.sub, 45);
}

function steady(bpm: number, label: string, o: GrooveOpts, finding?: Row['finding']): Row {
  const secs = 40;
  const tr = new Track(secs, 11);
  const n = Math.floor((secs - T0) * bpm / 60);
  groove(tr, bpm, 0, n, o);
  return {
    name: 'steady kicks ' + label + ' @' + bpm,
    finding: finding,
    track: tr,
    expect: { bpm: bpm, phase: [15, secs], peak: [[6, secs]] },
  };
}

/** Steady 140 BPM kicks with a level change at 24.4 s (the gate's run). */
function level(dB: number): Row {
  const bpm = 140;
  const secs = dB < 0 ? 260 : 60;
  const tr = new Track(secs, 21);
  groove(tr, bpm, 0, Math.floor((secs - T0) * bpm / 60), { bass: true });
  if (dB > 0) tr.gainAt(0, -dB);
  tr.gainAt(24.4, dB < 0 ? dB : 0);
  return {
    name: (dB < 0 ? 'level cut ' : 'level rise ') + Math.abs(dB) + ' dB at 24.4 s @140',
    finding: dB <= -9 ? 'B1' : undefined,
    track: tr,
    expect: { bpm: bpm, phase: [30, secs], peak: [[6, secs]], drops: [] },
  };
}

/** Compressed bass: a limited master where each kick lifts the held bass by only `dB`. */
function compressed(dB: number, bpm = 140, o: GrooveOpts = {}, finding?: Row['finding']): Row {
  const secs = 40;
  const tr = new Track(secs, 41);
  const n = Math.floor((secs - T0) * bpm / 60);
  groove(tr, bpm, 0, n, { kick: 0, loudHat: o.loudHat, bass: o.bass });
  const ks: number[] = [];
  for (let b = 0; b < n; b++) ks.push(beat(bpm, b));
  tr.squashed(0, secs, ks, dB);
  const extra = (o.loudHat ? ' + louder offbeat hat' : '') + (o.bass ? ' + offbeat bass' : '');
  return {
    name: 'compressed bass: kick lifts it ' + dB + ' dB' + extra + ' @' + bpm,
    finding: finding || 'B1',
    limit: LIM_COMPRESSED,
    track: tr,
    expect: { bpm: bpm, phase: [15, secs], peak: [[6, secs]] },
  };
}

function clipped(bpm: number): Row {
  const secs = 40;
  const tr = new Track(secs, 51);
  groove(tr, bpm, 0, Math.floor((secs - T0) * bpm / 60), { bass: true });
  tr.clip(12);
  return {
    name: 'clipped (+12 dB into full scale) @' + bpm,
    track: tr,
    expect: { bpm: bpm, phase: [15, secs], peak: [[6, secs]] },
  };
}

interface BreakOpts { impact?: boolean; build?: boolean }

/** 32 bars of groove, a breakdown of `bars` on held sub and a pad, then 16 bars back. */
function breakdown(bpm: number, bars: number, o: BreakOpts): Row {
  const b1 = 32 * 4, b2 = b1 + bars * 4, b3 = b2 + 16 * 4;
  const secs = beat(bpm, b3) + 1;
  const tr = new Track(secs, 61 + bars);
  groove(tr, bpm, 0, b1, { bass: true });
  tr.sub(beat(bpm, b1), beat(bpm, b2), 0.3, 45);
  tr.pad(beat(bpm, b1), beat(bpm, b2), 0.05);
  const hit = beat(bpm, b1 + Math.round(bars * 4 * 0.6));
  if (o.impact) tr.impact(hit, 0.8);
  if (o.build) {
    tr.riser(beat(bpm, b2 - 16), beat(bpm, b2), 0.25);
    for (let b = b2 - 8; b < b2; b++) {
      const per = b < b2 - 4 ? 2 : 4; // a bar of eighths, then a bar of sixteenths
      for (let s = 0; s < per; s++) tr.snare(beat(bpm, b) + s * 60 / bpm / per, 0.2 + 0.2 * (b - (b2 - 8)) / 8);
    }
  }
  groove(tr, bpm, b2, b3, { bass: true });
  const lastKick = beat(bpm, b1 - 1), back = beat(bpm, b2);
  tr.returns.push(back);
  // The impact is called off two bars after it; a return within DOUBT_SEC of that waits for its second kick
  const doubt = !!o.impact && back < hit + callOff(bpm) + DOUBT_SEC;
  return {
    name: bars + '-bar breakdown on held sub' + (o.impact ? ', a lone impact in it' : '') +
      (o.build ? ', snare roll and riser' : '') + ', then the return @' + bpm,
    finding: o.impact ? 'B3' : undefined,
    track: tr,
    expect: {
      bpm: bpm, phase: [back + 5, secs],
      peak: [[6, lastKick + 1.5], [back + (doubt ? PROVED_LATE + 0.2 : 0.5), secs]],
      rest: o.impact ? [[lastKick + 6, hit - 0.05], [hit + callOff(bpm) + 0.1, back - 0.05]] : [[lastKick + 6, back - 0.05]],
      drops: [back],
      lone: o.impact ? [hit] : undefined,
      dropLate: doubt ? PROVED_LATE : undefined,
    },
  };
}

function silentOpening(): Row {
  const bpm = 138, start = 60, secs = 90;
  const tr = new Track(secs, 71);
  tr.floor(0, secs);
  const b0 = Math.ceil((start - T0) * bpm / 60);
  groove(tr, bpm, b0, Math.floor((secs - T0) * bpm / 60), { bass: true });
  const first = beat(bpm, b0);
  return {
    name: 'a silent minute, then the first kick @138',
    finding: 'B3',
    track: tr,
    expect: { bpm: bpm, phase: [first + 10, secs], rest: [[REST_FROM, first - 0.05]], peak: [[first + 0.5, secs]], drops: [first] },
  };
}

/** A track that opens on its kick alone, after silence (the second reader's case). */
function kickIntro(): Row {
  const bpm = 120, secs = 45;
  const tr = new Track(secs, 71);
  tr.floor(0, secs);
  const b0 = Math.round((30 - T0) * bpm / 60);
  for (let b = b0; beat(bpm, b) < secs - 0.5; b++) tr.kick(beat(bpm, b), 0.6);
  const first = beat(bpm, b0);
  return {
    name: 'silence, then a kick-only intro @120',
    finding: 'B3',
    track: tr,
    expect: { bpm: bpm, phase: [first + 6, secs], rest: [[REST_FROM, first - 0.05]], peak: [[first + 0.5, secs]], drops: [first] },
  };
}

/** Kicks lifting a held bass by 2 dB under a level step (the second reader's case). */
function compressedStep(dB: number): Row {
  const r = compressed(2);
  r.track.gainAt(24.4, dB);
  r.name = 'compressed bass: kick lifts it 2 dB, level ' + (dB > 0 ? 'rise ' : 'cut ') + Math.abs(dB) + ' dB at 24.4 s @140';
  return r;
}

/** Three minutes of kicks lifting a held bass by 2 dB. */
function compressedLong(): Row {
  const bpm = 140, secs = 180;
  const tr = new Track(secs, 43);
  const n = Math.floor((secs - T0) * bpm / 60);
  groove(tr, bpm, 0, n, { kick: 0 });
  const ks: number[] = [];
  for (let b = 0; b < n; b++) ks.push(beat(bpm, b));
  tr.squashed(0, secs, ks, 2);
  return {
    name: 'compressed bass: kick lifts it 2 dB for three minutes @140', finding: 'B1', limit: LIM_COMPRESSED, track: tr,
    expect: { bpm: bpm, phase: [15, secs], peak: [[6, secs]] },
  };
}

/** A limited master: the kick (4 dB over the held bass) stops for 20 s and comes back over the same bass. */
function compressedReturn(): Row {
  const bpm = 120, secs = 60;
  const tr = new Track(secs, 45);
  const ks: number[] = [];
  let back = 0;
  for (let b = 0; beat(bpm, b) < secs - 0.5; b++) {
    const t = beat(bpm, b);
    if (t >= 20 && t < 40) continue;
    if (t >= 40 && !back) back = t;
    ks.push(t);
  }
  groove(tr, bpm, 0, Math.floor((secs - T0) * bpm / 60), { kick: 0 });
  tr.squashed(0, secs, ks, 4);
  const last = ks.filter(function (k) { return k < 20; }).pop() as number;
  tr.returns.push(back);
  return {
    name: 'compressed bass 4 dB: 20 s without the kick over the same held bass, then the return @120',
    finding: 'B3',
    limit: LIM_COMPRESSED,
    track: tr,
    expect: { bpm: bpm, peak: [[6, last + 1.5], [back + 0.5, secs]], rest: [[last + 6, back - 0.05]], drops: [back] },
  };
}

/** After the kick stops, two hits 1.2 s apart (no tempo between them), then the return (the second reader's case). */
function twoHits(): Row {
  const bpm = 120, secs = 55;
  const tr = new Track(secs, 47);
  groove(tr, bpm, 0, Math.round((20 - T0) * bpm / 60), { bass: true });
  tr.pad(20, 40.5, 0.05);
  tr.kick(30.5, 0.6);
  tr.kick(31.7, 0.6);
  const b2 = Math.round((40.5 - T0) * bpm / 60);
  groove(tr, bpm, b2, Math.floor((secs - T0) * bpm / 60), { bass: true });
  const back = beat(bpm, b2);
  return {
    name: 'two lone hits 1.2 s apart in a breakdown, then the return @120',
    finding: 'B3',
    limit: LIM_HITS, limitKinds: BREAKDOWN_KINDS,
    track: tr,
    expect: { bpm: bpm, peak: [[6, 21], [back + PROVED_LATE + 0.2, secs]], rest: [[26, 30.45], [30.5 + callOff(bpm) + 0.1, back - 0.05]], drops: [back], lone: [30.5, 31.7], dropLate: PROVED_LATE },
  };
}

/** A breakdown on two held subs beating against each other at 2.5 Hz (150 BPM), then the return (the second reader's case). */
function beatingSubs(): Row {
  const bpm = 140, secs = 75;
  const tr = new Track(secs, 49);
  const b1 = Math.round((20 - T0) * bpm / 60);
  groove(tr, bpm, 0, b1, { bass: true });
  const stop = beat(bpm, b1);
  tr.sub(stop, 65, 0.3, 45);
  tr.sub(stop, 65, 0.3, 47.5);
  tr.pad(stop, 65, 0.04);
  const b2 = Math.round((65 - T0) * bpm / 60);
  groove(tr, bpm, b2, Math.floor((secs - T0) * bpm / 60), { bass: true });
  const back = beat(bpm, b2);
  return {
    name: 'a breakdown on two held subs beating at 2.5 Hz, then the return @140',
    finding: 'B1',
    track: tr,
    expect: { bpm: bpm, peak: [[6, stop + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]], drops: [back] },
  };
}

/** Sparse kicks coming back after an 8-bar breakdown on held sub (the gate's G1). */
function sparseReturn(bpm: number, every: number, hats: boolean): Row {
  const b1 = 32, b2 = b1 + 32, b3 = b2 + 64;
  const secs = beat(bpm, b3) + 1;
  const tr = new Track(secs, 15);
  groove(tr, bpm, 0, b1, { bass: true });
  tr.sub(beat(bpm, b1), beat(bpm, b2), 0.3, 45);
  tr.pad(beat(bpm, b1), beat(bpm, b2), 0.05);
  groove(tr, bpm, b2, b3, { sub: 0.3, kickEvery: every, hats: hats });
  const back = beat(bpm, b2), lastKick = beat(bpm, b1 - 1);
  const half = every === 2;
  return {
    name: (half ? 'half-time kick' : 'a kick once a bar') + ' back after a breakdown' + (hats ? ' with hats' : ', no hats') + ' @' + bpm,
    finding: 'B3',
    track: tr,
    expect: half
      ? { peak: [[6, lastKick + 1.5], [back + PROVED_LATE + 0.5, secs]], rest: [[lastKick + 6, back - 0.05]], drops: [back], dropLate: PROVED_LATE }
      : { maxFlashes: 1, lone: tr.kickTimes },
  };
}

/** Sparse but regular kicks (the gate's G1): half-time or once a bar, with or without hats. */
function sparse(bpm: number, every: number, hats: boolean): Row {
  const secs = 40;
  const tr = new Track(secs, 13);
  groove(tr, bpm, 0, Math.floor((secs - T0) * bpm / 60), { sub: 0.3, kickEvery: every, hats: hats });
  const half = every === 2;
  return {
    name: (half ? 'half-time kick (every 2nd beat)' : 'a kick once a bar') + (hats ? ' with hats' : ', no hats') + ' @' + bpm,
    finding: 'B3',
    track: tr,
    // Half-time is a peak with no drop after the first kick; once a bar may rest, but flashes at most once
    expect: half ? { peak: [[6, secs]], drops: [] } : { maxFlashes: 1, lone: tr.kickTimes },
  };
}

/** A breakdown on two tones beating against each other (the gate's G2), with or without a pad, then the return. */
function beating(hz: number, pad: boolean, kind: 'beat' | 'tremolo' | 'pump'): Row {
  const bpm = 128, secs = 55;
  const tr = new Track(secs, 53);
  const b1 = Math.round((15 - T0) * bpm / 60);
  groove(tr, bpm, 0, b1, { bass: true });
  const stop = beat(bpm, b1);
  if (kind === 'beat') { tr.sub(stop, 45, 0.3, 60); tr.sub(stop, 45, 0.3, 60 + hz); }
  if (kind === 'tremolo') tr.tremolo(stop, 45, 0.4, 60, hz, 0.5);
  if (kind === 'pump') tr.pumped(stop, 45, bpm, 0.35, 55);
  if (pad) tr.pad(stop, 45, 0.05);
  const b2 = Math.round((45 - T0) * bpm / 60);
  groove(tr, bpm, b2, Math.floor((secs - T0) * bpm / 60), { bass: true });
  const back = beat(bpm, b2);
  const what = kind === 'beat' ? 'two tones (60 and ' + (60 + hz) + ' Hz) beating at ' + hz + ' Hz'
    : kind === 'tremolo' ? 'one tone (60 Hz) with a ' + hz + ' Hz tremolo' : 'a sub and pad pumped at the tempo, no kick';
  return {
    name: 'a breakdown on ' + what + (pad && kind !== 'pump' ? ' and a pad' : '') + ', then the return @' + bpm,
    finding: 'B1',
    track: tr,
    expect: { peak: [[6, stop + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]], drops: [back] },
  };
}

/** Lone hits in a breakdown, six of them, `gap` s apart (the gate's G3), then the return. */
function loneHits(gap: number): Row {
  const bpm = 128, secs = 60;
  const tr = new Track(secs, 57);
  const b1 = Math.round((15 - T0) * bpm / 60);
  groove(tr, bpm, 0, b1, { bass: true });
  const stop = beat(bpm, b1);
  tr.sub(stop, 50, 0.3, 45);
  tr.pad(stop, 50, 0.05);
  const hits: number[] = [];
  for (let k = 0; k < 6; k++) { hits.push(30 + k * gap); tr.impact(30 + k * gap, 0.8); }
  const b2 = Math.round((50 - T0) * bpm / 60);
  groove(tr, bpm, b2, Math.floor((secs - T0) * bpm / 60), { bass: true });
  const back = beat(bpm, b2);
  return {
    name: 'six lone hits ' + gap + ' s apart in a breakdown, then the return @' + bpm,
    finding: 'B3',
    limit: LIM_HITS, limitKinds: BREAKDOWN_KINDS,
    track: tr,
    expect: { peak: [[6, stop + 1.5], [back + PROVED_LATE + 0.2, secs]], rest: [[stop + 6, 29.95], [hits[5] + callOff(bpm) + 0.1, back - 0.05]], drops: [back], lone: hits, dropLate: PROVED_LATE },
  };
}

/**
 * The proof window (round 4's G1): a breakdown, the first kick back at t0, the confirming kick d s
 * later (inside the two bars the return waits for its proof), then steady kicks from there. The show
 * drops once, on the first kick: one hard cut to a peak scene, no breakdown, nothing called off.
 */
function proofWindow(bpm: number, d: number, label: string): Row {
  const bs = 60 / bpm, bar = 4 * bs;
  const b1 = Math.ceil(16 / bar), b2 = b1 + Math.ceil(12 / bar);
  const t0 = T0 + b2 * bar;
  const secs = t0 + d + 16;
  const tr = new Track(secs, 401);
  for (let b = 0; b < b1 * 4; b++) { const t = T0 + b * bs; tr.kick(t, 0.6); tr.hat(t + bs / 2, 0.05); }
  const stop = T0 + b1 * bar, lastKick = stop - bs;
  tr.sub(stop, t0, 0.3, 45);
  tr.pad(stop, t0, 0.05);
  tr.kick(t0, 0.6);
  let last = t0 + d;
  for (let t = t0 + d; t < secs - 0.6; t += bs) { tr.kick(t, 0.6); tr.hat(t + bs / 2, 0.05); last = t; }
  tr.returns.push(t0);
  return {
    name: 'proof window: the confirming kick ' + label + ' after the first kick back, then steady kicks @' + bpm,
    track: tr,
    expect: {
      bpm: bpm, peak: [[6, lastKick + 1.5], [t0 + 0.3, secs]], rest: [[stop + 6, t0 - 0.05]], drops: [t0],
      oneReturn: t0, drums: [[t0 + d, last]],
    },
  };
}

/** The window's rows: the confirming kick 1 to 3.5 s after the first, and at the window's last moment, at each tempo. */
function proofWindows(): Row[] {
  const out: Row[] = [];
  for (const bpm of [85, 120, 128, 140, 159]) {
    const win = PROOF_BEATS * 60 / bpm;
    for (const d of [1, 2, 2.9, 3.1, 3.5]) if (d < win - 0.1) out.push(proofWindow(bpm, d, d + ' s'));
    out.push(proofWindow(bpm, win - 0.1, (win - 0.1).toFixed(2) + ' s (the window\'s last moment)'));
  }
  return out;
}

/**
 * The gate's major on e8c008e (round 5, red first): steady kicks at a reduced level, with the kick out
 * one bar in four (dropout) or two one-bar fills (a snare roll, no kick), the master cut by dB at
 * 24.4 s. The show stays in its peak throughout: a fill or a dropout is not a breakdown.
 */
function levelFill(dB: number, kind: 'dropout' | 'fills', bass: boolean): Row {
  const bpm = 140, secs = 200, bs = 60 / bpm;
  const tr = new Track(secs, 29);
  const n = Math.floor((secs - T0) / bs);
  const fills = [Math.floor((50 - T0) / (4 * bs)), Math.floor((80 - T0) / (4 * bs))];
  for (let b = 0; b < n; b++) {
    const bar = Math.floor(b / 4), t = beat(bpm, b);
    const out = kind === 'dropout' ? bar % 4 === 3 : fills.indexOf(bar) >= 0;
    // In the bar out, the kick and the bass stop (the offbeat bass passes main's kick test)
    if (!out) { tr.kick(t, 0.6); if (bass) tr.bassNote(t + bs / 2, bs * 0.35, 0.3); }
    else if (kind === 'fills') { tr.snare(t, 0.2); tr.snare(t + bs / 2, 0.2); }
    for (let s = 1; s < 4; s++) tr.hat(t + s * bs / 4, 0.05);
  }
  tr.pad(T0, secs - 0.5, 0.04);
  if (dB) tr.gainAt(24.4, dB);
  return {
    name: 'round 5 red: ' + (kind === 'dropout' ? 'the kick out one bar in four' : 'steady kicks with one-bar fills at 50 and 80 s') + (bass ? ' (with an offbeat bass, out with the kick)' : ' (kick and hats)') + (dB ? ', level cut ' + -dB + ' dB at 24.4 s' : ', no level cut') + ' @' + bpm,
    track: tr,
    expect: { bpm: bpm, peak: [[6, secs]], drops: [], drums: [[T0, secs - 0.6]] },
  };
}

/**
 * The gate's kick-2 path (round 5, red first): a loud groove with an offbeat bass, a breakdown on a
 * pad alone (no sub), then a quieter track (kick and hats only, the master down dB) with one-bar fills
 * 12 and 24 s after its return. One drop at the return, then the peak throughout.
 */
function quieterReturn(dB: number, snares: boolean): Row {
  const bpm = 140, bs = 60 / bpm, bar = 4 * bs;
  const b1 = Math.ceil(16 / bar), b2 = b1 + Math.ceil(12 / bar);
  const back = T0 + b2 * bar, secs = back + 150;
  const tr = new Track(secs, 31);
  groove(tr, bpm, 0, b1 * 4, { bass: true });
  const stop = T0 + b1 * bar;
  tr.pad(stop, back, 0.05);
  const fills = [b2 + Math.round(12 / bar), b2 + Math.round(24 / bar)];
  for (let b = b2 * 4; T0 + b * bs < secs - 0.6; b++) {
    const t = T0 + b * bs;
    if (fills.indexOf(Math.floor(b / 4)) < 0) tr.kick(t, 0.6);
    else if (snares) { tr.snare(t, 0.2); tr.snare(t + bs / 2, 0.2); }
    for (let s = 1; s < 4; s++) tr.hat(t + s * bs / 4, 0.05);
  }
  if (dB) tr.gainAt(back - 0.02, dB);
  tr.returns.push(back);
  return {
    limit: dB <= -3.5 ? LIM_QUIET_RETURN : undefined, limitKinds: dB <= -3.5 ? QUIET_RETURN_KINDS : undefined,
    name: 'round 5 red: a loud groove, a breakdown on a pad alone, then a quieter kick-and-hats track' + (dB ? ' ' + -dB + ' dB down' : '') + (snares ? ' with one-bar snare fills' : ' with one bar of hats alone twice') + ' @' + bpm,
    track: tr,
    expect: { bpm: bpm, peak: [[6, stop - bs + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]], drops: [back], drums: [[back, secs - 0.6]] },
  };
}

// ---- Round 5's table: a level cut against the pattern, made in the groove or inside a breakdown ----

export type CutPattern = 'four' | 'dropout' | 'fills' | 'half' | 'broken';
export const CUT_PATTERNS: CutPattern[] = ['four', 'dropout', 'fills', 'half', 'broken'];
export const CUT_DB = [0, 3, 6, 9, 12];
/** Where each pattern's kicks fall in a bar (beats); dropout and fills leave every fourth bar without its kick. */
const CUT_KICKS: Record<CutPattern, number[]> = { four: [0, 1, 2, 3], dropout: [0, 1, 2, 3], fills: [0, 1, 2, 3], half: [0, 2], broken: [0, 0.75, 2.5] };
const CUT_NAME: Record<CutPattern, string> = {
  four: 'steady four on the floor', dropout: 'the kick and its bass out one bar in four', fills: 'a one-bar snare fill (no kick, no bass) one bar in four',
  half: 'half time (the kick on 1 and 3)', broken: 'a broken beat (the kick on 1, 1.75 and 3.5, the snare on 2 and 4)',
};

/** `bars` bars of a round 5 pattern from t0, hats on the 16ths, an offbeat bass if `bass`. Returns its kicks. */
function cutBars(tr: Track, bpm: number, t0: number, bars: number, p: CutPattern, bass: boolean): number[] {
  const bs = 60 / bpm, ks: number[] = [];
  for (let i = 0; i < bars; i++) {
    const t = t0 + i * 4 * bs;
    const out = (p === 'dropout' || p === 'fills') && i % 4 === 3;
    for (let b = 0; b < 4; b++) {
      const tb = t + b * bs;
      if (!out && bass) tr.bassNote(tb + bs / 2, bs * 0.35, 0.3);
      if (out && p === 'fills') { tr.snare(tb, 0.2); tr.snare(tb + bs / 2, 0.2); }
      for (let s = 1; s < 4; s++) tr.hat(tb + s * bs / 4, 0.05);
    }
    if (!out) for (const k of CUT_KICKS[p]) { tr.kick(t + k * bs, 0.6); ks.push(t + k * bs); }
    if (p === 'broken') { tr.snare(t + bs, 0.3); tr.snare(t + 3 * bs, 0.3); }
  }
  return ks;
}

/** A count of bars of about `secs` that ends on a bar with its kick (dropout and fills leave out bars 4, 8, ...). */
function cutBarCount(bpm: number, secs: number): number { return 4 * Math.ceil((secs / (240 / bpm) + 1) / 4) - 1; }

/**
 * The cut made in the groove: about 70 s of the pattern at 140 BPM over a quiet pad, the master turned
 * down dB at 24.4 s. Steady drums, whatever their level: the show plays peak scenes throughout and
 * never drops.
 */
function cutGroove(dB: number, p: CutPattern, bass: boolean): Row {
  const bpm = 140, bars = cutBarCount(bpm, 68);
  const secs = T0 + bars * 240 / bpm + 1;
  const tr = new Track(secs, 33);
  const ks = cutBars(tr, bpm, T0, bars, p, bass);
  tr.pad(T0, secs - 0.5, 0.04);
  if (dB) tr.gainAt(24.4, -dB);
  return {
    name: 'round 5 table: ' + CUT_NAME[p] + (bass ? ', an offbeat bass' : ', kick and hats') + (dB ? ', the master cut ' + dB + ' dB in the groove' : ', no cut') + ' @' + bpm,
    limit: limitsOf(p, [], []).limit, limitKinds: limitsOf(p, [], []).limitKinds,
    track: tr,
    expect: { bpm: bpm, octave: true, peak: [[6, secs]], drops: [], drums: [[T0, ks[ks.length - 1]]] },
  };
}

/**
 * The cut made inside a breakdown (the quieter return): about 16 s of the pattern at full level, 12 s
 * of breakdown on a pad alone with the master turned down dB in its middle, then about 40 s of the
 * pattern at that level. The show rests in the breakdown, drops once on the return and plays peak
 * scenes from there. From 3.5 dB down a marked limit (main the same).
 */
function cutReturn(dB: number, p: CutPattern, bass: boolean): Row {
  const lim = limitsOf(p, dB >= 3.5 ? [LIM_QUIET_RETURN] : [], dB >= 3.5 ? QUIET_RETURN_KINDS : []);
  const bpm = 140, bar = 240 / bpm;
  const b1 = cutBarCount(bpm, 16), b2 = b1 + Math.ceil(12 / bar), b3 = cutBarCount(bpm, 40);
  const stop = T0 + b1 * bar, back = T0 + b2 * bar, secs = back + b3 * bar + 1;
  const tr = new Track(secs, 35);
  const k1 = cutBars(tr, bpm, T0, b1, p, bass);
  const k2 = cutBars(tr, bpm, back, b3, p, bass);
  tr.pad(T0, secs - 0.5, 0.04);
  if (dB) tr.gainAt(stop + 6, -dB);
  tr.returns.push(back);
  return {
    name: 'round 5 table: ' + CUT_NAME[p] + (bass ? ', an offbeat bass' : ', kick and hats') + (dB ? ', the master cut ' + dB + ' dB inside a breakdown' : ', a breakdown, no cut') + ' @' + bpm,
    limit: lim.limit, limitKinds: lim.limitKinds,
    track: tr,
    expect: {
      bpm: bpm, octave: true, peak: [[6, k1[k1.length - 1] + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]],
      drops: [back], drums: [[k1[0], k1[k1.length - 1]], [back, k2[k2.length - 1]]],
    },
  };
}

/**
 * The cut made in the groove, then a breakdown: the pattern at full level, the master turned down dB at
 * 24.4 s, the pattern on at that level to about 44 s, 12 s of breakdown on a pad alone, then about 24 s
 * of the pattern again, all at the cut level. The show plays peak scenes through the cut, rests in the
 * breakdown and drops once, on the return. From 3.5 dB down a marked limit (main the same).
 */
function cutGrooveBreak(dB: number, p: CutPattern, bass: boolean): Row {
  const bpm = 140, bar = 240 / bpm;
  const b1 = cutBarCount(bpm, 44), b2 = b1 + Math.ceil(12 / bar), b3 = cutBarCount(bpm, 24);
  const stop = T0 + b1 * bar, back = T0 + b2 * bar, secs = back + b3 * bar + 1;
  const tr = new Track(secs, 34);
  const k1 = cutBars(tr, bpm, T0, b1, p, bass);
  const k2 = cutBars(tr, bpm, back, b3, p, bass);
  tr.pad(T0, secs - 0.5, 0.04);
  if (dB) tr.gainAt(24.4, -dB);
  tr.returns.push(back);
  const lim = limitsOf(p, dB >= 3.5 ? [LIM_QUIET_RETURN] : [], dB >= 3.5 ? QUIET_RETURN_KINDS : []);
  return {
    name: 'round 5 table: ' + CUT_NAME[p] + (bass ? ', an offbeat bass' : ', kick and hats') + (dB ? ', the master cut ' + dB + ' dB in the groove, then a breakdown' : ', no cut, then a breakdown') + ' @' + bpm,
    limit: lim.limit, limitKinds: lim.limitKinds,
    track: tr,
    expect: {
      bpm: bpm, octave: true, peak: [[6, k1[k1.length - 1] + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]],
      drops: [back], drums: [[k1[0], k1[k1.length - 1]], [back, k2[k2.length - 1]]],
    },
  };
}

/** A round 5 row's marked limits: the breakbeat's tempo (by its pattern), and any others by its class. */
function limitsOf(p: CutPattern, texts: string[], kinds: string[]): Partial<Row> {
  const why = texts.slice(), ks = kinds.slice();
  if (p === 'broken') { why.push(LIM_BREAK); if (ks.indexOf('tempo') < 0) ks.push('tempo'); }
  return why.length ? { limit: why.join('; '), limitKinds: ks } : {};
}

/**
 * What must not end a breakdown (round 5: the cost of ending one on kicks at any level). A snare build
 * in the breakdown's last four bars (two bars of quarters, a bar of eighths, a bar of sixteenths,
 * rising), on a pad alone or over a held sub, then the return at full level: the show rests through
 * the build and drops on the return.
 */
function snareBuild(bpm: number, sub: boolean): Row {
  const bs = 60 / bpm, bar = 4 * bs;
  const b1 = Math.ceil(16 / bar), b2 = b1 + 4 * Math.ceil(16 / bar / 4);
  const stop = T0 + b1 * bar, back = T0 + b2 * bar, secs = back + 20;
  const tr = new Track(secs, 37);
  groove(tr, bpm, 0, b1 * 4, { bass: true });
  tr.pad(stop, back, 0.05);
  if (sub) tr.sub(stop, back, 0.3, 45);
  tr.riser(back - 4 * bar, back, 0.25);
  for (let i = 0; i < 4; i++) {
    const per = i < 2 ? 1 : i === 2 ? 2 : 4;
    for (let s = 0; s < 4 * per; s++) tr.snare(back - (4 - i) * bar + s * bs / per, 0.2 + 0.2 * (i * 4 * per + s) / (16 * per));
  }
  groove(tr, bpm, b2 * 4, Math.floor((secs - T0) / bs), { bass: true });
  tr.returns.push(back);
  return {
    name: 'round 5: a snare build (quarters, eighths, sixteenths) over the last four bars of a breakdown on ' + (sub ? 'a held sub and a pad' : 'a pad alone') + ', then the return @' + bpm,
    track: tr,
    expect: { bpm: bpm, peak: [[6, stop - bs + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]], drops: [back] },
  };
}

/**
 * What must not end a breakdown (round 5): quiet kick-like thumps in a breakdown on a pad alone (a kick
 * 12 dB under the groove's, once, then twice a beat apart), then the return at full level. The show
 * rests through them, never flashes on them, and drops on the return.
 */
function quietThumps(bpm: number): Row {
  const bs = 60 / bpm, bar = 4 * bs;
  const b1 = Math.ceil(16 / bar), b2 = b1 + Math.ceil(16 / bar);
  const stop = T0 + b1 * bar, back = T0 + b2 * bar, secs = back + 20;
  const tr = new Track(secs, 39);
  groove(tr, bpm, 0, b1 * 4, { bass: true });
  tr.pad(stop, back, 0.05);
  const q = 0.6 * Math.pow(10, -12 / 20);
  tr.kick(stop + 7, q);
  tr.kick(stop + 11, q);
  tr.kick(stop + 11 + bs, q);
  groove(tr, bpm, b2 * 4, Math.floor((secs - T0) / bs), { bass: true });
  tr.returns.push(back);
  return {
    name: 'round 5: quiet thumps (a kick 12 dB down, once, then twice a beat apart) in a breakdown on a pad alone, then the return @' + bpm,
    track: tr,
    expect: { bpm: bpm, peak: [[6, stop - bs + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]], drops: [back], drums: [[back, secs - 0.6]] },
  };
}

/**
 * The gate's round 5 majors (red first, no fix), at 128 BPM after 16 bars of groove (kick, hats, offbeat
 * bass, pad). M1: a breakdown with no kick and no bass but snares, on 2 and 4 with hats over a pad
 * (12 bars), or in quarters over a pad (8 bars): the show rests in it and drops on the return. M2: a pad
 * breakdown of 16 bars, a lone impact in it, then 2 s later a thump 12 dB under the kick, or a bar later a
 * four-bar snare build to the return: the impact is called off, the show rests again, and the return drops.
 */
function gateR5(kind: 'snares 2 and 4' | 'quarter snares' | 'impact, then a quiet thump' | 'impact, then a snare build' | 'impact, then a quiet thump over a held sub'): Row {
  const bpm = 128, bs = 60 / bpm, bar = 4 * bs;
  const m1 = kind === 'snares 2 and 4' || kind === 'quarter snares';
  const b1 = 16, bars = kind === 'snares 2 and 4' ? 12 : kind === 'quarter snares' ? 8 : 16;
  const stop = T0 + b1 * bar, back = stop + bars * bar, secs = back + 20;
  const tr = new Track(secs, 43);
  groove(tr, bpm, 0, b1 * 4, { bass: true });
  tr.pad(stop, back, 0.05);
  const subbed = kind === 'impact, then a quiet thump over a held sub';
  if (subbed) tr.sub(stop, back, 0.3, 45);
  for (let b = 0; b < bars; b++) {
    const t = stop + b * bar;
    if (kind === 'snares 2 and 4') { tr.snare(t + bs, 0.3); tr.snare(t + 3 * bs, 0.3); for (let h = 0; h < 8; h++) tr.hat(t + h * bs / 2, 0.05); }
    if (kind === 'quarter snares') for (let k = 0; k < 4; k++) tr.snare(t + k * bs, 0.3);
  }
  let hit = 0;
  if (!m1) {
    hit = kind === 'impact, then a snare build' ? back - 5 * bar : back - 6 * bar;
    tr.impact(hit, 0.8);
    if (kind !== 'impact, then a snare build') tr.kick(hit + 2, 0.6 * Math.pow(10, -12 / 20));
    else for (let i = 0; i < 4; i++) {
      const per = i < 2 ? 1 : i === 2 ? 2 : 4;
      for (let s = 0; s < 4 * per; s++) tr.snare(back - (4 - i) * bar + s * bs / per, 0.2 + 0.2 * (i * 4 * per + s) / (16 * per));
    }
  }
  groove(tr, bpm, (b1 + bars) * 4, Math.floor((secs - T0) / bs), { bass: true });
  tr.returns.push(back);
  const lastKick = stop - bs;
  // After a called-off hit, a return within DOUBT_SEC waits for its second kick
  const doubt = !m1 && back < hit + callOff(bpm) + DOUBT_SEC;
  return {
    name: 'gate r5 ' + (m1 ? 'M1' : 'M2') + ': ' + (m1 ? bars + '-bar breakdown with no kick and no bass, ' + kind + (kind === 'snares 2 and 4' ? ' and hats' : '') + ' over a pad' : '16-bar ' + (subbed ? 'held-sub' : 'pad') + ' breakdown, a lone ' + kind.replace(' over a held sub', '')) + ', then the return @' + bpm,
    track: tr,
    expect: {
      bpm: bpm,
      peak: [[6, lastKick + 1.5], [back + (doubt ? PROVED_LATE + 0.2 : 0.5), secs]],
      rest: m1 ? [[stop + 6, back - 0.05]] : [[stop + 6, hit - 0.05], [hit + callOff(bpm) + 0.1, back - 0.05]],
      drops: [back], lone: m1 ? undefined : [hit], dropLate: doubt ? PROVED_LATE : undefined,
    },
  };
}

export type Percussion = 'snares on 2 and 4' | 'quarter snares' | 'claps on 2 and 4' | 'hats alone' | 'bass-killed kicks';
export const PERCUSSION: Percussion[] = ['snares on 2 and 4', 'quarter snares', 'claps on 2 and 4', 'hats alone', 'bass-killed kicks'];

/**
 * M1's class (the gate's round 5, follow-up): after 16 bars of groove (kick, hats, offbeat bass, pad), a
 * breakdown of `bars` with no kick and no bass carried by percussion over the pad (snares or claps on 2
 * and 4 with hats, quarter-note snares, hats alone, or the groove's kicks through a DJ's bass kill with
 * its hats), then the groove again. The show should rest in it, as the detector live until PR 9
 * (79af6c0) did, and drop on the return (PR 77's c2: the kick test hears no kick in its hits).
 */
function percussionBreakdown(kind: Percussion, bars: number, bpm: number): Row {
  const bs = 60 / bpm, bar = 4 * bs, b1 = 16;
  const stop = T0 + b1 * bar, back = stop + bars * bar, secs = back + 16;
  const tr = new Track(secs, 45);
  groove(tr, bpm, 0, b1 * 4, { bass: true });
  tr.pad(stop, back, 0.05);
  for (let b = 0; b < bars * 4; b++) {
    const t = stop + b * bs, two4 = b % 2 === 1;
    if (kind === 'snares on 2 and 4' && two4) tr.snare(t, 0.3);
    if (kind === 'claps on 2 and 4' && two4) tr.clap(t, 0.3);
    if (kind === 'quarter snares') tr.snare(t, 0.3);
    if (kind === 'bass-killed kicks') tr.killedKick(t, 0.6);
    if (kind !== 'quarter snares') for (let s = 1; s < 4; s++) tr.hat(t + s * bs / 4, 0.05);
  }
  groove(tr, bpm, (b1 + bars) * 4, Math.floor((secs - T0) / bs), { bass: true });
  tr.returns.push(back);
  return {
    name: 'M1: a ' + bars + '-bar breakdown with no kick and no bass, carried by ' + kind + ' over a pad, then the return @' + bpm,
    track: tr,
    expect: { bpm: bpm, peak: [[6, stop - bs + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]], drops: [back], drums: [[back, secs - 0.6]] },
  };
}

export type GateM1 = '1a house break, no pad' | '1b snares and hats, no pad' | '1c claps and hats, no pad' | '1d bass kill after a loud open hat' | '1e quarter snares, no pad @120' | '1f snares after a lead' |
  '2a cut, the room uncut' | '2b cut, a lead comes in' | '2c cut, an open hat comes in' | '2d cut, the pad swells' | '3 eighth-note snares';
export const GATE_M1: GateM1[] = ['1a house break, no pad', '1b snares and hats, no pad', '1c claps and hats, no pad', '1d bass kill after a loud open hat', '1e quarter snares, no pad @120', '1f snares after a lead',
  '2a cut, the room uncut', '2b cut, a lead comes in', '2c cut, an open hat comes in', '2d cut, the pad swells', '3 eighth-note snares'];

/**
 * PR 77's gate (round 1), its cases as the report gives them. 1 and 3: after 16 bars of groove, a
 * 12-bar breakdown with no kick and no bass carried by percussion, then the groove again: the show should
 * rest in it and drop on the return (PR 77's c2). 2: steady four on the floor at
 * 140 BPM, the master cut 9 dB at 24.4 s, then something that does not follow the cut: the show plays
 * peak scenes throughout (a guard).
 */
function gateM1(kind: GateM1): Row {
  const name = 'gate PR77 M' + kind.charAt(0) + ': ' + kind.slice(kind.indexOf(' ') + 1).replace(/ @\d+$/, '');
  if (kind.charAt(0) === '2') {
    const bpm = 140, secs = 70;
    const tr = new Track(secs, 47);
    groove(tr, bpm, 0, Math.floor((secs - T0) * bpm / 60), { bass: true, pad: kind !== '2d cut, the pad swells' });
    tr.gainAt(24.4, -9);
    const up = Math.pow(10, 9 / 20);
    if (kind === '2a cut, the room uncut') { tr.crowd(T0, 24.4, 0.04); tr.crowd(24.4, secs - 0.5, 0.04 * up); }
    if (kind === '2b cut, a lead comes in') tr.lead(28, secs - 0.5, bpm, 0.2);
    if (kind === '2c cut, an open hat comes in') for (let t = beat(bpm, Math.ceil((28 - T0) * bpm / 60)); t < secs - 0.6; t += 60 / bpm) tr.hat(t + 30 / bpm, 0.8, 0.15, 1000);
    if (kind === '2d cut, the pad swells') { tr.pad(T0, 28, 0.04); tr.pad(28, secs - 0.5, 0.12); }
    return { name: name + ' @' + bpm, track: tr, expect: { bpm: bpm, peak: [[6, secs]], drops: [], drums: [[T0, secs - 0.6]] } };
  }
  const bpm = kind === '1e quarter snares, no pad @120' ? 120 : 128, bs = 60 / bpm, bar = 4 * bs, b1 = 16, bars = 12;
  const stop = T0 + b1 * bar, back = stop + bars * bar, secs = back + 16;
  const tr = new Track(secs, 49);
  const house = kind === '1a house break, no pad';
  groove(tr, bpm, 0, b1 * 4, { bass: true, pad: !house, loudHat: kind === '1d bass kill after a loud open hat' });
  if (house) for (let b = 0; b < b1 * 4; b++) if (b % 2 === 1) tr.snare(beat(bpm, b), 0.3);
  if (kind === '1f snares after a lead') tr.lead(T0, stop, bpm, 0.25);
  for (let b = 0; b < bars * 4; b++) {
    const t = stop + b * bs, two4 = b % 2 === 1;
    if ((house || kind === '1b snares and hats, no pad' || kind === '1f snares after a lead') && two4) tr.snare(t, 0.3);
    if (kind === '1c claps and hats, no pad' && two4) tr.clap(t, 0.3);
    if (kind === '1d bass kill after a loud open hat') tr.killedKick(t, 0.6);
    if (kind === '1e quarter snares, no pad @120') tr.snare(t, 0.3);
    if (kind === '3 eighth-note snares') { tr.snare(t, 0.3); tr.snare(t + bs / 2, 0.3); }
    if (kind !== '1e quarter snares, no pad @120' && kind !== '3 eighth-note snares') for (let s = 1; s < 4; s++) tr.hat(t + s * bs / 4, 0.05);
  }
  if (kind === '1f snares after a lead' || kind === '3 eighth-note snares') tr.pad(stop, back, 0.05);
  groove(tr, bpm, (b1 + bars) * 4, Math.floor((secs - T0) / bs), { bass: true, pad: !house });
  tr.returns.push(back);
  return {
    name: name + ' @' + bpm, track: tr,
    expect: { bpm: bpm, peak: [[6, stop - bs + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]], drops: [back], drums: [[back, secs - 0.6]] },
  };
}

export type M1Carrier = 'snares 2 and 4, hats' | 'claps 2 and 4, hats' | 'quarter snares' | 'bass kill, hats' | 'snares 2 and 4, hats, after a lead';
export const M1_CARRIERS: M1Carrier[] = ['snares 2 and 4, hats', 'claps 2 and 4, hats', 'quarter snares', 'bass kill, hats', 'snares 2 and 4, hats, after a lead'];
export type M1Entering = 'nothing' | 'the room uncut' | 'a lead' | 'an open hat' | 'the pad swells';
export const M1_ENTERING: M1Entering[] = ['nothing', 'the room uncut', 'a lead', 'an open hat', 'the pad swells'];
export type M1Fast = 'eighth snares' | 'eighth claps' | 'a sixteenth snare roll';
export const M1_FAST: M1Fast[] = ['eighth snares', 'eighth claps', 'a sixteenth snare roll'];

/**
 * M1, class 1: A PERCUSSION BREAKDOWN SHOULD REST, WHATEVER ELSE PLAYS. After 16 bars of groove (kick, hats,
 * offbeat bass; the groove's pad unless `pad` is 0), a 12-bar breakdown with no kick and no bass, carried by
 * percussion (snares or claps on 2 and 4 with sixteenth hats, quarter snares, the groove's kicks through a
 * DJ's bass kill with hats, or snares after a groove with a lead), with a pad of `pad` (0: none), then the
 * groove again. The show should rest in it and drop on the return (PR 77's c2).
 */
function m1Class1(kind: M1Carrier, pad: number, bpm: number): Row {
  const bs = 60 / bpm, bar = 4 * bs, b1 = 16, bars = 12;
  const stop = T0 + b1 * bar, back = stop + bars * bar, secs = back + 16;
  const tr = new Track(secs, 53);
  groove(tr, bpm, 0, b1 * 4, { bass: true, pad: pad > 0, loudHat: kind === 'bass kill, hats' });
  if (kind === 'snares 2 and 4, hats, after a lead') tr.lead(T0, stop, bpm, 0.25);
  for (let b = 0; b < bars * 4; b++) {
    const t = stop + b * bs, two4 = b % 2 === 1;
    if ((kind === 'snares 2 and 4, hats' || kind === 'snares 2 and 4, hats, after a lead') && two4) tr.snare(t, 0.3);
    if (kind === 'claps 2 and 4, hats' && two4) tr.clap(t, 0.3);
    if (kind === 'quarter snares') tr.snare(t, 0.3);
    if (kind === 'bass kill, hats') tr.killedKick(t, 0.6);
    if (kind !== 'quarter snares') for (let h = 1; h < 4; h++) tr.hat(t + h * bs / 4, 0.05);
  }
  if (pad > 0) tr.pad(stop, back, pad);
  groove(tr, bpm, (b1 + bars) * 4, Math.floor((secs - T0) / bs), { bass: true, pad: pad > 0 });
  tr.returns.push(back);
  return {
    name: 'M1 class 1: a 12-bar breakdown with no kick and no bass, ' + kind + ', ' + (pad > 0 ? 'pad ' + pad : 'no pad') + ', then the return @' + bpm,
    track: tr,
    expect: { bpm: bpm, peak: [[6, stop - bs + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]], drops: [back], drums: [[back, secs - 0.6]] },
  };
}

/**
 * M1, class 2 (a guard): A MASTER TURNED DOWN IN A STEADY GROOVE NEVER RESTS, WHATEVER ENTERS AFTER THE
 * CUT. Four on the floor with the offbeat bass and the pad; the master cut `dB` at 24.4 s; from 28 s
 * something that did not follow the cut (the room at its old level, a lead, an open hat, the pad swelling
 * three times, or nothing). Peak scenes throughout, no drop. PR 77's first fix broke this class.
 */
function m1Class2(what: M1Entering, dB: number, bpm: number): Row {
  const secs = 70;
  const tr = new Track(secs, 59);
  groove(tr, bpm, 0, Math.floor((secs - T0) * bpm / 60), { bass: true, pad: what !== 'the pad swells' });
  tr.gainAt(24.4, -dB);
  const up = Math.pow(10, dB / 20);
  if (what === 'the room uncut') { tr.crowd(T0, 24.4, 0.04); tr.crowd(24.4, secs - 0.5, 0.04 * up); }
  if (what === 'a lead') tr.lead(28, secs - 0.5, bpm, 0.2);
  if (what === 'an open hat') for (let t = beat(bpm, Math.ceil((28 - T0) * bpm / 60)); t < secs - 0.6; t += 60 / bpm) tr.hat(t + 30 / bpm, 0.8, 0.15, 1000);
  if (what === 'the pad swells') { tr.pad(T0, 28, 0.04); tr.pad(28, secs - 0.5, 0.12); }
  return {
    name: 'M1 class 2: four on the floor, the master cut ' + dB + ' dB at 24.4 s, then ' + what + ' @' + bpm,
    track: tr,
    expect: { bpm: bpm, peak: [[6, secs]], drops: [], drums: [[T0, secs - 0.6]] },
  };
}

/**
 * M1, class 3: A BREAKDOWN SHOULD BEGIN WHILE HITS COME FASTER THAN A QUARTER SECOND. After 16 bars of
 * groove, 12 bars with no kick and no bass of eighth snares, eighth claps or a sixteenth snare roll straight
 * out of the groove (a pad of `pad`, 0: none), then the groove again: the show should rest in it and drop on
 * the return (PR 77's c2: a snare is no kick, so never a fresh one).
 */
function m1Class3(what: M1Fast, pad: number, bpm: number): Row {
  const bs = 60 / bpm, bar = 4 * bs, b1 = 16, bars = 12;
  const stop = T0 + b1 * bar, back = stop + bars * bar, secs = back + 16;
  const tr = new Track(secs, 61);
  groove(tr, bpm, 0, b1 * 4, { bass: true, pad: pad > 0 });
  const per = what === 'a sixteenth snare roll' ? 4 : 2;
  for (let b = 0; b < bars * 4; b++) for (let s = 0; s < per; s++) {
    const t = stop + b * bs + s * bs / per;
    if (what === 'eighth claps') tr.clap(t, 0.3); else tr.snare(t, per === 4 ? 0.2 : 0.3);
  }
  if (pad > 0) tr.pad(stop, back, pad);
  groove(tr, bpm, (b1 + bars) * 4, Math.floor((secs - T0) / bs), { bass: true, pad: pad > 0 });
  tr.returns.push(back);
  return {
    name: 'M1 class 3: 12 bars with no kick and no bass of ' + what + ' straight out of the groove, ' + (pad > 0 ? 'pad ' + pad : 'no pad') + ', then the return @' + bpm,
    track: tr,
    expect: { bpm: bpm, peak: [[6, stop - bs + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]], drops: [back], drums: [[back, secs - 0.6]] },
  };
}

export type M1Layer = 'claps on 2 and 4 on the kicks' | 'snares on 2 and 4 on the kicks' | 'a crash on every downbeat' | 'claps on 2 and 4 on the kicks, the master cut 9 dB';
export const M1_LAYERS: M1Layer[] = ['claps on 2 and 4 on the kicks', 'snares on 2 and 4 on the kicks', 'a crash on every downbeat', 'claps on 2 and 4 on the kicks, the master cut 9 dB'];

/**
 * M1, what the kick test must still hear (a guard for any test that tells a kick from a snare): a groove
 * whose kicks share their onset with a clap, a snare or a crash, also after a master cut. Peak scenes
 * throughout, no drop.
 */
function m1Layered(what: M1Layer, bpm: number): Row {
  const secs = 50;
  const tr = new Track(secs, 67);
  const n = Math.floor((secs - T0) * bpm / 60);
  groove(tr, bpm, 0, n, { bass: true });
  for (let b = 0; b < n; b++) {
    const t = beat(bpm, b);
    if (b % 2 === 1 && what.indexOf('claps') === 0) tr.clap(t, 0.3);
    if (b % 2 === 1 && what.indexOf('snares') === 0) tr.snare(t, 0.35);
    if (b % 4 === 0 && what === 'a crash on every downbeat') tr.hat(t, 0.6, 0.6, 3000);
  }
  if (what.indexOf('cut') >= 0) tr.gainAt(24.4, -9);
  return {
    name: 'M1 must hear: four on the floor, ' + what + ' @' + bpm,
    track: tr,
    expect: { bpm: bpm, peak: [[6, secs]], drops: [], drums: [[T0, secs - 0.6]] },
  };
}

/**
 * A guard (the DJ's call: 'a kick with no bass under it: keep as is'): after 16 bars of groove, the kick plays on
 * with its bass filtered out (`stages` high-passes at `hz`, gentler than a DJ's bass kill) and the bass line gone,
 * for `bars` bars, with the sixteenth hats or without them, the pad on; then the groove again. The show holds
 * its peak scenes throughout and flashes no drop. A test that tells a kick from a snare at the onset can stop
 * hearing these kicks (in real tracks a filtered kick looks like a snare in all three of the engine's bands):
 * this row is what such a change must keep. PR 77's c2 (Afik's newer word, 12-01 23:45: '77: c2') keeps the cut
 * at 150 Hz and trades the deeper ones: at 300 Hz, or twice at 250 Hz, the show goes calm (TRADES, LIM_KICK_ONLY).
 */
function keptKick(bars: number, bpm: number, hats: boolean, hz: number, stages = 1): Row {
  const bs = 60 / bpm, bar = 4 * bs, b1 = 16;
  const stop = T0 + b1 * bar, back = stop + bars * bar, secs = back + 8 * bar;
  const tr = new Track(secs, 71);
  groove(tr, bpm, 0, b1 * 4, { bass: true });
  for (let b = 0; b < bars * 4; b++) {
    const t = stop + b * bs;
    tr.cutKick(t, 0.6, hz, stages);
    if (hats) for (let h = 1; h < 4; h++) tr.hat(t + h * bs / 4, 0.05);
  }
  tr.pad(stop, back, 0.04);
  groove(tr, bpm, (b1 + bars) * 4, Math.floor((secs - T0) / bs), { bass: true });
  return {
    name: 'kick-only guard: after the groove ' + bars + ' bars of the kick with its bass filtered out (high-pass ' + hz + ' Hz' + (stages > 1 ? ' twice' : '') + '), ' + (hats ? 'hats on' : 'no hats') + ', then the groove @' + bpm,
    track: tr,
    expect: { bpm: bpm, peak: [[6, secs]], drops: [], drums: [[T0, secs - 0.6]] },
  };
}

/** M1's three classes, what the kick test must still hear and the kick-only guard, each class a table of its own. */
export function m1Rows(): Row[] {
  const out: Row[] = [];
  for (const k of M1_CARRIERS) for (const pad of [0, 0.03, 0.05]) for (const bpm of [120, 128, 140]) out.push(m1Class1(k, pad, bpm));
  for (const w of M1_ENTERING) for (const dB of [6, 9, 12]) for (const bpm of [128, 140]) out.push(m1Class2(w, dB, bpm));
  for (const w of M1_FAST) for (const pad of [0, 0.05]) for (const bpm of [128, 140]) out.push(m1Class3(w, pad, bpm));
  for (const w of M1_LAYERS) for (const bpm of [128, 140]) out.push(m1Layered(w, bpm));
  // The cut: one high-pass at 150 or 300 Hz, two at 250 Hz (two at 300 Hz is a DJ's bass kill: M1's class, where the show rests)
  const cuts: [number, number][] = [[150, 1], [300, 1], [250, 2]];
  for (const bars of [8, 32]) for (const bpm of [128, 140]) for (const hats of [true, false]) for (const c of cuts) out.push(keptKick(bars, bpm, hats, c[0], c[1]));
  return out;
}

/**
 * Half-time kicks under a level cut (round 4's G3): under 144 BPM three kicks span more than 2.5 s, so
 * 'kicking' drops out between kicks. Round 5: the count towards a breakdown ends at each kick (lowNext),
 * so it never reaches 3 s: steady peak scenes.
 */
function halfTimeLevel(bpm: number): Row {
  const secs = 60;
  const tr = new Track(secs, 23);
  groove(tr, bpm, 0, Math.floor((secs - T0) * bpm / 60), { bass: true, kickEvery: 2 });
  tr.gainAt(24.4, -9);
  return {
    name: 'half-time kick, level cut 9 dB at 24.4 s @' + bpm,
    track: tr,
    expect: { bpm: bpm, octave: true, peak: [[6, secs]], drops: [], drums: [[T0, secs - 0.6]] },
  };
}

// ---- The kick whose bass comes late (step 2b of the kick test, red first) ----

export type LateHats = 'offbeat' | 'sixteenths';
export const LATE_TEMPOS = [128, 140, 150];
export const LATE_SEC = [0.07, 0.085, 0.1];
export const LATE_HATS: LateHats[] = ['offbeat', 'sixteenths'];

/**
 * A kick whose bass comes late (as on tech trance; the shape is the engine's own hop log of such a kick):
 * its click and knock on the beat, its sub at its dip there and swelling evenly to a peak `late` s later,
 * over a soft bass note that fills each beat from its second sixteenth, with hats on the offbeats or on
 * every sixteenth. Four bars of the kick and hats alone, about 24 s with the bass, a breakdown of about
 * 12 s on the pad, about 24 s of the groove again. The bass in the kick's own onset is too little for
 * main's kick test, so main hears 2 to 8 % of these kicks: it rests through the groove and calls the
 * return off. The kick beats hear them: the show plays peak scenes while the drums play, rests in the
 * breakdown, and the drop stands.
 */
function lateBass(bpm: number, late: number, hats: LateHats): Row {
  const label = 'late bass: the sub peaks ' + Math.round(late * 1000) + ' ms after the click, a bass filling each beat, hats on ' +
    (hats === 'offbeat' ? 'the offbeats' : 'the sixteenths') + ' @' + bpm;
  const lateDrop = bpm === 150 && hats === 'offbeat';
  return lazy(label, 48000, function () {
    const bs = 60 / bpm, bar = 4 * bs;
    const b1 = Math.ceil(24 / bar), b2 = b1 + Math.ceil(12 / bar), b3 = b2 + Math.ceil(24 / bar);
    const secs = T0 + b3 * bar + 1;
    const tr = new Track(secs, 105);
    const play = function (from: number, to: number, intro: number): number[] {
      const ks: number[] = [];
      for (let b = from; b < to; b++) {
        for (let q = 0; q < 4; q++) {
          const t = T0 + b * bar + q * bs;
          tr.lateKick(t, 0.6, late, 50, 0.3);
          ks.push(t);
          for (let s = 1; s < 4; s++) if (hats === 'sixteenths' || s === 2) tr.hat(t + s * bs / 4, 0.05);
          if (b >= from + intro) tr.rollNote(t + bs / 4, bs * 0.62, 0.15, 55, 0.04);
        }
      }
      return ks;
    };
    const k1 = play(0, b1, 4);
    const k2 = play(b2, b3, 0);
    tr.pad(T0, secs - 0.5, 0.04);
    const stop = T0 + b1 * bar, back = T0 + b2 * bar;
    tr.returns.push(back);
    return {
      track: tr,
      expect: {
        // Under LIM_LATE_DROP the return is called off two bars after its flash, and the grooves play from
        // the end of that call-off's proof (the gate's r2 major 1: the breakdown is left on the kick beats)
        bpm: bpm, peak: [[6, k1[k1.length - 1] + 1.5], [lateDrop ? back + callOff(bpm) + KB_PROVED_BEATS * bs + 0.2 : back + 0.5, secs]],
        rest: [[stop + 6, back - 0.05]], drops: [back], drums: [[k1[0], k1[k1.length - 1]], [back, k2[k2.length - 1]]],
      },
    };
  }, lateDrop ? { limit: LIM_LATE_DROP, limitKinds: ['drop', 'lone', 'B'] } : {});
}

export type BassBreak = 'the groove\'s bass without its kick' | 'bass notes on every beat' | 'a rolling bass in sixteenths' | 'a lone impact, then a moving bass';
export const BASS_BREAKS: BassBreak[] = ['the groove\'s bass without its kick', 'bass notes on every beat', 'a rolling bass in sixteenths', 'a lone impact, then a moving bass'];

/**
 * What must still rest when a kick may be read on its beat: a breakdown whose bass rises into the beat as
 * a kick's does, with hats on every eighth (one on each beat), after 16 bars of groove. The late-bass
 * groove's own bass without its kick; bass notes on every beat, or a rolling bass in sixteenths, about as
 * loud as the groove's bass; or a lone impact, then a bass falling an octave in quarter notes for two
 * bars. The show rests through them, calls the impact off as a lone hit, and drops on the return. Where
 * the notes rise in 40 ms or less main's kick test hears them too (LIM_BASS_NOTES). The rolling bass at
 * 128 was the kick beats' own fault in step 2b (resting 4.3 s late): its beat's first sixteenth stands no
 * higher than the bass before it, so since round 2 it is no kick beat and the show rests as main does.
 */
function bassBreak(bpm: number, kind: BassBreak): Row {
  const rolling = kind === 'a rolling bass in sixteenths';
  // Main's own (LIM_BASS_NOTES): every row but the groove's bass and the rolling bass at 128
  const mains = bpm !== 128 || (kind !== 'the groove\'s bass without its kick' && !rolling);
  const lim: Partial<Row> = mains ? { limit: LIM_BASS_NOTES, limitKinds: ['rest', 'drop', 'falsedrop'] } : {};
  return lazy('what must still rest: a breakdown on ' + kind + ', hats on the eighths, then the return @' + bpm, 48000, function () {
    const bs = 60 / bpm, bar = 4 * bs;
    const b1 = 16, b2 = b1 + 16, b3 = b2 + 8;
    const stop = T0 + b1 * bar, back = T0 + b2 * bar, secs = T0 + b3 * bar + 1;
    const tr = new Track(secs, 107);
    groove(tr, bpm, 0, b1 * 4, { bass: true });
    tr.pad(stop, back, 0.05);
    const hit = kind === 'a lone impact, then a moving bass' ? back - 8 * bar : 0;
    if (hit) tr.impact(hit, 0.8);
    const att = 0.03, amp = 0.4;
    for (let b = b1 * 4; b < b2 * 4; b++) {
      const t = T0 + b * bs;
      tr.hat(t, 0.05); tr.hat(t + bs / 2, 0.05);
      if (kind === 'the groove\'s bass without its kick') tr.rollNote(t + bs / 4, bs * 0.62, 0.15, 55, 0.04);
      if (kind === 'bass notes on every beat') tr.rollNote(t, bs * 0.6, amp, 55, att);
      if (kind === 'a rolling bass in sixteenths') for (let q = 0; q < 4; q++) tr.rollNote(t + q * bs / 4, bs / 4 * 0.8, amp, 55, att);
      if (hit && t >= hit + bs && t < hit + 9 * bs) tr.rollNote(t, bs * 0.9, amp, 55 * Math.pow(2, -(t - hit - bs) / (8 * bs)), att);
    }
    groove(tr, bpm, b2 * 4, b3 * 4, { bass: true });
    tr.returns.push(back);
    const lastKick = stop - bs;
    // After a called-off hit, a return within DOUBT_SEC waits for its second kick
    const doubt = !!hit && back < hit + callOff(bpm) + DOUBT_SEC;
    return {
      track: tr,
      expect: {
        bpm: bpm, peak: [[6, lastKick + 1.5], [back + (doubt ? PROVED_LATE + 0.2 : 0.5), secs]],
        rest: hit ? [[stop + 6, hit - 0.05], [hit + callOff(bpm) + 0.1, back - 0.05]] : [[stop + 6, back - 0.05]],
        drops: [back], lone: hit ? [hit] : undefined, dropLate: doubt ? PROVED_LATE : undefined,
      },
    };
  }, lim);
}

/**
 * A kick without its fundamental (a small speaker, or a laptop microphone that hears only the punch):
 * 16 bars of the punch with hats and an offbeat bass, a breakdown on the pad, and the groove again. The
 * show plays peak scenes while the drums play, rests in the breakdown, and the drop stands.
 */
function punchGroove(bpm: number): Row {
  return lazy('a kick without its fundamental (its click and 150 to 90 Hz punch), hats and an offbeat bass @' + bpm, 48000, function () {
    const bs = 60 / bpm, bar = 4 * bs;
    const b1 = 16, b2 = b1 + 8, b3 = b2 + 16;
    const stop = T0 + b1 * bar, back = T0 + b2 * bar, secs = T0 + b3 * bar + 1;
    const tr = new Track(secs, 109);
    const play = function (from: number, to: number): void {
      for (let b = from * 4; b < to * 4; b++) {
        const t = T0 + b * bs;
        tr.punchKick(t, 0.6);
        for (let s = 1; s < 4; s++) tr.hat(t + s * bs / 4, 0.05);
        tr.bassNote(t + bs / 2, bs * 0.35, 0.3);
      }
    };
    play(0, b1);
    play(b2, b3);
    tr.pad(T0, secs - 0.5, 0.04);
    tr.returns.push(back);
    return {
      track: tr,
      expect: { bpm: bpm, phase: [back + 5, secs], peak: [[6, stop - bs + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]], drops: [back] },
    };
  }, { limit: LIM_PUNCH_BASS, limitKinds: ['kickfx'] });
}

/**
 * The kick beats' table (step 2b): the late bass at every tempo, lateness and hat pattern (heard); a
 * breakdown's bass that rises into the beat (not a kick); a kick without its fundamental (heard).
 */
export function lateBassRows(): Row[] {
  const out: Row[] = [];
  for (const bpm of LATE_TEMPOS) for (const late of LATE_SEC) for (const hats of LATE_HATS) out.push(lateBass(bpm, late, hats));
  for (const bpm of [128, 150]) for (const kind of BASS_BREAKS) out.push(bassBreak(bpm, kind));
  for (const bpm of [128, 150]) out.push(punchGroove(bpm));
  return out;
}

// ---- Round 2 of the kick test (the gate's r1): one answer to 'is the kick in', and a fall is never a rise ----

export type KickReader = 'rest' | 'the return\'s proof' | 'the doubt window\'s proof';
export type KickSignal = 'a late-bass groove' | 'a normal groove' | 'a breakdown';
export const KICK_READERS: KickReader[] = ['rest', 'the return\'s proof', 'the doubt window\'s proof'];
export const KICK_SIGNALS: KickSignal[] = ['a late-bass groove', 'a normal groove', 'a breakdown'];
export const READER_TEMPOS = [90, 100, 128, 140, 150];
/**
 * The late-bass returns' phase bound: the drop anchors the clock where the late sub passes the drop test, up to
 * 40 ms after the click at 150 BPM (LIM_LATE_DROP's mechanism; main the same); a clock a fraction of a beat
 * off (0.4 beat is 160 ms at 150 BPM) is still caught.
 */
export const LATE_PHASE_MS = 60;
/**
 * A proof by kick beats (the kick test hears too few of a late-bass return's kicks) comes this many beats
 * after the return at most: the third steady kick beat, read 0.4 beat after it, and a first beat back that
 * starts its own run (no kick before it to dip from: its peak lies elsewhere).
 */
export const KB_PROVED_BEATS = 4.5;

/** Bars b0 to b1 of the late-bass groove (the kick whose sub peaks 85 ms after its click, hats on the sixteenths or the offbeats). */
function lateGroove(tr: Track, bpm: number, b0: number, b1: number, hats: LateHats = 'sixteenths'): void {
  const bs = 60 / bpm;
  for (let b = b0 * 4; b < b1 * 4; b++) {
    const t = T0 + b * bs;
    tr.lateKick(t, 0.6, 0.085, 50, 0.3);
    for (let s = 1; s < 4; s++) if (hats === 'sixteenths' || s === 2) tr.hat(t + s * bs / 4, 0.05);
    tr.rollNote(t + bs / 4, bs * 0.62, 0.15, 55, 0.04);
  }
}

/**
 * Every reader of 'is the kick in' in the state reads the one answer (the kick test's kicks and the kick
 * beats together): resting, the proof of a return, and the proof of a return inside the doubt window
 * (DOUBT_SEC after a lone hit was called off). Each reader against a late-bass groove (the kick test
 * hears few of its kicks, the kick beats hear them), a normal groove (both hear them) and a breakdown
 * (neither: no kick). 'rest': 32 bars of the groove, never resting; or 16 bars, then a pad to the end,
 * resting. 'the return's proof': 16 bars, 8 bars of a pad, 16 bars back: the drop stands; or, in the
 * breakdown, a lone impact and nothing after it: called off, resting on. 'the doubt window's proof': 16
 * bars, 16 bars of a pad with a lone impact 6 bars before the return (called off), then the return
 * inside the doubt window: it stands on its proof; or, in the breakdown, a second impact at the
 * return's place and the pad on: no flash, resting on. No impact comes before the return's own rows'
 * return (it would open the doubt window). The impacts are at 0.5: a louder one lifts the room's bass
 * level so far that the late-bass return no longer passes the drop test (the quieter return's limit).
 */
function kickReader(bpm: number, reader: KickReader, signal: KickSignal): Row {
  const bs = 60 / bpm, bar = 4 * bs;
  const play = function (tr: Track, b0: number, b1: number): void {
    if (signal === 'a late-bass groove') lateGroove(tr, bpm, b0, b1);
    else groove(tr, bpm, b0 * 4, b1 * 4, { bass: true });
  };
  const name = 'the kick in, as ' + (reader === 'rest' ? 'resting' : reader) + ' reads it: ' + signal + ' @' + bpm;
  const slow = signal === 'a normal groove' && reader !== 'rest' && bpm < 128;
  return lazy(name, 48000, function () {
    const b1 = 16, b2 = reader === 'rest' ? 32 : reader === 'the return\'s proof' ? 24 : 32, b3 = b2 + 16;
    const stop = T0 + b1 * bar, back = T0 + b2 * bar;
    const secs = (reader === 'rest' ? back : T0 + b3 * bar) + 1;
    const tr = new Track(secs, 113);
    const lastKick = stop - bs;
    if (reader === 'rest') {
      if (signal === 'a breakdown') { play(tr, 0, b1); tr.pad(stop, secs - 0.5, 0.05); }
      else play(tr, 0, b2);
      return {
        track: tr,
        expect: signal === 'a breakdown' ? { bpm: bpm, peak: [[6, lastKick + 1.5]], rest: [[stop + 6, secs - 1]], drops: [] }
          : { bpm: bpm, peak: [[6, secs]], drops: [] },
      };
    }
    play(tr, 0, b1);
    const doubt = reader === 'the doubt window\'s proof';
    // A lone impact: in the doubt window's rows 6 bars before the return; in the return's own, only in the breakdown
    const hit = doubt ? back - 6 * bar : signal === 'a breakdown' ? stop + 4 * bar : 0;
    if (hit) tr.impact(hit, 0.5);
    if (signal === 'a breakdown') {
      if (doubt) tr.impact(back, 0.5);
      tr.pad(stop, secs - 0.5, 0.05);
      return {
        track: tr,
        expect: { bpm: bpm, peak: [[6, lastKick + 1.5]], rest: [[stop + 6, hit - 0.05], [hit + callOff(bpm) + 0.1, secs - 1]], drops: [], lone: [hit] },
      };
    }
    tr.pad(stop, back, 0.05);
    play(tr, b2, b3);
    tr.returns.push(back);
    const proved = doubt && back < hit + callOff(bpm) + DOUBT_SEC;
    const provedLate = signal === 'a late-bass groove' ? Math.max(PROVED_LATE, KB_PROVED_BEATS * bs) : PROVED_LATE;
    const lastBack = T0 + b3 * bar - bs;
    return {
      track: tr,
      expect: {
        bpm: bpm, phase: [back + 5, secs], phaseMs: signal === 'a late-bass groove' ? LATE_PHASE_MS : undefined,
        peak: [[6, lastKick + 1.5], [back + (proved ? provedLate + 0.2 : 0.5), secs]],
        rest: hit ? [[stop + 6, hit - 0.05], [hit + callOff(bpm) + 0.1, back - 0.05]] : [[stop + 6, back - 0.05]],
        drops: [back], lone: hit ? [hit] : undefined, dropLate: proved ? provedLate : undefined,
        drums: [[T0, lastKick], [back, lastBack]],
      },
    };
  }, slow ? { limit: LIM_SLOW_OFFBEAT, limitKinds: ['kickfx'] } : {});
}

/**
 * What must still rest, one case wider (the gate's r1 major 2): a breakdown with no kick on a bass or a
 * low pad under a sidechain left on, ducking on every beat and coming back (`release` s), hats on every
 * beat, after 16 bars of groove; 8 bars of groove back. Just before the beat the bass is at its loudest
 * and on the beat it falls: a fall, never a rise into the beat. The show rests and drops on the return.
 */
function sidechained(bpm: number, what: 'bass' | 'pad', release: number): Row {
  return lazy('what must still rest: a breakdown on a sidechained ' + what + ' (no kick; back over ' + Math.round(release * 1000) + ' ms), hats on the beats, then the return @' + bpm, 48000, function () {
    const bs = 60 / bpm, bar = 4 * bs;
    const b1 = 16, b2 = b1 + 16, b3 = b2 + 8;
    const stop = T0 + b1 * bar, back = T0 + b2 * bar, secs = T0 + b3 * bar + 1;
    const tr = new Track(secs, 117);
    groove(tr, bpm, 0, b1 * 4, { bass: true });
    tr.ducked(stop, back, bpm, what, what === 'bass' ? 0.7 : 0.6, release);
    tr.pad(stop, back, 0.05);
    for (let b = b1 * 4; b < b2 * 4; b++) tr.hat(T0 + b * bs, 0.05);
    groove(tr, bpm, b2 * 4, b3 * 4, { bass: true });
    tr.returns.push(back);
    return {
      track: tr,
      expect: { bpm: bpm, peak: [[6, stop - bs + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]], drops: [back] },
    };
  });
}

export const SIDECHAIN_RELEASE = [0.08, 0.15, 0.3];

/** Round 2's tables: each reader of the kick x each signal x each tempo; the sidechained breakdowns. */
export function round2Rows(): Row[] {
  const out: Row[] = [];
  for (const bpm of READER_TEMPOS) for (const reader of KICK_READERS) for (const signal of KICK_SIGNALS) out.push(kickReader(bpm, reader, signal));
  for (const bpm of READER_TEMPOS) for (const what of ['bass', 'pad'] as const) for (const rel of SIDECHAIN_RELEASE) out.push(sidechained(bpm, what, rel));
  return out;
}

// ---- Round 3 of the kick test (the gate's r2): leaving a breakdown reads the one answer too ----

export type ExitCase = 'from the start' | 'after a called-off return' | 'its first kick unheard' | 'its first kick unheard, in doubt';
export const EXIT_CASES: ExitCase[] = ['from the start', 'after a called-off return', 'its first kick unheard', 'its first kick unheard, in doubt'];
export const EXIT_TEMPOS = [140, 150];

/**
 * Leaving a breakdown, the one reader of the kick round 2 left on the kick test alone (the gate's r2 major 1).
 * Each case with a late-bass groove (the kick test hears few of its kicks) and a normal one (it hears them):
 * 'from the start': the groove with its bass and pad from bar 0, the tempo still locking from the default
 * when the engine may first rest (10 s in). 'after a called-off return': 16 bars, 8 bars of a pad whose
 * last 4 build with snares and a riser, 16 bars back, hats on the offbeats; at 150 BPM the late-bass return
 * flashes and is called off (main the same, LIM_LATE_DROP's mechanism), then its grooves play. 'its first
 * kick unheard': 16 bars, then 8 bars of a pad over a held sub that goes on under the return, so the
 * kick test hears none of the late-bass return's kicks. '..., in doubt': the same 20 s after a lone impact was
 * called off. With the late-bass groove the show leaves the breakdown on its kick beats, without a flash
 * (a flash marks a kick the kick test heard), within KB_PROVED_BEATS of the drums (of the call-off after a
 * called-off return). 128 BPM is left out: there the kick test hears this late-bass groove (115 of 128).
 * At 140 BPM the held sub hides the late-bass return from both readings (LIM_HELD_SUB, main the same).
 */
function kickExit(bpm: number, c: ExitCase, signal: 'a late-bass groove' | 'a normal groove'): Row {
  const late = signal === 'a late-bass groove';
  const name = 'leaving a breakdown, ' + c + ': ' + signal + ' @' + bpm;
  return lazy(name, 48000, function () {
    const bs = 60 / bpm, bar = 4 * bs, proved = KB_PROVED_BEATS * bs;
    const hats: LateHats = c === 'after a called-off return' ? 'offbeat' : 'sixteenths';
    const play = function (tr: Track, b0: number, b1: number): void {
      if (late) lateGroove(tr, bpm, b0, b1, hats);
      else groove(tr, bpm, b0 * 4, b1 * 4, { bass: true, pad: false });
    };
    if (c === 'from the start') {
      const secs = T0 + 32 * bar + 1;
      const tr = new Track(secs, 151);
      play(tr, 0, 32);
      tr.pad(T0, secs - 0.5, 0.04);
      // The engine may rest from 10 s while its tempo still locks; the drums must be playing by 20 s
      return { track: tr, expect: { bpm: bpm, peak: [[20, secs]], drops: [], drums: [[20, secs - 1]] } };
    }
    const doubt = c === 'its first kick unheard, in doubt';
    const b1 = 16, b2 = doubt ? 32 : 24, b3 = b2 + 16;
    const stop = T0 + b1 * bar, back = T0 + b2 * bar, secs = T0 + b3 * bar + 1;
    const tr = new Track(secs, 157);
    play(tr, 0, b1);
    tr.pad(stop, back, 0.05);
    const hit = doubt ? back - 6 * bar : 0;
    if (hit) tr.impact(hit, 0.5);
    if (c === 'after a called-off return') {
      tr.riser(back - 4 * bar, back, 0.25);
      for (let b = 0; b < 16; b++) {
        const per = b < 8 ? 2 : 4; // two bars of eighths, then two of sixteenths
        for (let s = 0; s < per; s++) tr.snare(back - 4 * bar + b * bs + s * bs / per, 0.2 + 0.2 * b / 16);
      }
    }
    if (c !== 'after a called-off return') tr.sub(stop, secs - 0.5, 0.25, 50);
    play(tr, b2, b3);
    tr.returns.push(back);
    const lastKick = stop - bs, lastBack = T0 + b3 * bar - bs;
    const restEnd = c === 'after a called-off return' ? back - 4 * bar - 0.05 : back - 0.05;
    const rest: [number, number][] = hit ? [[stop + 6, hit - 0.05], [hit + callOff(bpm) + 0.1, restEnd]] : [[stop + 6, restEnd]];
    if (c === 'after a called-off return' && late) {
      // The return's flash is called off two bars later (main the same); the grooves play from its proof's end
      const off = back + callOff(bpm) + 0.3;
      return {
        track: tr,
        expect: { bpm: bpm, peak: [[6, lastKick + 1.5], [off + proved + 0.2, secs]], rest: rest, drums: [[T0, lastKick], [off + proved, lastBack]] },
      };
    }
    if (late) {
      // No kick the kick test hears comes back: the kick beats leave the breakdown, with no flash
      return {
        track: tr,
        expect: { bpm: bpm, peak: [[6, lastKick + 1.5], [back + proved + 0.2, secs]], rest: rest, drops: [], lone: hit ? [hit] : undefined, drums: [[T0, lastKick], [back + proved, lastBack]] },
      };
    }
    const provedLate = doubt ? PROVED_LATE : DROP_LATE;
    return {
      track: tr,
      expect: { bpm: bpm, peak: [[6, lastKick + 1.5], [back + provedLate + 0.2, secs]], rest: rest, drops: [back], lone: hit ? [hit] : undefined, dropLate: doubt ? PROVED_LATE : undefined },
    };
  }, c === 'after a called-off return' && late ? { limit: LIM_LATE_DROP, limitKinds: ['drop', 'lone'] }
    : c !== 'from the start' && c !== 'after a called-off return' && late && bpm === 140 ? { limit: LIM_HELD_SUB, limitKinds: ['peak', 'B'] } : {});
}

/** Round 3's table: leaving a breakdown, each case x a late-bass and a normal groove x each tempo. */
export function round3Rows(): Row[] {
  const out: Row[] = [];
  for (const bpm of EXIT_TEMPOS) for (const c of EXIT_CASES) for (const s of ['a late-bass groove', 'a normal groove'] as const) out.push(kickExit(bpm, c, s));
  return out;
}

// ---- The groove unheard (kick beats in lanes): the kick the clock's beat misses ----

/**
 * The groove of a track whose beat clock sits on its offbeat: a kick whose bass comes late (the kick test hears
 * none of it), closed hats on the second and fourth sixteenths, an open hat and a soft bass note on every
 * offbeat. The offbeat's onsets outweigh the kick's, so the clock's beat lies half a beat from the kick (main's
 * kick beats read the offbeat's bass note there, no kick, and the show rests through the groove); the kick beats'
 * offbeat lane reads the kick.
 */
function offbeatGroove(tr: Track, bpm: number, b0: number, b1: number): void {
  const bs = 60 / bpm;
  for (let b = b0; b < b1; b++) {
    const t = T0 + b * bs;
    tr.lateKick(t, 0.6, 0.085, 50, 0.3);
    tr.hat(t + bs / 4, 0.05);
    tr.hat(t + 3 * bs / 4, 0.05);
    tr.hat(t + bs / 2, 0.5, 0.15, 1000);
    tr.rollNote(t + bs / 2, bs * 0.35, 0.2, 55, 0.06);
  }
}

/** Forty bars of the groove whose clock sits on its offbeat: the show plays its peak scenes throughout. */
function offbeatClock(bpm: number): Row {
  return lazy('the kick on the clock\'s offbeat: a kick whose bass comes late under an open hat and a soft bass note on every offbeat (the clock sits half a beat off the kick, the kick test hears none) @' + bpm, 48000, function () {
    const bs = 60 / bpm, bars = 40, end = T0 + bars * 4 * bs, secs = end + 1;
    const tr = new Track(secs, 201);
    offbeatGroove(tr, bpm, 0, bars * 4);
    tr.pad(T0, end, 0.04);
    return { track: tr, expect: { bpm: bpm, peak: [[14, secs]], drops: [] } };
  });
}

/**
 * Sixteen bars of the groove whose clock sits on its offbeat, eight of a pad, sixteen of the groove back. The show
 * rests in the breakdown only, and the drop flashes on the return's first kick, which the kick test hears (after
 * the pad its bass jump stands out): the flash's moment stays the kick test's, as the kick effects do.
 */
function offbeatReturn(bpm: number): Row {
  return lazy('the kick on the clock\'s offbeat, a breakdown on a pad, then the groove back: the show rests in the breakdown only and drops on the kick test\'s kick @' + bpm, 48000, function () {
    const bs = 60 / bpm, bar = 4 * bs;
    const b1 = 16, b2 = b1 + 8, b3 = b2 + 16;
    const stop = T0 + b1 * bar, back = T0 + b2 * bar, end = T0 + b3 * bar, secs = end + 1;
    const tr = new Track(secs, 207);
    offbeatGroove(tr, bpm, 0, b1 * 4);
    tr.pad(stop, back, 0.05);
    offbeatGroove(tr, bpm, b2 * 4, b3 * 4);
    tr.pad(T0, end, 0.04);
    tr.returns.push(back);
    return {
      track: tr,
      expect: { bpm: bpm, peak: [[14, stop - bs + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]], drops: [back] },
    };
  });
}

/**
 * The kick does not stand over the bass before it: eight bars of a kick whose bass comes late, a hat on each beat,
 * then a rolling bass on the second, third and fourth sixteenths as loud as the kick's peak comes in under it
 * for 32 bars (the bass before the beat stands within a dB of it: main's kick beats find no kick, its kick test
 * hears a few). The kick beats read the bass just before the beat only, and a peak this far over the room's
 * loud level stands from -1 dB: the show plays its peak scenes throughout.
 */
function rollingKick(bpm: number): Row {
  return lazy('a rolling bass as loud as the kick comes in under it: the kick\'s bass comes late and stands under 1 dB over the bass before it @' + bpm, 48000, function () {
    const bs = 60 / bpm, bars = 40, intro = 8, end = T0 + bars * 4 * bs, secs = end + 1;
    const tr = new Track(secs, 205);
    for (let b = 0; b < bars * 4; b++) {
      const t = T0 + b * bs;
      tr.lateKick(t, 0.6, 0.085, 50, 0.3);
      if (b >= intro * 4) for (let q = 1; q < 4; q++) tr.rollNote(t + q * bs / 4, bs / 4 * 0.8, 0.35, 55, 0.04);
      tr.hat(t, 0.08);
    }
    tr.pad(T0, end, 0.04);
    return { track: tr, expect: { bpm: bpm, peak: [[14, secs]], drops: [] } };
  });
}

/**
 * What must still rest when the kick beats read the offbeat too: after the groove whose clock sits on its offbeat,
 * sixteen bars of a rolling bass in sixteenths 7 dB under the groove's bass (a real track's percussion break),
 * hats on the eighths and no kick, then the groove back. The show rests through the breakdown and leaves it on
 * the kick beats within two bars of the return.
 */
function rollingRest(bpm: number): Row {
  return lazy('what must still rest: after the kick on the clock\'s offbeat, a rolling bass in sixteenths 7 dB under the groove, hats on the eighths and no kick, then the groove back @' + bpm, 48000, function () {
    const bs = 60 / bpm, bar = 4 * bs;
    const b1 = 16, b2 = b1 + 16, b3 = b2 + 16;
    const stop = T0 + b1 * bar, back = T0 + b2 * bar, end = T0 + b3 * bar, secs = end + 1;
    const tr = new Track(secs, 209);
    offbeatGroove(tr, bpm, 0, b1 * 4);
    const g = Math.pow(10, -7 / 20);
    for (let b = b1 * 4; b < b2 * 4; b++) {
      const t = T0 + b * bs;
      for (let q = 0; q < 4; q++) tr.rollNote(t + q * bs / 4, bs / 4 * 0.8, 0.2 * g, 55, 0.02);
      tr.hat(t, 0.05 * g);
      tr.hat(t + bs / 2, 0.05 * g);
    }
    offbeatGroove(tr, bpm, b2 * 4, b3 * 4);
    tr.pad(T0, end, 0.04);
    tr.returns.push(back);
    return {
      track: tr,
      expect: { bpm: bpm, peak: [[14, stop - bs + 1.5], [back + 8 * bs, secs]], rest: [[stop + 6, back - 0.05]] },
    };
  });
}

/** The kick beats in lanes: a groove whose clock sits on its offbeat, a kick that stands under 1 dB, and what must still rest. */
export function kickLaneRows(): Row[] {
  return [offbeatClock(128), offbeatReturn(128), rollingKick(128), rollingRest(128)];
}

/** A row built at another sample rate (the gate's G4). */
function atRate(rate: number, make: () => Row): Row {
  const was = SR;
  setRate(rate);
  try {
    const r = make();
    r.sampleRate = rate;
    r.name += ' at ' + (rate / 1000) + ' kHz';
    r.finding = 'B1';
    return r;
  } finally { setRate(was); }
}

/** A held 45 Hz sine and nothing else: no kick, ever. */
function heldSine(): Row {
  const secs = 30;
  const tr = new Track(secs, 59);
  tr.sub(0.5, secs, 0.3, 45);
  return { name: 'a held 45 Hz sine alone', track: tr, expect: { rest: [[REST_FROM, secs]], drops: [], noFlash: true, noKicksFrom: 1 } };
}

function quietMinute(): Row {
  const bpm = 128, secs = 130;
  const tr = new Track(secs, 81);
  const n1 = Math.floor((40 - T0) * bpm / 60);
  groove(tr, bpm, 0, n1, { bass: true });
  tr.crowd(beat(bpm, n1), 100, 0.01);
  tr.talk(beat(bpm, n1) + 5, 95, 0.04);
  const n2 = Math.ceil((100 - T0) * bpm / 60);
  groove(tr, bpm, n2, Math.floor((secs - T0) * bpm / 60), { bass: true });
  const back = beat(bpm, n2);
  return {
    name: 'a quiet minute between two DJs (crowd, talking) @128',
    track: tr,
    expect: {
      bpm: bpm, phase: [back + 10, secs],
      peak: [[6, beat(bpm, n1 - 1) + 1.5], [back + 0.5, secs]],
      rest: [[beat(bpm, n1 - 1) + 6, back - 0.05]], drops: [back],
    },
  };
}

function talking(): Row {
  const secs = 180;
  const tr = new Track(secs, 91);
  tr.crowd(0, secs, 0.02);
  tr.talk(1, secs, 0.08);
  return { name: 'talking and crowd noise, no music', finding: 'B1', limit: LIM_TALK, track: tr, expect: { rest: [[REST_FROM, secs]], drops: [], noFlash: true } };
}

function silence(): Row {
  const secs = 600;
  const tr = new Track(secs, 101);
  tr.floor(0, secs);
  return { name: 'silence for ten minutes', track: tr, expect: { rest: [[REST_FROM, secs]], drops: [], noFlash: true } };
}


// ---- The sweeps (round 3): the table grows by axes, not by hand-picked rows ----

/** Invariant B: the show is out of its breakdown within this many beats of steady drums starting, and stays out. */
export const B_BEATS = 8;
/** The share of kicks the engine hears on the tempo and phase sweep, at every tempo and phase. */
export const HEARD_SHARE = 0.9;
/** The engine's analysis hop at 44.1 and 48 kHz (samples). */
const HOP_SAMPLES = 512;

/** A row built when it is first run, at its own sample rate, and dropped after it is judged. */
function lazy(name: string, rate: number, make: () => { track: Track; expect: Expect }, extra: Partial<Row> = {}): Row {
  let built: { track: Track; expect: Expect } | null = null;
  const get = function (): { track: Track; expect: Expect } {
    if (!built) {
      const was = SR;
      setRate(rate);
      try { built = make(); } finally { setRate(was); }
    }
    return built;
  };
  const r = { name: name, sampleRate: rate === 48000 ? undefined : rate, done: function () { built = null; } } as Row;
  for (const k in extra) (r as unknown as Record<string, unknown>)[k] = (extra as Record<string, unknown>)[k];
  Object.defineProperty(r, 'track', { get: function () { return get().track; }, enumerable: true });
  Object.defineProperty(r, 'expect', { get: function () { return get().expect; }, enumerable: true });
  return r;
}

/** The tempos whose beat is a whole number of hops at a rate, from 85 to 170 BPM (n hops per beat). */
export function wholeHopTempos(rate: number): { n: number; bpm: number }[] {
  const out: { n: number; bpm: number }[] = [];
  const per = rate * 60 / HOP_SAMPLES; // hops per minute
  for (let n = Math.ceil(per / 170); n <= Math.floor(per / 85); n++) out.push({ n: n, bpm: per / n });
  return out;
}

/**
 * The gate's G1 class: silence, then a dry kick with offbeat hats from about 12.5 s. With `n` hops per
 * beat and `ph` in eighths of a hop, every kick starts at that phase inside its hop; with `bpm` alone
 * the phase drifts. The show rests in the silence, drops on the first kick, and hears the kicks.
 */
function tempoPhase(rate: number, n: number, bpm: number, ph: number | null): Row {
  const label = 'sweep tempo/phase: silence, then kick + hats @' + bpm.toFixed(2) + (ph === null ? '' : ' phase ' + ph + '/8') + ' at ' + (rate / 1000) + ' kHz';
  const slow = bpm < 97;
  return lazy(label, rate, function () {
    const secs = 28;
    const tr = new Track(secs, 201);
    tr.floor(0, secs);
    const k0 = Math.ceil(12.5 * SR / HOP_SAMPLES);
    const s0 = k0 * HOP_SAMPLES + (ph === null ? 0.3 * HOP_SAMPLES : ph * HOP_SAMPLES / 8);
    const step = n > 0 ? n * HOP_SAMPLES : SR * 60 / bpm; // samples per beat
    const first = s0 / SR;
    let last = first;
    for (let j = 0; ; j++) {
      const t = (s0 + j * step) / SR;
      if (t > secs - 0.6) break;
      tr.kick(t, 0.6);
      tr.hat(t + step / SR / 2, 0.05);
      last = t;
    }
    return {
      track: tr,
      expect: {
        bpm: bpm, phase: [first + 6, secs], rest: [[11, first - 0.05]], peak: [[first + 0.5, secs]],
        drops: [first], drums: [[first, last]], heard: HEARD_SHARE,
      },
    };
  }, { limit: slow ? LIM_CLOCK_SLOW : LIM_CLOCK, limitKinds: slow ? ['phase', 'tempo'] : ['phase'] });
}

export type Pattern = 'four' | 'half' | 'dnb' | 'break' | 'sync' | 'dropout';
/** Where each pattern's kicks fall in a bar (beats). */
const KICK_AT: Record<Pattern, number[]> = {
  four: [0, 1, 2, 3], half: [0, 2], dnb: [0, 2.5], break: [0, 0.75, 2.5], sync: [0, 1.5], dropout: [0, 1, 2, 3],
};
const SNARE_AT: Record<Pattern, number[]> = { four: [], half: [], dnb: [1, 3], break: [1, 3], sync: [1, 3], dropout: [] };
const PATTERN_NAME: Record<Pattern, string> = {
  four: 'four on the floor', half: 'half time (kick on 1 and 3)', dnb: 'two-step drum and bass (kick on 1 and 3.5, snare on 2 and 4)',
  break: 'a breakbeat (kick on 1, 1.75 and 3.5, snare on 2 and 4)', sync: 'the syncopated kick (on 1 and 2.5, snare on 2 and 4)',
  dropout: 'four on the floor, the kick out every fourth bar',
};
export const PATTERNS: Pattern[] = ['four', 'half', 'dnb', 'break', 'sync', 'dropout'];
export const CELL_TEMPOS = [85, 125, 170];

export interface Cell {
  pattern: Pattern;
  bpm: number;
  rate?: number;
  pad?: number;   // a held chord in the mids, all through the row (default 0.04)
  lead?: number;  // a plucked saw arpeggio in eighths, all through the row
  sub?: number;   // a held 45 Hz sub under it all
  comp?: number;  // dB of gain into the master's limiter (0: none)
  mic?: boolean;  // through the laptop microphone's low cut (default true)
}

/**
 * One cell of the pattern sweep: about 16 s of the pattern, about 12 s of breakdown (held sub, the
 * pad and lead go on), then about 16 s of the pattern again. The show plays peak scenes while the
 * drums play, rests in the breakdown, drops once on the return, and keeps the beat on the kicks.
 */
function cell(c: Cell): Row {
  const rate = c.rate || 48000;
  const pad = c.pad === undefined ? 0.04 : c.pad;
  const parts = ['pad ' + pad];
  if (c.lead) parts.push('lead ' + c.lead);
  if (c.sub) parts.push('sub ' + c.sub);
  if (c.comp) parts.push('limiter ' + c.comp + ' dB');
  if (c.mic === false) parts.push('no mic model');
  const label = 'sweep ' + c.pattern + ' @' + c.bpm + ', ' + parts.join(', ') + (rate !== 48000 ? ' at ' + (rate / 1000) + ' kHz' : '');
  return lazy(label, rate, function () {
    const bs = 60 / c.bpm, bar = 4 * bs;
    const b1 = Math.ceil(16 / bar), b2 = b1 + Math.ceil(12 / bar), b3 = b2 + Math.ceil(16 / bar);
    const secs = T0 + b3 * bar + 1;
    const tr = new Track(secs, 301);
    const onBeat: number[] = [];
    const play = function (from: number, to: number): number[] {
      const ks: number[] = [];
      for (let b = from; b < to; b++) {
        const t = T0 + b * bar;
        const out = c.pattern === 'dropout' && (b - from) % 4 === 3;
        if (!out) {
          for (const k of KICK_AT[c.pattern]) {
            tr.kick(t + k * bs, 0.6); ks.push(t + k * bs);
            if (k === Math.round(k)) onBeat.push(t + k * bs);
          }
        }
        for (const sn of SNARE_AT[c.pattern]) tr.snare(t + sn * bs, 0.3);
        for (let h = 0; h < 8; h++) tr.hat(t + h * bs / 2, 0.05);
      }
      return ks;
    };
    const k1 = play(0, b1);
    tr.sub(T0 + b1 * bar, T0 + b2 * bar, 0.3, 45);
    const k2 = play(b2, b3);
    tr.pad(T0, secs - 0.5, pad);
    if (c.lead) tr.lead(T0, secs - 0.5, c.bpm, c.lead);
    if (c.sub) tr.sub(T0, secs - 0.5, c.sub, 45);
    if (c.comp) tr.limit(c.comp, 0.6 + (c.sub || 0));
    if (c.mic === false) tr.noMic();
    const lastKick = k1[k1.length - 1], back = k2[0];
    // The breakdown's sub comes in where the drums stop: without the mic's low cut it is heard as a kick
    const stop = T0 + b1 * bar;
    tr.returns.push(back);
    return {
      track: tr,
      expect: {
        bpm: c.bpm, octave: true, phase: [back + 5, secs], onBeat: onBeat,
        peak: [[6, lastKick + 1.5], [back + 0.5, secs]], rest: [[stop + 6, back - 0.05]],
        drops: [back], drums: [[k1[0], lastKick], [back, k2[k2.length - 1]]],
      },
    };
  }, cellLimit(c));
}

/** The marked limits of a pattern cell, by its pattern and tempo (each also run on main). */
function cellLimit(c: Cell): Partial<Row> {
  const why: string[] = [];
  const kinds: string[] = [];
  const add = function (text: string, ks: string[]): void { why.push(text); for (const k of ks) if (kinds.indexOf(k) < 0) kinds.push(k); };
  if (c.pattern === 'dnb' || c.pattern === 'break' || c.pattern === 'sync') add(LIM_SNARE, ['kickfx']);
  if (c.pattern === 'break') add(LIM_BREAK, ['phase', 'tempo']);
  if (c.pattern === 'half') add(LIM_HALF, ['phase']);
  if (c.bpm < 90) add(LIM_SLOW, c.pattern === 'four' || c.pattern === 'dropout' ? ['phase'] : BREAKDOWN_KINDS.concat(['phase']));
  return why.length ? { limit: why.join('; '), limitKinds: kinds } : {};
}

export function sweeps(): Row[] {
  const out: Row[] = [];
  // G1's class: every tempo whose beat is a whole number of hops, at eight phases of the hop, and a
  // drifting phase at every 2.5 BPM, at 48 and 44.1 kHz
  for (const rate of [48000, 44100]) {
    for (const w of wholeHopTempos(rate)) for (let ph = 0; ph < 8; ph++) out.push(tempoPhase(rate, w.n, w.bpm, ph));
    for (let bpm = 85; bpm <= 170; bpm += 2.5) out.push(tempoPhase(rate, 0, bpm, null));
  }
  // G2's and G3's classes: pattern x tempo x the level of the pad (or a lead) over them
  for (const p of PATTERNS) {
    for (const bpm of CELL_TEMPOS) {
      for (const pad of [0.04, 0.1, 0.15, 0.3, 0.5, 0.7]) out.push(cell({ pattern: p, bpm: bpm, pad: pad }));
      for (const lead of [0.1, 0.3, 0.7]) out.push(cell({ pattern: p, bpm: bpm, lead: lead }));
    }
  }
  // One axis at a time from those cells: the master's limiter (with a held sub for it to squeeze the
  // kick against), the microphone model off, and 44.1 kHz
  for (const p of PATTERNS) {
    for (const bpm of CELL_TEMPOS) {
      for (const pad of [0.15, 0.7]) for (const comp of [0, 4, 6]) out.push(cell({ pattern: p, bpm: bpm, pad: pad, sub: 0.15, comp: comp }));
      for (const pad of [0.04, 0.7]) out.push(cell({ pattern: p, bpm: bpm, pad: pad, mic: false }));
      for (const pad of [0.04, 0.7]) out.push(cell({ pattern: p, bpm: bpm, pad: pad, rate: 44100 }));
    }
  }
  return out;
}

/**
 * The limit table (limit-table.json, written by `node scripts/detector-phases.mjs --write-limits` from a sweep of
 * main's detector): for each row and hop phase where main fails a check its own limit does not excuse, the limit of
 * the table that names it and those checks. Applied to the rows for this run's phase only, so a row that main gets
 * right at a phase is held to it there. A table row that names no row of the table's rows is an error. The sweep's
 * writer (--write-limits) runs its shards with NO_LIMIT_TABLE=1: they load without the old table (which may name a
 * row renamed or removed since), and their failures beyond each row's own limit are the new table's cells.
 */
export interface LimitTable { cells: { row: string; limit: string; phases: { [k: string]: string[] } }[] }
export function applyLimitTable(all: Row[], phase: number, t: LimitTable, env: { [k: string]: string | undefined }): void {
  if (env.NO_LIMIT_TABLE === '1') return;
  const byName = new Map(all.map(function (r) { return [r.name, r]; }));
  // A row may hold cells of two limits (a trade's at some phases, its usual limit's at others), never two at one phase
  const held = new Set<string>();
  for (const c of t.cells) {
    const r = byName.get(c.row);
    if (!r) throw new Error('limit table: no row named ' + c.row + ' (regenerate it: scripts/detector-phases.mjs --write-limits)');
    const text = TABLE_LIMITS[c.limit];
    if (!text) throw new Error('limit table: no limit named ' + c.limit);
    for (const k of Object.keys(c.phases)) {
      if (held.has(c.row + '\n' + k)) throw new Error('limit table: two cells for ' + c.row + ' at hop phase ' + k);
      held.add(c.row + '\n' + k);
    }
    const kinds = c.phases[String(phase)];
    const at = Object.keys(c.phases).sort().join(', ');
    if (kinds) r.phaseLimit = { limit: c.limit + ': ' + text + ' (this row: at hop phases ' + at + ' of 8)', kinds: kinds };
  }
}

/** Marks each row of a trade list with its trade's limit (Row.trade); a name that is no row, or a limit not of the table, is an error. */
export function applyTrades(all: Row[], trades: { [limit: string]: string[] }): void {
  const byName = new Map(all.map(function (r) { return [r.name, r]; }));
  for (const lim of Object.keys(trades)) {
    if (!TABLE_LIMITS[lim]) throw new Error('trade list: no limit of the table named ' + lim);
    for (const n of trades[lim]) {
      const r = byName.get(n);
      if (!r) throw new Error('trade list: no row named ' + n);
      if (r.trade) throw new Error('trade list: ' + n + ' is on two lists');
      r.trade = lim;
    }
  }
}

// ---- The build (AudioFrame.build, onBuild): the way up inside a breakdown, and what is none ----

type Build = 'a riser' | 'a snare roll' | 'a riser and a snare roll' | 'a riser over kicks without their bass' |
  'kicks without their bass, faster and faster' | 'a riser, then a bar of nothing';

/** Hits from bar `from` to `to` of a build on the grid: quarters in its first half, eighths, then sixteenths in its last quarter. */
function roll(bpm: number, from: number, to: number, hit: (t: number, k: number) => void): void {
  for (let b = from * 4; b < to * 4; b++) {
    const k = (b - from * 4) / ((to - from) * 4);
    const per = k < 0.5 ? 1 : k < 0.75 ? 2 : 4;
    for (let s = 0; s < per; s++) hit(beat(bpm, b + s / per), k);
  }
}

/** One build over bars [from, to) of a breakdown. */
function layBuild(tr: Track, bpm: number, kind: Build, from: number, to: number): void {
  const end = kind === 'a riser, then a bar of nothing' ? to - 1 : to;
  if (kind.indexOf('a riser') === 0) tr.riser(beat(bpm, from * 4), beat(bpm, end * 4), 0.25);
  if (kind.indexOf('snare roll') >= 0) roll(bpm, from, end, function (t, k) { tr.snare(t, 0.15 + 0.2 * k); });
  if (kind === 'kicks without their bass, faster and faster') roll(bpm, from, end, function (t) { tr.killedKick(t, 0.6); });
  if (kind === 'a riser over kicks without their bass') for (let b = from * 4; b < end * 4; b++) tr.killedKick(beat(bpm, b), 0.6);
}

/**
 * A groove (kick, hats, offbeat bass, pad), a breakdown on a pad alone, a build of `bars` bars to the drop, and the
 * groove again; `twice`: the breakdown, build and drop a second time. The show hears each build by its last quarter
 * and it is over at the drop.
 */
function buildUp(kind: Build, bars: number, bpm: number, twice = false): Row {
  const calm = 8, on = 12;
  const tr = new Track(beat(bpm, 4 * (on + (twice ? 2 : 1) * (calm + bars + on))), 401);
  const drops: number[] = [], builds: NonNullable<Expect['builds']> = [], rest: [number, number][] = [], peak: [number, number][] = [];
  groove(tr, bpm, 0, on * 4, { bass: true });
  let bar = on;
  for (let i = 0; i < (twice ? 2 : 1); i++) {
    const from = bar + calm, to = from + bars;
    tr.pad(beat(bpm, bar * 4), beat(bpm, (kind === 'a riser, then a bar of nothing' ? to - 1 : to) * 4), 0.05);
    layBuild(tr, bpm, kind, from, to);
    groove(tr, bpm, to * 4, (to + on) * 4, { bass: true });
    const back = beat(bpm, to * 4);
    drops.push(back);
    tr.returns.push(back);
    rest.push([beat(bpm, bar * 4) + 6, back - 0.05]);
    peak.push([i ? drops[i - 1] + 0.5 : 6, beat(bpm, bar * 4 - 1) + 1.5]);
    builds.push({ from: beat(bpm, from * 4), by: beat(bpm, (from + bars * 0.75) * 4), until: back });
    bar = to + on;
  }
  peak.push([drops[drops.length - 1] + 0.5, tr.seconds]);
  return {
    name: 'build: ' + kind + ', ' + bars + ' bars' + (twice ? ', twice in the track' : '') + ' @' + bpm, track: tr,
    expect: { peak: peak, rest: rest, drops: drops, builds: builds },
  };
}

/** A riser of 8 bars that falls away into 16 more bars of pad: the build is given up, and none is heard at the return. */
function falseSummit(bpm: number): Row {
  const on = 12, calm = 8, up = 8, after = 16, end = on + calm + up + after;
  const tr = new Track(beat(bpm, 4 * (end + on)), 403);
  groove(tr, bpm, 0, on * 4, { bass: true });
  tr.pad(beat(bpm, on * 4), beat(bpm, end * 4), 0.05);
  tr.riser(beat(bpm, (on + calm) * 4), beat(bpm, (on + calm + up) * 4), 0.25);
  groove(tr, bpm, end * 4, (end + on) * 4, { bass: true });
  const back = beat(bpm, end * 4), top = beat(bpm, (on + calm + up) * 4);
  tr.returns.push(back);
  return {
    name: 'build: a riser of 8 bars that falls away into 16 bars of pad: the build is given up @' + bpm, track: tr,
    expect: { drops: [back], builds: [{ from: beat(bpm, (on + calm) * 4), by: beat(bpm, (on + calm + up * 0.75) * 4), until: top, over: 7 }] },
  };
}

type NoBuild = 'a pad alone' | 'steady hats' | 'a lead that comes in at once' | 'a voice over a pad' | 'snares on 2 and 4 and hats';

/** A breakdown of 24 bars with no rise in it, whatever else plays: no build is heard in it. */
function noBuild(kind: NoBuild, bpm: number): Row {
  const on = 12, bars = 24, end = on + bars;
  const tr = new Track(beat(bpm, 4 * (end + on)), 405);
  groove(tr, bpm, 0, on * 4, { bass: true });
  const a = beat(bpm, on * 4), z = beat(bpm, end * 4);
  tr.pad(a, z, 0.05);
  if (kind === 'steady hats') for (let b = on * 4; b < end * 4; b++) for (let s = 0; s < 4; s++) tr.hat(beat(bpm, b + s / 4), 0.05);
  if (kind === 'a lead that comes in at once') tr.lead(beat(bpm, (on + 12) * 4), z, bpm, 0.2);
  if (kind === 'a voice over a pad') tr.talk(a + 4, z - 1, 0.05);
  if (kind === 'snares on 2 and 4 and hats') for (let b = on * 4; b < end * 4; b++) { if (b % 2) tr.snare(beat(bpm, b), 0.25); for (let s = 0; s < 2; s++) tr.hat(beat(bpm, b + s / 2), 0.05); }
  groove(tr, bpm, end * 4, (end + on) * 4, { bass: true });
  tr.returns.push(z);
  return { name: 'build: none in a breakdown of 24 bars on ' + kind + ' @' + bpm, track: tr, expect: { builds: [] } };
}

/**
 * What a build must not outlast: a riser of 8 bars, then the groove comes back `dB` quieter than it was. The engine may
 * rest on into those drums (LIM_QUIET_RETURN); the build is over in them all the same (every row's check).
 */
function buildQuieter(dB: number, bpm: number): Row {
  const on = 12, calm = 8, up = 8, end = on + calm + up;
  const tr = new Track(beat(bpm, 4 * (end + 16)), 407);
  groove(tr, bpm, 0, on * 4, { bass: true });
  tr.pad(beat(bpm, on * 4), beat(bpm, end * 4), 0.05);
  tr.riser(beat(bpm, (on + calm) * 4), beat(bpm, end * 4), 0.25);
  tr.gainAt(beat(bpm, end * 4) - 0.02, -dB);
  groove(tr, bpm, end * 4, (end + 16) * 4, { bass: true });
  return {
    name: 'build: a riser of 8 bars, then the groove comes back ' + dB + ' dB quieter @' + bpm, track: tr, limit: LIM_QUIET_RETURN, limitKinds: QUIET_RETURN_KINDS,
    expect: { builds: [{ from: beat(bpm, (on + calm) * 4), by: beat(bpm, (on + calm + up * 0.75) * 4), until: beat(bpm, end * 4) }] },
  };
}

/**
 * A riser of 8 bars into a groove whose kicks the engine does not hear: a limited master, each kick lifting the held
 * bass by `dB` (LIM_COMPRESSED). The show rests on through those drums, or drops and is called back into its breakdown;
 * the build is over in them all the same, though hats and a lead play on.
 */
function buildLimited(dB: number, bpm: number): Row {
  const on = 12, calm = 8, up = 8, end = on + calm + up, z = end + 16;
  const tr = new Track(beat(bpm, z * 4), 409);
  groove(tr, bpm, 0, on * 4, { bass: true });
  tr.pad(beat(bpm, on * 4), beat(bpm, end * 4), 0.05);
  tr.riser(beat(bpm, (on + calm) * 4), beat(bpm, end * 4), 0.25);
  const ks: number[] = [];
  for (let b = end * 4; b < z * 4; b++) ks.push(beat(bpm, b));
  tr.squashed(beat(bpm, end * 4), beat(bpm, z * 4), ks, dB);
  groove(tr, bpm, end * 4, z * 4, { kick: 0 });
  tr.lead(beat(bpm, end * 4), beat(bpm, z * 4), bpm, 0.1);
  return {
    name: 'build: a riser of 8 bars, then a groove on a limited master (its kick lifts the bass ' + dB + ' dB) @' + bpm, track: tr, limit: LIM_COMPRESSED,
    expect: { builds: [{ from: beat(bpm, (on + calm) * 4), by: beat(bpm, (on + calm + up * 0.75) * 4), until: beat(bpm, end * 4) }] },
  };
}

/** 16th hats from beat `from` to `to`, open or closed, their level from `a` to `z` in even steps of dB. */
function hatsOpening(tr: Track, bpm: number, from: number, to: number, a: number, z: number, decay = 0.08): void {
  const n = (to - from) * 4;
  for (let i = 0; i < n; i++) tr.hat(beat(bpm, from + i / 4), a * Math.pow(z / a, i / n), decay, 5000);
}

type Opening = 'comes back 6 dB quieter' | 'comes back 8 dB quieter' | 'comes back 6 dB quieter and bright' | 'is a limited master\'s' | 'is a limited master\'s, turned down 5 dB';

/**
 * A rise in the highs over drums the engine rests through: a groove, then (after a breakdown on a pad, with a riser for
 * the bright one) a groove that `how`, its hats opening over 16 bars. Nothing in it is a build.
 */
function openingGroove(how: Opening, bpm: number): Row {
  const on = 12, gap = 8, len = 24, from = on + gap, z = from + len;
  const tr = new Track(beat(bpm, z * 4), 411);
  const limited = how.indexOf('is a') === 0, bright = how.indexOf('bright') > 0, down = how === 'is a limited master\'s, turned down 5 dB';
  const ks = function (a: number, b: number): number[] { const out: number[] = []; for (let i = a; i < b; i++) out.push(beat(bpm, i)); return out; };
  if (down) { // one limited groove throughout, turned down where the others have their breakdown
    tr.squashed(beat(bpm, 0), beat(bpm, z * 4), ks(0, z * 4), 3);
    groove(tr, bpm, 0, z * 4, { kick: 0, hats: false });
    hatsOpening(tr, bpm, 0, from * 4, 0.05, 0.05);
    tr.gainAt(beat(bpm, on * 4), -5);
  } else {
    groove(tr, bpm, 0, on * 4, { bass: true });
    tr.pad(beat(bpm, on * 4), beat(bpm, from * 4), 0.05);
    if (bright) tr.riser(beat(bpm, on * 4), beat(bpm, from * 4), 0.25);
    if (limited) { tr.squashed(beat(bpm, from * 4), beat(bpm, z * 4), ks(from * 4, z * 4), 3); groove(tr, bpm, from * 4, z * 4, { kick: 0, hats: false }); }
    else { groove(tr, bpm, from * 4, z * 4, { bass: true, hats: false }); tr.gainAt(beat(bpm, from * 4) - 0.02, how.indexOf('8 dB') > 0 ? -8 : -6); }
  }
  if (bright) hatsOpening(tr, bpm, from * 4, z * 4, 0.3, 0.3);
  else { hatsOpening(tr, bpm, from * 4, (from + 4) * 4, 0.05, 0.05); hatsOpening(tr, bpm, (from + 4) * 4, (from + 20) * 4, 0.05, 0.25); hatsOpening(tr, bpm, (from + 20) * 4, z * 4, 0.25, 0.25); }
  return {
    name: 'build: none in drums the show rests through, their hats opening: a groove that ' + how + ' @' + bpm, track: tr,
    limit: limited ? LIM_COMPRESSED : LIM_QUIET_RETURN, limitKinds: QUIET_RETURN_KINDS.concat(['phase', 'tempo']),
    expect: bright ? { builds: [{ from: beat(bpm, on * 4), by: beat(bpm, from * 4), until: beat(bpm, from * 4) }] } : { builds: [] },
  };
}

/** The groove's own hats rise over its last 8 bars; the kick and bass stop and the hats go on level: that rise led into the breakdown, not up from it. */
function riseBefore(bpm: number): Row {
  const on = 16, bars = 16, end = on + bars;
  const tr = new Track(beat(bpm, 4 * (end + 12)), 413);
  groove(tr, bpm, 0, on * 4, { bass: true, hats: false });
  hatsOpening(tr, bpm, 0, (on - 8) * 4, 0.08, 0.08);
  hatsOpening(tr, bpm, (on - 8) * 4, on * 4, 0.08, 0.16);
  hatsOpening(tr, bpm, on * 4, end * 4, 0.16, 0.16);
  tr.pad(beat(bpm, on * 4), beat(bpm, end * 4), 0.05);
  groove(tr, bpm, end * 4, (end + 12) * 4, { bass: true });
  tr.returns.push(beat(bpm, end * 4));
  return { name: 'build: none on hats that rose before the breakdown and stay level in it @' + bpm, track: tr, expect: { builds: [] } };
}

/** Hats that open over 8 bars of a breakdown, then play on level for 16: one build, given up, and none on the level hats. */
function levelAfter(bpm: number): Row {
  const on = 12, calm = 8, up = 8, after = 16, end = on + calm + up + after, a = on + calm;
  const tr = new Track(beat(bpm, 4 * (end + 12)), 415);
  groove(tr, bpm, 0, on * 4, { bass: true });
  tr.pad(beat(bpm, on * 4), beat(bpm, end * 4), 0.05);
  hatsOpening(tr, bpm, on * 4, a * 4, 0.05, 0.05);
  hatsOpening(tr, bpm, a * 4, (a + up) * 4, 0.05, 0.25);
  hatsOpening(tr, bpm, (a + up) * 4, end * 4, 0.25, 0.25);
  groove(tr, bpm, end * 4, (end + 12) * 4, { bass: true });
  tr.returns.push(beat(bpm, end * 4));
  return {
    name: 'build: hats that open over 8 bars of a breakdown, then play on level for 16 bars: one build, given up @' + bpm, track: tr,
    expect: { builds: [{ from: beat(bpm, a * 4), by: beat(bpm, (a + up) * 4), until: beat(bpm, (a + up) * 4), over: 20 }] },
  };
}

export function buildRows(): Row[] {
  const out: Row[] = [];
  for (const bpm of [128, 140]) {
    for (const k of ['a riser', 'a snare roll', 'a riser and a snare roll', 'a riser over kicks without their bass',
      'kicks without their bass, faster and faster', 'a riser, then a bar of nothing'] as const) out.push(buildUp(k, 8, bpm));
    out.push(buildUp('a riser and a snare roll', 16, bpm));
    out.push(buildUp('kicks without their bass, faster and faster', 16, bpm));
    out.push(falseSummit(bpm));
    for (const k of ['a pad alone', 'steady hats', 'a lead that comes in at once', 'a voice over a pad', 'snares on 2 and 4 and hats'] as const) out.push(noBuild(k, bpm));
    for (const dB of [6, 9]) out.push(buildQuieter(dB, bpm));
    for (const dB of [2, 4]) out.push(buildLimited(dB, bpm));
    for (const how of ['comes back 6 dB quieter', 'comes back 8 dB quieter', 'comes back 6 dB quieter and bright', 'is a limited master\'s', 'is a limited master\'s, turned down 5 dB'] as const) out.push(openingGroove(how, bpm));
    out.push(riseBefore(bpm));
    out.push(levelAfter(bpm));
    for (const bars of [16, 32]) out.push(buildUp('a riser', bars, bpm));
  }
  out.push(buildUp('a riser and a snare roll', 8, 138, true));
  out.push(buildUp('a riser and a snare roll', 8, 150));
  for (const rate of [44100, 96000]) out.push(atRate(rate, function () { return buildUp('a riser and a snare roll', 8, 138); }));
  return out;
}

// ---- In a reverberant room (src/visualizer/room.ts): far from the speakers its tail fills the bass between the kicks ----

const LIM_ROOM_FIRST = 'in a big, hard hall a set that opens on a groove whose bass hardly swells with the beat does not tell the show that it is in a room: it rests until a groove that swells more has played (the detector before rested through it anywhere in the set)';
const LIM_ROOM_LUCK = 'in a big, hard hall it is luck, at some phases of the hop, which of the first kicks after a breakdown stands out: the drop\'s flash can come 1.5 s late or be called off two bars after it, and a lone impact can prove itself as the drop (the detector before does the same at the same phases)';
const LIM_ROOM_PUMP = 'in a reverberant room a breakdown on a held bass at full level that a sidechain ducks on every beat sounds as a groove does there: the show leaves its breakdown for a while, and the return comes without a flash (the detector before did the same)';

type RoomGroove = 'a long offbeat bass under a late kick' | 'a long offbeat bass under a soft kick' | 'a loud rolling bass under a soft kick' | 'a rolling bass under a late kick';

/** Beats [b0, b1) of a groove whose kick has little room over its bass. */
function fullGroove(tr: Track, bpm: number, kind: RoomGroove, b0: number, b1: number): void {
  const q = 60 / bpm;
  for (let b = b0; b < b1; b++) {
    const t = beat(bpm, b);
    if (kind.indexOf('late kick') > 0) tr.lateKick(t, 0.4); else tr.kick(t, 0.3);
    if (kind.indexOf('a long') === 0) tr.bassNote(t + q * 0.3, q * 0.6, 0.6);
    else for (let s = 1; s < 4; s++) tr.rollNote(t + s * q / 4, q * (kind.indexOf('a loud') === 0 ? 0.25 : 0.24), kind.indexOf('a loud') === 0 ? 1 : 0.7);
    for (let s = 1; s < 4; s++) tr.hat(t + s * q / 4, 0.05);
  }
}

/** The room is known after a minute of clear groove (room.ts FIRST), here within 100 s: from then on the show stays up through the groove. `after`: this groove came first, and told of the room. */
function roomGroove(kind: RoomGroove, bpm: number, room: string, seed: number, after?: RoomGroove): Row {
  const secs = after ? 180 : 130, from = after ? Math.ceil(100 * bpm / 240) * 4 : 0, tr = new Track(secs, 501);
  if (after) fullGroove(tr, bpm, after, 0, from);
  fullGroove(tr, bpm, kind, from, Math.floor((secs - 1) * bpm / 60));
  tr.pad(T0, secs - 0.5, 0.04);
  return { name: 'room: a groove, ' + kind + (after ? ', after ' + after : '') + ', ' + room + ' ' + seed + ' @' + bpm, track: tr, room: { name: room, seed: seed }, expect: { peak: [[100, secs]], drums: [[100, secs - 1.5]] } };
}

/** The room known, a breakdown of 16 bars and its return: the show rests in it from 10 s in and the drop comes with the drums. */
type RoomBreak = 'a pad' | 'a held bass at full level' | 'a held bass ducked on every beat' | 'a pad, a lone impact in it' | 'a pad, a held bass that comes in after 4 bars';
function roomBreak(on: RoomBreak, bpm: number, room: string, seed: number): Row {
  const b1 = Math.ceil(100 * bpm / 240) * 4, b2 = b1 + 64, b3 = b2 + 48, stop = beat(bpm, b1), back = beat(bpm, b2);
  const tr = new Track(beat(bpm, b3), 503);
  groove(tr, bpm, 0, b1, { bass: true });
  tr.pad(stop, back, 0.05);
  if (on === 'a held bass at full level') tr.sub(stop, back, 1.1, 60);
  if (on === 'a pad, a held bass that comes in after 4 bars') tr.sub(stop + 16 * 60 / bpm, back, 1.1, 60);
  const hit = stop + 24 * 60 / bpm;
  if (on === 'a pad, a lone impact in it') tr.impact(hit, 1);
  if (on === 'a held bass ducked on every beat') tr.ducked(stop, back, bpm, 'bass', 0.6, 0.15);
  groove(tr, bpm, b2, b3, { bass: true });
  tr.returns.push(back);
  return {
    name: 'room: a breakdown on ' + on + ' and its return, ' + room + ' ' + seed + ' @' + bpm, track: tr, room: { name: room, seed: seed },
    expect: { peak: [[60, stop - 1], [back + 1.5, tr.seconds]], rest: on === 'a pad, a lone impact in it' ? [[hit + callOff(bpm) + 0.3, back - 0.05]] : [[stop + 10, back - 0.05]],
      lone: on === 'a pad, a lone impact in it' ? [hit] : undefined, drops: [back], dropLate: PROVED_LATE, drums: [[60, stop - 1], [back, tr.seconds - 1]] },
  };
}

export function roomRows(): Row[] {
  const out: Row[] = [
    roomGroove('a long offbeat bass under a late kick', 138, 'far', 1), roomGroove('a long offbeat bass under a late kick', 138, 'boomy', 1),
    roomGroove('a long offbeat bass under a late kick', 145, 'boomy', 1), roomGroove('a long offbeat bass under a soft kick', 138, 'boomy', 2),
    roomGroove('a loud rolling bass under a soft kick', 138, 'boomy', 1), roomGroove('a rolling bass under a late kick', 138, 'boomy', 2, 'a long offbeat bass under a soft kick'),
    roomGroove('a rolling bass under a late kick', 138, 'boomy', 2),
  ];
  Object.assign(out[out.length - 1], { limit: LIM_ROOM_FIRST, limitKinds: ['peak', 'B'] });
  for (const room of ['far', 'boomy']) for (const on of ['a pad', 'a pad, a lone impact in it', 'a pad, a held bass that comes in after 4 bars', 'a held bass at full level', 'a held bass ducked on every beat'] as const) out.push(roomBreak(on, 138, room, 1));
  for (const row of out) {
    if (row.name.indexOf('a held bass ducked') > 0 && row.room!.name === 'boomy') Object.assign(row, { limit: LIM_ROOM_PUMP, limitKinds: BREAKDOWN_KINDS });
    else if ((row.name.indexOf('a lone impact') > 0 || row.name.indexOf('a held bass at full level') > 0) && row.room!.name === 'boomy') Object.assign(row, { limit: LIM_ROOM_LUCK, limitKinds: BREAKDOWN_KINDS.concat(['lone']) });
  }
  return out;
}

export function rows(): Row[] {
  const out: Row[] = [];
  // A loud room: a held sub under the kick. The louder hat is an open hat
  // above 1 kHz at 0.8 over the kick's 0.6; the offbeat bass a plucked
  // 55 Hz note. Main pulses the picture on them (onKick off the kick).
  for (const bpm of [120, 128, 138, 150]) {
    out.push(steady(bpm, '', { sub: 0.3 }));
    out.push(steady(bpm, '+ louder offbeat hat', { sub: 0.3, loudHat: true }, 'B2'));
    out.push(steady(bpm, '+ offbeat bass', { sub: 0.3, bass: true }, 'B2'));
    out.push(steady(bpm, '+ both', { sub: 0.3, loudHat: true, bass: true }, 'B2'));
  }
  for (const dB of [-6, -9, -12, 6, 9, 12]) out.push(level(dB));
  for (const dB of [6, 4, 3, 2]) out.push(compressed(dB));
  // The gate's B2 run: the hat louder than the kick, over a limited master
  for (const bpm of [128, 140]) out.push(compressed(6, bpm, { loudHat: true }, 'B2'));
  const both = compressed(6, 140, { loudHat: true, bass: true }, 'B2');
  both.limit = 'at the microphone the offbeat bass note is louder in the bass band than the limited kick';
  out.push(both);
  out.push(clipped(140));
  for (const bpm of [128, 140]) {
    for (const bars of [8, 32]) {
      out.push(breakdown(bpm, bars, {}));
      out.push(breakdown(bpm, bars, { impact: true }));
      out.push(breakdown(bpm, bars, { build: true }));
    }
  }
  for (const bpm of [120, 128, 140]) out.push(sparse(bpm, 2, true));
  for (const bpm of [128, 140]) out.push(sparse(bpm, 4, true));
  for (const bpm of [120, 128, 140]) out.push(sparse(bpm, 2, false));
  for (const bpm of [128, 140]) out.push(sparse(bpm, 4, false));
  for (const bpm of [120, 128, 140]) { out.push(sparseReturn(bpm, 2, true)); out.push(sparseReturn(bpm, 2, false)); }
  for (const bpm of [128, 140]) out.push(sparseReturn(bpm, 4, true));
  // Swells in the bass band during a breakdown: two equal tones beating, a tremolo, a pumped sub.
  // Main and plan A get them right but for 4 Hz beating with nothing else (a marked limit).
  for (const hz of [1.5, 2, 2.5, 3, 4]) {
    for (const pad of [false, true]) {
      const r = beating(hz, pad, 'beat');
      if (hz === 4 && !pad) { r.limit = LIM_SWELL; r.limitKinds = ['drop']; }
      out.push(r);
    }
  }
  out.push(beating(2, false, 'tremolo'));
  out.push(beating(0, true, 'pump'));
  for (const gap of [1.4, 1.65, 1.9, 2.5]) out.push(loneHits(gap));
  for (const rate of [44100, 48000, 96000, 192000]) {
    out.push(atRate(rate, function () { return steady(128, '', { sub: 0.3 }); }));
    out.push(atRate(rate, function () { return compressed(2); }));
    out.push(atRate(rate, heldSine));
    out.push(atRate(rate, function () { return breakdown(140, 8, {}); }));
  }
  out.push(compressedStep(12));
  out.push(compressedStep(-12));
  out.push(compressedLong());
  out.push(compressedReturn());
  out.push(twoHits());
  out.push(beatingSubs());
  out.push(silentOpening());
  out.push(kickIntro());
  out.push(quietMinute());
  out.push(talking());
  out.push(silence());
  for (const r of proofWindows()) out.push(r);
  for (const bpm of [120, 140]) out.push(halfTimeLevel(bpm));
  for (const kind of ['dropout', 'fills'] as const) for (const bass of [true, false]) for (const dB of [0, -6, -9, -12]) out.push(levelFill(dB, kind, bass));
  for (const dB of [0, -3, -3.5, -4, -5, -6, -9]) for (const sn of [true, false]) out.push(quieterReturn(dB, sn));
  for (const p of CUT_PATTERNS) for (const bass of [true, false]) for (const dB of CUT_DB) { out.push(cutGroove(dB, p, bass)); out.push(cutGrooveBreak(dB, p, bass)); out.push(cutReturn(dB, p, bass)); }
  for (const bpm of [128, 140]) for (const sub of [false, true]) out.push(snareBuild(bpm, sub));
  for (const bpm of [128, 140]) out.push(quietThumps(bpm));
  for (const k of ['snares 2 and 4', 'quarter snares', 'impact, then a quiet thump', 'impact, then a snare build', 'impact, then a quiet thump over a held sub'] as const) out.push(gateR5(k));
  for (const r of lateBassRows()) out.push(r);
  for (const r of round2Rows()) out.push(r);
  for (const r of round3Rows()) out.push(r);
  for (const k of PERCUSSION) for (const bars of [8, 12]) for (const bpm of [120, 128, 140]) out.push(percussionBreakdown(k, bars, bpm));
  for (const k of GATE_M1) out.push(gateM1(k));
  for (const r of m1Rows()) out.push(r);
  for (const r of kickLaneRows()) out.push(r);
  for (const r of buildRows()) out.push(r);
  for (const r of roomRows()) out.push(r);
  const all = out.concat(sweeps());
  applyTrades(all, TRADES);
  applyLimitTable(all, hopPhase(), limitTable as LimitTable, process.env);
  return all;
}
