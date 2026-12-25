// The Web Audio BiquadFilterNode, by the formulas of the Web Audio API
// spec (section "Filters characteristics"), so the harness splits a signal
// into bands exactly as the page asks the browser to. For lowpass and
// highpass the spec reads Q in dB: alpha = sin(w0) / (2 * 10^(Q/20)); for
// bandpass Q is the plain ratio: alpha = sin(w0) / (2 * Q).

export class Biquad {
  private b0 = 1; private b1 = 0; private b2 = 0; private a1 = 0; private a2 = 0;
  private x1 = 0; private x2 = 0; private y1 = 0; private y2 = 0;

  constructor(type: string, freq: number, q: number, sampleRate: number) {
    const w0 = 2 * Math.PI * freq / sampleRate;
    const cw = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * (type === 'bandpass' ? q : Math.pow(10, q / 20)));
    let b0: number, b1: number, b2: number;
    if (type === 'lowpass') { b0 = (1 - cw) / 2; b1 = 1 - cw; b2 = (1 - cw) / 2; }
    else if (type === 'highpass') { b0 = (1 + cw) / 2; b1 = -(1 + cw); b2 = (1 + cw) / 2; }
    else if (type === 'bandpass') { b0 = alpha; b1 = 0; b2 = -alpha; }
    else throw new Error('harness biquad: unsupported type ' + type);
    const a0 = 1 + alpha;
    this.b0 = b0 / a0; this.b1 = b1 / a0; this.b2 = b2 / a0;
    this.a1 = -2 * cw / a0; this.a2 = (1 - alpha) / a0;
  }

  /** Filter `x` into `y` (they may be the same array), keeping state across calls. */
  run(x: Float32Array, y: Float32Array): void {
    let x1 = this.x1, x2 = this.x2, y1 = this.y1, y2 = this.y2;
    const b0 = this.b0, b1 = this.b1, b2 = this.b2, a1 = this.a1, a2 = this.a2;
    for (let i = 0; i < x.length; i++) {
      const xi = x[i];
      const yi = b0 * xi + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = xi; y2 = y1; y1 = yi;
      y[i] = yi;
    }
    this.x1 = x1; this.x2 = x2; this.y1 = y1; this.y2 = y2;
  }
}
