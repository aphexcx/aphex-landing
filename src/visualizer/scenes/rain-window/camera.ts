// Where Rain Window's camera stands, chapter by chapter, and how it goes from one place to the next.
//
//   intro        in the storm's clouds, down out of them over the lake, and back, further and further, until we are behind the window
//   breakdown 1  back until the whole window is seen, and nothing of what stands on the sill; to where the finger writes, and with it
//   build 1      one move, until the word fills the picture: the first drop comes into that
//   peak 1       before the glass, in the storm
//   round 2      the reveal (way.ts): back from the right, the cups and the pot; the photograph; down to it; and into the word again
//   build 3      once more to the glass, and through it; then up, slowly at first, faster and faster
//
// The camera stands exactly where its chapter puts it, so that what comes into the picture comes on its beat. Where the story
// jumps it goes on from where it is, and the way that is left runs out (CameraWay).

import { Story } from '../../story';
import { ease, mod } from '../kit';
import { c01, lerp } from './contract';
import { downAt, fewBeats, FINALE, flownAt, longOf, PHOTO_AT, revealFor, TEA_AT } from './way';

/** Where the camera stands (room units; z under 0: out in the storm) and which way it looks: so much to the side and up for every unit ahead. */
export type Pose = [number, number, number, number, number];
/** From x, y, z it looks at a place on the glass, or (`lz`) before it. */
function see(x: number, y: number, z: number, lx: number, ly: number, lz = 0): Pose { return [x, y, z, (lx - x) / (z - lz), (ly - y) / (z - lz)]; }
/** The same view from so much of the way to the glass. */
function nearer(a: Pose, k: number): Pose { const by = a[2] * k; return [a[0] + a[3] * by, a[1] + a[4] * by, a[2] - by, a[3], a[4]]; }
function between(a: Pose, b: Pose, k: number): Pose { return a.map(function (x, i) { return lerp(x, b[i], k); }) as Pose; }
/**
 * A smooth way through poses, each at its own moment: it rests at both ends, and between two poses no number of it goes beyond
 * either (monotone cubics), so that nothing comes into the picture between two that do not see it.
 */
function along(way: Array<[number, Pose]>, x: number): Pose {
  const n = way.length - 1;
  if (x <= way[0][0]) return way[0][1];
  if (x >= way[n][0]) return way[n][1];
  let k = 0;
  while (x > way[k + 1][0]) k++;
  const h = way[k + 1][0] - way[k][0], t = (x - way[k][0]) / h, t2 = t * t, t3 = t2 * t;
  return way[k][1].map(function (a, i) {
    const rise = function (j: number): number { return (way[j + 1][1][i] - way[j][1][i]) / (way[j + 1][0] - way[j][0]); };
    const slope = function (j: number): number { if (j === 0 || j === n) return 0; const u = rise(j - 1), v = rise(j); return u * v > 0 ? 2 * u * v / (u + v) : 0; };
    return a * (2 * t3 - 3 * t2 + 1) + way[k + 1][1][i] * (3 * t2 - 2 * t3) + h * (slope(k) * (t3 - 2 * t2 + t) + slope(k + 1) * (t3 - t2));
  }) as Pose;
}

/**
 * The word as wide as the picture: at the first drop with the hand under it; at the second a step to the right and higher, so
 * that the sun stands over it, not behind it, the hills and the lake are what is behind it, and the tree beside it; and at the third.
 */
const WHOLE_1 = see(0, -0.12, 4.95, 0, -0.16), WHOLE_2 = see(1.3, 0.35, 4.6, 0.32, 0.78), WHOLE = see(0, -0.5, 4.7, 0, 0.55);
/** From where we go when a cue takes us out of the room up into the storm. */
export const BEFORE_THE_GLASS = WHOLE;
/** Close behind the glass in the first groove, from its first beat to its last; and the whole window, with nothing of what stands on the sill. */
const GROOVE = [see(-0.9, 0.35, 5.6, -0.2, 0.65), see(0.9, 0.55, 6.8, 0.2, 0.70)], WINDOW = see(0, 1.05, 10.6, 0, 1.02);
/** With the finger, by how much it has written; then, by the end of the breakdown, all of the word and the hand under it. A short breakdown stays before the word. */
const PEN: Array<[number, Pose]> = [[0, see(-2.0, 0.35, 5.2, -1.85, 0.55)], [0.3, see(-1.5, 0.2, 4.9, -1.2, 0.45)], [0.6, see(-0.2, 0.35, 5.3, 0, 0.5)], [1, see(0.35, 0.2, 6.1, 0.15, 0.25)]];
const WRITTEN = see(0, -0.05, 8.4, 0, 0.1), NEAR_BY = see(0.2, 0.1, 7.6, 0.1, 0.25);
/** In a peak four places, a phrase each: in the storm before the glass (nearer each time they come round); on the fair day by turns before the word and back in the room. */
const STORM = [see(-0.5, 0.3, 7.6, -0.1, 0.4), see(1.9, 0.7, 8.6, 0.5, 0.6), see(-2.2, 0.1, 6.9, -0.6, 0.5), see(0.3, 1.1, 9.8, 0, 0.7)];
const FAIR = [see(1.2, 0.3, 8.0, 0.35, 0.75), see(-1.2, 0.7, 13.4, -0.2, -0.2), see(3.2, 0.5, 13.8, 0.4, -0.85), see(-0.9, 0.2, 9.6, 0.15, 0.6)];
/** How far out we are (m) when nothing of the land has been seen for a while: there the way over it may end, the storm goes on (RainWindow.fly). */
const OUT = -260;
/** Which way we look on the flight, beats after the third drop: at the word; ahead, with the land falling away under us; up, into the clouds; ahead again. */
const NOSE: Array<[number, Pose]> = [[1.5, WHOLE], [6.2, [0, 0, 0, 0, 0.05]], [10.4, [0, 0, 0, 0, 0.25]], [15, [0, 0, 0, 0, 0.04]]];

