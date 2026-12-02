// The hop phase of a run (scripts/detector-phases.mjs sets it): PAD8=k starts the stream the engine hears with k/8
// of its hop of zeros (test/harness/run.ts); the limit table applies its limits for that phase (test/harness/rows.ts).

/** This run's hop phase, k of 8 (PAD8: unset is 0); anything but a whole number from 0 to 7 is refused by name. */
export function hopPhase(): number {
  const v = process.env.PAD8;
  const k = v === undefined || v === '' ? 0 : Number(v);
  if (!(Number.isInteger(k) && k >= 0 && k <= 7)) throw new Error('harness: PAD8 must be a whole number from 0 to 7, not ' + v);
  return k;
}
