// Aphex live visualizer — /live/
// Open it on the screen behind the decks (the mic starts as it opens),
// click once for fullscreen, and it runs on its own: beat/BPM/breakdown/drop
// detection from the microphone takes each scene through one story per track
// (story.ts), and from scene to scene (director.ts).
// From that first click or key on it is in performance mode: nothing but
// the picture is drawn, and only keys with Shift held do anything.
//
// Keys, with Shift: F fullscreen · H stats · → / ← next / previous scene ·
//       1-9 lock a scene · 0 or L unlock (auto) · P change palette
// The room's lights (lights/), with Shift: B blackout · ↑ / ↓ brighter / dimmer · K keep the look · space flash while it is down

import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { Accent, AccentLayer, pageAccent, Shares, Strikes } from './accent';
import { AudioEngine, AudioFrame } from './audio';
import { Director, nameKey } from './director';
import { rushSeen } from './plain';
import { flashLevel, Mixer, splitLevel } from './transitions';
import { HintLayer, Hints } from './hints';
import { logoSdfTexture, logoTexture } from './logo';
import { Scene, U, updateShared } from './scene';
import { STORY_AT_REST, storyText } from './story';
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
import { RainWindow } from './scenes/rain-window';
import { Chamber } from './scenes/chamber';
import { Machine } from './scenes/machine';
import { blackHole } from './scenes/black-hole';
import { IsoCity } from './scenes/iso-city';
import { nixie } from './scenes/nixie';
import { chillwavePlanet } from './scenes/chillwave-planet';
import { Solines } from './scenes/solines';
import { Shaderlamp } from './scenes/shaderlamp';
import { fractalPyramid } from './scenes/fractal-pyramid';
import { CyberFuji } from './scenes/cyber-fuji';
import { DancingCubes } from './scenes/dancing-cubes';
import { liquidMetal } from './scenes/liquid-metal';
import { Sign } from './scenes/sign';
import { DemoSource } from './demo';
import { fixedQuality } from './options';
import { Act, decide, FLASH_KEY, Input, keyCode, Mode, Stats } from './controls';
import { DeckPanel } from './deck-panel';
import { bridgeOf, linkText, PAGE } from '../bridge';
import { Quality } from './quality';
import { openKnobs } from './story/knobs';
import { openDecks } from './story/rehearse';
import { stageLights } from './lights/accents';
import { openLights } from './lights/road';
import { climbDown, describe, RUNGS, Rung, targetSize } from './targets';
import { Wake, WakeLockApi } from './wake';
import { countReload, readLog, reloadAfter, Store, takeRecovery } from './recovery';
import { envTex } from './scenes/kit'; // read after a restore, when it is drawn again
import { drawWhole, graphsOf, pageElement, programRuns, Readiness, readyText, showStarts, Warmup, warmFrame } from './warmup';

declare global {
  interface Window {
    __viz?: Record<string, unknown>;
  }
}

const params = new URLSearchParams(location.search);

/** The film grain's strength: the most it moves a channel (in the low mids), as a share of the display's range.
 *  B of the sheet of 2026-11-29 (A 3 / 255, C 8 / 255); 0 takes the grain out. */
const GRAIN = 5 / 255;
/** New grain patterns a second, whatever the screen's rate (film's rate). */
const GRAIN_FPS = 30;