/**
 * The reveal's way: back from the right, the cups and the pot, and further; then one long breath to the left, slowly at first,
 * the word whole and the photograph still just beyond the picture's edge; at its moment that comes in too, and on we go, down to it: we stand at the
 * sill's left end and look along it, the photograph before us, then the word's light on the wood, and the cups. Up again into
 * the open day, and into the word for the drop.
 */
function revealWay(few: number): Array<[number, Pose]> {
  const comes = PHOTO_AT - 0.95 * few, down = Math.min(1, PHOTO_AT + 2.4 * few);
  return [
    [0, see(1.4, 0.5, 6.4, 1.2, 0.5)], [0.5 * TEA_AT, see(3.2, 0.1, 8.3, 2.55, -0.4)], [TEA_AT, see(5.8, -0.5, 9.7, 3.95, -1.88)],
    [lerp(TEA_AT, comes, 0.42), see(6.9, -0.4, 11.7, 5.5, -1.7)], [lerp(TEA_AT, comes, 0.74), see(5.7, -0.05, 12.7, 5.6, -1.8)], [comes, see(3.0, 0.5, 13.2, 5.35, -1.9)],
    [PHOTO_AT + 0.10 * few, see(-1.15, 0.85, 12.9, 0.45, -1.75)], [lerp(PHOTO_AT, down, 0.52), see(-3.0, 0.85, 11.0, -1.0, -2.5)], [down, see(-4.3, 0.8, 8.4, -2.5, -3.4, 2.0)], [1.11, see(-5.1, 0.6, 8.0, -2.6, -3.6, 2.1)],
    [1.26, see(-2.8, 0.8, 10.8, -1.5, -2.45)], [1.4, see(0, 0.1, 13.4, 0, -0.7)], [1.97, WHOLE_2],
  ];
}

/**
 * So many metres behind the window (under 0: before it) as the camera's z. In the room a unit is 10 cm; outside it is that at
 * the glass and longer and longer the further out: so nothing jumps where we go through, neither the land nor the pieces of
 * the window, and it is never a long way back from anywhere. metresAt is the other way.
 */
function zAt(m: number): number { return m < 0 ? -1.95 * Math.log(1 - m / 0.195) : m * 10; }
export function metresAt(z: number): number { return z < 0 ? -0.195 * (Math.exp(-z / 1.95) - 1) : z * 0.1; }

/**
 * The camera's place as a pure function of the story. `t`: the weather's seconds (up in the storm it sways); `r`: how far the
 * reveal is, `few`: a few beats of that; `pen`: how much of the word is written.
 */
