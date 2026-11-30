// Machine: an endless spiral shaft of machined blocks, built around the logo.
//
// Look: Scott Pagano's visuals for Gareth Emery (scottpagano.com/clients/gareth-emery):
// dark hard-surface machinery, emissive strips, haze and light shafts, the logo in the
// middle while the camera keeps zooming in. Everything here is this repo's own code.
//
// Layers, back to front: an outer wall of deep machinery seen through the gaps; the shaft
// (512 instanced modules whose ring, twist and look are worked out on the GPU from the
// travel distance, so nothing is updated per block on the CPU); a machined portal ring with
// the core light behind the logo; the chrome logo with glowing bevels; dust and kick
// sparks; and the haze, a raymarched volume lit by the core in which the logo's letters
// cast light shafts towards the camera.
//
// Music: every beat sends a wave of panel light down the shaft into the logo (brighter on
// the bar), chase lights run down the spiral rows, the panels' meters follow the bands, a
// highlight sweeps across the logo on each bar while the portal ring clicks round, and each
// phrase moves to another camera / spin / colour routing (four looks, glided, never cut).
// In a breakdown the waves fade and the shaft breathes slowly with the core.

import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Frame, GLSL_COMMON, Kind, Moves, Scene, U } from '../scene';
import { logoGeometry } from '../logo';

// ---- Shaft layout (kept in step with the GLSL constants below) ----
const SP = 2.0;          // ring spacing (world units)
const NR = 32;           // rings alive at once
const LEN = SP * NR;     // shaft length that is drawn
const PER = 16;          // modules per ring
const Z_PER_BEAT = 2.0;  // one ring passes per beat at full speed
const LOGO_Z = -8.5;
const CORE_Z = -11.4;
const RING_Z = -10.9;   // clear of the logo's back edge at its widest sway (round-2 gate)

function clamp01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }
function smooth01(x: number): number { const t = clamp01(x); return t * t * (3 - 2 * t); }
function mod(a: number, n: number): number { return ((a % n) + n) % n; }

/**
 * Its own exit and entrance: the machine powers down and up. A front runs along the shaft between the two ends of
 * what the camera sees of it (NEAR, where the first modules come into the frame, and FAR, where the fog takes the
 * shaft: dn = 1, and everything beyond) and the core (dn = 0); a piece of the machine at dn, whose turn in the
 * spiral is jit (0..J), runs at power clamp((front - dn - jit) / W): 1 as usual, 0 shut down.
 * REST puts the front past both ends with the stagger and the width, so while no move plays every piece is at
 * exactly 1; OFF puts it below the core, so every piece is at exactly 0. BAND: the light riding the front;
 * SLAM: how far the modules overshoot as they punch home on a drop; EMBER: what is left of the core.
 */
export const POWER = { W: 0.25, J: 0.3, REST: 1.57, OFF: -0.02, BAND: 1.5, SLAM: 1.7, EMBER: 0.3, NEAR: -3.0, FAR: -40.0 };

/**
 * The move as the shaders see it, a pure function of the frame's move value: its exit (`down`, v = exit), its
 * entrance (`up`, v = arrive) or a drop's entrance (`slam`, v = arrive). Sets uPow (front, band, slam, beat light)
 * and returns the core's factor. Exactly the rest values at exit 0 and at arrive 1.
 */
function powerMove(side: 'down' | 'up' | 'slam', v: number, out: THREE.Vector4): number {
  // q: how far the front has gone into the core (0: past both ends, all on; 1: below the core, all off)
  let q: number, beat: number, core: number, band: number;
  if (side === 'down') {
    // the light runs into the core over the first 80%; the beat's light dies in the first half; the core takes
    // the light in (a swell as the two fronts meet in it), then settles to an ember
    q = smooth01(v / 0.8);
    beat = 1 - smooth01(v / 0.55);
    const swell = smooth01((v - 0.5) / 0.25) * (1 - smooth01((v - 0.75) / 0.25));
    core = 1 - (1 - POWER.EMBER) * smooth01((v - 0.6) / 0.4) + 0.6 * swell;
    band = 4 * q * (1 - q);
  } else if (side === 'up') {
    // the core charges first (it swells out of its ember), then the light runs out of it to both ends and the
    // modules come home behind it; the beat's light comes back over the second half
    q = 1 - smooth01((v - 0.1) / 0.75);
    beat = smooth01((v - 0.3) / 0.55);
    const swell = smooth01(v / 0.15) * (1 - smooth01((v - 0.15) / 0.3));
    core = 1 - (1 - POWER.EMBER) * (1 - smooth01(v / 0.25)) + 0.6 * swell;
    band = 4 * q * (1 - q);
  } else {
    // a drop: the light bursts out of the core and the modules punch home, the nearest last, in 80% of the beat
    const u = clamp01(v / 0.8);
    q = Math.pow(1 - u, 1.25);   // fast out of the core, the nearest last; each module still over two frames at 174
    beat = smooth01(v / 0.5);
    core = 1 - (1 - POWER.EMBER) * (1 - smooth01(v / 0.3));
    const su = smooth01(u);   // the light riding the burst rises and falls with it, never in a frame
    band = 4 * su * (1 - su);
  }
  // (the front as a weighted sum: exactly REST at q = 0 and exactly OFF at q = 1)
  out.set(POWER.REST * (1 - q) + POWER.OFF * q, POWER.BAND * band, side === 'slam' && q > 0 ? POWER.SLAM : 0, beat);
  return core;
}

// Uniforms of this scene only (shared by its materials; the page's own are in U)
const M = {
  uZm: { value: 0 },                       // shaft distance mod LEN
  uZb: { value: 0 },                       // whole LEN laps (exact integer)
  uSpin: { value: 0 },                     // whole-shaft rotation (rad)
  uTwistDir: { value: 1 },
  uWave: { value: new THREE.Vector4(-60, 0, 0, 0) }, // front z, amplitude, bar accent, beat phase
  uChase: { value: 0 },
  uLevel: { value: new THREE.Vector3() },  // smoothed bass / mid / high
  uPulse: { value: 0 },
  uCalm: { value: 0 },                     // 1 deep in a breakdown
  uDropE: { value: 0 },
  uAper: { value: 0 },                     // near blocks reach further in
  uFace: { value: 0 },                     // logo face glow
  uGlint: { value: -3 },                   // logo highlight sweep position
  uRingRot: { value: 0 },
  uArrive: { value: 0 },                   // the beat wave reaching the logo
  uSurge: { value: new THREE.Vector2(-100, 0) }, // phrase surge: front z (runs up the shaft), amplitude
  uCoreP: { value: new THREE.Vector3(0, 0, CORE_Z) },
  uCoreI: { value: 1 },
  uCoreL: { value: new THREE.Vector3() },  // core position in the logo's local space
  uLogoInv: { value: new THREE.Matrix4() },
  uCamWorld: { value: new THREE.Matrix4() },
  uProjInv: { value: new THREE.Matrix4() },
  uP1: { value: new THREE.Color() },       // main panel colour
  uP2: { value: new THREE.Color() },       // second panel colour
  uP3: { value: new THREE.Color() },       // accent (hot)
  uCore: { value: new THREE.Color() },
  uEdge: { value: new THREE.Color() },
  uHaze: { value: new THREE.Color() },
  uPx: { value: 1 },
  uBeatN: { value: 0 },                    // integer beat count, for spark bursts
  uBeatM: { value: 0 },                    // the MUSIC's beat position (audio.beatPos) mod 1024: every beat pattern runs on it
  uPow: { value: new THREE.Vector4(POWER.REST, 0, 0, 1) }, // its own move: front, band, slam, beat light (see POWER)
};