const FINAL_FS = /* glsl */ `
uniform sampler2D tIn, tRush;
uniform float uFilm, uAberr, uFlash, uGrain, uExposure, uZoom, uAspect, uRush, uClose;
uniform vec2 uRoll; // its cosine and sine
uniform vec2 uFront; // an accent's front (accent.ts): how far out it is, in frame heights, and by how much it bends the picture
uniform vec3 uFlashCol;
varying vec2 vUv;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
// Film grain. The noise is white noise on the pixels' corners, each pixel the mean of its four: soft, in -1..1,
// mean 0. The hash is on integers (pcg3d of the corner and the film frame, Jarzynski and Olano 2020): no sin, the
// same after hours as at the start.
uvec3 pcg3d(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
float white(uvec3 p) { return float(pcg3d(p).x >> 8u) * (2.0 / 16777216.0) - (1.0 - 1.0 / 16777216.0); }
// The grain in display light: a channel at v moves by at most uGrain * 6.75 v (1 - v)^2 (nothing at black or
// white, the most at a third, little in the highlights). It never leaves 0..1, so its mean is the picture.
vec3 grain(vec3 v, float n) { return v + uGrain * 6.75 * v * (1.0 - v) * (1.0 - v) * n; }
void main() {
  vec2 c = vUv - 0.5;
  float d = dot(c, c);
  vec2 off = c * uAberr * (0.4 + d * 2.0);
  // the plain story's camera: how close (1: the whole picture) and how it rolls
  vec2 q = vec2(c.x * uAspect, c.y);
  q = vec2(q.x * uRoll.x - q.y * uRoll.y, q.x * uRoll.y + q.y * uRoll.x) / uZoom;
  q.x /= uAspect;
  vec2 uv = 0.5 + q;
  if (uFront.y > 0.0) {
    vec2 w = c * vec2(uAspect, 1.0);
    float r = length(w), x = (r - uFront.x) / 0.11;
    uv -= w / max(r, 1e-4) / vec2(uAspect, 1.0) * uFront.y * exp(-x * x) * smoothstep(0.0, 0.12, r);
  }
  vec3 col;
  col.r = texture2D(tIn, uv + off).r;
  col.g = texture2D(tIn, uv).g;
  col.b = texture2D(tIn, uv - off).b;
  if (uRush > 0.0) {                                       // RUSH_FS: light over the picture, which stays sharp
    vec2 e = 0.5 / vec2(textureSize(tRush, 0));            // (a tent over its neighbours takes its dither out)
    col += 0.25 * (texture2D(tRush, uv + e).rgb + texture2D(tRush, uv - e).rgb + texture2D(tRush, uv + vec2(e.x, -e.y)).rgb + texture2D(tRush, uv + vec2(-e.x, e.y)).rgb);
  }
  col *= uExposure;
  col += uFlashCol * uFlash;
  col = aces(col);
  col *= 1.0 - smoothstep(mix(0.18, 0.04, uClose), mix(0.7, 0.5, uClose), d) * mix(0.55, 0.92, uClose); // vignette
  uvec3 p = uvec3(uvec2(gl_FragCoord.xy), uint(uFilm));
  float n = (white(p) + white(p + uvec3(1u, 0u, 0u)) + white(p + uvec3(0u, 1u, 0u)) + white(p + uvec3(1u, 1u, 0u))) * 0.25;
  // and half a step of 255 of dither (a hash of its own: uFilm stays under 65536): the 8-bit rounding keeps the
  // picture's mean, the dark glows do not band where the grain is near 0, and 0 still rounds to 0
  float dz = white(p + uvec3(0u, 0u, 65536u)) * 0.5 / 255.0;
  gl_FragColor = vec4(grain(clamp(toSRGB(col), 0.0, 1.0), n) + dz, 1.0);
}`;

/**
 * The plain story's rush: the light of what lies towards the middle trails outwards. A pass of its own at half the
 * scenes' size, so that the quality ladder reaches it, drawn only while it can be seen (plain.ts, rushSeen). The taps'
 * places are dithered: no steps along a trail.
 */
const RUSH_FS = /* glsl */ `
uniform sampler2D tIn;
uniform float uFilm, uRush;
varying vec2 vUv;
void main() {
  vec2 c = vUv - 0.5;
  float j = fract(52.9829189 * fract(dot(gl_FragCoord.xy + 5.588238 * mod(uFilm, 64.0), vec2(0.06711056, 0.00583715))));
  vec3 s = vec3(0.0);
  for (int i = 0; i < 20; i++) {
    float f = (float(i) + j) / 20.0;
    vec3 t = texture2D(tIn, 0.5 + c * (1.0 - uRush * f)).rgb;
    s += t * smoothstep(0.12, 0.9, max(t.r, max(t.g, t.b))) * (1.0 - f) * (1.0 - f);
  }
  gl_FragColor = vec4(s * (0.19 * smoothstep(0.0, 0.135, uRush) * smoothstep(0.0, 0.06, dot(c, c))), 1.0); // (the taps' weights make 1.3)
}`;

const QUAD_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

/** Seconds of frames that failed to show the picture before the still logo stands in for it. */
const STILL_AFTER = 0.5;

/** What a frame came to: the picture, or why not ('failed' is an error, the rest are known states; while
 *  'warming' the scenes are being made ready, warmup.ts). */
type Shown = 'shown' | 'failed' | 'no stage' | 'lost' | 'no targets' | 'no scene' | 'broken pass' | 'warming';

/** Everything that draws, built in one piece by setUp(). */
interface Stage {
  scenes: Scene[];
  director: Director;
  hints: Hints;
  /** Before drawing: the quality governor hears of the last frame, and the targets are resized if it says so. */
  pace(now: number, interval: number): void;
  /** `accent`: what the line the music has come over does to the picture. */
  draw(a: AudioFrame, now: number, dt: number, accent: Accent | null): Shown;
  /** Scenes that threw or whose shaders would not run. */
  faults(): number;
  /** How far the scenes are made ready; no picture is shown before they are. */
  readiness(): Readiness;
  /** For the stats: the display, the targets and the GPU. */
  lines(): string;
  info(): Record<string, unknown>;
}

