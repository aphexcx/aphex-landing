// How big the scene render targets are, and what they fall back to when the GPU will not complete them.

/** The device pixel ratio is used up to this. */
export const MAX_RATIO = 1.5;

/**
 * The most pixels a scene target holds: 2880x1620, what a 1920x1080 window asks at the ratio cap (a 4K
 * screen in the Mac's "looks like 1080p" mode). Every 1920x1080 window is drawn as before. A bigger one
 * (a 4K screen at ratio 1, 2560x1440 at 1.5) draws at 2880x1620 and the screen scales it up by 4/3, which
 * cannot be told from the floor; the two scene targets then ask about 534 MiB in place of 949 (their
 * 4-sample color alone: 285 MiB in place of 506).
 */
export const PIXEL_BUDGET = 2880 * 1620;

/** One way to build the targets: samples per pixel, the share of the pixels kept, half-float or 8-bit color. */
export interface Rung { samples: number; pixels: number; float: boolean }

/**
 * Tried in this order after every (re)allocation until the GPU says every framebuffer is complete:
 * fewer samples, then fewer pixels, then a plainer format.
 */
export const RUNGS: Rung[] = [
  { samples: 4, pixels: 1, float: true },
  { samples: 2, pixels: 1, float: true },
  { samples: 0, pixels: 1, float: true },
  { samples: 0, pixels: 0.5, float: true },
  { samples: 0, pixels: 0.25, float: true },
  { samples: 0, pixels: 0.25, float: false },
];

/** The render size for a cssW x cssH window at a device pixel ratio, a quality (0..1) and a rung's share of pixels. */
export function targetSize(cssW: number, cssH: number, ratio: number, quality: number, pixels: number): { w: number; h: number } {
  const r = Math.min(ratio > 0 ? ratio : 1, MAX_RATIO);
  let w = cssW * r, h = cssH * r;
  const over = (w * h) / PIXEL_BUDGET;
  if (over > 1) { w /= Math.sqrt(over); h /= Math.sqrt(over); }
  const k = quality * Math.sqrt(pixels);
  return { w: Math.max(2, Math.floor(w * k)), h: Math.max(2, Math.floor(h * k)) };
}

/**
 * What the two scene targets hold, in bytes (an estimate: drivers pad): color and a 4-byte depth at every
 * sample, and when multisampled also the color and depth they resolve into (three r183 gives the resolve
 * framebuffer a depth buffer of its own).
 */
export function targetBytes(w: number, h: number, rung: Rung): number {
  const color = rung.float ? 8 : 4;
  const px = w * h;
  const one = px * (rung.samples * (color + 4) + color + 4);
  return 2 * one;
}

/** The first rung from `from` on whose targets `complete` accepts, or -1 when none is accepted. */
export function climbDown(from: number, complete: (rung: Rung) => boolean): number {
  for (let i = Math.max(0, from); i < RUNGS.length; i++) if (complete(RUNGS[i])) return i;
  return -1;
}

/** For the stats overlay: "2880x1620 4x half-float 534 MiB". */
export function describe(w: number, h: number, rung: Rung): string {
  return w + 'x' + h + ' ' + (rung.samples > 0 ? rung.samples + 'x' : 'no AA') + ' ' +
    (rung.float ? 'half-float' : '8-bit') + ' ' + Math.round(targetBytes(w, h, rung) / 1048576) + ' MiB';
}
