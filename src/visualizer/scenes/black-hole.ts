// Black Hole: after 'Kerr Newman Black Hole' by baopinsui, shadertoy.com/view/wXdfzj.
// The reference is a physically exact general-relativity renderer; this scene is our own code and takes
// only the look: a black hole with a glowing accretion disk whose light is bent over and under the
// shadow, a thin photon ring, stars smeared around the edge, and a slow, majestic orbit.
//
// How it draws: every pixel's ray is bent by the hole on its way out (photon paths in a Schwarzschild
// field obey x'' = -1.5 h^2 x / r^5 in units of the horizon radius, h = |x cross x'|), stepping with a
// leapfrog integrator. On the way the ray picks up the disk wherever it crosses the disk's plane, the
// disk's glowing haze, the photon ring where it skims r = 1.5, and the Aphex logo: a colossal luminous
// sign hanging far behind the hole, whose light the hole bends into an arc above it. What is left of
// the ray reaches the lensed stars and nebula.

import * as THREE from 'three';
import { Frame, ShaderScene } from '../scene';

const FRAG = /* glsl */ `
uniform sampler2D uSdf;
uniform vec3 uCamPos, uCamR, uCamU, uCamF;
uniform float uTanH;
uniform vec3 uSpin;          // two shear-limited disk clocks (x, y) and their crossfade (z)
uniform vec3 uLogoC, uLogoR, uLogoU, uLogoN;
uniform float uWave;         // radius of the bar's flare wave in the disk
uniform float uHeat;         // smoothed bass + kick: how hot the inner disk runs
uniform float uCalm;         // 0 with the kick in, 1 in a breakdown (smoothed)
uniform float uSweep;        // position of the glint that sweeps the logo

const float RIN = 3.0;       // inner edge of the disk (innermost stable orbit)
const float ROUT = 17.0;

float h31(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }

// Value noise, periodic in x with period per (so it wraps cleanly round the disk)
float pnoise(vec2 x, float per) {
  vec2 i = floor(x), f = fract(x);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float i0 = mod(i.x, per), i1 = mod(i.x + 1.0, per);
  float a = hash21(vec2(i0, i.y)), b = hash21(vec2(i1, i.y));
  float c = hash21(vec2(i0, i.y + 1.0)), d = hash21(vec2(i1, i.y + 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbmP(vec2 x, float per) {
  float s = 0.0, a = 0.55;
  for (int i = 0; i < 4; i++) {
    s += a * pnoise(x, per);
    x = vec2(x.x * 2.0, x.y * 2.0 + 3.1);
    per *= 2.0;
    a *= 0.5;
  }
  return s;
}
float vn3(vec3 x) {
  vec3 i = floor(x), f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1, 0, 0)), f.x), mix(h31(i + vec3(0, 1, 0)), h31(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(h31(i + vec3(0, 0, 1)), h31(i + vec3(1, 0, 1)), f.x), mix(h31(i + vec3(0, 1, 1)), h31(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}

// Disk colour by temperature (0 cold .. 1 white hot), from the live palette
vec3 ramp(float t) {
  vec3 hot = mix(uColA, vec3(1.0), 0.3);
  vec3 c = mix(uColC * 0.5, uColB, smoothstep(0.05, 0.55, t));
  return mix(c, hot, smoothstep(0.55, 1.0, t));
}

// One crossing of the disk plane at hp, ray travelling along dir. rgb = light, a = opacity.
vec4 disk(vec3 hp, vec3 dir) {
  float r = length(hp.xz);
  float phi = atan(hp.z, hp.x);
  float om = pow(r / RIN, -1.5);
  float lr = log(r);
  vec2 q1 = vec2((phi - om * uSpin.x) * (32.0 / TAU), lr * 10.0);
  vec2 q2 = vec2((phi - om * uSpin.y) * (32.0 / TAU), lr * 10.0 + 17.0);
  float n = mix(fbmP(q2, 32.0), fbmP(q1, 32.0), uSpin.z);
  // Fine orbit-aligned filaments
  float fil = mix(pnoise(vec2((phi - om * uSpin.y) * (96.0 / TAU), lr * 60.0 + 5.0), 96.0),
                  pnoise(vec2((phi - om * uSpin.x) * (96.0 / TAU), lr * 60.0), 96.0), uSpin.z);
  float env = smoothstep(RIN * 0.92, RIN * 1.06, r) * (1.0 - smoothstep(ROUT * 0.5, ROUT, r));
  // Doppler beaming and gravitational redshift
  float v = clamp(sqrt(0.5 / max(r - 1.0, 0.5)), 0.0, 0.6) * 0.8;
  vec3 vt = normalize(vec3(-hp.z, 0.0, hp.x));
  float g = sqrt(1.0 - v * v) / (1.0 + v * dot(vt, dir));
  float D = g * sqrt(max(1.0 - 1.0 / r, 0.05));
  float x = (r - RIN) / (ROUT - RIN);
  float temp = clamp(1.05 - x * 1.4 + (n - 0.5) * 0.5 + (D - 1.0) * 0.7 + uHeat * 0.15, 0.0, 1.0);
  float dens = env * (0.35 + 1.3 * n * n) * (0.75 + 0.5 * fil);
  float rings = 0.82 + 0.18 * sin(r * 7.0 + n * 6.0);
  float bright = exp(-x * 3.2) * 3.2 + 0.25;
  bright *= rings * pow(D, 3.0);
  bright *= 1.0 + (0.35 * uKick + 0.25 * uBeat) * uInt * exp(-x * 4.0);
  // The bar's flare wave rolling outward through the disk
  float wave = exp(-pow((r - uWave) * 1.1, 2.0)) * uInt * (1.0 - smoothstep(RIN, ROUT, uWave) * 0.7);
  vec3 col = ramp(temp) * bright * dens + ramp(0.9) * wave * dens * 1.6;
  // Sparks: small hot clumps riding the flow
  float spark = 0.0;
  for (int k = 0; k < 2; k++) {
    vec2 sq = vec2((phi - om * (k == 0 ? uSpin.x : uSpin.y)) * (48.0 / TAU), lr * 14.0 + float(k) * 0.5);
    vec2 sid = floor(sq);
    float sh = hash21(vec2(mod(sid.x, 48.0), sid.y + float(k) * 31.0));
    vec2 sf = fract(sq) - 0.5;
    spark += step(0.93, sh) * exp(-dot(sf, sf) * 40.0) * (k == 0 ? uSpin.z : 1.0 - uSpin.z);
  }
  col += ramp(1.0) * spark * env * (0.6 + 2.5 * uHigh);
  float alpha = clamp(dens * (1.1 - x * 0.6), 0.0, 0.97);
  return vec4(col, alpha);
}

float sdLogo(vec2 p) {
  vec2 b = vec2(1.0, 0.25);
  vec2 q = clamp(p, -b, b);
  float d = (textureLod(uSdf, vec2(q.x * 0.5 + 0.5, q.y * 2.0 + 0.5), 0.0).r - 0.5) * 0.25;
  return d + length(p - q);
}

// The luminous sign behind the hole. lp in logo space, lod for the logo texture. rgb = light, a = cover
vec4 beacon(vec2 lp, float lod) {
  if (abs(lp.x) > 1.4 || abs(lp.y) > 0.6) return vec4(0.0);
  vec2 uv = vec2(lp.x * 0.5 + 0.5, lp.y * 2.0 + 0.5);
  vec2 L = (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) ? vec2(0.0) : textureLod(uLogo, uv, lod).rg;
  float sd = sdLogo(lp);
  float rim = exp(-abs(sd) * 160.0);
  float inner = smoothstep(0.0, -0.03, sd);
  float gas = vn3(vec3(lp * vec2(9.0, 9.0), uTime * 0.15)) * 0.6 + vn3(vec3(lp * 31.0, uTime * 0.3)) * 0.4;
  float scan = 0.82 + 0.18 * sin(lp.y * 520.0);
  float sweep = exp(-pow((lp.x + lp.y * 0.8 - uSweep) * 5.0, 2.0));
  vec3 c = mix(uColC, uColB, gas) * L.x * (0.45 + 0.4 * inner) * scan;
  c += uColA * rim * (1.6 + 1.2 * uBeat);
  c += mix(uColB, uColA, 0.5) * L.y * 0.28;
  c += uColA * sweep * L.x * (0.5 + 1.2 * uBeat);
  return vec4(c, L.x * 0.9);
}

vec3 sky(vec3 d, float pix) {
  vec3 col = vec3(0.0);
  for (int l = 0; l < 3; l++) {
    float sc = 90.0 * pow(2.1, float(l));
    vec3 q = d * sc;
    vec3 id = floor(q);
    float h = h31(id + float(l) * 19.7);
    if (h > 0.86) {
      vec3 off = vec3(h31(id + 3.1), h31(id + 7.7), h31(id + 11.3)) - 0.5;
      vec3 f = fract(q) - 0.5 - off * 0.6;
      float s = max(0.06, pix * sc * 0.75);
      float b = exp(-dot(f, f) / (s * s)) * (0.06 / s) * pow((h - 0.86) / 0.14, 3.0) * 3.0;
      b = min(b, 4.0);
      float tw = 0.75 + 0.25 * sin(uTime * (3.0 + h * 9.0) + h * 40.0) * (0.4 + uHigh);
      vec3 sc2 = mix(uColA, vec3(1.0), 0.6);
      sc2 = mix(sc2, uColB, step(0.97, h31(id + 5.5)) * 0.7);
      col += sc2 * b * tw;
    }
  }
  // A faint galactic band with dust lanes
  vec3 gn = normalize(vec3(0.35, 1.0, 0.25));
  float band = exp(-pow(dot(d, gn), 2.0) * 9.0);
  float neb = vn3(d * 3.0) * 0.5 + vn3(d * 7.0) * 0.3 + vn3(d * 17.0) * 0.2;
  float dust = smoothstep(0.35, 0.75, vn3(d * 5.0 + 4.0));
  col += mix(uColC, uColB, neb) * band * neb * neb * (0.22 + 0.12 * uCalm) * (1.0 - dust * 0.8);
  col += uColC * 0.012;
  return col;
}

void main() {
  vec2 p = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
  vec3 rd = normalize(uCamF + (p.x * uCamR + p.y * uCamU) * (2.0 * uTanH));
  vec3 pos = uCamPos, vel = rd;
  vec3 hv = cross(pos, vel);
  float h2 = dot(hv, hv);
  vec3 col = vec3(0.0);
  float T = 1.0;
  float ring = 0.0;
  bool captured = false;
  bool signDone = false;
  vec2 slp = vec2(9.0);
  float sT = 0.0;
  float r = length(pos);
  for (int i = 0; i < 160; i++) {
    float dt = r * mix(0.05, 0.12, smoothstep(3.0, 18.0, r));
    vec3 acc = -1.5 * h2 * pos / pow(r, 5.0);
    vec3 vh = vel + acc * (0.5 * dt);
    vec3 np = pos + vh * dt;
    float nr = length(np);
    vel = vh - 1.5 * h2 * np / pow(nr, 5.0) * (0.5 * dt);
    // Disk plane crossing
    if (pos.y * np.y < 0.0) {
      vec3 hp = mix(pos, np, pos.y / (pos.y - np.y));
      float hr = length(hp.xz);
      if (hr > RIN * 0.9 && hr < ROUT) {
        vec4 d = disk(hp, normalize(vel));
        col += T * d.rgb * d.a;
        T *= 1.0 - d.a;
      }
    }
    // The haze over the disk, integrated exactly over the step's height profile
    float rho = 0.5 * (length(pos.xz) + length(np.xz));
    float hh = 0.25 + 0.06 * rho;
    float y0 = abs(pos.y), y1 = abs(np.y), dy = abs(np.y - pos.y);
    float prof = pos.y * np.y < 0.0
      ? hh * (2.0 - exp(-y0 / hh) - exp(-y1 / hh)) / max(dy, 1e-4)
      : (dy < 1e-3 ? exp(-y0 / hh) : hh * abs(exp(-y0 / hh) - exp(-y1 / hh)) / dy);
    float hz = prof * dt * smoothstep(RIN * 0.8, RIN * 1.4, rho) * exp(-(rho - RIN) * 0.22);
    col += T * ramp(0.62 + 0.25 * uHeat) * hz * (0.05 + 0.04 * uBass);
    // Light skimming the photon sphere
    ring += exp(-abs(nr - 1.5) * 30.0) * dt;
    // The sign
    if (!signDone) {
      float s0 = dot(pos - uLogoC, uLogoN), s1 = dot(np - uLogoC, uLogoN);
      if (s0 * s1 < 0.0) {
        vec3 hp = mix(pos, np, s0 / (s0 - s1));
        slp = vec2(dot(hp - uLogoC, uLogoR), dot(hp - uLogoC, uLogoU));
        sT = T;
        signDone = true;
      }
    }
    pos = np;
    r = nr;
    if (r < 1.0) { captured = true; break; }
    if (r > 48.0 && dot(pos, vel) > 0.0) break;
    if (T < 0.02) break;
  }
  if (r < 1.6) captured = true; // ran out of steps orbiting the hole
  col += uColA * mix(vec3(1.0), uColB, 0.25) * ring * (0.35 + 0.5 * uKick * uInt + 0.3 * uBeat);
  vec3 d = normalize(vel);
  if (!signDone && !captured) {
    // Past the last step the ray is straight
    float s0 = dot(pos - uLogoC, uLogoN), dn = dot(d, uLogoN);
    if (s0 * dn < 0.0) {
      vec3 hp = pos - d * (s0 / dn);
      slp = vec2(dot(hp - uLogoC, uLogoR), dot(hp - uLogoC, uLogoU));
      sT = T;
      signDone = true;
    }
  }
  // Derivatives here, in uniform control flow: texture lod for the sign, star size for the sky
  vec2 lx = dFdx(slp), ly = dFdy(slp);
  float lod = clamp(log2(max(length(lx) * 1024.0, length(ly) * 1024.0) + 1e-6), 0.0, 5.0);
  vec3 fw = fwidth(d);
  float pix = max(max(fw.x, fw.y), fw.z);
  if (signDone) {
    vec4 s = beacon(slp, lod);
    col += sT * s.rgb;
    T *= 1.0 - s.a;
  }
  if (!captured && T > 0.02) col += T * sky(d, pix);
  col += uColA * uDrop * 0.25;
  gl_FragColor = vec4(col, 1.0);
}`;