export function poseFor(s: Readonly<Story>, variant: number, t: number, r = revealFor(s), pen = 1, few = fewBeats(s)): Pose {
  const p = c01(s.p), b = s.beatsIn, d = s.drops, v = mod(variant, 4);
  if (d >= FINALE && s.chapter !== 'intro') {
    // through the window, slowly at first, and up, faster and faster (way.ts); then ahead, with the small turns of a ship
    const hit = s.chapter === 'drop' && d === FINALE, sway = hit ? ease((b - 8) / 8) : 1;
    return [0, hit ? lerp(-0.5, 0, ease(b / 6)) : 0, zAt(hit ? Math.max(OUT, WHOLE[2] / 10 - flownAt(b)) : OUT),
      sway * 0.07 * Math.sin(t * 0.17), (hit ? along(NOSE, b)[4] : 0.04) + sway * 0.05 * Math.sin(t * 0.23 + 1)];
  }
  switch (s.chapter) {
    case 'intro': {
      const q = c01((p - 0.22) / 0.74), m = lerp(-38, GROOVE[0][2] / 10, 1 - Math.pow(1 - q * q * (1.6 - 0.6 * q), 2.4)), inside = ease(m / 0.56 + 0.2), low = 1 - downAt(p);
      return [GROOVE[0][0] * inside, GROOVE[0][1] * inside, zAt(m), GROOVE[0][3] * inside, lerp(lerp(0.10, -0.06, ease(low / 0.7)), GROOVE[0][4], ease((q - 0.35) / 0.6))];
    }
    case 'groove':
      return d === 0 ? between(GROOVE[0], GROOVE[1], p) : d === 1 ? STORM[v] : between(see(-1.4, -0.5, 16.4, 0, -0.45), see(1.2, -0.5, 13.6, 0, -0.1), p);
    case 'breakdown': {
      if (d === 1) break;
      if (d > 1) return see(0.2, -0.3, 7.4, 0.1, 0.35);
      const known = s.beatsLeft !== null, wide = known ? 9 : 3, there = known ? 17 : 8, done = known ? (p - 0.72) / 0.28 : (b - 28) / 40;
      const finger = between(along(PEN, pen), WRITTEN, ease(done));   // (in a short one it has begun before we are there)
      return between(NEAR_BY, along([[0, GROOVE[1]], [wide, WINDOW], [there, finger]], b), longOf(s));
    }
    case 'build':
      if (d === 1) break;
      return d === 0 ? between(WRITTEN, WHOLE_1, ease(p / 0.94)) : along([[0, see(0.8, 0.2, 7.2, 0, 0.5)], [0.35, see(0.2, -0.3, 8.4, 0, 0.5)], [0.97, WHOLE]], p);
    case 'drop':
      return d === 1 ? between(WHOLE_1, see(0, 0.05, 5.7, 0, 0.25), ease((b - 2) / 14)) : between(WHOLE_2, see(1.45, 0.35, 5.6, 0.36, 0.84), ease((b - 2) / 13));
    case 'peak':
      if (d === 1 && r > 0) break;
      return d === 1 ? nearer(STORM[v], 0.18 * p) : FAIR[v];
    case 'outro':
      if (d === 1 && r < 1.4) break;
      return between(see(-1.0, 0.2, 16.2, 0, -0.45), see(0, 0.2, 13.0, 0, -0.45), ease(p));
  }
  return along(revealWay(few), r);
}

/**
 * The camera's way from frame to frame: the pose the story asks for and, after a jump of the story, what is left of the way
 * there, which runs out as a spring does (critically damped): it goes on from where it was, as fast as it was.
 */
export class CameraWay {
  private pose: Pose = [0, 0, 0, 0, 0];
  private goes: Pose = [0, 0, 0, 0, 0];      // how fast the pose moves (a second)
  private left: Pose = [0, 0, 0, 0, 0];      // how far from it we are still, and how fast that goes
  private leftGoes: Pose = [0, 0, 0, 0, 0];
  private anew = false;                      // the frame before was a jump: how fast the new way goes shows only now
  /** Where it is now. */
  now: Pose = [0, 0, 0, 0, 0];

  /** We stand here now, whatever the way was: from here it goes on. */
  stand(at: Pose): void { for (let i = 0; i < 5; i++) { this.pose[i] = at[i]; this.goes[i] = this.left[i] = this.leftGoes[i] = 0; } }
  /** `cut`: it stands there at once. `jump`: the story has jumped. `quick`: how fast the rest of a way runs out (a second). `free`: the pose may go as fast as it likes (the flights), and no step of it is a jump. */
  go(to: Pose, dt: number, how: { cut: boolean; jump: boolean; quick: number; free: boolean }): Pose {
    const { pose, goes, left, leftGoes, now } = this, far = !how.free && Math.hypot(to[0] - pose[0], to[1] - pose[1], to[2] - pose[2]) > 0.35;
    for (let i = 0; i < 5; i++) {
      if (how.cut) left[i] = leftGoes[i] = goes[i] = 0;
      else if (how.jump || far) { left[i] += pose[i] - to[i]; leftGoes[i] += goes[i]; goes[i] = 0; }
      else if (dt > 0) { goes[i] = (to[i] - pose[i]) / dt; if (this.anew) leftGoes[i] -= goes[i]; }   // (so that both together go on as fast as it went)
      const j = leftGoes[i] + how.quick * left[i], e = Math.exp(-how.quick * dt);
      left[i] = (left[i] + j * dt) * e; leftGoes[i] = (leftGoes[i] - how.quick * j * dt) * e;
      pose[i] = to[i]; now[i] = to[i] + left[i];
    }
    if (how.cut) this.anew = false; else if (how.jump || far) this.anew = true; else if (dt > 0) this.anew = false;
    return now;
  }
}
