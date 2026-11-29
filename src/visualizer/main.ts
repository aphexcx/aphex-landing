// Aphex live visualizer — /live/
// Open it on the screen behind the decks (the mic starts as it opens),
// click once for fullscreen, and it runs on its own: beat/BPM/drop
// detection from the microphone drives a rotation of logo scenes.
// From that first click or key on it is in performance mode: nothing but
// the picture is drawn, and only keys with Shift held do anything.
//
// Keys, with Shift: F fullscreen · H stats · → / ← next / previous scene ·
//       1-9 lock a scene · 0 or L unlock (auto) · P change palette

import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { AudioEngine, AudioFrame } from './audio';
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
import { DemoSource } from './demo';
import { fixedQuality } from './options';
import { Act, decide, HUD_SEC, Input, Mode } from './controls';
import { Quality } from './quality';
import { climbDown, describe, RUNGS, Rung, targetSize } from './targets';
import { Wake, WakeLockApi } from './wake';
import { cameBack, countReload, readLog, reloadAfter, Store } from './recovery';
import { envTex } from './scenes/kit'; // read after a restore, when it is drawn again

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

/** Seconds of frames without a picture before the still logo stands in for it. */
const STILL_AFTER = 0.5;

(function main(): void {
  const canvas = document.getElementById('viz') as HTMLCanvasElement;
  const hud = document.getElementById('hud') as HTMLElement;
  const intro = document.getElementById('intro') as HTMLElement;
  const micNote = document.getElementById('mic-note') as HTMLElement;
  const still = document.getElementById('still') as HTMLElement;

  // ---- The picture, or the still logo while there is none ----
  // Frames that show nothing (a lost GPU context, a renderer that cannot be made, an error in the shared
  // path, no scene left) bring up the logo, drawn without WebGL; a frame that shows the picture takes it
  // away. Only when nothing has shown for a while does the page reload, guarded so that it cannot loop.
  let store: Store | null = null;
  try { store = window.sessionStorage; } catch (e) { store = null; }
  let failSec = 0;
  let reloadWait: number | null = null; // for the run of failing frames under way
  let reloading = false;
  function picture(shown: boolean, dt: number): void {
    if (shown) { failSec = 0; if (!still.hidden) still.hidden = true; return; }
    if (failSec === 0) reloadWait = reloadAfter(readLog(store), Date.now());
    failSec += dt;
    if (failSec > STILL_AFTER && still.hidden) still.hidden = false;
    if (reloadWait !== null && failSec > reloadWait && !reloading) {
      const log = readLog(store);
      if (log && countReload(store, log, Date.now())) { reloading = true; location.reload(); }
      else reloadWait = null; // it could not be counted: no reload
    }
  }

  // A page that a recovery reload opened goes straight to the show
  let mode: Mode = cameBack(readLog(store), Date.now()) ? 'show' : 'setup';
  if (mode === 'show') { intro.style.transition = 'none'; intro.classList.add('gone'); }

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
  } catch (e) {
    console.error('no renderer', e);
    still.hidden = false;
    let last = performance.now() / 1000;
    const idle = function (): void {
      requestAnimationFrame(idle);
      const t = performance.now() / 1000;
      picture(false, Math.min(0.5, t - last));
      last = t;
    };
    requestAnimationFrame(idle);
    return;
  }
  // A lost GPU context (a GPU reset, a driver hiccup) comes back in this page: three rebuilds its own
  // state, the page rebuilds what it baked on the GPU, and the audio and the director run on meanwhile.
  let lost = false;
  let restores = 0;
  canvas.addEventListener('webglcontextlost', function (e) {
    e.preventDefault(); // so the browser gives it back
    lost = true;
  });
  canvas.addEventListener('webglcontextrestored', function () {
    lost = false;
    restores++;
    try { restoreEnv(); } catch (e) { console.error(e); }
    rung = 0;
    resize();
  });

  const fixedQ = fixedQuality(params.get('q')); // null: not given, or not a number
  const gov = new Quality();
  function quality(): number { return fixedQ === null ? gov.q : fixedQ; }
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
  const bloomTargets = [bloom.renderTargetBright].concat(bloom.renderTargetsHorizontal, bloom.renderTargetsVertical);

  U.uLogo.value = logoTexture();
  U.uSdf.value = logoSdfTexture();
  initEnv(renderer);

  // ---- Scenes (each built in isolation so one failure can't take the page down) ----
  const builders: Array<() => Scene> = [
    function () { return new Galaxy(); }, function () { return new Machine(); }, function () { return new Chamber(); }, lattice, function () { return new Flythrough(); },
    tunnel, function () { return new Hero(); }, function () { return new Particles(); }, infiniteZoom,
    function () { return new WireEcho(); }, horizon, function () { return new Letters(); },
  ];
  const scenes: Scene[] = [];
  builders.forEach(function (b) {
    try { scenes.push(b()); } catch (e) { console.error('scene failed to build', e); }
  });

  /** After a restore: the kit's reflection map was drawn on the GPU, so it is drawn again and handed round. */
  function restoreEnv(): void {
    const old = envTex;
    initEnv(renderer);
    scenes.forEach(function (s) {
      if (old && s.scene.environment === old) s.scene.environment = envTex;
      s.scene.traverse(function (o) {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(m) ? m : m ? [m] : []).forEach(function (mat) {
          const x = mat as THREE.MeshStandardMaterial;
          if (old && x.envMap === old) { x.envMap = envTex; x.needsUpdate = true; }
        });
      });
    });
  }

  // ---- Render targets: bounded, and proven complete before a frame is shown ----
  let rung = 0;          // the rung the targets stand on; the next allocation starts from it
  let drawable = false;  // every target is complete
  let targetsNote = '';

  function build(r: Rung, w: number, h: number): void {
    const type = r.float ? THREE.HalfFloatType : THREE.UnsignedByteType;
    [rtA, rtB].forEach(function (rt) {
      if (rt.samples !== r.samples || rt.texture.type !== type) { rt.dispose(); rt.samples = r.samples; rt.texture.type = type; }
      rt.setSize(w, h);
    });
    [rtMix].concat(bloomTargets).forEach(function (rt) {
      if (rt.texture.type !== type) { rt.dispose(); rt.texture.type = type; }
    });
    rtMix.setSize(w, h);
    bloom.setSize(w, h);
  }

  /** Allocates every target now and asks the GPU whether each framebuffer is complete. */
  function complete(): boolean {
    const gl = renderer.getContext();
    if (gl.isContextLost()) return false;
    for (let i = 0; i < 32 && gl.getError() !== gl.NO_ERROR; i++) { /* errors left from before */ }
    let ok = true;
    [rtA, rtB, rtMix].concat(bloomTargets).forEach(function (rt) {
      renderer.setRenderTarget(rt);
      const p = renderer.properties.get(rt) as { __webglFramebuffer?: WebGLFramebuffer; __webglMultisampledFramebuffer?: WebGLFramebuffer };
      [p.__webglMultisampledFramebuffer, p.__webglFramebuffer].forEach(function (fb) {
        if (!fb) return;
        renderer.state.bindFramebuffer(gl.FRAMEBUFFER, fb);
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) ok = false;
      });
    });
    renderer.setRenderTarget(null);
    if (gl.getError() !== gl.NO_ERROR) ok = false; // out of memory, or more samples than the format takes
    return ok && !gl.isContextLost();
  }

  function resize(): void {
    if (lost) return; // the restore does it
    const cw = window.innerWidth, ch = window.innerHeight, ratio = window.devicePixelRatio || 1;
    let i = -1;
    try {
      i = climbDown(rung, function (r) {
        const s = targetSize(cw, ch, ratio, quality(), r.pixels);
        W = s.w; H = s.h;
        build(r, W, H);
        return complete();
      });
    } catch (e) { console.error(e); }
    drawable = i >= 0;
    if (!drawable) { rung = RUNGS.length - 1; targetsNote = 'none complete'; return; }
    rung = i;
    targetsNote = describe(W, H, RUNGS[i]);
    renderer.setPixelRatio(1);
    renderer.setSize(W, H, false);
    canvas.style.width = cw + 'px';
    canvas.style.height = ch + 'px';
    U.uRes.value.set(W, H);
    scenes.forEach(function (s) { try { s.resize(W, H); } catch (e) { console.error('scene resize', s.name, e); } });
  }
  /** The window moved, changed size or ratio, or went in or out of fullscreen. */
  function displayChanged(): void {
    gov.displayChanged();
    resize();
  }
  window.addEventListener('resize', displayChanged);
  document.addEventListener('fullscreenchange', displayChanged);
  // The ratio changes when the window moves to another display; this asks to hear of it each time
  (function watchRatio(): void {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)');
    const changed = function (): void {
      if (mq.removeEventListener) mq.removeEventListener('change', changed); else mq.removeListener(changed);
      displayChanged();
      watchRatio();
    };
    if (mq.addEventListener) mq.addEventListener('change', changed); else mq.addListener(changed);
  })();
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
    if (s) director.lock(s, true); // a preview: it stays
  }

  // ---- Keep the screen awake ----
  const nav = navigator as Navigator & { wakeLock?: WakeLockApi };
  const wake = new Wake(nav.wakeLock, function () { return !document.hidden; });
  wake.keep();
  document.addEventListener('visibilitychange', function () { wake.keep(); });
  setInterval(function () { wake.keep(); }, 10000); // a refused request is asked again

  // ---- Input: performance mode (controls.ts) ----
  function fullscreen(): void {
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    const doc = document as Document & { webkitFullscreenElement?: Element | null };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) return;
    if (el.requestFullscreen) el.requestFullscreen({ navigationUI: 'hide' }).catch(function () { /* */ });
    else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
  }
  function toggleFullscreen(): void {
    const doc = document as Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
    if (doc.fullscreenElement || doc.webkitFullscreenElement) {
      if (doc.exitFullscreen) doc.exitFullscreen().catch(function () { /* */ });
      else if (doc.webkitExitFullscreen) doc.webkitExitFullscreen();
    } else fullscreen();
  }
  let hudOn = params.has('hud');
  let hudUntil = hudOn ? Infinity : 0; // ?hud keeps it (a preview); Shift+H shows it for HUD_SEC
  let cursorTimer = 0;
  function act(a: Act): void {
    const t = performance.now() / 1000 - startT;
    if (a === 'hud') { hudOn = !hudOn; hudUntil = t + HUD_SEC; }
    else if (a === 'next') { director.lock(null, false); director.jump(1, audio.frame); }
    else if (a === 'prev') { director.lock(null, false); director.jump(-1, audio.frame); }
    else if (a === 'auto') director.lock(null, false);
    else if (a === 'palette') director.nextPalette();
    else if (scenes[a - 1]) director.lock(scenes[a - 1], false); // lets go after the scene's longest time
  }
  function input(inp: Input): boolean {
    const e = decide(mode, inp);
    if (e.mode === 'show' && mode === 'setup') {
      mode = 'show';
      intro.classList.add('gone');
      micNote.hidden = true;
    }
    if (e.fullscreen === 'enter') fullscreen();
    else if (e.fullscreen === 'toggle') toggleFullscreen();
    if (e.act !== null) act(e.act);
    if (e.cursor) {
      document.body.classList.remove('nocursor');
      clearTimeout(cursorTimer);
      cursorTimer = window.setTimeout(function () { document.body.classList.add('nocursor'); }, 2000);
    } else if (mode === 'show') {
      clearTimeout(cursorTimer);
      document.body.classList.add('nocursor');
    }
    return e.fullscreen !== null;
  }
  function gesture(): void {
    audio.poke();
    if (demo) demo.resume();
    wake.keep();
  }
  window.addEventListener('click', function () { gesture(); input({ type: 'click' }); });
  window.addEventListener('dblclick', function () { input({ type: 'dblclick' }); });
  window.addEventListener('keydown', function (e) {
    gesture();
    const taken = input({ type: 'key', code: e.code, shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, repeat: e.repeat });
    if (taken) e.preventDefault(); // the page's key: no browser action (find bar, scrolling) on top of the picture
  });
  window.addEventListener('mousemove', function () { input({ type: 'move' }); });
  document.body.classList.add('nocursor');
  if (mode === 'show') micNote.hidden = true;
  // The intro fades by itself so an unattended screen never sits on it
  setTimeout(function () { intro.classList.add('gone'); }, 12000);

  // ---- Render loop ----
  let hudT = 0;
  let errors = 0;
  let frames = 0;
  let lastTs = -1;

  function renderSlot(scene: Scene, rt: THREE.WebGLRenderTarget): void {
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene.scene, scene.camera);
  }

  /** Draws a frame; true when the picture reached the screen. */
  function draw(a: AudioFrame, now: number, dt: number): boolean {
    if (lost || !drawable || !director.alive) return false;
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
      return false;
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
    return !renderer.getContext().isContextLost();
  }

  /** What the page says about the microphone: in SETUP on the screen, in SHOW only in the stats. */
  function micText(ms: AudioFrame['micState']): string {
    return ms === 'denied' ? 'Microphone blocked: allow it in the address bar, then click'
      : ms === 'pending' ? 'Waiting for microphone permission…'
      : ms === 'error' ? 'No microphone found: retrying'
      : '';
  }

  function report(a: AudioFrame, now: number, dt: number, frameMs: number): void {
    const note = micText(a.micState);
    const shownNote = mode === 'setup' ? note : '';
    if (micNote.textContent !== shownNote) micNote.textContent = shownNote;

    if (hudOn && now > hudUntil) hudOn = false; // what an operator turned on turns itself off
    hudT += dt;
    const cur = director.cur;
    if (hudOn && hudT > 0.25) {
      hudT = 0;
      hud.style.display = 'block';
      hud.textContent =
        (cur.scene ? cur.scene.name : 'no scene') + (director.locked ? ' (locked)' : '') + ' · ' + director.paletteName() +
        '\n' + a.bpm.toFixed(1) + ' BPM ' + (a.locked ? '● locked' : '○ searching') + ' conf ' + a.confidence.toFixed(2) +
        '\nbeat ' + (a.beatInBar + 1) + '/4  phrase ' + (((a.beatIndex % 16) + 16) % 16 + 1) + '/16' +
        '\nbass ' + a.bass.toFixed(2) + ' mid ' + a.mid.toFixed(2) + ' high ' + a.high.toFixed(2) +
        '\nintensity ' + a.intensity.toFixed(2) + (a.breakdown ? '  BREAKDOWN' : '') +
        '\nmic ' + a.micState + (a.hasSignal ? ' (signal)' : ' (quiet)') + (note ? ': ' + note : '') +
        '\n' + (1000 / frameMs).toFixed(0) + ' fps · q ' + quality().toFixed(2) +
        ' · display ' + (isFinite(gov.period) ? (1000 / gov.period).toFixed(0) + ' Hz' : '?') +
        '\ntargets ' + targetsNote + (lost ? ' · GPU CONTEXT LOST' : '') + (restores ? ' · restored ' + restores + 'x' : '') +
        (director.alive ? '' : ' · NO SCENE LEFT') + (still.hidden ? '' : ' · logo') +
        '\nwake lock ' + wake.state + ' · ' + mode + (errors ? ' · ' + errors + ' errors' : '');
    } else if (!hudOn && hud.style.display !== 'none') hud.style.display = 'none';

    // Debug hook for testing / remote inspection
    window.__viz = {
      scene: cur.scene ? cur.scene.name : null, bpm: a.bpm, locked: a.locked, conf: a.confidence, intensity: a.intensity,
      breakdown: a.breakdown, mic: a.micState, fps: 1000 / frameMs, quality: quality(), errors: errors,
      frames: frames, beatPos: a.beatPos, mode: mode, hud: hudOn, lock: director.locked ? director.locked.name : null,
      still: !still.hidden, lost: lost, restores: restores, targets: targetsNote, size: [W, H],
      period: gov.period, wake: wake.state,
    };
    if (a.onDrop) {
      const w = window as unknown as { __drops?: number };
      w.__drops = (w.__drops || 0) + 1;
    }
  }

  let frameMs = 16;
  function step(ts: number): void {
    requestAnimationFrame(step); // first, whatever happens below
    const nowAbs = performance.now() / 1000;
    let dt = nowAbs - clock.last;
    clock.last = nowAbs;
    if (dt > 0.5) dt = 0.5; // only a long stall is clamped, so the beat clock keeps real time at low fps
    if (dt <= 0) dt = 0.001;
    const now = nowAbs - startT;
    const interval = lastTs < 0 ? 0 : ts - lastTs; // the display's own timestamps, for its cadence
    lastTs = ts;
    if (interval > 0) frameMs += 0.05 * (interval - frameMs);
    frames++;
    let a: AudioFrame | null = null;
    let shown = false;
    try {
      a = audio.update(now, dt);
      director.update(a);
      shown = draw(a, now, dt);
      if (shown && fixedQ === null && gov.frame(now, interval)) resize();
    } catch (e) {
      errors++;
      console.error(e);
    }
    // No error escapes the loop: the stats say what happened, and a frame that showed nothing counts
    try { if (a) report(a, now, dt, frameMs); } catch (e) { console.error(e); }
    try { picture(shown, dt); } catch (e) { console.error(e); }
  }
  requestAnimationFrame(step);
})();