const GLSL_MACHINE = GLSL_COMMON + /* glsl */ `
uniform float uBeatM, uZm, uZb, uSpin, uTwistDir, uChase, uPulse, uCalm, uDropE, uAper, uFace, uGlint, uRingRot, uArrive, uCoreI, uPx, uBeatN;
uniform vec4 uWave;
uniform vec2 uSurge;
uniform vec3 uLevel, uCoreP, uCoreL, uP1, uP2, uP3, uCore, uEdge, uHaze;
uniform mat4 uLogoInv;
uniform vec4 uPow;
const float SP = ${SP.toFixed(1)}, NR = ${NR.toFixed(1)}, SLEN = ${LEN.toFixed(1)}, PER = ${PER.toFixed(1)};
const float CORE_Z = ${CORE_Z.toFixed(2)}, PW = ${POWER.W.toFixed(3)}, PJ = ${POWER.J.toFixed(3)};
const float PNEAR = ${POWER.NEAR.toFixed(2)}, PFAR = ${POWER.FAR.toFixed(2)};
const float NPER = 4096.0;               // ring ids repeat: travel wraps at 4096 beats = 4096 rings
const float TW = TAU * 78.0 / NPER;      // mean twist per ring (whole turns over NPER rings)
const float TWW = TAU * 40.0 / NPER;     // the twist rate itself drifts along the shaft
const float TA = 2.3;
const float LOGO_Z = ${LOGO_Z.toFixed(2)};
const float FOGK = 0.042;

float twist(float n) { return uTwistDir * (n * TW + TA * sin(n * TWW)); }
vec4 blockHash(float n, float k) {
  float nm = mod(n, NPER);
  return vec4(hash21(vec2(nm, k)), hash21(vec2(nm + 17.31, k * 1.7 + 3.1)),
              hash21(vec2(k + 5.13, nm * 0.371 + 9.7)), hash21(vec2(nm * 1.31 + 2.9, k + 11.3)));
}
// hueOf: the colour at full strength (for thin glowing edges). normCol: the same hue with its
// luminance capped, so a white or pale palette lights the scene no harder than a saturated one
// the logo's coverage at full resolution: its lookups sit at jittered spots or on a
// stepped LED grid, whose screen derivatives would otherwise pick a blurred mip
float logoLod(vec2 p) {
  vec2 uv = vec2(p.x * 0.5 + 0.5, p.y * 2.0 + 0.5);
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) return 0.0;
  return textureLod(uLogo, uv, 0.0).r;
}
vec3 hueOf(vec3 c) { return c / max(max(c.r, max(c.g, c.b)), 0.02); }
vec3 normCol(vec3 c) { vec3 n = hueOf(c); return n * min(1.0, 0.36 / max(dot(n, vec3(0.2126, 0.7152, 0.0722)), 0.01)); }
// Its own move (POWER in the code): how far the piece of the machine at z, whose turn in the spiral is jit, runs:
// 1 as usual (exactly, while no move plays), 0 shut down. The front runs between the shaft's two ends and the core.
float powerAt(float z, float jit) {
  float dn = z > CORE_Z ? (z - CORE_Z) / (PNEAR - CORE_Z) : (CORE_Z - z) / (CORE_Z - PFAR);
  return clamp((uPow.x - min(dn, 1.0) - jit) / PW, 0.0, 1.0);
}
// a module's turn: round each ring like a clock hand, a little further round on each ring (a helix down the shaft)
// (56 / 4096 of a turn a ring: whole turns over the NPER rings, so the order repeats exactly where the ids do)
float powerJit(float nm, float k, vec4 h) { return PJ * (0.85 * fract(k / PER + nm * 0.013671875) + 0.15 * h.z); }
// Panel light of one module (colour * level), from its hash and where it is in the shaft
vec3 blockLight(float n, float k, float z, vec4 h) {
  if (h.x < 0.1) return vec3(0.0);
  float lit = h.y > 0.42 ? 1.0 : 0.05;
  vec3 c = h.w < 0.62 ? uP1 : h.w < 0.88 ? uP2 : uP3;
  c = normCol(c);
  // the beat's wave of light running down the shaft (sharp front, glowing wake)
  float dz = z - uWave.x;
  float wave = uWave.y * (dz > 0.0 ? exp(-dz * 0.3) : exp(dz * 1.6));
  // chase lights running down the spiral rows
  float nm = mod(n, NPER);
  // its own move: the panel dies (or comes on) as the front passes, flaring as it goes
  float pw = powerAt(z, powerJit(nm, k, h));
  float flare = uPow.y * pw * (1.0 - pw) * 4.0;
  float ch = fract(nm * 0.0625 - uChase + k * 0.1875);
  float chase = smoothstep(0.88, 0.97, ch) * (1.0 - uCalm * 0.8);
  // slow breathing in breakdowns
  float breath = 0.5 + 0.5 * sin(uBeatM * TAU / 8.0 + nm * 0.21 + k * 0.4);
  float base = mix(0.28, 0.18 + 0.36 * breath, uCalm);
  // the phrase's surge: one bright ring racing up the shaft towards the camera
  float ds = z - uSurge.x;
  float surge = uSurge.y * exp(-ds * ds * 0.12);
  float lvl = lit * (base + uLevel.y * 0.25) + wave * (1.4 + uWave.z) * (0.4 + lit) + chase * 1.1 + uDropE * 0.8 * lit + surge * (1.2 + lit);
  vec3 wc = mix(c, normCol(uP3), clamp(uWave.z * 0.6 * wave + surge, 0.0, 1.0));
  // the light gathers towards the logo: the big blocks at the edges of the frame stay calmer
  float toLogo = mix(0.42, 1.0, 1.0 - smoothstep(-9.0, -1.5, z));
  return wc * (lvl * pw + flare * (1.0 + lit)) * toLogo;
}
// Light from the shaft's own panels, seen along ray P + tR (cheap analytic reflection)
const float RC = 5.9;
vec3 panelSeen(vec3 H, float blur) {
  float u = uZb * SLEN + uZm - H.z;
  float n = floor(u / SP + 0.5);
  float v = u / SP - n;
  float ang = atan(H.y, H.x) - twist(n) - uSpin;
  float kf = ang / (TAU / PER);
  float k = floor(kf + 0.5);
  float w = kf - k;
  k = mod(k, PER);
  vec4 h = blockHash(n, k);
  float zr = uZb * SLEN + uZm - n * SP;
  float b = 0.06 + blur;
  float win = (1.0 - smoothstep(0.32 - b, 0.32 + b, abs(w))) * (1.0 - smoothstep(0.34 - b, 0.34 + b, abs(v)));
  return blockLight(n, k, zr, h) * win;    // zr is the ring's own z, the z BLOCK_VS lights it at
}
vec3 envRefl(vec3 P, vec3 R, float rough) {
  vec3 c = vec3(0.0);
  vec3 Lc = uCoreP - P;
  float dc = length(Lc);
  float cs = max(dot(R, Lc / max(dc, 1e-4)), 0.0);
  c += normCol(uCore) * uCoreI * pow(cs, mix(300.0, 18.0, rough)) * mix(3.0, 0.8, rough) * 6.0 / (6.0 + dc * dc * 0.15);
  float a = dot(R.xy, R.xy);
  if (a > 1e-4) {
    float b = dot(P.xy, R.xy), cc = dot(P.xy, P.xy) - RC * RC;
    float disc = b * b - a * cc;
    if (disc > 0.0) {
      float t = (-b + sqrt(disc)) / a;
      if (t > 0.0) c += panelSeen(P + R * t, rough * 0.5 + t * 0.012) * exp(-t * FOGK * 1.5);
    }
  }
  return c;
}
// Lighting of the dark machined metal
vec3 shadeMetal(vec3 P, vec3 N, vec3 V, vec3 alb, float rough, float specK) {
  vec3 Lv = uCoreP - P;
  float d2 = dot(Lv, Lv);
  vec3 L = Lv * inversesqrt(max(d2, 1e-6));
  float ndl = max(dot(N, L), 0.0);
  vec3 Hv = L + V;
  vec3 Hh = Hv * inversesqrt(max(dot(Hv, Hv), 1e-8));
  float sp = pow(max(dot(N, Hh), 0.0), mix(160.0, 14.0, rough)) * mix(3.0, 0.5, rough);
  vec3 core = normCol(uCore) * uCoreI * 3.0 / (1.0 + d2 * 0.06);
  // the beat wave is a ring of light on the axis
  vec3 Lw = vec3(0.0, 0.0, uWave.x) - P;
  float dw2 = dot(Lw, Lw);
  float ndw = max(dot(N, Lw * inversesqrt(max(dw2, 1e-6))), 0.0);
  vec3 wl = normCol(uP1) * uWave.y * 1.05 / (1.0 + dw2 * 0.25);
  float fres = pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 5.0);
  vec3 env = envRefl(P, reflect(-V, N), rough);
  vec3 amb = normCol(uHaze) * 0.02;
  return alb * (core * ndl + wl * ndw + amb) + mix(0.02, 0.32, fres) * (1.0 - 0.55 * rough) * specK * (env + core * sp * 0.45);
}
vec3 fogIt(vec3 col, float dist) {
  float f = exp(-dist * FOGK);
  return col * f + normCol(uHaze) * (1.0 - f) * 0.015;
}
`;

