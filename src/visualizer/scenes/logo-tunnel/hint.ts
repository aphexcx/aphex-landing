// Logo Tunnel's hint over another scene (Scene.hint, hints.ts): the scene's own humpback and her calf swim by along the upper
// edge of the picture, over the highest word there is (WORDS), side-on, a row of lamps down her side; light falls from a surface
// above them; and on every bar line of its own track one of the tunnel's eight-sided hoops of light comes past us, out of the
// picture. As it leaves they swim out of sight, and the light from above goes.

import * as THREE from 'three';
import { hintQuad } from '../../hints';
import { Hint, HintFrame } from '../../scene';
import { clamp01, FAR, Inset, LENS, ON_SCREEN, PARTS, WORDS } from '../hint-parts';
import { BUMPED, WHALE_SWIM } from './deep';

/** How long she is and how long her calf is, in heights of the picture. */
const LONG = 0.20, CALF = 0.09;
/** Half the part of the screen the two are drawn in. */
const WIDE = 0.28, HIGH = 0.06;
/** Beats for the whole way from beyond one edge to beyond the other; as it leaves she is this much quicker; beats until she comes back. */
const WAY = 104, AWAY = 1.3, REST = 6;
/** Beats a hoop takes past us, and how much of what is behind its rib shines through it: it passes over the ends of a wide word. */
export const PASS = 2.5, CLEAR = 0.75;

