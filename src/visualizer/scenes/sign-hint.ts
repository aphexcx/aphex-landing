// Sign's hint over another scene (Scene.hint, hints.ts): the festival is about to come. In the lower corners of the picture,
// where no word reaches (WORDS), its crowd holds things up from below: at the right one end of the furry sign itself, its dots a
// meter that dances to its own track (never a word), at the left two of the totems, the rubber duck and the garden gnome, each in
// a string of lamps. All of them are pumped on the beat of their own track. As it leaves they are carried off the way they came.

import * as THREE from 'three';
import { Hint, HintFrame } from '../scene';
import { clamp01, FAR, Inset, landing, LENS, ON_SCREEN, PARTS, quads, WORDS } from './hint-parts';

/** The sign's measures (GEOM, sign.ts), in metres. */
interface Bar { BAR_X: number; BAR_Y: number; BAR_BACK: number; WIN_X: number; WIN_Y: number; PITCH: number; ROW_PITCH: number; POLE_Z: number; POLE_R: number; POLE_TOP: number }
/** A metre of the sign, and of a totem, in heights of the picture; how sharp they are drawn (pixels a height). */
const SIGN = 0.27, TOTEM = 0.155, SHARP = 1500;
/** Half the parts of the screen that the sign and the totems are drawn in. */
const CORNER_W = 0.14, CORNER_H = 0.06, CROWD_W = 0.15, CROWD_H = 0.06;
const LAMPS = 38;       // on a totem's string: up the pole, then round the thing

/** What a solid thing is lit by: the picture behind it, a little light of its own from above, and the glow of what stands by it. */
const LIT = PARTS + ON_SCREEN + /* glsl */ `
vec3 lit(vec3 at, vec3 n, vec3 glow) {
  vec3 show = min(behind(onScreen(at), 5.0), 1.6), room = min(behind(vec2(0.5), 7.0), 1.2);
  float up = 0.5 + 0.5 * n.y, front = clamp(dot(n, vec3(0.37, 0.56, 0.74)), 0.0, 1.0);
  return (room * 0.45 + 0.035) * up + (show * 0.30 + room * 0.25 + 0.10) * front + glow;
}
`;

