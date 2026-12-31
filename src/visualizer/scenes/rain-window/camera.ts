// Where Rain Window's camera stands, chapter by chapter, and how it goes from one place to the next.
//
//   intro        in the storm's clouds, down out of them backwards, over the lake
//   groove       back over the lake and the land, slower and slower, until we are behind the window as the vocal tease begins (way.ts)
//   breakdown 1  back until the whole window is seen, and nothing of what stands on the sill; to where the finger writes, and with it
//   build 1      one move, until the word fills the picture: the first drop comes into that
//   peak 1       before the glass, in the storm
//   round 2      the reveal (way.ts): one breath out, into the room: the cups and the pot low on the right, then the photograph low on the
//                left, and always the window, where the sun is about to rise; and one breath in, to the word, for the drop
//   peak 2       back into the room and down, as somebody leans on the sill at that window: the photograph lies low on the left, just in
//                the picture, and we look out: at the lake, the word and the sun that rises to the left of it
//   build 3      once more to the glass, and through it; then up, slowly at first, faster and faster
//
// The camera stands exactly where its chapter puts it, so that what comes into the picture comes on its beat. Where the story
// jumps it goes on from where it is, and the way that is left runs out (CameraWay).
//
// It moves as somebody does who stands in that room: every way begins slowly and settles slowly, the eyes turn a little before the
// body follows, and nobody walks up to a thing to look at it: what matters comes into the picture at its edge, and the window stays in the middle.

import { DROP_BEATS, Story } from '../../story';
import { ease, mod } from '../kit';
import { c01, lerp } from './contract';
import { behindAt, fewBeats, FINALE, flownAt, lastWay, longOf, PHOTO_AT, revealFor, TEA_AT, wayIn } from './way';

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

/** The same, but the eyes are `ahead` of the body: they look already where it will look. */
function led(way: Array<[number, Pose]>, x: number, ahead: number): Pose { const a = along(way, x), b = along(way, x + ahead); return [a[0], a[1], a[2], b[3], b[4]]; }

/**
 * The word as wide as the picture: at the first drop with the hand under it; at the second from higher up, so that the ridge the sun
 * comes over stands above it, and the lake and the meadow are what is behind it; and at the third.
 */
const WHOLE_1 = see(0, -0.12, 4.95, 0, -0.16), WHOLE_2 = see(0.6, 1.4, 4.7, 0.25, 1.08), WHOLE = see(0, -0.5, 4.7, 0, 0.55);
/** The first drop goes back a little from it, to here. */
const AFTER_1 = see(0, 0.05, 5.7, 0, 0.25);
/** From where we go when a cue takes us out of the room up into the storm. */
export const BEFORE_THE_GLASS = WHOLE;
/** Close behind the glass in the first groove, from its first beat to its last (the way in ends at the second); and the whole window, with nothing of what stands on the sill. */
const GROOVE = [see(-0.9, 0.35, 5.6, -0.2, 0.65), see(0.9, 0.55, 6.8, 0.2, 0.70)], WINDOW = see(0, 1.05, 10.6, 0, 1.02);
/** With the finger, by how much it has written; then, by the end of the breakdown, all of the word and the hand under it. A short breakdown stays before the word. */
const PEN: Array<[number, Pose]> = [[0, see(-2.0, 0.35, 5.2, -1.85, 0.55)], [0.3, see(-1.5, 0.2, 4.9, -1.2, 0.45)], [0.6, see(-0.2, 0.35, 5.3, 0, 0.5)], [1, see(0.35, 0.2, 6.1, 0.15, 0.25)]];
const WRITTEN = see(0, -0.05, 8.4, 0, 0.1), NEAR_BY = see(0.2, 0.1, 7.6, 0.1, 0.25);
/** In a peak we wander, without ever hurrying, from one place to the next: in the storm before the glass; */
const STORM = [see(-1.3, 0.35, 8.0, -0.3, 0.45), see(1.6, 0.6, 8.8, 0.4, 0.55), see(-1.9, 0.2, 6.9, -0.5, 0.5), see(0.4, 0.9, 9.6, 0, 0.7)];
/**
 * on the fair day low over the sill, looking out. From down there the photograph lies low in the left of the picture, never cut off, and the
 * front of the sill is still under its edge. The sun climbs to the left through this peak (Look.climb): we go to the right as it does (lastWay),
 * so that it stays clear between the window's post and the word, which is over us now, and never behind either.
 */