function fract(x: number): number { return x - Math.floor(x); }
function smooth(cur: number, target: number, dt: number, tau: number): number {
  return cur + (target - cur) * (1 - Math.exp(-dt / tau));
}

/** One look of the scene: where the camera sits and where the sign hangs. A phrase change glides to the next. */
interface Look {
  elev: number;   // camera height above the disk plane (radians)
  roll: number;   // horizon tilt (radians)
  dist: number;   // distance from the hole (horizon radii)
  fov: number;    // vertical field of view (degrees)
  aim: number;    // how far above the hole the camera looks (world units)
  signY: number;  // the sign's height above the hole (world units, in the sign's plane)
}
const LOOKS: Look[] = [
  { elev: 0.15, roll: -0.12, dist: 27, fov: 46, aim: 1.6, signY: 13 },
  { elev: 0.06, roll: 0.08, dist: 24, fov: 50, aim: 2.2, signY: 14 },
  { elev: 0.30, roll: -0.05, dist: 30, fov: 44, aim: 1.2, signY: 12 },
  { elev: 0.10, roll: 0.16, dist: 26, fov: 48, aim: 1.8, signY: 13.5 },
];

/** 16 orbits in 4096 beats, so the director's travel wrap (4096) never shows as a jump. */
const ORBIT_PER_BEAT = (Math.PI * 2 * 16) / 4096;
const SPIN_PERIOD = 10;
const SIGN_DEPTH = 34;      // how far behind the hole the sign hangs
const SIGN_HALF_WIDTH = 26; // world units from the sign's centre to the end of the X