(function main(): void {
  // A stand-in for any the page file lacks (pageElement): the frame loop never throws on one
  const overlay = pageElement(document, 'overlay');
  const lines = ['hud-show', 'hud-sound', 'hud-page'].map(function (id) { return pageElement(document, id); });
  const bar = pageElement(document, 'hud-bridge');
  const intro = pageElement(document, 'intro');
  const micNote = pageElement(document, 'mic-note');
  const readyLine = pageElement(document, 'ready');
  const still = pageElement(document, 'still');

  // ---- The picture, or the still logo while there is none ----
  // A frame that cannot show the picture for a known reason (no renderer, a lost GPU context, no complete
  // targets, no scene left, a shared pass that cannot run) brings up the logo, drawn without WebGL, at
  // once; a frame that fails with an error, after STILL_AFTER. A frame that shows the picture takes it
  // away. Only when nothing has shown for a while does the page reload, guarded so that it cannot loop.
  let store: Store | null = null;
  try { store = window.sessionStorage; } catch (e) { store = null; }
  let failSec = 0;
  let reloadWait: number | null = null; // for the run of frames without a picture under way
  let reloading = false;
  let graced = false; // this outage's wait has been started again by a restore already
  function picture(shown: Shown, dt: number): void {
    if (shown === 'shown') { failSec = 0; graced = false; if (!still.hidden) still.hidden = true; return; }
    if (shown === 'warming') { if (still.hidden) still.hidden = false; return; } // scenes being made ready: no outage, no reload
    if (failSec === 0) reloadWait = reloadAfter(readLog(store), Date.now());
    failSec += dt;
    if ((shown !== 'failed' || failSec > STILL_AFTER) && still.hidden) still.hidden = false;
    if (reloadWait !== null && failSec > reloadWait && !reloading) {
      const log = readLog(store);
      if (log && countReload(store, log, Date.now())) { reloading = true; location.reload(); }
      else reloadWait = null; // it could not be counted: no reload
    }
  }
  /** The GPU context came back: the wait before a reload starts again, once an outage (a GPU that keeps
   *  losing it without drawing a frame still comes to the reload). */
  function restored(): void { if (!graced) { failSec = 0; graced = true; } }

  // A page that a recovery reload opened goes straight to the show
  let mode: Mode = takeRecovery(store) ? 'show' : 'setup';
  let asked = false; // a click or key asked for the show: it starts once the scenes are ready
  function startShow(now: boolean): void { // now: by this click or key; else by one that waited for the scenes, or a double click's second
    const r = stage ? stage.readiness() : null;
    if (showStarts(mode, asked, !r || r.done, !!r && r.left.length > 0, now)) enterShow();
  }
  function enterShow(): void {
    mode = 'show';
    intro.classList.add('gone');
    intro.hidden = true;  // at once: nothing over the picture from the first click or key
    micNote.hidden = true;
    clearTimeout(cursorTimer);
    document.body.classList.add('nocursor');
  }
  let cursorTimer = 0;
  if (mode === 'show') enterShow();

  // ---- Audio (it needs no GPU) ----
  // One clock for the frames and the mic watchdog
  const clock = { last: performance.now() / 1000 };
  const startT = clock.last;
  const audio = new AudioEngine();
  let demo: DemoSource | null = null;
  const { decks, sounds, link } = openDecks(params, audio); // the decks on the network, or one track rehearsed (?rehearse)
  if (params.has('demo')) {
    demo = new DemoSource();
    audio.useSource(demo.ctx, demo.output);
  } else if (!sounds) {
    audio.start();
  }
  setInterval(function () { if (!demo) audio.watchdog(performance.now() / 1000 - startT); }, 3000);

  // The mixer's LOW knobs, for a page that has a deck bridge: the bass swap moves the lead
  const knobs = !sounds && !demo && bridgeOf(location) ? openKnobs(navigator, decks) : null;

  // The room's, when this page has a bridge that knows a rig. Also under the drum loop (?demo) and a rehearsal (?rehearse): so the lamps are tried without a deck
  const lights = openLights(location, document);

  // ---- Keep the screen awake ----
  const nav = navigator as Navigator & { wakeLock?: WakeLockApi };
  const wake = new Wake(nav.wakeLock, function () { return !document.hidden; });
  wake.keep();
  document.addEventListener('visibilitychange', function () { wake.keep(); });
  setInterval(function () { wake.keep(); }, 10000); // a refused request is asked again

  // ---- The picture: if any of it cannot be set up, the page shows its still logo ----
  let stage: Stage | null = null;
  try { stage = setUp(restored); } catch (e) { console.error('the picture could not be set up', e); }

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
  const stats = new Stats(params.has('hud')); // ?hud begins with them on
  const panel = new DeckPanel(pageElement(document, 'decks'));
  const opened = function (): void { if (stats.on && link) link.ask(); }; // only who runs the show opens them: Chrome may ask now if the page may reach the bridge
  opened();
  function act(a: Act): void {
    if (a === 'hud') { stats.key(); opened(); return; }
    if (typeof a === 'object') { lights.key(a.lights); return; }
    if (!stage) return;
    const d = stage.director;
    if (a === 'next') { d.lock(null, false); d.jump(1, audio.frame); }
    else if (a === 'prev') { d.lock(null, false); d.jump(-1, audio.frame); }
    else if (a === 'auto') d.lock(null, false);
    else if (a === 'palette') d.nextPalette();
    else if (stage.scenes[a - 1]) d.lock(stage.scenes[a - 1], false); // lets go after the scene's longest time
  }
  function input(inp: Input, ev: Event): void {
    const e = decide(mode, inp);
    if (e.cancel && ev.cancelable) ev.preventDefault();
    if (knobs && link && link.may === 'granted' && e.mode === 'show' && mode === 'setup') knobs.ask(); // the click that starts the show, and never after it
    if (e.mode === 'show' && mode === 'setup') { asked = true; startShow(!((ev as UIEvent).detail > 1)); }
    if (e.poke) {
      audio.poke();
      if (demo) demo.resume();
      wake.keep();
    }
    if (e.fullscreen === 'enter') fullscreen();
    else if (e.fullscreen === 'toggle') toggleFullscreen();
    if (e.act !== null) act(e.act);
    if (e.cursor) {
      document.body.classList.remove('nocursor');
      clearTimeout(cursorTimer);
      cursorTimer = window.setTimeout(function () { document.body.classList.add('nocursor'); }, 2000);
    }
  }
  window.addEventListener('click', function (e) { input({ type: 'click' }, e); });
  window.addEventListener('dblclick', function (e) { input({ type: 'dblclick' }, e); });
  window.addEventListener('keydown', function (e) {
    input({ type: 'key', code: keyCode(e.key || '', e.code), shift: e.shiftKey, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey, repeat: e.repeat }, e);
  });
  // The flash is on for as long as its key is down; whatever takes the keys away from the page ends it
  window.addEventListener('keyup', function (e) { if (e.code === FLASH_KEY || e.key === 'Shift') lights.key('flash-end'); });
  window.addEventListener('blur', function () { lights.key('flash-end'); });
  window.addEventListener('mousemove', function (e) { input({ type: 'move' }, e); });
  window.addEventListener('contextmenu', function (e) { input({ type: 'menu' }, e); });
  window.addEventListener('auxclick', function (e) { input({ type: 'aux' }, e); });
  window.addEventListener('mousedown', function (e) { if (e.button === 1) input({ type: 'aux' }, e); });
  window.addEventListener('wheel', function (e) { if (e.ctrlKey) input({ type: 'zoom' }, e); }, { passive: false });
  document.body.classList.add('nocursor');
  // The intro fades by itself, 12 seconds after the scenes are ready, so an unattended screen never sits on it; when it
  // says that a scene will not play it stands until the show is started (and comes back for it)
  let fading = 0;
  function introFades(): void {
    const r = stage ? stage.readiness() : null, out = r ? r.left.length + stage!.hints.silent.length : 0;
    if (mode === 'show') return;
    if (r && (!r.done || out)) {
      window.clearTimeout(fading);
      fading = 0;
      if (out) intro.classList.remove('gone');
    } else if (!fading) fading = window.setTimeout(function () { intro.classList.add('gone'); }, 12000);
  }

  // ---- Render loop ----
  let errors = 0;
  let frames = 0;
  let lastTs = -1;
  let frameMs = 16;

  /** What the page says about the microphone: in SETUP on the screen, in SHOW only in the stats. */
  function micText(ms: AudioFrame['micState']): string {
    return ms === 'denied' ? 'Microphone blocked: allow it in the address bar, then click'
      : ms === 'pending' ? 'Waiting for microphone permission…'
      : ms === 'error' ? 'No microphone found: retrying'
      : '';
  }

  function report(a: AudioFrame, dt: number, shown: Shown): void {
    const note = [decks.trouble(), lights.trouble(), micText(a.micState)].filter(Boolean).join(' · ');
    const shownNote = mode === 'setup' ? note : '';
    if (micNote.textContent !== shownNote) micNote.textContent = shownNote;
    const readyNote = mode === 'setup' && stage ? readyText(stage.readiness(), asked, stage.hints.silent) : '';
    if (readyLine.textContent !== readyNote) readyLine.textContent = readyNote;

    const d = stage ? stage.director : null;
    const cur = d && d.cur.scene ? d.cur.scene : null;
    if (stats.due(dt, a, d ? d.cur.clock.story : STORY_AT_REST, decks.line())) {
      overlay.style.display = 'block';
      const story = d ? storyText(d.cur.clock.story) : '', hint = stage ? stage.hints.line() : '', faults = errors + (stage ? stage.faults() : 0);
      const said = [
        [(cur ? cur.name : 'no scene') + (d && d.locked ? ' (locked)' : '') + (d ? ' · ' + d.paletteName() : ''), story, hint, lights.line()],
        [a.bpm.toFixed(1) + ' BPM ' + (a.locked ? '● locked' : '○ searching') + ' conf ' + a.confidence.toFixed(2) + (decks.line() ? ' · ' + decks.line() : ''),
          'beat ' + (a.beatInBar + 1) + '/4  phrase ' + (((a.beatIndex % 16) + 16) % 16 + 1) + '/16',
          'bass ' + a.bass.toFixed(2) + ' mid ' + a.mid.toFixed(2) + ' high ' + a.high.toFixed(2),
          'intensity ' + a.intensity.toFixed(2) + (a.breakdown ? '  BREAKDOWN' : '')],
        [(1000 / frameMs).toFixed(0) + ' fps · ' + (stage ? stage.lines() : 'NO PICTURE: it could not be set up'),
          'picture ' + shown + (still.hidden ? '' : ' · logo') + ' · wake lock ' + wake.state + ' · ' + mode + (faults ? ' · ' + faults + ' errors' : ''),
          'mic ' + a.micState + (a.hasSignal ? ' (signal)' : ' (quiet)') + (note ? ': ' + note : '')],
      ];
      lines.forEach(function (el, i) { el.textContent = said[i].filter(Boolean).join('\n'); });
      const stands = linkText(link, PAGE, location.host);
      bar.textContent = stands ? stands.text : '';
      bar.className = stands ? stands.state : '';
    } else if (!stats.on && overlay.style.display !== 'none') overlay.style.display = 'none';

    // Debug hook for testing / remote inspection
    window.__viz = Object.assign({
      scene: cur ? cur.name : null, bpm: a.bpm, locked: a.locked, conf: a.confidence, intensity: a.intensity,
      breakdown: a.breakdown, mic: a.micState, fps: 1000 / frameMs, errors: errors + (stage ? stage.faults() : 0), frames: frames, beatPos: a.beatPos,
      mode: mode, hud: stats.on, lock: d && d.locked ? d.locked.name : null, still: !still.hidden, shown: shown,
      wake: wake.state, story: d ? d.cur.clock.story : null, change: d && d.change ? d.change.plan.moment : null,
    }, stage ? stage.info() : {});
    if (a.onDrop) {
      const w = window as unknown as { __drops?: number };
      w.__drops = (w.__drops || 0) + 1;
    }
    if (stats.on) panel.step(decks.shown(), dt); // last: whatever it meets, the rest is said
  }

  let lastShown = false;
  const strikes = new Strikes();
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
    if (interval > 0 && interval < 500) frameMs += 0.05 * (interval - frameMs); // not the gap of a hidden tab
    frames++;
    let a: AudioFrame | null = null;
    let shown: Shown = stage ? 'failed' : 'no stage';
    stageLights.begin();
    try {
      a = audio.update(now, dt);
      if (stage) {
        if (lastShown) stage.pace(now, interval); // before drawing: a resize clears the canvas
        stage.director.update(a, decks.step(a, stage.director)); // the deck that leads, or null: the microphone
        stage.hints.update(a, decks.coming, decks.leaving, stage.director, stage.director.cur.frame.colors);
        shown = stage.draw(a, now, dt, strikes.step(a.beatPos, decks.between, stage.director.cur.clock.story, a.intensity, 0, dt * a.bpm / 60));
      }
    } catch (e) {
      errors++;
      console.error(e);
    }
    lastShown = shown === 'shown';
    try { if (a && stage && stage.director.alive) lights.step(a, stage.director, decks.between); } catch (e) { errors++; console.error(e); } // whatever becomes of the picture, and it of them
    // No error escapes the loop: the stats say what happened, and a frame that showed nothing counts
    try { startShow(false); introFades(); } catch (e) { console.error(e); }
    try { if (a) report(a, dt, shown); } catch (e) { console.error(e); }
    try { picture(shown, dt); } catch (e) { console.error(e); }
  }
  requestAnimationFrame(step);
})();