const LOW: Array<[number, Pose]> = [[0, see(-4.2, -1.65, 10.8, -1.40, -1.90)], [0.5, see(-3.35, -1.52, 11.6, -1.35, -1.93)], [1, see(-2.2, -1.42, 11.9, -0.92, -1.75)]];
/**
 * The way down there from the word that fills the picture, `b` beats after the second drop: to the side first, so that the sun does not pass behind
 * the word as that rises over it, and back; then down. It takes 32 beats: nobody jumps up from a window he has just looked out of.
 */
const LEANS = 32, DOWN: Array<[number, Pose]> = [[1, WHOLE_2], [16, see(-3.5, 0.75, 7.6, -1.75, 0.45)], [LEANS, LOW[0][1]]];
/** As the clouds gather for the third drop we rise from the sill, slowly, and go to the glass. */
const RISES = see(-2.2, -1.4, 11.5, -0.95, -1.7);
function lowAt(b: number, way: number): Pose {
  const at = along(LOW, way), k = ease(b / LEANS);
  return led(DOWN, b, 1.5).map(function (x, i) { return x + k * (at[i] - LOW[0][1][i]); }) as Pose;
}
/** So many beats from one to the next. */
const LEG = 32;
/** Where we are on that way `b` beats after we left `from`. */
function wander(from: Pose, places: Pose[], b: number): Pose { const i = Math.floor(b / LEG), n = places.length; return between(i ? places[(i - 1) % n] : from, places[i % n], ease(b / LEG - i)); }
/** How far out we are (m) when nothing of the land has been seen for a while: there the way over it may end, the storm goes on (RainWindow.fly). */
const OUT = -260;
/** Which way we look on the flight, beats after the third drop: at the word; ahead, with the land falling away under us; up, into the clouds; ahead again. */
const NOSE: Array<[number, Pose]> = [[1.5, WHOLE], [6.2, [0, 0, 0, 0, 0.05]], [10.4, [0, 0, 0, 0, 0.25]], [15, [0, 0, 0, 0, 0.04]]];
/** And on the way in, by how far on it we are: ahead, among the clouds; down, where the lake opens; and up again to the far shore, as the land comes under us. */
const GAZE: Array<[number, Pose]> = [[0, [0, 0, 0, 0, -0.02]], [0.16, [0, 0, 0, 0, -0.06]], [0.36, [0, 0, 0, -0.02, -0.13]], [0.52, [0, 0, 0, -0.04, -0.13]], [0.70, [0, 0, 0, -0.06, -0.08]], [0.90, [0, 0, 0, GROOVE[1][3], 0]], [1, GROOVE[1]]];
/** Out there we are where the way in says. Beside the glass and over its middle only when we come to it. */
function comingIn(u: number): Pose {
  const m = behindAt(u), inside = ease(m / 0.56 + 0.2), look = along(GAZE, u);
  return [GROOVE[1][0] * inside, GROOVE[1][1] * inside, zAt(m), look[3], look[4]];
}

/**
 * The reveal's way. One breath out: back from the glass and a little to the right, until the cups and the pot stand low in the
 * right of the picture; there we stay, and drift; then further back and to the left, and at its moment the photograph lies low in
 * the left of it. Behind both, the window, and the sky over the notch in the hills. And one breath in, slowly, to the word.
 */
function revealWay(few: number): Array<[number, Pose]> {
  const goes = Math.max(lerp(TEA_AT, PHOTO_AT, 0.38), PHOTO_AT - 3.1 * few);
  return [
    [0, see(0.5, 0.3, 7.2, 0.35, 0.5)], [0.6 * TEA_AT, see(1.2, 0.1, 7.9, 1.0, 0.2)], [TEA_AT + 0.4 * few, see(2.4, -1.05, 9.4, 2.18, -1.86)], [goes, see(2.65, -0.65, 9.9, 2.55, -1.8)],
    [PHOTO_AT + 0.4 * few, see(-0.25, 0.98, 14.1, -0.2, -0.80)], [1, see(-0.45, 1.05, 14.5, -0.3, -0.72)], [1.12, see(-0.4, 1.05, 14.3, -0.28, -0.68)], [1.97, WHOLE_2],
  ];
}