const WHALE_VS = WHALE_SWIM + /* glsl */ `
uniform float uSwim, uTurn;
varying vec3 vN, vW; varying vec4 vPart; varying vec2 vUv;
void main() {
  vec3 q = position, n = normal;
  swims(q, n, uSwim, uTurn);
  vec4 w = modelMatrix * vec4(q, 1.0);
  vW = w.xyz; vN = mat3(modelMatrix) * n; vPart = aPart; vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
const WHALE_FS = PARTS + ON_SCREEN + /* glsl */ `
uniform sampler2D uHide;  // the sculpt's bumps (r, g), and how deep in a fold a place lies (b; a half: on the open skin)
uniform vec2 uSong;       // where in its bar its own track is (0..1); how loud it sings
varying vec3 vN, vW; varying vec4 vPart; varying vec2 vUv;
vec3 unit(vec3 v, vec3 or) { float l = dot(v, v); return l > 1e-10 ? v * inversesqrt(l) : or; }
${BUMPED}
void main() {
  vec3 skin = texture2D(uHide, vUv).rgb, smoothed = unit(vN, vec3(0.0, 1.0, 0.0)), n = bumped(smoothed, vW, vUv, (skin.rg * 2.0 - 1.0) * 1.25);
  float s = vPart.x, side = clamp(vPart.y, 0.0, 1.0) * 0.5, fin = clamp(vPart.z + vPart.w, 0.0, 1.0);
  float fold = clamp(skin.b * 2.0 - 1.0, 0.0, 1.0), ridge = clamp(1.0 - skin.b * 2.0, 0.0, 1.0);
  float rim = clamp(1.0 - abs(mix(n, smoothed, 0.5).z), 0.0, 1.0); rim = rim * rim * rim;
  // she takes her light from the picture: what is behind her shines in her edges, the whole of it on her skin
  vec2 at = onScreen(vW);
  vec3 show = min(behind(at, 5.0), 1.6), room = min(behind(vec2(0.5), 7.0), 1.2);
  vec3 ink = mix(hue(uHintB), hue(uHintC), 0.35), pale = mix(ink, vec3(0.62), 0.45);
  float sun = clamp(dot(n, vec3(0.28, 0.90, 0.34)) * 0.62 + 0.38, 0.0, 1.0);
  float wave = vnoise(vW.xz * 30.0 + uHintT * vec2(0.9, 0.5)) * vnoise(vW.xz * 23.0 - uHintT * vec2(0.4, 0.7)), lit = sun * sun * (0.75 + 2.2 * wave * clamp(n.y, 0.0, 1.0));
  // dark above, pale below, and the edge between them is ragged
  float mottle = vnoise(vec2(s * 26.0, side * 40.0)), line = 0.27 + 0.05 * sin(s * 11.0 + 0.6), edge = line + 0.12 * (mottle - 0.5);
  float under = max(smoothstep(edge, edge + 0.07, side) * smoothstep(1.0, 0.72, s), 0.85 * smoothstep(0.05, 0.5, fin));
  // once a bar the light she carries runs from her head to her tail
  float run = uSong.x * 1.5 - s * 0.8, pulse = run > 0.0 ? exp(-run * 5.0) * smoothstep(0.0, 0.06, run) : 0.0;
  vec3 back = ink * 0.03 + (ink * 0.20 + show * 0.26 + room * 0.14) * lit * lit;
  vec3 belly = (pale * (0.22 + 0.18 * pulse) + show * 0.30 + room * 0.20) * (0.18 + 0.82 * sun) * (0.85 + 0.3 * mottle);
  vec3 col = mix(back, belly, under) * (1.0 - 0.78 * fold) * (1.0 + 0.7 * ridge);
  float throat = smoothstep(0.52, 0.40, s) * smoothstep(0.16, 0.24, side);
  col += ink * fold * throat * (0.08 + 0.6 * pulse);
  // the lamps: like stars on her back, and one line of round ones down her side
  vec2 g = vec2(s * 30.0, side * 18.0), cell = floor(g), c = fract(g) - 0.5; float h = hash21(cell + 3.0);
  float star = step(0.74, h) * smoothstep(0.30, 0.05, length(c - (vec2(fract(h * 17.0), fract(h * 31.0)) - 0.5) * 0.4)) * (1.0 - under);
  float row = smoothstep(0.34, 0.14, length(vec2(fract(s * 30.0) - 0.5, (side - line + 0.04) * 17.0))) * smoothstep(0.38, 0.44, s) * smoothstep(0.98, 0.9, s) * (1.0 - smoothstep(0.0, 0.1, fin));
  col += (ink * star * (0.5 + 1.1 * pulse) + pale * row * (0.9 + 1.9 * pulse * (0.4 + 0.6 * uSong.y))) * 1.1;
  col += (ink * 0.55 + show * 0.45) * rim * (0.8 + 0.7 * pulse);
  gl_FragColor = vec4(col, 1.0);
}`;

const WATER_FS = PARTS + /* glsl */ `
uniform vec2 uHoop;   // the hoop on its way past us: how far out it is, how bright
/** How far out p is, on an eight-sided hoop whose flat sides are so far from the middle. */
float eight(vec2 p) { vec2 q = abs(p); return max(max(q.x, q.y), (q.x + q.y) * 0.70711); }
void main() {
  vec2 p = (vUv - 0.5) * vec2(uHintRes.x / uHintRes.y, 1.0);
  vec3 light = vec3(0.0), ink = mix(hue(uHintB), hue(uHintA), 0.3);
  float solid = 0.0;
  // light falls from a surface above the picture, in slow leaning shafts
  float down = smoothstep(0.02, 0.66, p.y) * smoothstep(0.0, 0.5, uHint) * (0.55 + 0.45 * smoothstep(0.1, 0.8, abs(p.x)));
  if (down > 0.0) {
    float x = p.x + 0.42 * (0.5 - p.y), wide = 1.0 + 0.5 * (0.5 - p.y);
    float shaft = vnoise(vec2(x * 6.0 / wide + uHintT * 0.050, uHintT * 0.06)) * (0.35 + 0.65 * vnoise(vec2(x * 21.0 / wide - uHintT * 0.11, 7.0 + uHintT * 0.09)));
    light += (ink * 0.75 + min(behind(vec2(vUv.x, 0.85), 7.0), 1.0) * 0.5) * sq(max(shaft - 0.12, 0.0)) * down * 1.05;
  }
  // a hoop of the tunnel: a dark rib that bends what is behind it, a line of light along its inner edge, small lamps on its face
  if (uHoop.y > 0.0) {
    float d = eight(p) / uHoop.x - 1.0, px = 1.0 / (uHintRes.y * uHoop.x), far = d * uHoop.x;
    if (d > -0.35 && d < 0.40) {
      float band = smoothstep(-px, px, d) * smoothstep(0.13 + px, 0.13 - px, d), x = clamp(d / 0.13, 0.0, 1.0);
      float w = 0.0030 + 0.0028 * uHoop.x, core = exp(-sq(far / w)), second = exp(-sq((d - 0.13) * uHoop.x / (0.6 * w))) * 0.30, glow = exp(-abs(far) / (0.04 * uHoop.x)) * 0.05;
      vec3 bent = behind(vUv - p * vec2(uHintRes.y / uHintRes.x, 1.0) * 0.16 * (x - 0.5), 1.0);
      solid = band * 0.90 * uHoop.y;
      float lamps = smoothstep(0.30, 0.42, abs(fract(atan(p.y, p.x) * 11.459) - 0.5)) * smoothstep(0.012, 0.004, abs(d - 0.088));
      light += (bent * ${CLEAR.toFixed(2)} + ink * 0.02) * solid + (mix(ink, vec3(0.8), 0.35) * (core * 0.85 + second) + ink * (glow + lamps * 0.9)) * uHoop.y;
    }
  }
  gl_FragColor = vec4(light, solid);
}`;

export class LogoTunnelHint implements Hint {
  scene = new THREE.Scene();
  camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private pod = new Inset(1120, 240);
  private both = new THREE.Group();
  private uHoop = { value: new THREE.Vector2(1, 0) };
  private uSong = { value: new THREE.Vector2() };
  private swim: Array<{ mesh: THREE.Mesh; stroke: THREE.IUniform; turn: THREE.IUniform }>;
  private size: THREE.Vector2;
  private fresh = true;
  private x = 0;           // where she is, in heights of the picture from its middle
  private way = 1;         // to the right, or to the left
  private rest = 0;        // beats until she comes again, once she is out of the picture
  private beat = 0;        // of their swimming: it begins where their track is and runs on at its tempo, whatever is cued
  private since = PASS;    // beats since the last hoop set off
  private euler = new THREE.Euler(0, 0, 0, 'ZYX');

  /** The scene's own whale and her skin: they are there once the scene is loaded. */
  constructor(shape: THREE.BufferGeometry, hide: THREE.Texture) {
    this.swim = [0, 1].map((): LogoTunnelHint['swim'][0] => {
      const stroke = { value: 0 }, turn = { value: 0 };
      return { mesh: this.pod.add(shape, WHALE_VS, WHALE_FS, { uHide: { value: hide }, uSong: this.uSong, uSwim: stroke, uTurn: turn }), stroke, turn };
    });
    this.both.add(...this.swim.map(function (w) { return w.mesh; }));
    this.pod.scene.add(this.both);
    const water = hintQuad(WATER_FS, { uHoop: this.uHoop });
    this.pod.lay.renderOrder = 1;
    this.size = (water.material as THREE.ShaderMaterial).uniforms.uHintRes.value as THREE.Vector2;
    this.scene.add(water, this.pod.lay);
    this.enter();
  }

  enter(): void { this.fresh = true; this.way = 1; this.rest = 0; this.since = PASS; this.uHoop.value.set(1, 0); }

  update(h: HintFrame): void {
    const o = h.own, beats = h.dt * o.bpm / 60, wide = 0.5 * this.size.x / Math.max(1, this.size.y), out = wide + 0.5 * LONG + 0.03;
    this.beat = this.fresh ? o.beatPos % 16 : (this.beat + beats) % 16;
    if (this.fresh) { this.x = h.dt <= 0 ? 0 : h.side === 'leaving' ? 0.42 * wide : -out; this.fresh = false; }   // (as it leaves she is past the middle already)

    // she swims along the upper edge, her fins over the letters, and comes back the other way
    this.x += this.way * beats * 2 * out / WAY * (h.side === 'leaving' ? AWAY : 1);
    if (this.x * this.way > out + 0.23) {
      this.rest += beats;
      if (this.rest > REST) { this.rest = 0; this.way = -this.way; this.x = -out * this.way; }
    }
    const on = clamp01(Math.abs(this.x) / wide), y = WORDS.top + 0.037 + 0.003 * Math.sin(h.t * 0.4);
    const at = this.both.position.set(this.x - 0.045 * this.way, y, -FAR);
    this.uSong.value.set((o.beatInBar + o.beatPhase) / 4, clamp01(o.mid));
    this.swim.forEach((w, i) => {
      const size = i ? CALF : LONG, stroke = this.beat * Math.PI / (i ? 2 : 4) + i * 1.9, lean = Math.sin(h.t * 0.23 + i);
      w.stroke.value = stroke % (4 * Math.PI);
      w.turn.value = 0.10 * lean;
      const m = w.mesh;
      m.rotation.copy(this.euler.set(0.10 + 0.10 * lean, this.way * (Math.PI / 2 - 0.26 - 0.10 * lean), this.way * (i ? 0.10 : -0.03 * on) + 0.03 * Math.sin(h.t * 0.31 + i)));
      m.scale.setScalar(size);
      m.position.set(this.way * (i ? -0.13 : 0.035), i ? -0.063 + 0.004 * Math.sin(h.t * 0.53) : 0, i ? 1 : 0);
    });

    // a hoop sets off on a bar line of its own track, and then it passes, whatever is cued
    this.since = o.onBar && this.since >= PASS ? o.beatPhase : Math.min(PASS, this.since + beats);
    const u = this.since / PASS;
    this.uHoop.value.set(0.60 / (1 - 0.42 * u), clamp01(u * 6) * clamp01((1 - u) * 5) * clamp01(h.level * 1.4) * 0.6);
    this.pod.draw(at.x - WIDE, at.y - HIGH, 2 * WIDE, 2 * HIGH, LENS, clamp01(h.level / 0.22));
  }
}
