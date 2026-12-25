// Can the microphone be trusted where the laptop stands? The part of tools/mic-check.mjs that judges: what a recording
// holds (its grooves, breakdowns and drops, read from its own bass with the whole recording in hand, which the show does
// not have), and how the show's own detector did on it.

export interface Break { from: number; drop: number }
export interface Sections { grooves: [number, number][]; breaks: Break[] }

/** The mean over `secs` around each step of a series. */
function around(x: ArrayLike<number>, step: number, secs: number): Float64Array {
  const sum = new Float64Array(x.length + 1), out = new Float64Array(x.length), half = Math.round(secs / step / 2);
  for (let i = 0; i < x.length; i++) sum[i + 1] = sum[i] + x[i];
  for (let i = 0; i < x.length; i++) {
    const a = Math.max(0, i - half), b = Math.min(x.length, i + half + 1);
    out[i] = (sum[b] - sum[a]) / (b - a);
  }
  return out;
}

/**
 * The recording's grooves (8 s and more with the bass near its loud level, a bar's hole filled) and its breakdowns
 * (between two of them, 8 s and more with the bass well under it), from the bass energy per `step` seconds.
 */
const NEAR = 3; // dB under the loud level

export function sections(bass: ArrayLike<number>, step: number): Sections {
  const level = Array.from(around(bass, step, 2), function (e) { return 10 * Math.log10(e + 1e-12); });
  const loud = level.slice().sort(function (a, b) { return a - b; })[Math.floor(level.length * 0.9)];
  const runs: [number, number][] = [];
  for (let i = 0; i < level.length; i++) {
    if (level[i] <= loud - NEAR) continue;
    const t = i * step, last = runs[runs.length - 1];
    if (last && t - last[1] < 2.5) last[1] = t; else runs.push([t, t]);
  }
  const grooves = runs.filter(function (g) { return g[1] - g[0] >= 8; });
  const breaks: Break[] = [];
  for (let i = 1; i < grooves.length; i++) {
    const from = grooves[i - 1][1], drop = grooves[i][0];
    const inside = level.slice(Math.round(from / step), Math.round(drop / step)).sort(function (a, b) { return a - b; });
    if (drop - from >= 8 && inside[inside.length >> 1] < loud - NEAR - 2) breaks.push({ from: from, drop: drop });
  }
  return { grooves: grooves, breaks: breaks };
}

/** What the detector did: the spans it rested in (to Infinity if it never came back) and the drops it flashed. */
export interface Did { rests: [number, number][]; drops: number[] }
export interface BreakSeen extends Break { restedAfter: number | null; backAfter: number | null; flash: boolean }
export interface Verdict {
  groove: number;      // s of groove
  rested: number;      // s of it the show would have rested in
  falseDrops: number;  // drops flashed inside it, or in a breakdown before its end
  breaks: BreakSeen[];
  answer: 'yes' | 'no' | 'cannot tell';
  why: string;
}

const over = function (spans: [number, number][], a: number, b: number): number {
  return spans.reduce(function (n, s) { return n + Math.max(0, Math.min(b, s[1]) - Math.max(a, s[0])); }, 0);
};

/** The show finds the beat again where the recording begins: the groove counts from here (s). */
const LEARNS = 10;
export const MOST_RESTED = 0.1;

export function verdict(s: Sections, did: Did): Verdict {
  let groove = 0, rested = 0, falseDrops = 0;
  for (const g of s.grooves) {
    const a = Math.max(LEARNS, g[0] + 2), b = g[1] - 1;
    if (b <= a) continue;
    groove += b - a;
    rested += over(did.rests, a, b);
    falseDrops += did.drops.filter(function (d) { return d > Math.max(a, g[0] + 4) && d < b; }).length;
  }
  for (const b of s.breaks) falseDrops += did.drops.filter(function (d) { return d > b.from + 1 && d < b.drop - 2; }).length;
  const breaks = s.breaks.map(function (b): BreakSeen {
    const rest = did.rests.filter(function (r) { return r[0] < b.drop - 1 && r[1] > b.from + 1; });
    // Found: at rest for most of it once the 4 s have passed that the show waits
    const found = over(did.rests, b.from + 4, b.drop - 0.5) >= 0.5 * (b.drop - b.from - 4.5);
    const left = did.rests.filter(function (r) { return r[0] < b.drop + 1 && r[1] > b.drop + 0.5; }).reduce(function (n, r) { return Math.max(n, r[1]); }, b.drop);
    return {
      from: b.from, drop: b.drop, restedAfter: found ? Math.max(0, rest[0][0] - b.from) : null, backAfter: left - b.drop < 8 ? left - b.drop : null,
      flash: did.drops.some(function (d) { return Math.abs(d - b.drop) < 2; }),
    };
  });
  const found = breaks.filter(function (b) { return b.restedAfter !== null; }).length, stuck = breaks.filter(function (b) { return b.backAfter === null; }).length;
  let answer: Verdict['answer'] = 'yes', why = '';
  if (groove < 45 || !breaks.length) {
    answer = 'cannot tell';
    why = groove < 45 ? 'it has only ' + Math.round(groove) + ' s of groove at its full bass' : 'no breakdown stands out of it, with a groove before and after. If you did record one, a hum or boom of the place hides it, and the microphone cannot be trusted there';
  } else if (rested > MOST_RESTED * groove) { answer = 'no'; why = 'the show rests through ' + Math.round(100 * rested / groove) + ' % of the groove'; }
  else if (falseDrops > 2) { answer = 'no'; why = 'the show flashes ' + falseDrops + ' false drops'; }
  else if (stuck) { answer = 'no'; why = 'the show stays at rest after ' + stuck + ' of ' + breaks.length + ' drops'; }
  // On a clean signal the show misses a breakdown now and then too: that says more of the track than of the microphone
  else if (!found) { answer = 'cannot tell'; why = 'the show rests in none of its breakdowns, which can be the track'; }
  return { groove: groove, rested: rested, falseDrops: falseDrops, breaks: breaks, answer: answer, why: why };
}