/** Builds everything that draws. Throws if any of it cannot be made (then the page shows its still logo). */
function setUp(restored: () => void): Stage {
  const canvas = document.getElementById('viz') as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });

  const fixedQ = fixedQuality(params.get('q')); // null: not given, or not a number
  const gov = new Quality();
  function quality(): number { return fixedQ === null ? gov.q : fixedQ; }
  let W = 0, H = 0;

  const rtOpts = { type: THREE.HalfFloatType, samples: 4, depthBuffer: true };
  const rtA = new THREE.WebGLRenderTarget(16, 16, rtOpts);
  const rtB = new THREE.WebGLRenderTarget(16, 16, rtOpts);
  const rtMix = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false });
  const rtRush = new THREE.WebGLRenderTarget(16, 16, { type: THREE.HalfFloatType, depthBuffer: false });

  const hints = new Hints();
  const hintLayer = new HintLayer(rtMix.texture);
  const accents = new AccentLayer(), shares = new Shares();

  const quadGeo = new THREE.PlaneGeometry(2, 2);
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  // The change of show: the current show draws into rtA, the one leaving into rtB (transitions.ts)
  const mixer = new Mixer(rtB.texture, rtA.texture);
  const mixMat = mixer.material;
  const finalMat = new THREE.ShaderMaterial({
    uniforms: {
      tIn: { value: rtMix.texture }, tRush: { value: rtRush.texture }, uFilm: { value: 0 }, uAberr: { value: 0 }, uFlash: { value: 0 },
      uFlashCol: { value: new THREE.Color(1, 1, 1) }, uGrain: { value: GRAIN }, uExposure: { value: 1 }, uZoom: { value: 1 }, uRoll: { value: new THREE.Vector2(1, 0) }, uAspect: { value: 16 / 9 }, uRush: { value: 0 }, uClose: { value: 0 }, uFront: { value: new THREE.Vector2() },
    },
    vertexShader: QUAD_VS, fragmentShader: FINAL_FS, depthTest: false, depthWrite: false,
  });
  const mixScene = mixer.scene;
  const finalScene = new THREE.Scene();
  const finalQuad = new THREE.Mesh(quadGeo, finalMat);
  finalQuad.frustumCulled = false;
  finalScene.add(finalQuad);
  const rushMat = new THREE.ShaderMaterial({
    uniforms: { tIn: { value: rtMix.texture }, uFilm: finalMat.uniforms.uFilm, uRush: finalMat.uniforms.uRush },
    vertexShader: QUAD_VS, fragmentShader: RUSH_FS, depthTest: false, depthWrite: false,
  });
  const rushScene = new THREE.Scene();
  const rushQuad = new THREE.Mesh(quadGeo, rushMat);
  rushQuad.frustumCulled = false;
  rushScene.add(rushQuad);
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
    blackHole,
    function () { return new IsoCity(); },
    nixie,
    chillwavePlanet,
    function () { return new Solines(); },
    function () { return new Shaderlamp(); },
    fractalPyramid,
    function () { return new CyberFuji(); },
    function () { return new DancingCubes(); },
    liquidMetal,
    function () { return new Sign(); },
    function () { return new RainWindow(); },
  ];
  const scenes: Scene[] = [];
  builders.forEach(function (b) {
    try { scenes.push(b()); } catch (e) { console.error('scene failed to build', e); }
  });
  const director = new Director(scenes, 0);
  director.open = false; // until the first picture (draw)
  const lockName = params.get('scene');
  const byName = function (n: string): Scene { return scenes.filter(function (x) { return nameKey(x.name) === nameKey(n); })[0]; };
  const look = params.get('look');
  if (look) {
    // A rehearsal of one change (a preview): between the shows of ?scene=<a>,<b>
    if (!director.rehearse(look, (lockName || '').split(',').map(byName))) console.warn('?look=' + look + ': not a moment or a hand-over');
  } else if (lockName) {
    const s = byName(lockName);
    if (s) director.lock(s, true); // a preview: it stays
  }
  const warm = new Warmup(director); // every scene the director can show

  // ---- A lost GPU context comes back in this page ----
  // Three rebuilds its own state (programs, buffers, textures from their CPU copies, render targets); the
  // page rebuilds what was drawn on the GPU or in a canvas the reset may have cleared: the kit's reflection
  // map and the logo's mask. The audio and the director run on meanwhile.
  let lost = false;
  let restores = 0;
  canvas.addEventListener('webglcontextlost', function (e) {
    e.preventDefault(); // so the browser gives it back
    lost = true;
  });
  canvas.addEventListener('webglcontextrestored', function () {
    lost = false;
    restores++;
    restored();
    try { restoreBaked(); } catch (e) { console.error(e); }
    rung = 0;
    resize();
    warm.reset(); // three compiles every program again: every scene is made ready again before it is shown
  });
  function restoreBaked(): void {
    const logo = U.uLogo.value;
    if (logo) { logo.image = logoTexture().image; logo.needsUpdate = true; } // the same texture object, drawn again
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
  let warmRung = -1;     // the rung the scenes are (being) made ready on
  let drawable = false;  // every target is complete
  let targetsNote = '';

  function build(r: Rung, w: number, h: number): void {
    const type = r.float ? THREE.HalfFloatType : THREE.UnsignedByteType;
    // Every target is freed and made again, so that a retry never keeps an allocation that failed
    [rtA, rtB, rtMix, rtRush, hintLayer.behind].concat(bloomTargets).forEach(function (rt) { rt.dispose(); rt.texture.type = type; });
    rtA.samples = rtB.samples = r.samples;
    rtA.setSize(w, h);
    rtB.setSize(w, h);
    rtMix.setSize(w, h);
    hintLayer.behind.setSize(w, h);
    rtRush.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    bloom.setSize(w, h);
  }

  let faults = 0;
  let paced = director.cur;

  /** Allocates every target now and asks the GPU whether each framebuffer is complete. */
  function complete(): boolean {
    const gl = renderer.getContext();
    if (gl.isContextLost()) return false;
    for (let i = 0; i < 32 && gl.getError() !== gl.NO_ERROR; i++) { /* errors left from before */ }
    let ok = true;
    [rtA, rtB, rtMix, rtRush, hintLayer.behind].concat(bloomTargets).forEach(function (rt) {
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
    // The final pass draws the canvas at the size the scenes have at full quality, whatever the quality and the
    // rung: the picture is scaled up to it there, and the grain keeps one size on the screen
    const out = targetSize(cw, ch, ratio, 1, 1);
    if (canvas.width !== out.w || canvas.height !== out.h) { // a quality step leaves it: a new size clears its buffer
      renderer.setPixelRatio(1); // three sets the size here too
      renderer.setSize(out.w, out.h, false);
    }
    canvas.style.width = cw + 'px';
    canvas.style.height = ch + 'px';
    U.uRes.value.set(W, H);
    scenes.forEach(function (s) { try { s.resize(W, H); } catch (e) { console.error('scene resize', s.name, e); } });
  }

  // The window changed size, ratio or fullscreen: new targets. A new display (its size or ratio): the
  // quality governor learns its cadence again.
  function displayKey(): string { return screen.width + 'x' + screen.height + '@' + (window.devicePixelRatio || 1); }
  let display = displayKey();
  function changed(): void {
    const k = displayKey();
    if (k !== display) { display = k; gov.displayChanged(); }
    resize();
  }
  resize();
  window.addEventListener('resize', changed);
  document.addEventListener('fullscreenchange', changed);
  // The ratio changes when the window moves to another display; this asks to hear of it each time
  (function watchRatio(): void {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(resolution: ' + (window.devicePixelRatio || 1) + 'dppx)');
    const once = function (): void {
      if (mq.removeEventListener) mq.removeEventListener('change', once); else mq.removeListener(once);
      changed();
      watchRatio();
    };
    if (mq.addEventListener) mq.addEventListener('change', once); else mq.addListener(once);
  })();

  function renderSlot(scene: Scene, rt: THREE.WebGLRenderTarget): void {
    renderer.setRenderTarget(rt);
    renderer.setClearColor(0x000000, 1);
    renderer.clear();
    renderer.render(scene.scene, scene.camera);
  }
  /** A shader that would not compile or link draws nothing, and three says so only in its diagnostics. */
  function runs(mat: THREE.Material): boolean { return programRuns(renderer.getContext(), renderer.properties, mat); }

  /** The page's own passes: the two scene pictures mixed, the bloom, the rush, the final pass to the screen. `all`: also one this frame has no use for, so that its program is ready before the show. */
  function composite(a: AudioFrame, now: number, dt: number, cur: Director['cur'], prev: Director['prev'], accent: Accent | null, all = false): void {
    const v = director.view;
    mixer.set(v.style, prev || v.over ? v.p : 1, v.seed, v.beats, W, H, v.phase, v.over); // v.phase: where in its beat the MIX began (push steps on the music's beats)
    // The plain story over the picture (as it is, for a show with its own), and the sound as the shows on screen hear it
    const page = director.page, h = director.heard;
    renderer.setRenderTarget(rtMix);
    renderer.render(mixScene, quadCam);
    // Another scene teases itself over it, as part of the picture: it blooms and is graded with it (hints.ts)
    const tease = hints.now;
    if (tease) hints.run(tease.hint, tease.scene, function () { hintLayer.draw(renderer, rtMix, tease.hint, tease.seen); });

    // The line's accent, over whatever is on the screen: its light blooms and is graded with the picture's
    const hit = pageAccent(accent);
    if (accent || all) accents.draw(renderer, rtMix, accent);

    // Bloom pumps a little with the beat
    const sceneBloom = prev ? THREE.MathUtils.lerp(prev.scene.bloom, cur.scene.bloom, director.mix) : cur.scene.bloom;
    bloom.strength = sceneBloom * page.glow * hit.glow * (0.42 + 0.22 * h.beat * h.intensity + 0.5 * a.dropFlash);
    bloom.render(renderer, rtMix, rtMix, dt, false);

    const fu = finalMat.uniforms;
    fu.uFilm.value = Math.floor(now * GRAIN_FPS) % 65536;
    fu.uAberr.value = splitLevel(h.beat, h.intensity, a.dropFlash, page.split + hit.split, director.split);
    fu.uAspect.value = W / Math.max(1, H);
    fu.uRoll.value.set(Math.cos(page.roll), Math.sin(page.roll));
    fu.uZoom.value = hit.zoom * Math.max(page.zoom, 1 + Math.abs(page.roll) * Math.max(1, W / Math.max(1, H))); // rolled, its corners stay covered
    fu.uRush.value = rushSeen(page.rush);
    fu.uFront.value.set(hit.front * (Math.hypot(W / Math.max(1, H), 1) / 2 + 0.3), hit.bend);
    fu.uClose.value = page.close;
    fu.uFlash.value = flashLevel(a.dropFlash, director.flash); // a drop's hand-over or own entrance may bring its own bang
    fu.uFlashCol.value.copy(cur.frame.colors.a);
    fu.uExposure.value = (0.75 + 0.2 * h.intensity) * page.light;
    if (fu.uRush.value > 0 || all) {
      renderer.setRenderTarget(rtRush);
      renderer.render(rushScene, quadCam);
    }
    renderer.setRenderTarget(null);
    renderer.render(finalScene, quadCam);
  }

  // ---- Every scene made ready before it can be shown (warmup.ts): one frame's step of the round ----
  function materials(graphs: THREE.Object3D[], fn: (m: THREE.Material) => void): void {
    graphs.forEach(function (g) {
      g.traverse(function (o) {
        const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(m) ? m : m ? [m] : []).forEach(fn);
      });
    });
  }
  function makeReady(a: AudioFrame, now: number, dt: number): void {
    warm.step(now, {
      compile: function (s: Scene): void {
        // A scene the director is not drawing enters, as before it is shown: what it sets then is part of its programs
        if (director.cur.scene !== s && !(director.prev && director.prev.scene === s)) s.enter();
        renderer.setRenderTarget(rtB); // its programs as they are made for a scene target
        graphsOf(s).forEach(function (g) { renderer.compile(g, s.camera); });
        const h = s.hint;
        if (h) hints.run(h, s, function () { renderer.compile(h.scene, h.camera); });
      },
      compiled: function (s: Scene): boolean {
        let done = true;
        materials(graphsOf(s).concat(s.hint ? [s.hint.scene] : []), function (m) {
          const p = (renderer.properties.get(m) as { currentProgram?: { isReady(): boolean } }).currentProgram;
          if (done && p && !p.isReady()) done = false;
        });
        return done;
      },
      draw: function (s: Scene): boolean {
        const c = director.cur, p = director.prev;
        const f = c.scene === s ? c.frame : p && p.scene === s ? p.frame : warmFrame(c.frame);
        updateShared(f);
        s.update(f);
        // Every part of it, wherever its camera looks and whatever this frame of it hides
        drawWhole(s.scene, function () { renderSlot(s, rtB); });
        let ok = true;
        materials(graphsOf(s), function (m) { if (!runs(m)) ok = false; });
        // Its hint too, for itself: a hint that would not run costs the scene nothing
        if (ok) hints.warm(s, f.audio, f.colors, function () {
          let whole = true;
          drawWhole(s.hint!.scene, function () { hintLayer.draw(renderer, rtMix, s.hint!, 0.5); }); // into the target it is drawn into in the show
          materials([s.hint!.scene], function (m) { if (!runs(m)) whole = false; });
          return whole;
        });
        return ok;
      },
      shared: function (): void { if (director.alive) composite(a, now, dt, director.cur, director.prev, null, true); },
      drop: function (s: Scene, why: string): void { faults++; director.markBroken(s, a, why); },
    });
  }

  return {
    scenes, director, hints,
    pace: function (now: number, interval: number): void {
      if (director.cur !== paced) { paced = director.cur; gov.sceneChanged(); } // a new scene, a new cost
      if (fixedQ === null && gov.frame(now, interval)) resize();
    },
    draw: function (a: AudioFrame, now: number, dt: number, accent: Accent | null): Shown {
      if (lost || renderer.getContext().isContextLost()) return 'lost';
      if (!drawable) return 'no targets';
      if (rung !== warmRung) { warmRung = rung; warm.reset(); } // targets of another kind (samples, format): new pipelines
      if (!warm.done) { // it ends even when every scene is dropped
        makeReady(a, now, dt);
        if (warm.done) director.open = true; // (after a GPU reset it is open already: the story went on with the music)
        return 'warming';
      }
      if (!director.alive) return 'no scene';
      const cur = director.cur, page = shares.take(accent, director.shown(), cur, director.prev);
      // Only the shows seen this frame are updated and drawn (the current one into rtA, the leaving one into rtB)
      const drew = director.drawSeen(a, function (s, which) {
        stageLights.take(which === 'cur' ? director.mix : 1 - director.mix); // what it has just said to the room's lights
        renderSlot(s.scene, which === 'cur' ? rtA : rtB);
      });
      faults += drew.faults;
      // A scene whose shader would not compile drew black without throwing: it goes like one that threw
      faults += director.checkPrograms(a, runs);
      // What is composited must have been drawn this frame: a show that broke may have handed the screen to one
      // that was not (the next frame draws it)
      if (director.cur !== cur || !director.complete(drew)) return 'failed';
      composite(a, now, dt, cur, director.prev, page);
      if (renderer.getContext().isContextLost()) return 'lost';
      return runs(mixMat) && runs(rushMat) && runs(accents.material) && runs(finalMat) ? 'shown' : 'broken pass';
    },
    faults: function (): number { return faults; },
    readiness: function (): Readiness { return warm; },
    lines: function (): string {
      return 'q ' + quality().toFixed(2) + (fixedQ !== null ? ' (fixed by ?q)' :
        ' · display ' + (isFinite(gov.period) ? (1000 / gov.period).toFixed(0) + ' Hz' : '?') +
        (gov.measuring ? ' (measuring)' : '')) +
        '\ntargets ' + targetsNote + (lost ? ' · GPU CONTEXT LOST' : '') + (restores ? ' · restored ' + restores + 'x' : '') +
        (director.alive ? '' : ' · NO SCENE LEFT') +
        (warm.done ? '' : ' · making scenes ready ' + (warm.ready + warm.dropped) + '/' + warm.total);
    },
    info: function (): Record<string, unknown> {
      return { quality: quality(), lost: lost, restores: restores, targets: targetsNote, size: [W, H], period: gov.period, measuring: gov.measuring,
        ready: warm.done, warmed: warm.ready, dropped: warm.dropped, hint: hints.now ? { scene: hints.now.scene.name, side: hints.now.frame.side, level: hints.now.frame.level * hints.now.seen } : null };
    },
  };
}