/**
 * So many metres behind the window (under 0: before it) as the camera's z. In the room a unit is 10 cm; outside it is that at
 * the glass and longer and longer the further out: so nothing jumps where we go through, neither the land nor the pieces of
 * the window, and it is never a long way back from anywhere. metresAt is the other way.
 */
function zAt(m: number): number { return m < 0 ? -1.95 * Math.log(1 - m / 0.195) : m * 10; }
export function metresAt(z: number): number { return z < 0 ? -0.195 * (Math.exp(-z / 1.95) - 1) : z * 0.1; }

/** What the scene knows besides: how far the reveal is, and what a few beats of it are; how much of the word is written; how far on the way in we are, and for how many beats we have been behind the window since. */
export interface Far { r: number; few: number; pen: number; inn: number; here: number }
/** The camera's place as a pure function of the story. `t`: the weather's seconds (up in the storm it sways). */
export function poseFor(s: Readonly<Story>, t: number, { r = revealFor(s), few = fewBeats(s), pen = 1, inn = wayIn(s), here = s.beatsIn }: Partial<Far> = {}): Pose {
  const p = c01(s.p), b = s.beatsIn, d = s.drops;
  if (d >= FINALE && s.chapter !== 'intro') {
    // through the window, slowly at first, and up, faster and faster (way.ts); then ahead, with the small turns of a ship
    const hit = s.chapter === 'drop' && d === FINALE, sway = hit ? ease((b - 8) / 8) : 1;
    return [0, hit ? lerp(-0.5, 0, ease(b / 6)) : 0, zAt(hit ? Math.max(OUT, WHOLE[2] / 10 - flownAt(b)) : OUT),
      sway * 0.07 * Math.sin(t * 0.17), (hit ? along(NOSE, b)[4] : 0.04) + sway * 0.05 * Math.sin(t * 0.23 + 1)];
  }
  if (inn < 1) return comingIn(inn);
  switch (s.chapter) {
    case 'intro': return wander(GROOVE[1], GROOVE, here);   // (in before it ends: the groove's slow walk has begun)
    case 'groove':
      return d === 0 ? wander(GROOVE[1], GROOVE, here) : d === 1 ? wander(WHOLE_1, STORM, b) : between(see(-1.4, 0.9, 16.4, -0.3, -0.35), see(1.2, 0.9, 13.6, 0.2, 0), p);
    case 'breakdown': {
      if (d === 1) break;
      if (d > 1) return between(RISES, see(0.2, -0.3, 7.4, 0.1, 0.35), ease(b / 16));
      const len = s.beatsLeft === null ? 0 : b + s.beatsLeft, wide = len ? Math.min(16, 0.16 * len) : 6, there = len ? Math.min(44, 0.32 * len) : 16, done = len ? (p - 0.72) / 0.28 : (b - 28) / 40;
      const finger = between(along(PEN, pen), WRITTEN, ease(done));   // (in a short one it has begun before we are there)
      return between(NEAR_BY, led([[0, GROOVE[1]], [wide, WINDOW], [there, finger]], b, 1.5), longOf(s));
    }
    case 'build':
      if (d === 1) break;
      return d === 0 ? between(WRITTEN, WHOLE_1, ease(p / 0.94)) : along([[0, see(0.8, 0.2, 7.2, 0, 0.5)], [0.35, see(0.2, -0.3, 8.4, 0, 0.5)], [0.97, WHOLE]], p);
    case 'drop':
      return d === 1 ? between(WHOLE_1, AFTER_1, ease((b - 2) / 14)) : lowAt(b, 0);
    case 'peak':
      if (d === 1 && r > 0) break;
      return d === 1 ? wander(AFTER_1, STORM, b) : lowAt(DROP_BEATS + b, lastWay(s));
    case 'outro':
      if (d === 1 && r < 1.4) break;
      return between(see(-1.0, 1.0, 16.2, -0.1, -0.35), see(0, 0.9, 13.0, 0, -0.1), ease(p));
  }
  return led(revealWay(few), r, 0.3 * few);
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
