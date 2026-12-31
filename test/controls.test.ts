// Performance mode: (state, input) -> effect.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Act, decide, Effect, FLASH_KEY, Input, keyCode, Mode, Stats } from '../src/visualizer/controls';
import { STORY_AT_REST } from '../src/visualizer/story';

function key(code: string, more?: Partial<Input>): Input { return Object.assign({ type: 'key', code } as Input, more || {}); }
function shift(code: string): Input { return key(code, { shift: true }); }
/** mode, fullscreen, act, then the flags: c cursor, x cancel, p poke */
function fx(mode: Mode, fullscreen: Effect['fullscreen'], act: Act | null, flags?: string): Effect {
  const f = flags || '';
  return { mode, fullscreen, act, cursor: f.indexOf('c') >= 0, cancel: f.indexOf('x') >= 0, poke: f.indexOf('p') >= 0 };
}

const ROWS: Array<[string, Mode, Input, Effect]> = [
  // SETUP: the first click or key starts the show and asks for fullscreen
  ['setup: a click starts the show', 'setup', { type: 'click' }, fx('show', 'enter', null, 'p')],
  ['setup: a plain key starts the show, and does nothing else', 'setup', key('KeyH'), fx('show', 'enter', null, 'xp')],
  ['setup: Shift alone starts the show, asking no fullscreen (Shift+F would undo it)', 'setup', key('ShiftLeft', { shift: true }), fx('show', null, null, 'xp')],
  ['setup: Shift+H starts the show with the stats', 'setup', shift('KeyH'), fx('show', 'enter', 'hud', 'xp')],
  ['setup: Shift+F starts the show in fullscreen', 'setup', shift('KeyF'), fx('show', 'toggle', null, 'xp')],
  ['setup: the mouse shows the cursor', 'setup', { type: 'move' }, fx('setup', null, null, 'c')],
  ['setup: a double-click does nothing more than its clicks', 'setup', { type: 'dblclick' }, fx('setup', null, null)],
  ['setup: Cmd+R is the browser\'s', 'setup', key('KeyR', { meta: true }), fx('setup', null, null)],
  ['setup: Cmd alone is the browser\'s', 'setup', key('MetaLeft', { meta: true }), fx('setup', null, null)],
  ['setup: Escape is the browser\'s', 'setup', key('Escape'), fx('setup', null, null)],
  ['setup: the context menu is the browser\'s', 'setup', { type: 'menu' }, fx('setup', null, null)],
  ['setup: a pinch is the browser\'s', 'setup', { type: 'zoom' }, fx('setup', null, null)],
  // SHOW: plain keys do nothing but enter fullscreen
  ['show: a click enters fullscreen', 'show', { type: 'click' }, fx('show', 'enter', null, 'p')],
  ['show: a double-click does nothing', 'show', { type: 'dblclick' }, fx('show', null, null)],
  ['show: the mouse never shows the cursor', 'show', { type: 'move' }, fx('show', null, null)],
  ['show: H does nothing (and asks the microphone nothing)', 'show', key('KeyH'), fx('show', 'enter', null, 'x')],
  ['show: F does nothing (it never leaves fullscreen)', 'show', key('KeyF'), fx('show', 'enter', null, 'x')],
  ['show: 3 does nothing', 'show', key('Digit3'), fx('show', 'enter', null, 'x')],
  ['show: L does nothing', 'show', key('KeyL'), fx('show', 'enter', null, 'x')],
  ['show: P does nothing', 'show', key('KeyP'), fx('show', 'enter', null, 'x')],
  ['show: an arrow does nothing', 'show', key('ArrowRight'), fx('show', 'enter', null, 'x')],
  ['show: space does nothing', 'show', key('Space'), fx('show', 'enter', null, 'x')],
  ['show: Shift alone asks no fullscreen', 'show', key('ShiftRight', { shift: true }), fx('show', null, null, 'x')],
  // SHOW: the operator's keys, with Shift
  ['show: Shift+H stats', 'show', shift('KeyH'), fx('show', 'enter', 'hud', 'xp')],
  ['show: Shift+Right next scene', 'show', shift('ArrowRight'), fx('show', 'enter', 'next', 'xp')],
  ['show: Shift+Left previous scene', 'show', shift('ArrowLeft'), fx('show', 'enter', 'prev', 'xp')],
  ['show: Shift+N is not an operator key', 'show', shift('KeyN'), fx('show', 'enter', null, 'x')],
  ['show: Shift+1 locks scene 1', 'show', shift('Digit1'), fx('show', 'enter', 1, 'xp')],
  ['show: Shift+9 locks scene 9', 'show', shift('Digit9'), fx('show', 'enter', 9, 'xp')],
  ['show: Shift+L back to automatic', 'show', shift('KeyL'), fx('show', 'enter', 'auto', 'xp')],
  ['show: Shift+0 back to automatic', 'show', shift('Digit0'), fx('show', 'enter', 'auto', 'xp')],
  ['show: Shift+P palette', 'show', shift('KeyP'), fx('show', 'enter', 'palette', 'xp')],
  ['show: Shift+B the lights\' blackout', 'show', shift('KeyB'), fx('show', 'enter', { lights: 'blackout' }, 'xp')],
  ['show: Shift+K keeps the lights\' look', 'show', shift('KeyK'), fx('show', 'enter', { lights: 'hold' }, 'xp')],
  ['show: Shift+Up brighter lights', 'show', shift('ArrowUp'), fx('show', 'enter', { lights: 'up' }, 'xp')],
  ['show: Shift+Down dimmer lights', 'show', shift('ArrowDown'), fx('show', 'enter', { lights: 'down' }, 'xp')],
  ['show: Shift+Space flashes the lights', 'show', shift(FLASH_KEY), fx('show', 'enter', { lights: 'flash' }, 'xp')],
  ['show: a held Shift+Space flashes once', 'show', key(FLASH_KEY, { shift: true, repeat: true }), fx('show', null, null, 'x')],
  ['show: Shift+F fullscreen on and off', 'show', shift('KeyF'), fx('show', 'toggle', null, 'xp')],
  ['show: Shift+another key does nothing', 'show', shift('KeyQ'), fx('show', 'enter', null, 'x')],
  // SHOW: the browser's own actions held back, but never Escape
  ['show: Escape is the browser\'s (it cannot be held back)', 'show', key('Escape'), fx('show', null, null)],
  ['show: Cmd+F (find) is held back', 'show', key('KeyF', { meta: true }), fx('show', null, null, 'x')],
  ['show: Ctrl+Shift+H is held back, and does nothing', 'show', key('KeyH', { shift: true, ctrl: true }), fx('show', null, null, 'x')],
  ['show: Alt+Shift+3 is held back, and does nothing', 'show', key('Digit3', { shift: true, alt: true }), fx('show', null, null, 'x')],
  ['show: a held Shift+Right does not repeat', 'show', key('ArrowRight', { shift: true, repeat: true }), fx('show', null, null, 'x')],
  ['show: a right-click opens no menu', 'show', { type: 'menu' }, fx('show', null, null, 'x')],
  ['show: a pinch does not zoom the page', 'show', { type: 'zoom' }, fx('show', null, null, 'x')],
  ['show: the middle button does nothing', 'show', { type: 'aux' }, fx('show', null, null, 'x')],
];