// ---- the end of the sign ----
function furVS(b: Bar): string { return LIT + /* glsl */ `
attribute vec3 aRoot, aDir;
attribute vec4 aP;        // length, seed, crimp (a share of the length), width at the root
attribute vec4 aQ;        // crimp waves along it, its springs, stiffness, kind (1: the short locks under the others)
uniform vec4 uSwing;      // how far the tips lag behind the bar (m), x and y; pixels a metre
uniform vec3 uDots;       // the light of the dots
varying vec3 vCol; varying vec4 vLock;   // along it, across it, its number, its width in pixels
vec3 lockAt(float s, vec3 t1, vec3 t2) {
  float L = aP.x, ph = aP.y * 6.2831853, cw = aQ.x * 6.2831853 * s + ph * 3.0;
  vec3 tilt = (vec3(0.0, -1.0, 0.0) + aDir * aDir.y) * (3.0 * L * aQ.z) + (t1 * sin(uHintT * 0.7 + ph) + t2 * cos(uHintT * 0.53 + ph * 1.3)) * 0.05;
  vec3 crimp = (t1 * sin(cw) + t2 * (0.6 * cos(cw * 1.13 + ph))) * (aP.z * L * pow(max(s, 0.0), 0.7));
  vec3 P = aRoot + unit(aDir + tilt * s) * (L * s) + crimp + vec3(uSwing.xy, 0.0) * (s * s * L * 9.0 * (0.7 + 0.6 * aP.y));
  // nothing of it hangs before the dots
  if (P.z > 0.0 && P.x > ${(-b.WIN_X).toFixed(4)} && abs(P.y) < ${b.WIN_Y.toFixed(4)}) P.y = P.y < 0.0 ? ${(-b.WIN_Y).toFixed(4)} : ${b.WIN_Y.toFixed(4)};
  return P;
}
void main() {
  float s = position.x;
  vec3 t1 = unit(cross(aDir, abs(aDir.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0))), t2 = cross(aDir, t1);
  vec3 P = lockAt(s, t1, t2); float e = s < 0.9 ? 0.06 : -0.06;
  vec3 T = unit((lockAt(s + e, t1, t2) - P) * sign(e));
  // how deep in the pile it is, and which way is out of it
  vec3 q = abs(P - vec3(0.0, 0.0, ${(b.BAR_BACK / 2).toFixed(4)})) - vec3(${b.BAR_X.toFixed(4)}, ${b.BAR_Y.toFixed(4)}, ${(-b.BAR_BACK / 2).toFixed(4)});
  vec3 away = max(q, 0.0) * sign(P - vec3(0.0, 0.0, ${(b.BAR_BACK / 2).toFixed(4)})); float deep = 1.0 - clamp(length(away) / 0.09, 0.0, 1.0);
  if (aQ.y > 0.5) { away = vec3(P.x, 0.0, P.z - ${b.POLE_Z.toFixed(4)}); deep = 1.0 - clamp((length(away) - ${b.POLE_R.toFixed(4)}) / 0.09, 0.0, 1.0); }     // the pole's
  vec4 w =modelMatrix * vec4(P, 1.0); vec3 n = mat3(modelMatrix) * unit(away + vec3(0.0, 0.0, 0.012)), t = unit(mat3(modelMatrix) * T);
  float shade = exp(-1.7 * deep), alb = (0.55 + 0.45 * fract(aP.y * 7.13)) * (aQ.w > 0.5 ? 0.7 : 1.0) * mix(0.28, 1.0, smoothstep(0.0, 0.8, s));
  // the dots' light on the nearest of it, and what the pile carries on, deep and soft
  vec3 to = P - vec3(max(P.x, ${(-b.WIN_X).toFixed(4)}), clamp(P.y, ${(-b.WIN_Y).toFixed(4)}, ${b.WIN_Y.toFixed(4)}), 0.0); float d = length(to);
  vec3 glow = uDots * ((0.75 / (1.0 + d * d * 380.0)) + 0.30 * exp(-d * 18.0)) * clamp(1.0 + P.z / 0.06, 0.15, 1.0);
  float hair = sqrt(max(1.0 - sq(dot(t, vec3(0.37, 0.56, 0.74))), 0.0));
  vCol = (lit(w.xyz, n, vec3(0.0)) * (0.35 + 0.75 * hair) * (0.25 + 0.95 * shade) + glow) * alb * (1.0 - 0.38 * smoothstep(0.35, 1.3, lum(min(behind(onScreen(w.xyz), 5.0), 2.0))));     // (white over white is seen as a dark edge)
  float wide = aP.w * (1.0 - 0.6 * s * s) * uSwing.z, seen = max(wide, 1.1);
  vec4 mv = viewMatrix * w;
  mv.xy += unit(vec2(t.y, -t.x)) * position.y * 0.5 * seen / ${SHARP.toFixed(1)};
  vLock = vec4(s, position.y, aP.y, seen); vCol *= min(1.0, wide / seen + 0.25);
  gl_Position = projectionMatrix * mv;
}`; }
const FUR_FS = /* glsl */ `
varying vec3 vCol; varying vec4 vLock;
void main() {
  // a soft card, fullest along its middle, its tip opening into fibres that end at different lengths
  float s = clamp(vLock.x, 0.0, 1.0), u = clamp(vLock.y, -1.0, 1.0), body = 1.0 - u * u, x = (u * 0.5 + 0.5) * 5.0;
  float fibre = (1.0 - smoothstep(0.18, 0.46, abs(fract(x) - 0.5))) * step(s, 0.68 + 0.32 * hash21(vec2(floor(min(x, 4.999)), vLock.z * 91.0)));
  float tip = mix(0.62 * clamp((1.0 - s) / 0.32, 0.0, 1.0), fibre, smoothstep(3.0, 9.0, vLock.w));
  gl_FragColor = vec4(max(vCol, 0.0) * (0.55 + 0.45 * body), mix(body, tip * (0.55 + 0.45 * body), smoothstep(0.42, 0.9, s)));
}`;
const PLAIN_VS = /* glsl */ `
varying vec2 vUv; varying vec3 vN, vW;
void main() { vUv = uv; vN = mat3(modelMatrix) * normal; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
function dotsFS(b: Bar): string { return LIT + /* glsl */ `
uniform vec3 uDots; uniform vec4 uMeter;   // the light of a dot; its track's low, mid, high, and the kick
varying vec2 vUv; varying vec3 vN, vW;
void main() {
  // seven rows of dots on dark strips; each column's height is one band's, the lowest at this end of the sign
  float cols = ${(2 * b.WIN_X / b.PITCH).toFixed(1)}, ry = ${(b.ROW_PITCH / b.PITCH).toFixed(4)};
  vec2 g = vec2(vUv.x * cols, vUv.y * 7.0), cell = floor(g), f = (g - cell - 0.5) * vec2(1.0, ry);
  float px = max(fwidth(g.x), 1e-4), x = cell.x / 44.0, two = floor(cell.x * 0.5);
  float band = mix(mix(uMeter.x, uMeter.y, smoothstep(0.15, 0.55, x)), uMeter.z, smoothstep(0.55, 1.0, x));
  float high = (0.12 + 0.88 * vnoise(vec2(two * 3.7, uHintBeats * 2.0))) * band * (1.0 + 0.30 * uMeter.w) * 6.6 + 0.7;
  float on = smoothstep(cell.y, cell.y + 0.8, high), r = length(f);
  float dome = smoothstep(0.30 + px, 0.30 - px, r), halo = exp(-r * r * 12.0);
  vec3 room = min(behind(onScreen(vW), 6.0), 1.0);
  vec3 col = (0.012 + room * 0.05) * (0.4 + 0.6 * smoothstep(0.34, 0.28, abs(f.y))) + (0.05 + room * 0.10) * dome * (1.0 - on);
  gl_FragColor = vec4(col + uDots * on * (dome * 1.25 + halo * 0.22), 1.0);
}`; }
const BODY_FS = LIT + /* glsl */ `
varying vec2 vUv; varying vec3 vN, vW;
void main() { gl_FragColor = vec4(lit(vW, unit(vN), vec3(0.0)) * 0.06, 1.0); }`;

// ---- a totem: its pole, the thing on it, its string of lamps ----
const THING_FS = LIT + /* glsl */ `
uniform sampler2D uThing, uThingN;
uniform vec4 uGlow;       // the light of its own lamps on it, and how it is pumped
varying vec2 vUv; varying vec3 vN, vW;
void main() {
  vec3 alb = texture2D(uThing, vUv).rgb, N = unit(vN); alb = mix(vec3(lum(alb)), alb, 0.82);
  // its picture's bumps, from how the place and the picture run over the screen
  vec2 b = (texture2D(uThingN, vUv).rg - 0.5) * 2.0;
  vec3 px = dFdx(vW), py = dFdy(vW), r1 = cross(py, N), r2 = cross(N, px); vec2 qx = dFdx(vUv), qy = dFdy(vUv);
  float way = sign(dot(px, r1)); vec3 su = (r1 * qx.x + r2 * qy.x) * way, sv = (r1 * qx.y + r2 * qy.y) * way;
  N = unit(N + (su * b.x - sv * b.y) * inversesqrt(max(max(dot(su, su), dot(sv, sv)), 1e-12)));
  vec3 show = min(behind(onScreen(vW), 5.0), 1.6), L = lit(vW, N, uGlow.rgb * (0.75 - 0.25 * N.y));
  float rim = clamp(1.0 - N.z, 0.0, 1.0); rim *= rim * rim;
  float shine = max(dot(N, unit(vec3(0.20, 0.55, 0.81))), 0.0); shine *= shine; shine *= shine; shine *= shine; shine *= shine;
  gl_FragColor = vec4(alb * L * 1.65 + (show * 0.5 + uGlow.rgb * 0.6) * rim + (0.05 + show * 0.12) * shine * shine, 1.0);
}`;
const POLE_FS = LIT + /* glsl */ `
varying vec2 vUv; varying vec3 vN, vW;
void main() { gl_FragColor = vec4(lit(vW, unit(vN), vec3(0.0)) * 0.30, 1.0); }`;
const LAMP_VS = PARTS + /* glsl */ `
uniform vec3 uString;     // the thing's height and half its width (m); which totem it is
varying vec3 vCol; varying vec2 vP;
void main() {
  float a = (float(gl_InstanceID) + 0.5) / ${LAMPS.toFixed(1)}, k = clamp((a - 0.42) / 0.58, 0.0, 1.0);
  float turn = a * 6.2831853 * (a < 0.42 ? 9.0 : 5.0) + uString.z * 2.0, r = a < 0.42 ? 0.032 : (uString.y * sin(3.14159265 * (0.16 + 0.74 * k)) + 0.05);
  vec3 p = vec3(cos(turn) * r, a < 0.42 ? mix(-0.62, -0.02, a / 0.42) : k * uString.x * 1.03, sin(turn) * r);
  // light runs up the string, a wave in every two beats
  float w = 0.5 + 0.5 * cos(6.2831853 * (a * 2.0 - uHintBeats * 0.5 + uString.z * 0.37));
  vCol = mix(hue(uHintA), hue(uHintB), step(0.5, fract(float(gl_InstanceID) * 0.5))) * (0.45 + 1.8 * w * w) * (k > 0.35 && sin(turn) > 0.2 ? 0.0 : 1.0);     // (none hangs before a face)
  vP = position.xy * 3.2;
  vec4 mv = viewMatrix * (modelMatrix * vec4(p, 1.0));
  mv.xy += vP * 0.0024;
  gl_Position = projectionMatrix * mv;
}`;
const LAMP_FS = /* glsl */ `
varying vec3 vCol; varying vec2 vP;
void main() { float r = dot(vP, vP); gl_FragColor = vec4(vCol * (exp(-r * 1.2) * 2.0 + 0.10 * max(exp(-sqrt(r) * 0.9) - 0.056, 0.0)), 0.0); }`;

/** How far a crowd's hands have pumped what they hold up, 0 to 1, at this phase of a beat (sign.ts, bobAt). */
function pumped(phase: number): number { const p = 1 - (1 - phase) * (1 - phase), s = Math.sin(Math.PI * p); return s * s; }

export class SignHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private corner = new Inset(2 * CORNER_W * SHARP, 2 * CORNER_H * SHARP);
  private crowd = new Inset(2 * CROWD_W * SHARP, 2 * CROWD_H * SHARP);
  private upper = new THREE.Group();
  private lower = new THREE.Group();
  private sign = new THREE.Group();
  private totems: Array<{ all: THREE.Group; thing: THREE.Mesh }>;
  private uSwing = { value: new THREE.Vector4(0, 0, SHARP * SIGN, 0) };
  private uDots = { value: new THREE.Vector3() };
  private uMeter = { value: new THREE.Vector4() };
  private uGlow = { value: new THREE.Vector4() };
  private size: THREE.Vector2;
  private loud = 0;         // how hard they pump: as its track is heard
  private kick = 0;
  private fresh = true;
  private beat = 0;         // of what sways: it begins where the track is and runs on at its tempo, whatever is cued

  /** `fur`: the pole's locks and those of most of the bar. The things and their pictures are there once the scene is loaded. */
  constructor(bar: Bar, fur: THREE.InstancedBufferGeometry, duck: THREE.BufferGeometry, gnome: THREE.BufferGeometry, pictures: { [name: string]: THREE.IUniform }) {
    const c = this.corner, u = { uDots: this.uDots, uMeter: this.uMeter };
    const face = c.add(new THREE.PlaneGeometry(2 * bar.WIN_X, 2 * bar.WIN_Y), PLAIN_VS, dotsFS(bar), u);
    face.position.z = 0.0006;
    const body = c.add(new THREE.BoxGeometry(2 * bar.BAR_X, 2 * bar.BAR_Y, -bar.BAR_BACK), PLAIN_VS, BODY_FS, {});
    body.position.z = bar.BAR_BACK / 2;
    const coat = c.add(fur, furVS(bar), FUR_FS, { uSwing: this.uSwing, uDots: this.uDots }), m = coat.material as THREE.ShaderMaterial;
    m.alphaToCoverage = true; m.side = THREE.DoubleSide;
    const post = c.add(new THREE.CylinderGeometry(0.9 * bar.POLE_R, 0.9 * bar.POLE_R, bar.POLE_TOP + 2, 12, 1, true), PLAIN_VS, POLE_FS, {});
    post.position.set(0, (bar.POLE_TOP - 2) / 2, bar.POLE_Z);
    this.sign.add(face, body, coat, post);
    this.upper.add(this.sign);
    c.scene.add(this.upper);
    this.crowd.scene.add(this.lower);
    const pole = new THREE.CylinderGeometry(0.014, 0.014, 1.2, 10, 1, true);
    this.totems = [duck, gnome].map((shape, i) => {
      const all = new THREE.Group(), thing = this.crowd.add(shape, PLAIN_VS, THING_FS, Object.assign({ uGlow: this.uGlow }, pictures));
      const stick = this.crowd.add(pole, PLAIN_VS, POLE_FS, {});
      stick.position.y = -0.6;
      const lamps = this.crowd.add(quads(LAMPS), LAMP_VS, LAMP_FS, { uString: { value: new THREE.Vector3(i ? 0.80 : 0.62, i ? 0.20 : 0.30, i) } }), l = lamps.material as THREE.ShaderMaterial;
      l.blending = THREE.CustomBlending; l.transparent = true; l.depthWrite = false; lamps.renderOrder = 1;       // (they only add light)
      all.add(thing, stick, lamps);
      this.lower.add(all);
      return { all, thing };
    });
    this.size = (this.corner.lay.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    this.scene.add(this.corner.lay, this.crowd.lay);
    this.enter();
  }

  enter(): void { this.loud = 0; this.kick = 0; this.fresh = true; }

  update(h: HintFrame): void {
    const o = h.own, near = 1 - Math.exp(-h.dt * 2), wide = 0.5 * this.size.x / Math.max(1, this.size.y);
    this.loud += (clamp01(o.low * 1.4) - this.loud) * near;
    this.kick = o.onKick ? 1 : this.kick * Math.exp(-h.dt * 7);
    this.beat = this.fresh ? o.beatPos % 16 : (this.beat + h.dt * o.bpm / 60) % 16; this.fresh = false;
    const hard = 0.25 + 0.75 * this.loud, C = h.colors, turn = 2 * Math.PI * this.beat;
    const bob = pumped(o.beatPhase), late = pumped((o.beatPhase + 0.86) % 1);      // (the fur's tips are a seventh of a beat behind)

    // the sign: up from below, nearly level, so that its fur keeps under the letters, its far end beyond the edge
    const come = landing(h.level * 1.05), lean = Math.sin(turn / 8), seen = clamp01(h.level / 0.06);
    const k = this.upper.position.set(wide - 0.050, WORDS.low - 0.068 - 0.16 * (1 - come), -FAR);
    this.sign.scale.setScalar(SIGN);
    this.sign.rotation.set(0.10, -0.20 + 0.05 * lean, 0.075 + 0.02 * lean, 'ZYX');
    this.sign.position.y = 0.008 * hard * (bob - 0.5);
    this.uSwing.value.x = -0.035 * Math.cos(turn / 8); this.uSwing.value.y = 0.085 * hard * (late - bob);
    // its dots: the light of the show on the screen, nearly white
    const top = Math.max(C.a.r, C.a.g, C.a.b, 0.05);
    this.uDots.value.set(0.55 + 0.45 * C.a.r / top, 0.55 + 0.45 * C.a.g / top, 0.55 + 0.45 * C.a.b / top).multiplyScalar(0.75);
    this.uMeter.value.set(clamp01(o.low), clamp01(o.mid), clamp01(o.high), this.kick);

    // the totems: up from below, the duck first
    const q = this.lower.position.set(-wide + 0.120, WORDS.low - 0.06, -FAR);
    this.uGlow.value.set(C.a.r + C.b.r, C.a.g + C.b.g, C.a.b + C.b.b, 0).multiplyScalar(0.13 / Math.max(0.3, C.a.r + C.b.r, C.a.g + C.b.g, C.a.b + C.b.b));
    this.totems.forEach((t, i) => {
      const up = landing(clamp01(h.level * 1.5 - 0.42 * i)), b = pumped((o.beatPhase + (i ? 0.93 : 0)) % 1), sway = Math.sin(turn / 8 + 0.6 + i * 2.1);
      t.all.position.set(i ? -0.034 : -0.060, (i ? -0.092 : -0.042) - 0.20 * (1 - up) + 0.010 * hard * (b - 0.5), i ? -0.6 : 0);
      t.all.rotation.set(0, 0, 0.055 * sway + (i ? -0.05 : 0.04));
      t.all.scale.setScalar(TOTEM * (i ? 1.06 : 1));
      t.thing.rotation.y = (i ? 0.15 : 0.95) + 0.30 * Math.sin(turn / 16 + i);
    });
    this.corner.draw(k.x - 0.078 - CORNER_W, WORDS.low - 0.05 - CORNER_H, 2 * CORNER_W, 2 * CORNER_H, LENS, seen);
    this.crowd.draw(q.x - CROWD_W, q.y - CROWD_H, 2 * CROWD_W, 2 * CROWD_H, LENS, seen);
  }
}
