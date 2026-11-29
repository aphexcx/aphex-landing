// Aphex live visualizer — /live/
// Open it on the screen behind the decks (the mic starts as it opens),
// click once for fullscreen, and it runs on its own: beat/BPM/drop
// detection from the microphone drives a rotation of logo scenes.
//
// Keys: F fullscreen · H stats · → / ← next / previous scene ·
//       1-9 lock a scene · 0 or L unlock (auto) · P change palette

import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { AudioEngine } from './audio';
import { Director } from './director';
import { logoSdfTexture, logoTexture } from './logo';
import { Scene, U, updateShared } from './scene';
import { horizon } from './scenes/horizon';
import { infiniteZoom } from './scenes/zoom-through';
import { lattice } from './scenes/lattice';
import { tunnel } from './scenes/logo-tunnel';
import { Flythrough } from './scenes/flythrough';
import { Galaxy } from './scenes/galaxy';
import { Hero } from './scenes/chrome';
import { initEnv } from './scenes/kit';
import { Letters } from './scenes/letters';
import { Particles } from './scenes/particles';
import { WireEcho } from './scenes/neon-echo';
import { Chamber } from './scenes/chamber';
import { Machine } from './scenes/machine';
import { DancingCubes } from './scenes/dancing-cubes';
import { DemoSource } from './demo';
import { fixedQuality } from './options';

declare global {
  interface Window {
    __viz?: Record<string, unknown>;
  }
}

const params = new URLSearchParams(location.search);

const MIX_FS = /* glsl */ `
uniform sampler2D tA, tB;
uniform float uMix, uType, uSeed;
varying vec2 vUv;
float h(float x) { return fract(sin(x * 91.7 + uSeed) * 43758.5453); }
void main() {
  vec2 uv = vUv;
  float m = uMix;
  vec3 a, b;
  if (uType < 0.5) {                       // crossfade
    a = texture2D(tA, uv).rgb; b = texture2D(tB, uv).rgb;
    gl_FragColor = vec4(mix(b, a, smoothstep(0.0, 1.0, m)), 1.0);
  } else if (uType < 1.5) {                // radial wipe from the centre
    a = texture2D(tA, uv).rgb; b = texture2D(tB, uv).rgb;
    float d = length((uv - 0.5) * vec2(1.78, 1.0));
    float e = smoothstep(m * 1.3 - 0.15, m * 1.3, d);
    vec3 edge = vec3(1.0) * (1.0 - abs(e - 0.5) * 2.0) * (1.0 - m) * 1.5;
    gl_FragColor = vec4(mix(a, b, e) + edge, 1.0);
  } else if (uType < 2.5) {                // zoom through into the next scene
    vec2 c = uv - 0.5;
    b = texture2D(tB, c / (1.0 + m * m * 6.0) + 0.5).rgb;
    a = texture2D(tA, c * (1.0 + (1.0 - m) * 0.6) + 0.5).rgb;
    gl_FragColor = vec4(mix(b * (1.0 + m * 2.0), a, smoothstep(0.35, 1.0, m)), 1.0);
  } else {                                 // glitch slices
    float row = floor(uv.y * 24.0);
    float on = step(h(row), m * 1.1 - 0.05);
    float off = (h(row + 7.0) - 0.5) * 0.15 * (1.0 - abs(m - 0.5) * 2.0);
    a = texture2D(tA, uv + vec2(off * (1.0 - on), 0.0)).rgb;
    b = texture2D(tB, uv + vec2(off * on, 0.0)).rgb;
    gl_FragColor = vec4(mix(b, a, on), 1.0);
  }
}`;

const FINAL_FS = /* glsl */ `
uniform sampler2D tIn;
uniform float uTime, uAberr, uFlash, uGrain, uExposure;
uniform vec3 uFlashCol;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec2 c = vUv - 0.5;
  float d = dot(c, c);
  vec2 off = c * uAberr * (0.4 + d * 2.0);
  vec3 col;
  col.r = texture2D(tIn, vUv + off).r;
  col.g = texture2D(tIn, vUv).g;
  col.b = texture2D(tIn, vUv - off).b;
  col *= uExposure;
  col += uFlashCol * uFlash;
  col = aces(col);
  col *= 1.0 - smoothstep(0.18, 0.7, d) * 0.55;          // vignette
  float n = fract(sin(dot(vUv * 1000.0 + uTime, vec2(12.9898, 78.233))) * 43758.5453);
  col += (n - 0.5) * uGrain;
  gl_FragColor = vec4(toSRGB(max(col, 0.0)), 1.0);
}`;