export class BlackHole extends ShaderScene {
  private uCamPos = { value: new THREE.Vector3() };
  private uCamR = { value: new THREE.Vector3() };
  private uCamU = { value: new THREE.Vector3() };
  private uCamF = { value: new THREE.Vector3() };
  private uTanH = { value: 0.4 };
  private uSpin = { value: new THREE.Vector3() };
  private uLogoC = { value: new THREE.Vector3() };
  private uLogoR = { value: new THREE.Vector3() };
  private uLogoU = { value: new THREE.Vector3() };
  private uLogoN = { value: new THREE.Vector3() };
  private uWave = { value: 0 };
  private uHeat = { value: 0 };
  private uCalm = { value: 0 };
  private uSweep = { value: -3 };
  private look: Look = { ...LOOKS[0] };
  private spin = 0;
  private calm = 1;
  private heat = 0;
  private sweep = -3;
  private orbit0 = 0;
  private target = new THREE.Vector3();
  private worldUp = new THREE.Vector3(0, 1, 0);
  private tmp = new THREE.Vector3();

  constructor() {
    super('Black Hole', 'both', 0.9, FRAG);
    Object.assign(this.material.uniforms, {
      uCamPos: this.uCamPos, uCamR: this.uCamR, uCamU: this.uCamU, uCamF: this.uCamF, uTanH: this.uTanH,
      uSpin: this.uSpin, uLogoC: this.uLogoC, uLogoR: this.uLogoR, uLogoU: this.uLogoU, uLogoN: this.uLogoN,
      uWave: this.uWave, uHeat: this.uHeat, uCalm: this.uCalm, uSweep: this.uSweep,
    });
    this.place(this.look, 0, 0, 0);
  }

