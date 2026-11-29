// URL options of /live/ that need parsing.

/**
 * `?q=<0.3 to 1>` fixes the render quality. A value that is not a number
 * counts as absent: null, and the quality adjusts by itself.
 */
export function fixedQuality(q: string | null): number | null {
  const v = q === null || q.trim() === '' ? NaN : Number(q);
  return isFinite(v) ? Math.max(0.3, Math.min(1, v)) : null;
}