const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

(function main(): void {
  const canvas = document.getElementById('viz') as HTMLCanvasElement;
  const hud = document.getElementById('hud') as HTMLElement;
  const intro = document.getElementById('intro') as HTMLElement;
  const micNote = document.getElementById('mic-note') as HTMLElement;

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
  } catch (e) {
    intro.innerHTML = '<div class="title">APHEX</div><div class="sub">WebGL is not available in this browser</div>';
    return;
  }
  // GPU reset / driver hiccup during a long set: reload to recover
  canvas.addEventListener('webglcontextlost', function (e) {
    e.preventDefault();
    setTimeout(function () { location.reload(); }, 1500);
  });

  const maxRatio = Math.min(window.devicePixelRatio || 1, 1.5);
  const fixedQ = fixedQuality(params.get('q')); // null: not given, or not a number
  let quality = fixedQ === null ? 1 : fixedQ;
  let W = 0, H = 0;

  const rtOpts = { type: THREE.HalfFloatType, samples: 4, depthBuffer: true };
  const rtA = new THREE.WebGLRenderTarget(16, 16, rtOpts);
  const rtB = new THREE.WebGLRenderTarget(16, 16, rtOpts);
  const rtMix = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false });

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mixMat = new THREE.ShaderMaterial({
    uniforms: { tA: { value: rtA.texture }, tB: { value: rtB.texture }, uMix: { value: 1 }, uType: { value: 0 }, uSeed: { value: 0 } },
    vertexShader: QUAD_VS, fragmentShader: MIX_FS, depthTest: false, depthWrite: false,
  });
  const finalMat = new THREE.ShaderMaterial({
    uniforms: {
      tIn: { value: rtMix.texture }, uTime: { value: 0 }, uAberr: { value: 0 }, uFlash: { value: 0 },
      uFlashCol: { value: new THREE.Color(1, 1, 1) }, uGrain: { value: 0.035 }, uExposure: { value: 1 },
    },
    vertexShader: QUAD_VS, fragmentShader: FINAL_FS, depthTest: false, depthWrite: false,
  });
  const mixScene = new THREE.Scene();
  const mixQuad = new THREE.Mesh(quadGeo, mixMat);
  mixQuad.frustumCulled = false;
  mixScene.add(mixQuad);
  const finalScene = new THREE.Scene();
  const finalQuad = new THREE.Mesh(quadGeo, finalMat);
  finalQuad.frustumCulled = false;
  finalScene.add(finalQuad);
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 1.0, 0.5, 0.75);

  U.uLogo.value = logoTexture();
  U.uSdf.value = logoSdfTexture();
  initEnv(renderer);

  // ---- Scenes (each built in isolation so one failure can't take the page down) ----
  const builders: Array<() => Scene> = [
    function () { return new Galaxy(); }, function () { return new Machine(); }, function () { return new Chamber(); }, lattice, function () { return new Flythrough(); },
    tunnel, function () { return new Hero(); }, function () { return new Particles(); }, infiniteZoom,
    function () { return new WireEcho(); }, horizon, function () { return new Letters(); },
    function () { return new DancingCubes(); },
  ];
  const scenes: Scene[] = [];
  builders.forEach(function (b) {
    try { scenes.push(b()); } catch (e) { console.error('scene failed to build', e); }
  });

  function resize(): void {
    const cw = window.innerWidth, ch = window.innerHeight;
    const pr = maxRatio * quality;
    W = Math.max(2, Math.floor(cw * pr));
    H = Math.max(2, Math.floor(ch * pr));
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    canvas.style.width = cw + 'px';
    canvas.style.height = ch + 'px';
    rtA.setSize(W, H);
    rtB.setSize(W, H);
    rtMix.setSize(W, H);
    bloom.setSize(W, H);
    U.uRes.value.set(W, H);
    scenes.forEach(function (s) { s.resize(W, H); });
  }
  window.addEventListener('resize', resize);
  resize();

  // ---- Audio ----
  // One clock for the frames and the mic watchdog
  const clock = { last: performance.now() / 1000 };
  const startT = clock.last;
  const audio = new AudioEngine();
  let demo: DemoSource | null = null;
  if (params.has('demo')) {
    demo = new DemoSource();
    audio.useSource(demo.ctx, demo.output);
  } else {
    audio.start();
  }
  setInterval(function () { if (!demo) audio.watchdog(performance.now() / 1000 - startT); }, 3000);

  const director = new Director(scenes, 0);
  const lockName = params.get('scene');
  if (lockName) {
    const s = scenes.filter(function (x) { return x.name.toLowerCase().replace(/\s/g, '') === lockName.toLowerCase(); })[0];
    if (s) director.locked = s;
  }

  // ---- Input ----
  function fullscreen(): void {
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) return;
    if (el.requestFullscreen) el.requestFullscreen().catch(function () { /* */ });
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
  }
  function toggleFullscreen(): void {
    const doc = document as Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      if (doc.exitFullscreen) doc.exitFullscreen().catch(function () { /* */ });
      else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen();
    } else fullscreen();
  }
  let introGone = false;
  function hideIntro(): void {
    if (introGone) return;
    introGone = true;
    intro.classList.add('gone');
  }
  window.addEventListener('click', function () {
    audio.poke();
    if (demo) demo.resume();
    fullscreen();
    hideIntro();
  });
  window.addEventListener('dblclick', toggleFullscreen);
  let hudOn = params.has('hud');
  window.addEventListener('keydown', function (e) {
    audio.poke();
    if (demo) demo.resume();
    const k = e.key.toLowerCase();
    if (k === 'f') toggleFullscreen();
    else if (k === 'h') hudOn = !hudOn;
    else if (k === 'arrowright' || k === 'n') { director.locked = null; director.jump(1, audio.frame); }
    else if (k === 'arrowleft') { director.locked = null; director.jump(-1, audio.frame); }
    else if (k === '0' || k === 'l') director.locked = null;
    else if (k === 'p') director.nextPalette();
    else if (/^[1-9]$/.test(k) && scenes[parseInt(k, 10) - 1]) director.locked = scenes[parseInt(k, 10) - 1];
    hideIntro();
  });
  // Intro fades by itself so an unattended screen never sits on it
  setTimeout(hideIntro, 12000);

  // Hide the cursor when it is still
  let cursorTimer = 0;
  window.addEventListener('mousemove', function () {
    document.body.classList.remove('nocursor');
    clearTimeout(cursorTimer);
    cursorTimer = window.setTimeout(function () { document.body.classList.add('nocursor'); }, 2000);
  });
  document.body.classList.add('nocursor');

  // Keep the screen awake
  const nav = navigator as Navigator & { wakeLock?: { request(t: string): Promise<unknown> } };
  function wake(): void { if (nav.wakeLock) nav.wakeLock.request('screen').catch(function () { /* */ }); }
  wake();
  document.addEventListener('visibilitychange', function () { if (!document.hidden) wake(); });
  setInterval(wake, 60000);

  // ---- Render loop ----
  let frameAvg = 16;
  let lastQualityChange = 0;
  let hudT = 0;
  let errors = 0;
  let frames = 0;

  function renderSlot(scene: Scene, rt: THREE.WebGLRenderTarget): void {
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene.scene, scene.camera);
  }

  function step(): void {
    requestAnimationFrame(step);
    const nowAbs = performance.now() / 1000;
    let dt = nowAbs - clock.last;
    clock.last = nowAbs;
    if (dt > 0.5) dt = 0.5; // only a long stall is clamped, so the beat clock keeps real time at low fps
    if (dt <= 0) dt = 0.001;
    const now = nowAbs - startT;
    frames++;

    // Adaptive quality: hold ~60fps on whatever machine drives the screen
    frameAvg += 0.05 * (dt * 1000 - frameAvg);
    if (fixedQ === null && now - lastQualityChange > 3) {
      if (frameAvg > 21 && quality > 0.45) { quality *= 0.85; lastQualityChange = now; resize(); }
      else if (frameAvg < 15 && quality < 1) { quality = Math.min(1, quality * 1.1); lastQualityChange = now; resize(); }
    }

    let a;
    try {
      a = audio.update(now, dt);
      director.update(a);
    } catch (e) {
      errors++;
      console.error(e);
      return;
    }

    const cur = director.cur;
    const prev = director.prev;
    try {
      updateShared(cur.frame);
      cur.scene.update(cur.frame);
      renderSlot(cur.scene, rtA);
    } catch (e) {
      errors++;
      console.error('scene error', cur.scene.name, e);
      director.markBroken(cur.scene, a);
      return;
    }
    if (prev && director.mix < 1) {
      try {
        updateShared(prev.frame);
        prev.scene.update(prev.frame);
        renderSlot(prev.scene, rtB);
      } catch (e) {
        director.markBroken(prev.scene, a);
      }
      updateShared(cur.frame); // restore shared uniforms for consistency
    }
    mixMat.uniforms.uMix.value = prev ? director.mix : 1;
    mixMat.uniforms.uType.value = prev ? director.mixType : 0;
    mixMat.uniforms.uSeed.value = cur.startBeat;
    renderer.setRenderTarget(rtMix);
    renderer.render(mixScene, quadCam);

    // Bloom pumps a little with the beat
    const sceneBloom = prev ? THREE.MathUtils.lerp(prev.scene.bloom, cur.scene.bloom, director.mix) : cur.scene.bloom;
    bloom.strength = sceneBloom * (0.42 + 0.22 * a.beat * a.intensity + 0.5 * a.dropFlash);
    bloom.render(renderer, rtMix, rtMix, dt, false);

    const fu = finalMat.uniforms;
    fu.uTime.value = now % 100;
    fu.uAberr.value = 0.004 + 0.02 * a.kick * a.intensity + 0.05 * a.dropFlash;
    fu.uFlash.value = Math.pow(a.dropFlash, 2) * 1.5;
    fu.uFlashCol.value.copy(cur.frame.colors.a);
    fu.uExposure.value = 0.75 + 0.2 * a.intensity;
    renderer.setRenderTarget(null);
    renderer.render(finalScene, quadCam);

    // Mic status note (only while there is something to say)
    const ms = a.micState;
    const note = ms === 'denied' ? 'Microphone blocked: allow it in the address bar, then click'
      : ms === 'pending' ? 'Waiting for microphone permission…'
      : ms === 'error' ? 'No microphone found: retrying'
      : '';
    if (micNote.textContent !== note) micNote.textContent = note;

    hudT += dt;
    if (hudOn && hudT > 0.25) {
      hudT = 0;
      hud.style.display = 'block';
      hud.textContent =
        cur.scene.name + (director.locked ? ' (locked)' : '') + ' · ' + director.paletteName() +
        '\n' + a.bpm.toFixed(1) + ' BPM ' + (a.locked ? '● locked' : '○ searching') + ' conf ' + a.confidence.toFixed(2) +
        '\nbeat ' + (a.beatInBar + 1) + '/4  phrase ' + (((a.beatIndex % 16) + 16) % 16 + 1) + '/16' +
        '\nbass ' + a.bass.toFixed(2) + ' mid ' + a.mid.toFixed(2) + ' high ' + a.high.toFixed(2) +
        '\nintensity ' + a.intensity.toFixed(2) + (a.breakdown ? '  BREAKDOWN' : '') +
        '\nmic ' + a.micState + (a.hasSignal ? ' (signal)' : ' (quiet)') +
        '\n' + (1000 / frameAvg).toFixed(0) + ' fps · ' + W + 'x' + H + ' · q ' + quality.toFixed(2);
    } else if (!hudOn && hud.style.display !== 'none') hud.style.display = 'none';

    // Debug hook for testing / remote inspection
    window.__viz = {
      scene: cur.scene.name, bpm: a.bpm, locked: a.locked, conf: a.confidence, intensity: a.intensity,
      breakdown: a.breakdown, mic: a.micState, fps: 1000 / frameAvg, quality: quality, errors: errors,
      frames: frames, beatPos: a.beatPos,
    };
    if (a.onDrop) {
      const w = window as unknown as { __drops?: number };
      w.__drops = (w.__drops || 0) + 1;
    }
  }
  requestAnimationFrame(step);
})();
