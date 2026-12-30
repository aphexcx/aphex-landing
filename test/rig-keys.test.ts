// The rig room (/live/rig/): what a key does by where the focus is, and what was done to the rig and can be taken back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Book } from '../src/rig/book';
import { command, Command } from '../src/rig/keys';
import { defaultRig, Rig, rigText } from '../src/rig/rig';

function key(k: string, held: { meta?: boolean; ctrl?: boolean; alt?: boolean; shift?: boolean } = {}): Parameters<typeof command>[0] { return { key: k, metaKey: !!held.meta, ctrlKey: !!held.ctrl, altKey: !!held.alt, shiftKey: !!held.shift }; }
function never(): boolean { throw new Error('nothing is to be taken in for this key'); }

/** Where the focus can be: in a number, in the profile's list, on a button, on a line of the list of lights, and nowhere, as after a press on the picture. */
const FIELDS: Array<[string, string]> = [['a number', 'INPUT'], ['the profile\'s list', 'SELECT']];
const ELSEWHERE: Array<[string, string]> = [['a button', 'BUTTON'], ['a line of the list', 'TR'], ['the picture', 'BODY']];
/** The keys that change the rig or its history, or let go of what is picked: what each does when no field has the focus. */
const RIGS: Array<[string, Parameters<typeof command>[0], Command]> = [
  ['Command-Z', key('z', { meta: true }), 'undo'],
  ['Shift-Command-Z', key('z', { meta: true, shift: true }), 'redo'],
  ['Shift-Command-Z, as some keyboards say it', key('Z', { meta: true, shift: true }), 'redo'],
  ['Control-Z', key('z', { ctrl: true }), 'undo'],
  ['Shift-Control-Z', key('Z', { ctrl: true, shift: true }), 'redo'],
  ['Delete', key('Delete'), 'remove'],
  ['Backspace', key('Backspace'), 'remove'],
  ['Escape', key('Escape'), 'leave'],
];
for (const [what, k, does] of RIGS) {
  for (const [where, tag] of FIELDS) test(what + ' in ' + where + ' is the field\'s own: it never reaches the rig', function () { assert.equal(command(k, tag, never), null); });
  for (const [where, tag] of ELSEWHERE) test(what + ' with the focus on ' + where + ': ' + does, function () { assert.equal(command(k, tag, never), does); });
}

test('a letter acts from a number\'s field only once the number was taken in; one that is refused ends it', function () {
  for (const [k, does] of [['i', 'identify'], ['m', 'move'], ['t', 'turn']] as Array<[string, Command]>) {
    let asked = 0;
    assert.equal(command(key(k), 'INPUT', function () { asked++; return true; }), does);
    assert.equal(command(key(k), 'INPUT', function () { asked++; return false; }), null, k + ' after a refused number');
    assert.equal(asked, 2);
    assert.equal(command(key(k), 'SELECT', never), null, 'in the list it chooses from it');
    for (const [, tag] of ELSEWHERE) assert.equal(command(key(k), tag, never), does);
    assert.equal(command(key(k, { meta: true }), 'BODY', never), null, 'the browser\'s own');
  }
});
test('Command-S saves from everywhere, and a digit does nothing to the page', function () {
  for (const [, tag] of FIELDS.concat(ELSEWHERE)) { assert.equal(command(key('s', { meta: true }), tag, never), 'save'); assert.equal(command(key('4'), tag, never), null); }
});

/** The page in small: a rig, its book, and keys pressed with the focus somewhere (main.ts does the same with them). */
class Page {
  rig: Rig = defaultRig();
  readonly book = new Book();
  change(how: (r: Rig) => void): void { const was = rigText(this.rig); how(this.rig); this.book.changed(was, this.rig); }
  remove(id: string): void { this.change(function (r) { r.fixtures = r.fixtures.filter(function (f) { return f.id !== id; }); }); }
  address(id: string, a: number): void { this.change(function (r) { r.fixtures.find(function (f) { return f.id === id; })!.address = a; }); }
  press(k: Parameters<typeof command>[0], tag: string): void {
    const c = command(k, tag, function () { return true; });
    if (c === 'undo' || c === 'redo') this.rig = this.book.step(c === 'undo', this.rig) || this.rig;
  }
}
const UNDO = key('z', { meta: true }), REDO = key('z', { meta: true, shift: true });

test('a light that was removed and brought back is not removed again by keys pressed in a number (the read\'s own case)', function () {
  const p = new Page();
  p.remove('bar3'); assert.equal(p.rig.fixtures.length, 14);
  p.press(UNDO, 'BODY'); assert.equal(p.rig.fixtures.length, 15);
  // An address is being typed for bar5, not yet taken in
  p.press(UNDO, 'INPUT'); p.press(REDO, 'INPUT');
  assert.equal(rigText(p.rig), rigText(defaultRig()), 'fifteen lights, each as it was');
  // Taken in: that is a change, and what was undone before it is gone for good
  p.address('bar5', 77); p.press(REDO, 'INPUT'); p.press(REDO, 'BODY');
  assert.deepEqual([p.rig.fixtures.length, p.rig.fixtures[4].address], [15, 77]);
});

test('undo and redo go through every step and back, the rig the same to the last number', function () {
  const p = new Page(), seen = [rigText(p.rig)];
  for (const how of [function (): void { p.address('bar1', 90); }, function (): void { p.remove('head2'); }, function (): void { p.change(function (r) { r.room.radius = 7; r.booth.x = 0.35; }); }]) { how(); seen.push(rigText(p.rig)); }
  p.change(function () { /* nothing */ });
  for (let i = seen.length - 2; i >= 0; i--) { p.press(UNDO, 'BODY'); assert.equal(rigText(p.rig), seen[i]); }
  p.press(UNDO, 'BODY'); assert.equal(rigText(p.rig), seen[0], 'and no further');
  for (let i = 1; i < seen.length; i++) { p.press(REDO, 'BODY'); assert.equal(rigText(p.rig), seen[i]); }
  p.press(REDO, 'BODY'); assert.equal(rigText(p.rig), seen[seen.length - 1]);
});

test('a drag is one change; one that is given up is none; and no key goes back in the middle of one', function () {
  const p = new Page(), was = rigText(p.rig), pose = { x: 1, y: 0, z: 1, yaw: 5, pitch: 90, roll: 0 };
  p.book.move(p.rig, 'bar1', pose); p.book.move(p.rig, 'bar1', { ...pose, x: 2 });
  p.press(UNDO, 'BODY'); assert.equal(p.rig.fixtures[0].x, 2);
  assert.equal(rigText(p.book.giveUp()!), was);
  p.rig = defaultRig(); assert.equal(p.book.drop(p.rig), false);
  assert.equal(p.book.next(true), undefined);
  for (const id of ['bar1', 'booth', 'audience']) { p.book.move(p.rig, id, pose); p.book.move(p.rig, id, { ...pose, z: 2 }); assert.equal(p.book.drop(p.rig), true); }
  for (let i = 0; i < 3; i++) p.press(UNDO, 'BODY');
  assert.equal(rigText(p.rig), was);
});