  enter(): void {
    super.enter();
    this.orbit0 = Math.random() * Math.PI * 2;
    this.spin = Math.random() * SPIN_PERIOD;
  }

  update(f: Frame): void {
    const a = f.audio;
    const dt = Math.min(Math.max(f.dt, 0), 0.1);
    const int = Math.max(0, Math.min(1, a.intensity));
    const n = LOOKS.length;
    const want = LOOKS[((Math.floor(f.variant / 2) % n) + n) % n];
    const glide = 2.5 + 3 * this.calm;
    const L = this.look;
    L.elev = smooth(L.elev, want.elev, dt, glide);
    L.roll = smooth(L.roll, want.roll, dt, glide);
    L.dist = smooth(L.dist, want.dist, dt, glide);
    L.fov = smooth(L.fov, want.fov, dt, glide);
    L.aim = smooth(L.aim, want.aim, dt, glide);
    L.signY = smooth(L.signY, want.signY, dt, glide);
    this.calm = smooth(this.calm, a.breakdown ? 1 : 1 - int, dt, 1.5);
    this.heat = smooth(this.heat, Math.min(1.2, a.bass * 0.7 + a.kick * 0.6 * int), dt, 0.12);
    // The disk turns faster when the room goes harder
    this.spin = (this.spin + dt * (0.25 + 0.85 * int)) % (SPIN_PERIOD * 64);
    const ph = fract(this.spin / SPIN_PERIOD);
    this.uSpin.value.set(ph * SPIN_PERIOD, fract(ph + 0.5) * SPIN_PERIOD, 1 - Math.abs(2 * ph - 1));
    // The bar's wave leaves the inner edge on the downbeat and rolls out
    const bp = Math.max(0, Math.min(1, a.barPhase));
    this.uWave.value = 3 + (1 - Math.pow(1 - bp, 2)) * 15;
    this.uHeat.value = this.heat;
    this.uCalm.value = this.calm;
    this.sweep += dt * (0.3 + 1.6 * int);
    if (this.sweep > 3) this.sweep -= 6;
    this.uSweep.value = this.sweep;
    // Shove in on the beat while the kick is in
    const fb = a.beatPhase;
    const shove = (1 - Math.pow(1 - fb, 3) - fb) * int;
    this.place(L, f.travel * ORBIT_PER_BEAT + this.orbit0, f.t, shove + 0.5 * a.dropFlash);
    this.uTanH.value = Math.tan(THREE.MathUtils.degToRad(L.fov + 6 * this.calm + 2.5 * a.beat * int + 8 * a.dropFlash) / 2);
  }

