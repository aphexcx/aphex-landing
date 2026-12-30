// Performance mode: (state, input) -> effect.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Act, decide, Effect, FLASH_KEY, Input, keyCode, Mode } from '../src/visualizer/controls';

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