for (const [name, mode, inp, want] of ROWS) {
  test(name, function () { assert.deepEqual(decide(mode, inp), want); });
}

test('show: no plain key on the keyboard changes the show, and none goes back to setup', function () {
  const codes: string[] = [];
  for (let c = 65; c <= 90; c++) codes.push('Key' + String.fromCharCode(c));
  for (let d = 0; d <= 9; d++) codes.push('Digit' + d, 'Numpad' + d);
  for (let f = 1; f <= 12; f++) codes.push('F' + f);
  codes.push('ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'Tab', 'Backspace', 'Minus', 'Equal',
    'BracketLeft', 'BracketRight', 'Backslash', 'Semicolon', 'Quote', 'Comma', 'Period', 'Slash', 'Backquote',
    'ShiftLeft', 'ShiftRight', 'CapsLock', 'Home', 'End', 'PageUp', 'PageDown', 'Delete', 'NumpadEnter');
  for (const m of ['setup', 'show'] as Mode[]) {
    for (const c of codes) {
      const e = decide(m, key(c));
      assert.equal(e.act, null, c + ' acted');
      assert.equal(e.mode, 'show', c + ' left the show');
      assert.notEqual(e.fullscreen, 'toggle', c + ' could leave fullscreen');
      if (m === 'show') assert.equal(e.poke, false, c + ' asked the microphone again');
    }
  }
});

test('Shift+F as an operator types it: Shift down, then F down, ends in fullscreen', function () {
  // The race: Shift's own keydown must not enter fullscreen, or F's toggle would leave it again
  let full = false;
  let mode: Mode = 'show';
  for (const inp of [key('ShiftLeft', { shift: true }), shift('KeyF')]) {
    const e = decide(mode, inp);
    mode = e.mode;
    if (e.fullscreen === 'enter') full = true;
    else if (e.fullscreen === 'toggle') full = !full;
  }
  assert.equal(full, true);
});