  private place(L: Look, az: number, t: number, shove: number): void {
    const elev = L.elev + 0.03 * Math.sin(t * 0.13);
    const dist = L.dist * (1 + 0.22 * this.calm) - shove * 1.2;
    const cp = this.uCamPos.value;
    cp.set(Math.cos(elev) * Math.cos(az), Math.sin(elev), Math.cos(elev) * Math.sin(az)).multiplyScalar(dist);
    this.target.set(0, L.aim, 0);
    const F = this.uCamF.value.copy(this.target).sub(cp).normalize();
    const R = this.uCamR.value.crossVectors(F, this.worldUp).normalize();
    const U = this.uCamU.value.crossVectors(R, F).normalize();
    const roll = L.roll + 0.03 * Math.sin(t * 0.09);
    const c = Math.cos(roll), s = Math.sin(roll);
    this.tmp.copy(R).multiplyScalar(c).addScaledVector(U, s);
    U.multiplyScalar(c).addScaledVector(R, -s);
    R.copy(this.tmp);
    // The sign hangs behind the hole, facing the camera, level with the screen
    this.uLogoN.value.copy(F);
    this.uLogoC.value.copy(this.target).addScaledVector(F, SIGN_DEPTH).addScaledVector(U, L.signY);
    this.uLogoR.value.copy(R).multiplyScalar(1 / SIGN_HALF_WIDTH);
    this.uLogoU.value.copy(U).multiplyScalar(1 / SIGN_HALF_WIDTH);
  }
}