// ---------------------------------------------------------------------------
// The module: one machined block, built once. Local frame: x across the shaft wall,
// y outwards from the inner face (y = 0), z along the shaft. aPart: 0 metal, 1 panel,
// 2 light strip. aGrp: optional detail groups, switched per block in the shader.
function piece(g: THREE.BufferGeometry, part: number, grp: number, x: number, y: number, z: number, panelUv = false): THREE.BufferGeometry {
  g.translate(x, y, z);
  const n = g.attributes.position.count;
  g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(n).fill(part), 1));
  g.setAttribute('aGrp', new THREE.Float32BufferAttribute(new Float32Array(n).fill(grp), 1));
  if (panelUv) {
    g.computeBoundingBox();
    const bb = g.boundingBox!;
    const p = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < n; i++) {
      uv.setXY(i, (p.getX(i) - bb.min.x) / (bb.max.x - bb.min.x), (p.getZ(i) - bb.min.z) / (bb.max.z - bb.min.z));
    }
  }
  return g;
}

/** Concatenate geometries (indexed or not) that carry the same attributes. */
function merge(parts: THREE.BufferGeometry[], names: string[]): THREE.BufferGeometry {
  let vCount = 0, iCount = 0;
  parts.forEach((g) => { vCount += g.attributes.position.count; iCount += g.index ? g.index.count : g.attributes.position.count; });
  const size = names.map((nm) => parts[0].getAttribute(nm).itemSize);
  const arrays = names.map((nm, j) => new Float32Array(vCount * size[j]));
  const index = new Uint32Array(iCount);
  let vo = 0, io = 0;
  parts.forEach((g) => {
    names.forEach((nm, j) => arrays[j].set(g.getAttribute(nm).array as Float32Array, vo * size[j]));
    const cnt = g.attributes.position.count;
    const ix = g.index;
    if (ix) { for (let i = 0; i < ix.count; i++) index[io + i] = ix.getX(i) + vo; io += ix.count; }
    else { for (let i = 0; i < cnt; i++) index[io + i] = i + vo; io += cnt; }
    vo += cnt;
    g.dispose();
  });
  const out = new THREE.BufferGeometry();
  names.forEach((nm, j) => out.setAttribute(nm, new THREE.BufferAttribute(arrays[j], size[j])));
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

function moduleGeometry(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const rb = (w: number, h: number, d: number, r: number, seg = 1) => new RoundedBoxGeometry(w, h, d, seg, r);
  const bx = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  // body and the glowing face, framed by two lips
  P.push(piece(rb(2.0, 2.6, 1.72, 0.09, 2), 0, 0, 0, 1.3, 0));
  P.push(piece(bx(1.42, 0.05, 1.34), 1, 0, 0, -0.012, 0, true));
  P.push(piece(rb(0.22, 0.34, 1.66, 0.05), 0, 0, -0.84, -0.08, 0));
  P.push(piece(rb(0.22, 0.34, 1.66, 0.05), 0, 0, 0.84, -0.08, 0));
  // 1: a grille of fins in front of the light
  for (let i = 0; i < 7; i++) P.push(piece(bx(1.46, 0.07, 0.05), 0, 1, 0, -0.07, -0.57 + i * 0.19));
  // 2: a cover over half the face, with a light strip on its edge
  P.push(piece(rb(1.46, 0.2, 0.62, 0.04), 0, 2, 0, -0.1, 0.36));
  P.push(piece(bx(1.3, 0.03, 0.05), 2, 2, 0, -0.205, 0.04));
  // 3: two pipes along the face, with clamps
  for (const x of [-0.5, 0.5]) {
    const pipe = new THREE.CylinderGeometry(0.075, 0.075, 1.9, 10, 1);
    pipe.rotateX(Math.PI / 2);
    P.push(piece(pipe, 0, 3, x, -0.16, 0));
    for (const z of [-0.6, 0.6]) P.push(piece(bx(0.2, 0.12, 0.08), 0, 3, x, -0.2, z));
  }
  // 4: bolts and a status strip on the lips
  for (const x of [-0.84, 0.84]) {
    for (const z of [-0.72, 0.72]) P.push(piece(bx(0.14, 0.1, 0.14), 0, 4, x, -0.28, z));
    P.push(piece(bx(0.05, 0.02, 1.2), 2, 4, x, -0.255, 0));
  }
  // 5: a raised housing on one side, with its own lamp
  P.push(piece(rb(0.56, 0.5, 0.86, 0.06), 0, 5, 0.52, -0.25, -0.32));
  P.push(piece(bx(0.36, 0.03, 0.12), 2, 5, 0.52, -0.505, -0.32));
  return merge(P, ['position', 'normal', 'uv', 'aPart', 'aGrp']);
}

// ---------------------------------------------------------------------------
const BLOCK_VS = GLSL_MACHINE + /* glsl */ `
attribute vec2 aInst;
attribute float aPart, aGrp;
varying vec3 vW, vN, vLoc, vLN, vEmit;
varying vec2 vUv;
varying vec4 vH;
varying float vPart, vRing;
flat varying float vPow;   // per module: exactly its vertices' value
void main() {
  float r = aInst.x, k = aInst.y;
  float z0 = -mod(r * SP - uZm, SLEN);
  float n = r + NR * (uZb - floor((r * SP - uZm) / SLEN));
  vec4 h = blockHash(n, k);
  // optional detail groups
  float on = 1.0;
  if (aGrp > 0.5) {
    float g = hash21(vec2(mod(n, NPER) * 0.73 + aGrp * 13.1, k * 2.3 + aGrp));
    float want = aGrp < 1.5 ? 0.7 : aGrp < 2.5 ? 0.78 : aGrp < 3.5 ? 0.8 : aGrp < 4.5 ? 0.45 : 0.82;
    on = step(want, g);
    if (aGrp > 0.5 && aGrp < 1.5 && h.z * 6.0 >= 4.0 && h.z * 6.0 < 5.0) on = 0.0; // never hide the logo marquee
  }
  if (h.x < 0.1 || on < 0.5) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  // how far the block reaches in: flush (r 6.0, greebles to 5.42) around the logo and the ring,
  // which reach r 5.16 and 5.29; free near the camera and far down the shaft
  float nearF = smoothstep(-5.5, -3.0, z0);
  float farF = 1.0 - smoothstep(-16.0, -13.0, z0);
  float reach = h.y * 0.35 + step(0.84, h.z) * 0.4;
  reach = min(reach, nearF * (0.8 + 0.9 * uAper) + farF * 0.35) + nearF * uAper * 0.5 * step(0.5, h.w);
  float rin = 6.0 - reach;
  // its own move: a module that is shut down is drawn back into the wall, behind it (it punches home past its
  // place and settles on a drop's slam: an ease that overshoots by uPow.z); exactly in place while no move plays
  float pw = powerAt(z0, powerJit(mod(n, NPER), k, h));
  float pe = pw - 1.0;
  float mech = 1.0 + (uPow.z + 1.0) * pe * pe * pe + uPow.z * pe * pe;
  rin += (9.3 - rin) * (1.0 - mech);
  vPow = pw;
  float ang = k * (TAU / PER) + twist(n) + uSpin;
  vec2 er = vec2(cos(ang), sin(ang));
  vec2 et = vec2(er.y, -er.x);   // (et, er, z) right-handed: det +1, so the modules are not drawn inside out
  vec3 sc = vec3(0.82 + 0.26 * h.w, 0.85 + 0.3 * h.y, 1.0);
  vec3 lp = position * sc;
  // its own move: a module drawn back also folds over like a flap (about its middle, across the shaft; half one
  // way, half the other); exactly upright while no move plays (the turn is added as a change: + 0 at rest)
  float tilt = (1.0 - mech) * (h.w < 0.5 ? 1.1 : -1.1);
  float th = sin(0.5 * tilt);
  float ct = -2.0 * th * th, st = sin(tilt);   // cos(tilt) - 1, written so that it is exactly 0 at rest
  vec3 lq = lp;
  lq.yz += vec2((lp.y - 1.3) * ct - lp.z * st, (lp.y - 1.3) * st + lp.z * ct);
  vec3 w = vec3(et * lq.x + er * (rin + lq.y), z0 + lq.z);
  vec3 ln = normal / sc;
  ln.yz += vec2(ln.y * ct - ln.z * st, ln.y * st + ln.z * ct);
  vN = normalize(vec3(et * ln.x + er * ln.y, ln.z));
  vW = w;
  vLoc = lp;
  vLN = normal;
  vUv = uv;
  vH = h;
  vPart = aPart;
  vRing = mod(n, NPER);
  vEmit = blockLight(n, k, z0, h);
  gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0);
}`;

const BLOCK_FS = GLSL_MACHINE + /* glsl */ `
varying vec3 vW, vN, vLoc, vLN, vEmit;
varying vec2 vUv;
varying vec4 vH;
varying float vPart, vRing;
flat varying float vPow;   // per module: exactly its vertices' value

float aaStep(float e, float x) { float w = fwidth(x) * 0.75 + 1e-4; return smoothstep(e - w, e + w, x); }
// the same with a width given (for a fract'ed coordinate: fwidth across its wrap is ~1 and bled a line)
float aaStepW(float e, float x, float w) { w = w * 0.75 + 1e-4; return smoothstep(e - w, e + w, x); }
float panelPattern(vec2 q, vec4 h, float n, float up, out float detail) {
  float t = floor(h.z * 6.0);
  vec2 fw = fwidth(q);
  detail = clamp(1.6 - max(fw.x, fw.y) * 22.0, 0.0, 1.0);
  float edge = min(min(q.x, 1.0 - q.x), min(q.y, 1.0 - q.y));
  float frame = 1.0 - smoothstep(0.0, 0.07, edge);
  float p;
  if (t < 1.0) {                       // lightbox
    p = 0.32 + 0.15 * sin(q.y * 3.14159) + 0.65 * frame;
  } else if (t < 2.0) {                // level meter, bars across the panel
    float rows = 8.0;
    float i = floor(q.y * rows), f = fract(q.y * rows);
    float band = h.w < 0.33 ? uLevel.x : h.w < 0.66 ? uLevel.y : uLevel.z;
    float lvl = clamp(band * 0.9 + 0.12 * sin(uBeatM * PI + n), 0.0, 1.0) * mix(1.0, 0.5, uCalm);
    float onb = step(i / rows, lvl);
    float fwr = fwidth(q.y * rows);
    float bar = aaStepW(0.18, f, fwr) * (1.0 - aaStepW(0.82, f, fwr)) * aaStep(0.06, q.x) * (1.0 - aaStep(0.94, q.x));
    p = bar * (0.12 + 1.1 * onb * (0.7 + 0.3 * i / rows));
  } else if (t < 3.0) {                // LED matrix, twinkling with the highs
    vec2 g = q * vec2(6.0, 7.0);
    vec2 id = floor(g), fp = fract(g) - 0.5;
    float dm = 1.0 - smoothstep(0.2, 0.34, length(fp));
    float blink = step(0.55 - 0.35 * uLevel.z, hash21(id + vec2(mod(n, 97.0), floor(uBeatM * 4.0))));
    p = dm * (0.1 + 1.1 * blink);
  } else if (t < 4.0) {                // a tube with dashes running down the shaft
    float tx = (q.x - 0.5) * 7.0;
    float tube = exp(-tx * tx);
    float dash = smoothstep(0.35, 0.5, fract(q.y * 2.0 + uBeatM * 2.0)) * (1.0 - smoothstep(0.85, 1.0, fract(q.y * 2.0 + uBeatM * 2.0)));
    p = tube * (0.45 + 0.9 * dash) + 0.1 + 0.3 * frame;
  } else if (t < 5.0) {                // the logo, scrolling as an LED marquee
    // the right way round on every wall (local x runs along et), turned 180 degrees where it would
    // otherwise stand on its head (up: -N.x, > 0 where the face's text-up points to the world's up)
    vec2 qm = up > 0.0 ? vec2(1.0 - q.x, q.y) : vec2(q.x, 1.0 - q.y);
    float turn = smoothstep(0.08, 0.3, abs(up));   // dark through the turn at 12 and 6 o'clock
    vec2 g = vec2(qm.y * 34.0 + uBeatM * 3.625, qm.x * 9.0);   // 58/16 columns a beat: whole laps of 58 over 1024 beats
    vec2 id = floor(g), fp = fract(g) - 0.5;
    float col = mod(id.x, 58.0);
    vec2 lp = vec2((col - 5.0) / 24.0 - 1.0, (id.y + 0.5) / 9.0 * 0.5 - 0.25);
    float lit = col > 4.0 && col < 54.0 ? logoLod(lp) : 0.0;
    float dm = 1.0 - smoothstep(0.24, 0.42, length(fp));
    p = dm * (0.06 + 1.5 * step(0.4, lit) * turn);
  } else {                             // dark panel with status lights
    vec2 g = q * vec2(3.0, 5.0);
    vec2 id = floor(g), fp = fract(g) - 0.5;
    float s = hash21(id + mod(n, 53.0));
    float led = (1.0 - smoothstep(0.08, 0.16, length(fp * vec2(1.0, 0.6)))) * step(0.6, s) * (0.4 + 0.6 * step(0.5, fract(s * 7.0 + uBeatM * 0.5)));
    p = 0.05 + led * 2.0 + 0.25 * frame;
  }
  float avg = t < 1.0 ? 0.7 : t < 2.0 ? 0.35 : t < 3.0 ? 0.3 : t < 4.0 ? 0.35 : t < 5.0 ? 0.25 : 0.12;
  return mix(avg, p, detail);
}

void main() {
  vec3 N = normalize(vN);
  vec3 V = cameraPosition - vW;
  float dist = length(V);
  V /= dist;
  vec3 col;
  if (vPart > 0.5 && vPart < 1.5) {
    float detail;
    float p = panelPattern(vUv, vH, vRing, -N.x, detail);
    col = vEmit * p * 1.5;
    col += 0.25 * envRefl(vW, reflect(-V, N), 0.05);      // glass over the light
  } else if (vPart > 1.5) {
    float blink = 0.5 + 0.5 * step(0.5, fract(vH.y * 9.0 + uBeatM * (0.5 + floor(vH.x * 3.0) * 0.5)));
    col = normCol(mix(uP3, uP2, step(0.5, vH.z))) * (0.5 + 1.6 * blink * (0.4 + uLevel.z)) * vPow + vEmit * 0.5;
  } else {
    // machined panel seams on every face of the housing
    vec3 an = abs(vLN);
    vec2 fc = an.x > 0.5 ? vLoc.zy : an.y > 0.5 ? vLoc.xz : vLoc.xy;
    vec2 cell = fc * vec2(2.2, 2.6) + vH.xy * 3.0;
    vec2 sd = abs(fract(cell) - 0.5);
    vec2 fw = fwidth(cell);
    float gx = smoothstep(0.5 - fw.x * 1.5 - 1e-4, 0.5, sd.x), gy = smoothstep(0.5 - fw.y * 1.5 - 1e-4, 0.5, sd.y);
    float groove = max(gx, gy) * clamp(1.5 - max(fw.x, fw.y) * 3.0, 0.0, 1.0);
    vec2 cid = floor(cell);
    float tone = hash21(cid + vH.zw * 7.0);
    vec3 alb = vec3(0.032, 0.035, 0.042) * (0.7 + 0.6 * tone) * (1.0 - groove * 0.8);
    float rough = 0.25 + 0.35 * tone;
    col = shadeMetal(vW, N, V, alb, rough, 1.0 - groove * 0.7);
    // light spilling from the module's own panel onto its lips and fins
    float near = exp(-max(-vLoc.y, 0.0) * 0.0) * (1.0 - smoothstep(-0.05, 0.6, vLoc.y));
    col += vEmit * 0.22 * near * max(dot(N, -vec3(vW.xy / max(length(vW.xy), 1e-4), 0.0)), 0.15);
    // a few tiny LEDs on the block sides
    if (an.x > 0.5) {
      vec2 lg = vec2(vLoc.z * 6.0, vLoc.y * 3.0);
      vec2 lid = floor(lg), lf = fract(lg) - 0.5;
      float s = hash21(lid + vec2(mod(vRing, 61.0), vH.w * 50.0));
      float led = (1.0 - smoothstep(0.1, 0.2, length(lf))) * step(0.82, s) * step(0.0, vLoc.y) * step(vLoc.y, 1.2);
      col += normCol(s > 0.91 ? uP3 : uP2) * led * (0.6 + 1.4 * uLevel.z) * clamp(1.5 - max(fw.x, fw.y) * 3.0, 0.0, 1.0) * vPow;
    }
  }
  gl_FragColor = vec4(fogIt(col, dist), 1.0);
}`;

// ---------------------------------------------------------------------------
// Outer wall: deep machinery seen through the gaps between modules
const WALL_VS = /* glsl */ `
varying vec3 vW;
void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const WALL_FS = GLSL_MACHINE + /* glsl */ `
varying vec3 vW;
void main() {
  float u = uZb * SLEN + uZm - vW.z;
  float nc = u / SP;
  float ang = atan(vW.y, vW.x) - twist(nc) * 0.5 - uSpin;
  vec2 q = vec2(ang / TAU * 48.0, u);
  vec2 id = floor(q), f = fract(q);
  float hh = hash21(vec2(mod(id.x, 48.0), mod(id.y, NPER)));
  float rib = smoothstep(0.42, 0.5, abs(f.x - 0.5));
  float win = step(0.86, hh) * (1.0 - smoothstep(0.25, 0.35, abs(f.x - 0.5))) * (1.0 - smoothstep(0.3, 0.42, abs(f.y - 0.5)));
  float blink = 0.4 + 0.6 * step(0.3, fract(hh * 13.0 + uBeatM * 0.25));
  // its own move: the wall powers down (or up) with the modules in front of it, along the same helix (the turn
  // of a module there), and the light riding the front winds along its ribs into the core
  float wp = powerAt(vW.z, PJ * 0.85 * fract((atan(vW.y, vW.x) - twist(nc) - uSpin) / TAU + mod(nc, NPER) * 0.013671875));
  vec3 lamp = normCol(hh > 0.95 ? uP3 : uP2) * win * blink * 0.9 * wp;
  float dist = length(cameraPosition - vW);
  // a hot band of light running down the wall with the beat
  float dz = vW.z - uWave.x;
  float wave = uWave.y * (dz > 0.0 ? exp(-dz * 0.15) : exp(dz * 1.2)) * (0.3 + rib);
  vec3 col = vec3(0.012, 0.013, 0.016) * (1.0 + rib * 2.0) + lamp + normCol(uP1) * wave * 0.5;
  col += mix(normCol(uP1), normCol(uP3), 0.35) * uPow.y * wp * (1.0 - wp) * 4.0 * (0.2 + rib);
  float dzc = vW.z - uCoreP.z;
  col += normCol(uCore) * uCoreI * 0.6 / (1.0 + dzc * dzc * 0.02) * (0.15 + rib * 0.4);
  gl_FragColor = vec4(fogIt(col, dist), 1.0);
}`;

// ---------------------------------------------------------------------------
// Logo: chrome face reflecting the shaft, glowing bevels; a highlight sweeps on each bar
const LOGO_VS = /* glsl */ `
varying vec3 vW, vN, vLoc;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  vLoc = position;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const LOGO_FS = GLSL_MACHINE + /* glsl */ `
varying vec3 vW, vN, vLoc;
void main() {
  vec3 N = normalize(vN);
  vec3 V = cameraPosition - vW;
  float dist = length(V);
  V /= dist;
  float fres = pow(clamp(1.0 - dot(N, V), 0.0, 1.0), 5.0);
  vec3 R = reflect(-V, N);
  vec3 edge = hueOf(uEdge);
  float gx = vLoc.x / 5.0 + vLoc.y * 0.22;
  float gd = (gx - uGlint) * 6.0;
  float glint = exp(-gd * gd);
#ifdef EDGE
  // bevels and sides: light running round the letters
  float run = 0.75 + 0.25 * sin(vLoc.x * 2.2 - uBeatM * PI);
  // neon in the saturated colour round a white face
  vec3 ec = mix(edge, hueOf(uP1), 0.55 + 0.25 * sin(vLoc.x * 0.5 - uBeatM * TAU / 16.0));
  vec3 col = ec * (1.3 + 0.8 * uPulse + 2.2 * uArrive + 1.5 * uDropE) * run;
  col += edge * glint * 2.2;
  col += 0.4 * envRefl(vW, R, 0.1);
#else
  // the shaft mirrored in the face, held under the bloom threshold (a pale palette's panels and the
  // beat wave would otherwise turn the face into a white blot)
  vec3 env = min(envRefl(vW, R, 0.06), vec3(0.7));
  // the wave lights the face as it arrives
  float front = uWave.y * exp(-abs(uWave.x - LOGO_Z - 1.5) * 0.35);
  // satin white face, lit from above and brushed: the brightest solid thing in the frame
  // fine brushed lines, faded out where they would get finer than a pixel (no shimmer at low quality)
  float bph = vLoc.y * 140.0 + sin(vLoc.x * 3.0) * 2.0;
  float brush = 0.9 + 0.1 * sin(bph) * clamp(1.5 - fwidth(bph) * 0.5, 0.0, 1.0);
  float grad = 0.8 + 0.2 * clamp(vLoc.y, -1.0, 1.0);
  // the beat flares the neon edges; the face itself only lifts a little (a white face on a white
  // palette blooms into a blot if it carries the whole beat)
  vec3 face = mix(edge, vec3(1.0), 0.65) * (0.42 + 0.08 * uPulse + 0.1 * uArrive + 0.3 * uFace) * grad * brush;
  vec3 col = face + env * mix(0.32, 0.8, fres) + normCol(uP1) * front * 0.25;
  col += vec3(1.0) * glint * 0.75 * brush;
#endif
  gl_FragColor = vec4(fogIt(col, dist), 1.0);
}`;

// ---------------------------------------------------------------------------
// Portal ring behind the logo: machined segments with a chase of light, a thin hot hoop
const RING_VS = /* glsl */ `
attribute float aSeg, aPart;
uniform float uRingRot;
varying vec3 vW, vN;
varying float vSeg, vPart;
void main() {
  float c = cos(uRingRot), s = sin(uRingRot);
  mat2 R = mat2(c, s, -s, c);
  vec3 p = position;
  p.xy = R * p.xy;
  vec3 nn = normal;
  nn.xy = R * nn.xy;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * nn);
  vSeg = aSeg;
  vPart = aPart;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const RING_FS = GLSL_MACHINE + /* glsl */ `
varying vec3 vW, vN;
varying float vSeg, vPart;
void main() {
  vec3 N = normalize(vN);
  vec3 V = cameraPosition - vW;
  float dist = length(V);
  V /= dist;
  vec3 col;
  if (vPart > 0.5) {
    float segs = 40.0;
    float ch = fract((vSeg - uBeatM * 5.0) / segs);
    float chase = smoothstep(0.8, 1.0, ch) + smoothstep(0.8, 1.0, fract(ch + 0.5));
    float lvl = 0.35 + chase * (0.8 + uPulse) * (1.0 - 0.6 * uCalm) + uArrive * 1.4 + uDropE * 2.0;
    vec3 c = vPart > 1.5 ? hueOf(uEdge) * (1.4 + uArrive * 2.0) : normCol(mix(uP1, uP3, chase * 0.5)) * lvl;
    // its own move: the ring's lights go out segment by segment, round it like a clock; the hoop keeps an ember
    // (as 1 - (1 - power) * k: exactly 1 at rest, where a mix(0.15, 1.0, 1.0) may round below it)
    col = c * (1.0 - (1.0 - powerAt(vW.z, PJ * vSeg / 40.0)) * (vPart > 1.5 ? 0.85 : 1.0));
  } else {
    col = shadeMetal(vW, N, V, vec3(0.05), 0.3, 1.0);
  }
  gl_FragColor = vec4(fogIt(col, dist), 1.0);
}`;

function ringGeometry(): THREE.BufferGeometry {
  const P: THREE.BufferGeometry[] = [];
  const segs = 40;
  const tag = (g: THREE.BufferGeometry, seg: number, part: number, ang: number, r: number) => {
    g.translate(0, r, 0);
    g.rotateZ(ang - Math.PI / 2);
    const n = g.attributes.position.count;
    g.setAttribute('aSeg', new THREE.Float32BufferAttribute(new Float32Array(n).fill(seg), 1));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(n).fill(part), 1));
    g.deleteAttribute('uv');
    return g;
  };
  for (let s = 0; s < segs; s++) {
    const ang = (s / segs) * Math.PI * 2;
    const arc = (Math.PI * 2 * 4.95) / segs;
    P.push(tag(new RoundedBoxGeometry(arc * 0.86, 0.5, 0.7, 1, 0.05), s, 0, ang, 5.0));
    P.push(tag(new THREE.BoxGeometry(arc * 0.62, 0.04, 0.3), s, 1, ang, 4.73));
    if (s % 5 === 0) P.push(tag(new RoundedBoxGeometry(0.26, 0.42, 1.1, 1, 0.04), s, 0, ang + Math.PI / segs, 5.08));
  }
  const hoop = new THREE.TorusGeometry(4.6, 0.028, 6, 160);
  hoop.translate(0, 0, 0.2);
  const hn = hoop.attributes.position.count;
  hoop.setAttribute('aSeg', new THREE.Float32BufferAttribute(new Float32Array(hn), 1));
  hoop.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(hn).fill(2), 1));
  hoop.deleteAttribute('uv');
  P.push(hoop);
  return merge(P, ['position', 'normal', 'aSeg', 'aPart']);
}

// ---------------------------------------------------------------------------
// Haze: a raymarched volume lit by the core; the logo's letters shadow it, so light
// shafts stream out between them towards the camera. Drawn last, added on top.
const HAZE_VS = /* glsl */ `
uniform mat4 uCamWorld, uProjInv;
varying vec3 vDir;
void main() {
  vec4 p = uProjInv * vec4(position.xy, 1.0, 1.0);
  vDir = (uCamWorld * vec4(p.xyz / p.w, 0.0)).xyz;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const HAZE_FS = GLSL_MACHINE + /* glsl */ `
varying vec3 vDir;
void main() {
  vec3 ro = cameraPosition;
  vec3 rd = normalize(vDir);
  float jit = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))) + fract(uTime * 7.31));
  // where this pixel's ray meets the logo's plane (logo local units: the logo spans x -5..5)
  vec3 rl = (uLogoInv * vec4(ro, 1.0)).xyz;
  vec3 dl = (uLogoInv * vec4(rd, 0.0)).xyz;
  float tL = abs(dl.z) > 1e-5 ? -rl.z / dl.z : -1.0;
  vec2 q = rl.xy + dl.xy * tL;
  float onLogo = tL > 0.0 ? smoothstep(0.3, 0.7, logo(q / 5.0).x) : 0.0;
  // inside the logo's own box the gaps stay darker than the faces; the shafts belong outside it
  float inBox = tL > 0.0 ? (1.0 - smoothstep(4.9, 5.4, abs(q.x))) * (1.0 - smoothstep(1.1, 1.4, abs(q.y))) : 0.0;

  // 1. glow of the haze in the shaft, lit by the core (no shadows: cheap)
  float a = dot(rd.xy, rd.xy), b = dot(ro.xy, rd.xy), c = dot(ro.xy, ro.xy) - 5.5 * 5.5;
  float tEnd = 48.0;
  if (a > 1e-5) tEnd = min(tEnd, (-b + sqrt(max(b * b - a * c, 0.0))) / a);
  if (rd.z < -1e-3) tEnd = min(tEnd, (uCoreP.z - 22.0 - ro.z) / rd.z);
  const int STEPS = 18;
  float dt = tEnd / float(STEPS);
  vec3 coreC = normCol(uCore);
  vec3 waveC = normCol(uP1);
  vec3 glow = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    float t = (float(i) + jit) * dt;
    vec3 X = ro + rd * t;
    vec3 Ld = uCoreP - X;
    float d2 = dot(Ld, Ld);
    float cosT = dot(rd, Ld * inversesqrt(max(d2, 1e-6)));
    float ph = 0.6975 / pow(1.3025 - 1.1 * cosT, 1.5);   // Henyey-Greenstein, g = 0.55
    float dens = 0.75 + 0.35 * sin(X.z * 0.37 + uTime * 0.6 + sin(X.x * 0.9 + uTime * 0.2) * cos(X.y * 0.8 - uTime * 0.15) * 1.5);
    // the letters are solid and shade the haze right in front of them
    float w = tL > 0.0 ? (t > tL ? 1.0 - onLogo : 1.0 - onLogo * 0.8 * smoothstep(tL - 4.0, tL, t)) : 1.0;
    float dzw = X.z - uWave.x;
    vec3 li = coreC * (uCoreI * 1.6 * ph / (1.0 + d2 * 0.25)) + waveC * uWave.y * 0.25 * exp(-dzw * dzw * 0.25);
    glow += li * dens * w * dt * smoothstep(0.0, 1.5, t);
  }
  glow *= 0.009 * mix(1.0, 1.5, uCalm) * (1.0 - 0.4 * inBox);

  // 2. light shafts: in the logo's plane, walk from this pixel to the core's apparent
  // position, gathering a wide glow behind the logo that its letters block
  vec3 cl = rl + (uCoreL - rl) * (rl.z / max(rl.z - uCoreL.z, 1e-3));
  vec2 cp = cl.xy;
  const int RAYS = 26;
  float shaft = 0.0;
  float decay = 1.0;
  for (int i = 0; i < RAYS; i++) {
    vec2 P = mix(q, cp, (float(i) + jit) / float(RAYS));
    vec2 dv = P - cp;
    // the source is the hot haze right behind the letters: as wide as the logo, peaked in the middle
    float src = (1.0 - smoothstep(4.2, 5.2, abs(dv.x))) * (1.0 - smoothstep(0.9, 1.5, abs(dv.y))) * (0.45 + 0.55 * exp(-dv.x * dv.x * 0.08));
    float occ = logoLod(P / 5.0);
    shaft += src * (1.0 - occ) * decay;
    decay *= 0.89;
  }
  // the rays live around the logo: they fade with distance from it, so the edges of the frame stay dark
  vec2 qe = max(abs(q) - vec2(5.0, 1.0), 0.0);
  shaft *= (1.0 - onLogo * 0.92) * (1.0 - 0.68 * inBox) * step(0.0, tL) / float(RAYS) / (1.0 + dot(qe, qe) * 0.06);
  vec3 sc = mix(coreC, normCol(uEdge), 0.2) * shaft * uCoreI * (2.4 + 1.6 * uPulse) * mix(1.0, 0.8, uCalm);
  gl_FragColor = vec4(glow + sc, 1.0);
}`;

// Core glow and the anamorphic streak behind the logo (camera-facing quads)
const GLOW_VS = /* glsl */ `
uniform vec2 uSize;
varying vec2 vQ;
void main() {
  vQ = position.xy;
  vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  mv.xy += position.xy * uSize;
  gl_Position = projectionMatrix * mv;
}`;
const GLOW_FS = GLSL_MACHINE + /* glsl */ `
uniform float uStreak;
varying vec2 vQ;
void main() {
  vec3 c = normCol(uCore);
  float v;
  if (uStreak > 0.5) {
    float x = abs(vQ.x), y = abs(vQ.y);
    v = exp(-y * y * 18.0) * (1.0 - x) * (1.0 - x) * (0.3 + 0.5 * uPulse + 1.2 * uDropE) * uPow.w;
    // a horizon line from the logo's ends outwards: faint across the letters, where it would fill
    // the gaps between the stacked bars
    // a lens flare: drawn over everything, absent across the logo, full from the logo's ends outwards
    v *= smoothstep(0.19, 0.28, x);
    c = mix(c, normCol(uEdge), 0.4);
  } else {
    float r = length(vQ);
    v = exp(-r * r * 14.0) * 1.0 + exp(-r * 6.0) * 0.15;
    v *= uCoreI;
  }
  gl_FragColor = vec4(c * v, 1.0);
}`;

// Dust drifting through the haze, and sparks thrown off on each kick
const DUST_VS = GLSL_MACHINE + /* glsl */ `
attribute vec4 aRand;
uniform float uSpark;
varying vec3 vCol;
void main() {
  vec3 p = position;
  float bright;
  if (uSpark > 0.5) {
    // a burst per beat: born on the panels near the camera, flying inwards and on
    float age = uWave.w;
    float id = aRand.w * 1000.0 + uBeatN * 7.13;
    float ang = hash11(id) * TAU, zz = -2.0 - hash11(id + 3.1) * 10.0;
    vec3 born = vec3(cos(ang) * 5.4, sin(ang) * 5.4, zz);
    vec3 vel = vec3(-cos(ang) * (1.5 + 3.0 * aRand.x), -sin(ang) * (1.5 + 3.0 * aRand.x), 2.0 + aRand.y * 6.0);
    p = born + vel * age * 0.9 + vec3(0.0, -1.5, 0.0) * age * age;
    bright = (1.0 - age) * (1.0 - age) * clamp(uInt, 0.0, 1.0) * (1.0 - uCalm) * step(0.35, aRand.z) * 2.5 * uPow.w;
    vCol = normCol(mix(uP3, uEdge, aRand.y)) * bright;
  } else {
    p.z = -mod(-position.z - uZm, 32.0);   // towards the camera, with the shaft
    p.xy += vec2(sin(uTime * (0.2 + aRand.z * 0.3) + aRand.w * 6.28), cos(uTime * (0.17 + aRand.x * 0.3) + aRand.y * 6.28)) * 0.5;
    vec3 Ld = uCoreP - p;
    float d2 = dot(Ld, Ld);
    vec3 Vc = p - cameraPosition;
    vec3 V = Vc * inversesqrt(max(dot(Vc, Vc), 1e-8));
    float fwd = pow(max(dot(V, Ld * inversesqrt(max(d2, 1e-8))), 0.0), 6.0);
    float dzw = p.z - uWave.x;
    bright = uCoreI * (0.25 + 2.0 * fwd) * 14.0 / (6.0 + d2) + uWave.y * exp(-dzw * dzw * 0.3) * 0.6;
    bright *= smoothstep(-32.0, -26.0, p.z) * (1.0 - smoothstep(-1.2, -0.2, p.z - cameraPosition.z));
    vCol = mix(normCol(uCore), vec3(1.0), 0.3) * bright * (0.4 + aRand.x);
  }
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uPx * (uSpark > 0.5 ? 26.0 : 30.0) * (0.35 + aRand.z) / max(0.6, -mv.z);
}`;
const DUST_FS = /* glsl */ `
varying vec3 vCol;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r = dot(d, d);
  if (r > 0.25) discard;
  gl_FragColor = vec4(vCol * exp(-r * 16.0), 1.0);
}`;

// ---------------------------------------------------------------------------
interface Look {
  camOff: number; camY: number; dolly: number; orbitSpeed: number; spinSpeed: number; aper: number; face: number; fov: number; roll: number;
}
const LOOKS: Look[] = [
  { camOff: 0.0, camY: 0.0, dolly: 0.0, orbitSpeed: 0.0, spinSpeed: 0.05, aper: 0.0, face: 0.0, fov: 66, roll: 0 },      // straight down the axis
  { camOff: 2.6, camY: 0.0, dolly: 0.0, orbitSpeed: 0.12, spinSpeed: -0.07, aper: 0.3, face: 0.0, fov: 64, roll: 0.12 },  // wide orbit off the axis
  { camOff: 0.5, camY: 0.0, dolly: 1.8, orbitSpeed: -0.05, spinSpeed: 0.3, aper: 0.8, face: 0.1, fov: 62, roll: -0.1 },  // close in: the logo huge, a fast screw, blocks reaching in
  { camOff: 0.6, camY: -2.1, dolly: 0.6, orbitSpeed: 0.04, spinSpeed: -0.02, aper: 0.2, face: 0.15, fov: 64, roll: 0.06 }, // low, looking up at the logo, its face lit
];

export class Machine implements Scene {
  name = 'Machine';
  kind: Kind = 'peak';
  bloom = 0.8;
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(66, 16 / 9, 0.05, 400);
  /**
   * Its own exit and entrance (transitions-interface.md): at a breakdown the machine powers down (a band of light
   * spirals down the shaft into the core from both ends, the panels die behind it and the modules draw back into
   * the walls, the core takes the light in and settles to an ember behind the logo); at a return or a phrase it
   * powers up out of its core (the same, backwards); on a drop it slams on (the cut, then in one beat the light
   * bursts out of the core and the modules punch home). At a phrase it leaves through the set's zoom-through:
   * down its own shaft into the middle.
   */
  moves: Moves = {
    exit: { break: { own: 8, under: 'fade' }, phrase: 'zoom-through' },
    arrive: { drop: { own: 1, under: 'cut' }, return: { own: 3, under: 'fade' }, phrase: { own: 6, under: 'fade' } },
  };
  private logo: THREE.Mesh;
  private ring: THREE.Mesh;
  private coreGlow: THREE.Mesh;
  private streak: THREE.Mesh;
  // smoothed state (glides between the looks)
  private camOff = 0; private camY = 0; private dolly = 0; private orbitSpeed = 0; private spinSpeed = 0.05; private fov = 66; private roll = 0;
  private orbit = 0; private spin = 0; private ringTarget = 0; private ringRot = 0;
  private calm = 0; private lvB = 0; private lvM = 0; private lvH = 0;
  private lookIdx = -1; private routeIdx = -1; private surge = 99;
  private tmp = new THREE.Color();
  private tmp2 = new THREE.Color();
  private v3 = new THREE.Vector3();

  constructor() {
    const uni = Object.assign({}, U, M);
    const mat = (vs: string, fs: string, extra?: Partial<THREE.ShaderMaterialParameters>) =>
      new THREE.ShaderMaterial(Object.assign({ uniforms: uni, vertexShader: vs, fragmentShader: fs }, extra || {}));

    // the shaft
    const mod0 = moduleGeometry();
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = mod0.index;
    ['position', 'normal', 'uv', 'aPart', 'aGrp'].forEach((nm) => geo.setAttribute(nm, mod0.getAttribute(nm)));
    const inst = new Float32Array(NR * PER * 2);
    for (let r = 0; r < NR; r++) for (let k = 0; k < PER; k++) { inst[(r * PER + k) * 2] = r; inst[(r * PER + k) * 2 + 1] = k; }
    geo.setAttribute('aInst', new THREE.InstancedBufferAttribute(inst, 2));
    geo.instanceCount = NR * PER;
    const blocks = new THREE.Mesh(geo, mat(BLOCK_VS, BLOCK_FS));
    blocks.frustumCulled = false;
    this.scene.add(blocks);

    // the outer wall
    const wallGeo = new THREE.CylinderGeometry(8.6, 8.6, LEN + 20, 72, 1, true);
    wallGeo.rotateX(Math.PI / 2);
    const wall = new THREE.Mesh(wallGeo, mat(WALL_VS, WALL_FS, { side: THREE.BackSide }));
    wall.position.z = -LEN / 2;
    wall.frustumCulled = false;
    this.scene.add(wall);

    // the portal ring
    this.ring = new THREE.Mesh(ringGeometry(), mat(RING_VS, RING_FS));
    this.ring.position.z = RING_Z;
    this.ring.frustumCulled = false;
    this.scene.add(this.ring);

    // the logo: chrome faces (group 0), glowing bevels and sides (group 1)
    const lg = logoGeometry({ depth: 0.5, bevel: 0.09 });
    this.logo = new THREE.Mesh(lg, [mat(LOGO_VS, LOGO_FS), mat(LOGO_VS, LOGO_FS, { defines: { EDGE: 1 } })]);
    this.logo.frustumCulled = false;
    this.scene.add(this.logo);

    // core glow and streak, behind the logo
    const quad = new THREE.PlaneGeometry(2, 2);
    const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };
    this.coreGlow = new THREE.Mesh(quad, mat(GLOW_VS, GLOW_FS, Object.assign({}, add, {
      uniforms: Object.assign({}, uni, { uSize: { value: new THREE.Vector2(1.8, 1.8) }, uStreak: { value: 0 } }),
    })));
    this.streak = new THREE.Mesh(quad, mat(GLOW_VS, GLOW_FS, Object.assign({}, add, {
      depthTest: false, // a lens flare, over everything (behind the shaft walls its wings were never drawn)
      uniforms: Object.assign({}, uni, { uSize: { value: new THREE.Vector2(34, 0.38) }, uStreak: { value: 1 } }),
    })));
    [this.coreGlow, this.streak].forEach((m) => { m.position.set(0, 0, CORE_Z + 0.5); m.frustumCulled = false; m.renderOrder = 1; this.scene.add(m); });

    // dust and sparks
    const mkPoints = (n: number, spark: number) => {
      const pos = new Float32Array(n * 3), rnd = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) {
        const ang = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * 5.0;
        pos[i * 3] = Math.cos(ang) * r; pos[i * 3 + 1] = Math.sin(ang) * r; pos[i * 3 + 2] = -Math.random() * 32;
        for (let k = 0; k < 4; k++) rnd[i * 4 + k] = Math.random();
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('aRand', new THREE.BufferAttribute(rnd, 4));
      const p = new THREE.Points(g, mat(DUST_VS, DUST_FS, Object.assign({}, add, {
        uniforms: Object.assign({}, uni, { uSpark: { value: spark } }),
      })));
      p.frustumCulled = false;
      p.renderOrder = 2;
      this.scene.add(p);
    };
    mkPoints(1400, 0);
    mkPoints(260, 1);

    // the haze, last
    const haze = new THREE.Mesh(quad, mat(HAZE_VS, HAZE_FS, Object.assign({}, add, { depthTest: false })));
    haze.frustumCulled = false;
    haze.renderOrder = 10;
    this.scene.add(haze);
  }

  enter(): void {
    M.uTwistDir.value = Math.random() < 0.5 ? -1 : 1;
    this.lookIdx = -1; // snap to the current look on the first update
    this.surge = 99;
    this.spin = Math.random() * Math.PI * 2;
    this.orbit = Math.random() * Math.PI * 2;
  }

  resize(w: number, h: number): void {
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
    M.uPx.value = Math.max(1, h) / 1080;
  }

  update(f: Frame): void {
    const a = f.audio;
    if (!a) return; // a slot the director has not filled yet
    const dt = Math.max(0, Math.min(f.dt, 0.25));
    const inten = clamp01(a.intensity);
    const pulse = a.beat * a.intensity;
    const bps = Math.max(0, a.bpm) / 60;
    const fb = a.beatPhase;

    // ---- the look for this phrase, glided ----
    const v = Math.max(0, f.variant | 0);
    const li = v % LOOKS.length;
    const L = LOOKS[li];
    const snap = this.lookIdx < 0;
    const k = snap ? 1 : 1 - Math.exp(-dt * 0.9);
    this.lookIdx = li;
    this.camOff += (L.camOff - this.camOff) * k;
    this.camY += (L.camY - this.camY) * k;
    this.dolly += (L.dolly - this.dolly) * k;
    this.orbitSpeed += (L.orbitSpeed - this.orbitSpeed) * k;
    this.spinSpeed += (L.spinSpeed - this.spinSpeed) * k;
    this.fov += (L.fov - this.fov) * k;
    this.roll += (L.roll - this.roll) * k;
    M.uAper.value += (L.aper - M.uAper.value) * k;
    M.uFace.value += (L.face - M.uFace.value) * k;
    // every smoothed field snaps on entry: a drop that cuts back to Machine hits at full strength at once
    this.calm += ((a.breakdown ? 1 : clamp01(1 - inten * 1.6)) - this.calm) * (snap ? 1 : 1 - Math.exp(-dt * 1.5));
    const ks = snap ? 1 : 1 - Math.exp(-dt * 8);
    this.lvB += (a.bass - this.lvB) * ks; this.lvM += (a.mid - this.lvM) * ks; this.lvH += (a.high - this.lvH) * ks;

    // ---- colour routing: the three live colours, rotated per phrase (slower than the looks) ----
    const route = (v + Math.floor(v / 4)) % 4;
    const C = f.colors;
    const kc = snap || this.routeIdx < 0 ? 1 : 1 - Math.exp(-dt * 1.2);
    this.routeIdx = route;
    // panels mostly in the saturated colours; the near-white one is an accent, never the flood
    const p1 = route === 1 || route === 3 ? C.c : C.b;
    const p2 = route === 1 || route === 3 ? C.b : route === 2 ? C.a : C.c;
    const p3 = route === 2 ? C.c : C.a;
    // the core and its haze in saturated colour; near-white stays an accent (logo edges, rare panels)
    const core = route === 1 || route === 3 ? this.tmp.copy(C.b).lerp(C.c, route === 1 ? 0.5 : 0.25) : C.b;
    M.uP1.value.lerp(p1, kc); M.uP2.value.lerp(p2, kc); M.uP3.value.lerp(p3, kc);
    M.uCore.value.lerp(core, kc);
    M.uEdge.value.lerp(C.a, kc);
    M.uHaze.value.lerp(this.tmp2.copy(C.c).lerp(C.b, 0.5), kc);

    // ---- motion ----
    const shove = (1 - Math.pow(1 - fb, 3) - fb) * inten;
    const zT = (f.travel + shove) * Z_PER_BEAT;
    const laps = Math.floor(zT / LEN);
    M.uZb.value = laps;
    M.uZm.value = zT - laps * LEN;
    this.spin = mod(this.spin + this.spinSpeed * dt * (0.35 + 0.65 * inten), Math.PI * 2);
    this.orbit = mod(this.orbit + this.orbitSpeed * dt * (0.4 + 0.6 * inten), Math.PI * 2);
    M.uSpin.value = this.spin;
    // every beat pattern runs on the music's beat clock, never on the scene's own count
    M.uBeatM.value = mod(a.beatPos, 1024);
    M.uChase.value = mod(a.beatPos * 0.5, 1024);

    // ---- its own move: the machine powers down (its exit) or up (its entrance; on a drop it slams on) ----
    // exactly the usual picture while no own move plays and at exit 0 and arrive 1; a pure function of the value
    // (nothing integrated, nothing started once), so a change that runs back leaves no trace
    const coreF = powerMove(!f.own || f.exit > 0 ? 'down' : f.moment === 'drop' ? 'slam' : 'up', !f.own ? 0 : f.exit > 0 ? f.exit : f.arrive, M.uPow.value);
    const beatL = M.uPow.value.w;   // the beat's light (wave, bevel flare, surge, sparks) goes with the power

    // ---- the beat wave, the bar's sweep, the phrase ----
    const bar = a.beatInBar === 0 ? 1 : 0;
    const waveAmp = inten * Math.pow(1 - fb, 1.3) * (0.75 + 0.5 * bar);
    M.uWave.value.set(1.0 - 62 * Math.pow(fb, 0.8), waveAmp * beatL, bar * inten, fb);
    if (a.onPhrase) this.surge = 0;
    this.surge = Math.min(99, this.surge + dt * bps);
    M.uSurge.value.set(-62 + 64 * smooth01(this.surge / 1.5), (this.surge < 2.5 ? (1 - this.surge / 2.5) * Math.max(0.25, inten) : 0) * beatL);
    M.uArrive.value = (inten * Math.exp(-Math.pow((fb - 0.1) / 0.09, 2)) * (0.6 + 0.6 * bar) + 0.3 * pulse) * beatL;
    M.uGlint.value = -1.7 + 3.4 * smooth01(a.barPhase / 0.45);
    if (a.onBar) this.ringTarget += Math.PI / 20 * (a.beatIndex % 16 === 0 ? 5 : 1);
    this.ringRot += (this.ringTarget - this.ringRot) * (snap ? 1 : 1 - Math.exp(-dt * 9));
    if (this.ringTarget > 1000) { this.ringTarget -= Math.PI * 200; this.ringRot -= Math.PI * 200; }
    M.uRingRot.value = this.ringRot;
    M.uPulse.value = pulse;
    M.uCalm.value = this.calm;
    M.uDropE.value = a.dropFlash;
    M.uLevel.value.set(Math.min(1.5, this.lvB), Math.min(1.5, this.lvM), Math.min(1.5, this.lvH));
    const breathe = 0.5 + 0.5 * Math.sin(a.beatPos * Math.PI / 4);
    M.uCoreI.value = (1.0 + 0.55 * pulse + 0.25 * Math.min(1.5, this.lvB) + 0.7 * a.dropFlash) * (1 - this.calm * (0.45 - 0.25 * breathe)) * coreF;
    M.uBeatN.value = mod(Math.floor(a.beatPos), 4096);

    // ---- camera: always looking at the logo, which stays level on screen ----
    const t = f.t;
    const cam = this.camera;
    const ox = Math.cos(this.orbit) * this.camOff + Math.sin(t * 0.31) * 0.3;
    const oy = Math.sin(this.orbit) * this.camOff * 0.75 + this.camY + Math.cos(t * 0.23) * 0.22;
    cam.position.set(ox, oy, -this.dolly);
    const roll = this.roll + Math.sin(t * 0.13) * 0.06;
    cam.up.set(Math.sin(roll), Math.cos(roll), 0);
    cam.lookAt(ox * 0.25, oy * 0.25, LOGO_Z - 3);
    cam.fov = this.fov + 2.5 * pulse + 9 * a.dropFlash;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();

    const lz = LOGO_Z - 0.2 * pulse;
    this.logo.position.set(0, 0, lz);
    this.logo.rotation.set(Math.sin(t * 0.37) * 0.05 + oy * 0.03, Math.sin(t * 0.29) * 0.09 + ox * 0.035, -roll * 0.9 + Math.sin(t * 0.21) * 0.03);
    this.logo.scale.setScalar(1.0);
    this.logo.updateMatrixWorld();
    M.uLogoInv.value.copy(this.logo.matrixWorld).invert();
    M.uCoreL.value.copy(M.uCoreP.value).applyMatrix4(M.uLogoInv.value);
    M.uCamWorld.value.copy(cam.matrixWorld);
    M.uProjInv.value.copy(cam.projectionMatrixInverse);
    this.ring.rotation.set(oy * 0.02, ox * 0.02, 0);
    void this.v3;
  }
}