const LAYOUTS: Array<[string, string, string, string]> = [
  ['QWERTY H', 'H', 'KeyH', 'KeyH'],
  ['Dvorak: the key that types H (where QWERTY has J)', 'H', 'KeyJ', 'KeyH'],
  ['Dvorak: the key where QWERTY has H types D', 'D', 'KeyH', 'KeyD'],
  ['AZERTY: Shift+Q types Q where QWERTY has A', 'Q', 'KeyA', 'KeyQ'],
  ['a layout without Latin letters (Hebrew): by place', 'י', 'KeyH', 'KeyH'],
  ['Shift+3 types # (US): by place', '#', 'Digit3', 'Digit3'],
  ['an arrow', 'ArrowRight', 'ArrowRight', 'ArrowRight'],
];
for (const [name, k, c, want] of LAYOUTS) {
  test('keys: ' + name, function () { assert.equal(keyCode(k, c), want); });
}

// ---- The stats overlay (Stats)
const FRAME = 1 / 60;
/** Frames of a deck at `bpm` from beat `from` on: in which of them the overlay is written, and what it then knows of the beat. */
function written(bpm: number, seconds: number, from = 0): Array<{ frame: number; at: number; beat: number }> {
  const s = new Stats(true), out: Array<{ frame: number; at: number; beat: number }> = [];
  for (let i = 0; i < Math.round(seconds / FRAME); i++) {
    const at = from + i * FRAME * bpm / 60, beat = Math.floor(at);
    if (s.due(FRAME, { beatInBar: beat % 4, beatIndex: beat }, Object.assign({}, STORY_AT_REST, { beatsIn: at }), 'deck 3')) out.push({ frame: i, at, beat });
  }
  return out;
}

test('the stats stay until their key is pressed again, however long that is', function () {
  const s = new Stats(false), a = { beatInBar: 0, beatIndex: 0 };
  assert.equal(s.due(1, a, STORY_AT_REST, ''), false, 'off: nothing is written');
  s.key();
  assert.ok(s.due(FRAME, a, STORY_AT_REST, ''), 'on, and written in the next frame');
  for (let i = 0; i < 3 * 3600 * 4; i++) { s.due(0.26, a, STORY_AT_REST, ''); assert.ok(s.on, 'gone after ' + i * 0.26 + ' s'); }
  s.key();
  assert.equal(s.on, false);
  assert.equal(s.due(1, a, STORY_AT_REST, ''), false);
});

test('the stats are written in the very frame in which a beat begins, at every tempo', function () {
  for (const bpm of [90, 124, 138.02, 142, 174]) {
    const w = written(bpm, 60, 0.3);
    for (let beat = 1; beat < Math.floor(0.3 + 59 * bpm / 60); beat++) {
      const first = w.filter(function (x) { return x.beat === beat; })[0];
      assert.ok(first && first.at - beat < FRAME * bpm / 60 + 1e-9, bpm + ' BPM: beat ' + beat + ' shown at ' + (first && first.at));
    }
  }
});

test('the stats are not written in every frame: at most four times a second and once a beat', function () {
  for (const bpm of [90, 142, 174]) {
    const n = written(bpm, 60).length;
    assert.ok(n <= 60 * 4 + bpm + 1 && n >= 60 * 3, bpm + ' BPM: ' + n + ' writes in 60 s');
  }
});

test('a pitch fader on the move does not have the stats written in every frame', function () {
  const s = new Stats(true), a = { beatInBar: 1, beatIndex: 5 };
  let n = 0;
  for (let i = 0; i < 600; i++) if (s.due(FRAME, a, STORY_AT_REST, 'deck 3 at ' + (138 + i / 100).toFixed(2))) n++;
  assert.ok(n <= 40, n + ' writes in 10 s');
});

for (const [name, beat, story, deck] of [
  ['the beat in the bar', { beatInBar: 2 }, {}, 'deck 3'], ['the phrase count', { beatIndex: 9 }, {}, 'deck 3'],
  ['the story line\'s beat', {}, { beatsIn: 8 }, 'deck 3'], ['the chapter', {}, { chapter: 'drop' }, 'deck 3'], ['the leading deck', {}, {}, 'deck 2'],
] as Array<[string, object, object, string]>) {
  test('the stats are written at once when it changes: ' + name, function () {
    const s = new Stats(true), a = { beatInBar: 1, beatIndex: 5 }, at = Object.assign({}, STORY_AT_REST, { beatsIn: 7.2 });
    assert.ok(s.due(FRAME, a, at, 'deck 3'));
    assert.equal(s.due(FRAME, a, Object.assign({}, at, { beatsIn: 7.9, p: 0.4 }), 'deck 3'), false, 'nothing it counts has changed');
    assert.ok(s.due(FRAME, Object.assign({}, a, beat), Object.assign({}, at, story), deck));
  });
}
