// Performance mode: (state, input) -> effect.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Act, decide, Effect, Input, Mode } from '../src/visualizer/controls';

function key(code: string, more?: Partial<Input>): Input { return Object.assign({ type: 'key', code } as Input, more || {}); }
function shift(code: string): Input { return key(code, { shift: true }); }
function fx(mode: Mode, fullscreen: Effect['fullscreen'], act: Act | null, cursor?: boolean): Effect {
  return { mode, fullscreen, act, cursor: !!cursor };
}

const ROWS: Array<[string, Mode, Input, Effect]> = [
  // SETUP: the first click or key starts the show and asks for fullscreen
  ['setup: a click starts the show', 'setup', { type: 'click' }, fx('show', 'enter', null)],
  ['setup: a plain key starts the show, and does nothing else', 'setup', key('KeyH'), fx('show', 'enter', null)],
  ['setup: Shift alone starts the show', 'setup', key('ShiftLeft', { shift: true }), fx('show', 'enter', null)],
  ['setup: Shift+H starts the show with the stats', 'setup', shift('KeyH'), fx('show', 'enter', 'hud')],
  ['setup: Shift+F starts the show in fullscreen', 'setup', shift('KeyF'), fx('show', 'toggle', null)],
  ['setup: the mouse shows the cursor', 'setup', { type: 'move' }, fx('setup', null, null, true)],
  ['setup: a double-click does nothing more than its clicks', 'setup', { type: 'dblclick' }, fx('setup', null, null)],
  ['setup: Cmd+R is the browser\'s', 'setup', key('KeyR', { meta: true }), fx('setup', null, null)],
  ['setup: Cmd alone is the browser\'s', 'setup', key('MetaLeft', { meta: true }), fx('setup', null, null)],
  ['setup: Escape is the browser\'s', 'setup', key('Escape'), fx('setup', null, null)],
  // SHOW: plain keys do nothing but enter fullscreen
  ['show: a click enters fullscreen', 'show', { type: 'click' }, fx('show', 'enter', null)],
  ['show: a double-click does nothing', 'show', { type: 'dblclick' }, fx('show', null, null)],
  ['show: the mouse never shows the cursor', 'show', { type: 'move' }, fx('show', null, null, false)],
  ['show: H does nothing', 'show', key('KeyH'), fx('show', 'enter', null)],
  ['show: F does nothing (it never leaves fullscreen)', 'show', key('KeyF'), fx('show', 'enter', null)],
  ['show: 3 does nothing', 'show', key('Digit3'), fx('show', 'enter', null)],
  ['show: L does nothing', 'show', key('KeyL'), fx('show', 'enter', null)],
  ['show: P does nothing', 'show', key('KeyP'), fx('show', 'enter', null)],
  ['show: an arrow does nothing', 'show', key('ArrowRight'), fx('show', 'enter', null)],
  ['show: space does nothing', 'show', key('Space'), fx('show', 'enter', null)],
  // SHOW: the operator's keys, with Shift
  ['show: Shift+H stats', 'show', shift('KeyH'), fx('show', 'enter', 'hud')],
  ['show: Shift+Right next scene', 'show', shift('ArrowRight'), fx('show', 'enter', 'next')],
  ['show: Shift+N next scene', 'show', shift('KeyN'), fx('show', 'enter', 'next')],
  ['show: Shift+Left previous scene', 'show', shift('ArrowLeft'), fx('show', 'enter', 'prev')],
  ['show: Shift+1 locks scene 1', 'show', shift('Digit1'), fx('show', 'enter', 1)],
  ['show: Shift+9 locks scene 9', 'show', shift('Digit9'), fx('show', 'enter', 9)],
  ['show: Shift+L back to automatic', 'show', shift('KeyL'), fx('show', 'enter', 'auto')],
  ['show: Shift+0 back to automatic', 'show', shift('Digit0'), fx('show', 'enter', 'auto')],
  ['show: Shift+P palette', 'show', shift('KeyP'), fx('show', 'enter', 'palette')],
  ['show: Shift+F fullscreen on and off', 'show', shift('KeyF'), fx('show', 'toggle', null)],
  ['show: Shift+another key does nothing', 'show', shift('KeyQ'), fx('show', 'enter', null)],
  // SHOW: never the browser's keys, never a held key
  ['show: Escape is the browser\'s', 'show', key('Escape'), fx('show', null, null)],
  ['show: Ctrl+Shift+H is the browser\'s', 'show', key('KeyH', { shift: true, ctrl: true }), fx('show', null, null)],
  ['show: Alt+Shift+3 is the browser\'s', 'show', key('Digit3', { shift: true, alt: true }), fx('show', null, null)],
  ['show: a held Shift+Right does not repeat', 'show', key('ArrowRight', { shift: true, repeat: true }), fx('show', null, null)],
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
    }
  }
});
