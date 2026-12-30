// The rig room, /live/rig/: a picture of the round room in which one drags the lights to where they stand, and saves that.
// The rig (rig.ts) is the one thing that is true; the picture (room.ts) and the panel beside it are drawn from it after
// every change, and every change goes through change().

import { DARK, Identify, lightsOf, mean, screenColour, Values, whiteOf } from './dmx';
import { Room, View } from './room';
import { another, Booth, defaultRig, Fixture, isAddress, keepIn, Kind, parseRig, Rig, rigText } from './rig';
import { findStore, Store } from './store';

function el<T extends HTMLElement>(id: string): T { return document.getElementById(id) as T; }
function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = ''): HTMLElementTagNameMap[K] { const e = document.createElement(tag); e.textContent = text; return e; }

let rig: Rig = defaultRig();
let store: Store | null = null;
/** The rig as it was last saved, and as it was before each change. */
let saved = '';
let before: string[] = [];
let chosen: string | null = null;
let dragged = '';

const room = new Room(el<HTMLCanvasElement>('room'), {
  picked: function (id) { chosen = id; panel(); },
  moved: function (id, pose) {
    if (!dragged) dragged = rigText(rig);
    if (id === 'booth') Object.assign(rig.booth, { x: pose.x, z: pose.z, yaw: pose.yaw });
    else if (id === 'audience') Object.assign(rig.audience, { x: pose.x, z: pose.z });
    else Object.assign(rig.fixtures.find(function (f) { return f.id === id; })!, pose);
    room.show(rig);
    panel();
  },
  dropped: function () { if (dragged) remember(dragged); dragged = ''; },
});

function remember(was: string): void {
  if (was !== rigText(rig)) before = before.concat(was).slice(-200);
  state();
}
/** Every change that is not a drag: it can be undone, and everything is drawn again. */
function change(how: () => void): void {
  const was = rigText(rig);
  how();
  room.show(rig);
  remember(was);
  panel();
}
function undo(): void {
  const was = before.pop();
  if (was === undefined) return;
  rig = parseRig(was);
  room.show(rig);
  if (chosen !== null) room.pick(chosen);
  panel();
}

function say(what: string): void { el('trouble').textContent = what; el('trouble').hidden = !what; }
function why(e: unknown): string { return e instanceof Error ? e.message : String(e); }
function state(): void {
  const fresh = rigText(rig) !== saved, s = el('state');
  s.textContent = !store ? '' : fresh ? (saved ? 'Changes not saved' : 'Not saved yet') : 'Saved ' + store.where;
  s.classList.toggle('new', fresh);
  el<HTMLButtonElement>('undo').disabled = !before.length;
}

/** The numbers beside the picture: each is written again from the rig after every change, and stays in its place. */
let numbers: Array<{ box: HTMLInputElement; now: () => number | undefined }> = [];
/** A labelled number of the rig (`of` finds the thing it belongs to), which changes it when it is typed. */
function number<K extends string>(label: string, of: () => { [k in K]: number } | undefined, key: K, step: number, min = -Infinity, max = Infinity): HTMLLabelElement {
  const l = make('label', label), box = make('input');
  const now = function (): number | undefined { const o = of(); return o && o[key]; };
  box.type = 'number'; box.step = String(step);
  if (isFinite(min)) box.min = String(min);
  if (isFinite(max)) box.max = String(max);
  box.value = String(now());
  box.addEventListener('change', function () {
    const v = box.valueAsNumber, o = of();
    if (!o || !isFinite(v) || v < min || v > max || key === 'address' && !isAddress(v)) { box.value = String(now()); return; }
    const was = rig.room.radius;
    change(function () { o[key] = v as typeof o[K]; keepIn(rig, was); });
  });
  box.addEventListener('keydown', function (e) { if (e.key === 'Enter') box.blur(); }); // so that the keys are the room's again
  numbers.push({ box, now });
  l.append(box);
  return l;
}
function button(text: string, press: () => void): HTMLButtonElement { const b = make('button', text); b.addEventListener('click', press); return b; }

/** Everything beside the picture, from the rig as it is now. */
function panel(): void {
  const list = el('list'), one = el('one');
  list.replaceChildren(...rig.fixtures.map(function (f) {
    const tr = make('tr'), dot = make('span');
    dot.className = 'dot'; dot.dataset.light = f.id;
    const first = make('td'); first.append(dot);
    tr.append(first, make('td', f.id), make('td', String(f.address)), make('td', f.profile));
    tr.classList.toggle('on', f.id === chosen);
    tr.addEventListener('click', function () { room.pick(f.id); });
    return tr;
  }));
  const f = light();
  const which = f ? f.id + ' ' + (whiteOf(f, rig.profiles[f.profile]) !== null) + ' ' + !!store : '';
  if (one.dataset.of !== which) {
    one.dataset.of = which;
    one.hidden = !f;
    numbers = numbers.filter(function (n) { return !one.contains(n.box); });
    one.replaceChildren(...(f ? fields(f.id) : []));
  }
  if (f) el<HTMLSelectElement>('profile').replaceChildren(...Object.keys(rig.profiles).concat(f.profile in rig.profiles ? [] : f.profile).map(function (p) { return new Option(p, p, false, p === f.profile); }));
  shine();
  numbers.forEach(function (n) { const v = String(n.now()); if (n.box.value !== v) n.box.value = v; });
  state();
}

function light(): Fixture | undefined { return rig.fixtures.find(function (f) { return f.id === chosen; }); }
/** What can be typed about the light that is picked. */
function fields(id: string): HTMLElement[] {
  const place = make('div'), wire = make('div'), row = make('div'), which = make('label', 'Profile'), select = make('select');
  const note = make('p'); note.className = 'note';
  place.className = 'fields'; wire.className = 'fields two'; row.className = 'row';
  place.append(number('Left / right', light, 'x', 0.05), number('Height', light, 'y', 0.05, 0), number('Back / front', light, 'z', 0.05),
    number('Turned', light, 'yaw', 5), number('Tipped up', light, 'pitch', 5), number('Rolled', light, 'roll', 5));
  if (light()!.kind === 'bigbar') place.append(number('Length', light as () => { length: number }, 'length', 0.1, 0.1, 20));
  select.id = 'profile';
  select.addEventListener('change', function () { change(function () { light()!.profile = select.value; }); });
  which.append(select);
  wire.append(number('DMX address', light, 'address', 1, 1, 512), which);
  if (store && store.line) {
    const f = light()!, ask = button('Light the real one', answer), known = whiteOf(f, rig.profiles[f.profile]) !== null;
    ask.title = 'I'; ask.disabled = !known;
    row.append(ask);
    if (!known) note.textContent = 'The real one cannot be lit from here yet: profile ' + f.profile + ' does not say which channels are its colours.';
  }
  row.append(button('Put on the floor', function () { change(function () { light()!.y = 0; }); }), button('Remove', remove));
  return [make('h2', id), place, wire, row, note];
}

function remove(): void {
  if (!rig.fixtures.some(function (f) { return f.id === chosen; })) return;
  change(function () { rig.fixtures = rig.fixtures.filter(function (f) { return f.id !== chosen; }); });
}
function add(kind: Kind): void {
  let id = '';
  change(function () { id = another(rig, kind).id; });
  room.pick(id);
}

/** The text last read from the store, or written to it. */
let seen: string | null = null;
/** One look or save after the other: a look that was already on its way when a rig was saved must not bring the old one back. */
let turn: Promise<void> = Promise.resolve();
function inTurn(what: () => Promise<void>): Promise<void> { const p = turn.then(what); turn = p.catch(function () { /* said by whoever asked */ }); return p; }
/** Looks whether what is kept has changed, by another hand than this page's. With nothing unsaved here the page takes it whole; else it takes the profiles, whose channels this page does not edit, and keeps what was done here. */
async function look(): Promise<void> {
  const text = await store!.read();
  if (text === null || text === seen || dragged) return;
  seen = text;
  const there = parseRig(text);
  if (rigText(rig) === saved || !saved && !before.length) { rig = there; before = []; } else {
    const profiled = function (r: Rig): Rig { return Object.assign(r, { profiles: Object.assign({}, r.profiles, there.profiles) }); };
    rig = profiled(rig);
    before = before.map(function (t) { return rigText(profiled(parseRig(t))); });
  }
  saved = rigText(there);
  room.show(rig);
  panel();
}
function save(): void { if (store) inTurn(write); }
async function write(): Promise<void> {
  try { await look(); } catch (e) { /* what cannot be read is kept beside the new one */ }
  const text = rigText(rig);
  try { await store!.write(text); saved = seen = text; say(''); } catch (e) { say('Not saved: ' + why(e) + '. The rig is still here: press Save again, or Export it.'); }
  state();
}

/** What is on the DMX line now, and since when it could not be read. */
let values: Values = {};
let lost = 0;
let identify: Identify | null = null;
function shine(): void {
  if (!store || !store.line) return;
  const lights = lightsOf(rig, values);
  room.shine(lights);
  document.querySelectorAll<HTMLElement>('.dot').forEach(function (dot) {
    const l = lights.get(dot.dataset.light!) || DARK, n = l.sections.length;
    dot.style.background = !screenColour(mean(l)) ? '' : 'linear-gradient(90deg,' + l.sections.map(function (c, i) { return (screenColour(c) || '#000') + ' ' + 100 * i / n + '% ' + 100 * (i + 1) / n + '%'; }).join(',') + ')';
  });
}
/** Reads the line ten times a second, for as long as the page is open. */
async function follow(): Promise<void> {
  try {
    const now = await store!.line!.read();
    if (lost) { lost = 0; el('line').hidden = true; }
    if (JSON.stringify(now) !== JSON.stringify(values)) { values = now; shine(); }
  } catch (e) {
    lost = lost || Date.now();
    if (Date.now() - lost > 2000) { el('line').textContent = 'The lights are not shown live: ' + why(e); el('line').hidden = false; }
  }
  setTimeout(follow, 100);
}
function answer(): void {
  const f = light(), set = f && whiteOf(f, rig.profiles[f.profile]);
  if (!identify || !set) return;
  identify.start(set).then(function () { say(''); }, function (e) { say('The light was not lit: ' + why(e)); });
}

function download(): void {
  const a = make('a'), url = URL.createObjectURL(new Blob([rigText(rig)], { type: 'application/json' }));
  a.href = url; a.download = 'rig.json'; a.click();
  setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
}
async function take(file: File): Promise<void> {
  try {
    const next = parseRig(await file.text());
    change(function () { rig = next; });
    say('');
  } catch (e) { say(file.name + ' was not taken in: ' + why(e) + '. The rig is as it was.'); }
}

function mode(m: 'translate' | 'rotate'): void {
  room.setMode(m);
  el('move').setAttribute('aria-pressed', String(m === 'translate'));
  el('turn').setAttribute('aria-pressed', String(m === 'rotate'));
}

el('move').addEventListener('click', function () { mode('translate'); });
el('turn').addEventListener('click', function () { mode('rotate'); });
(['above', 'top', 'crowd'] as View[]).forEach(function (v) { el(v).addEventListener('click', function () { room.look(v); }); });
el('undo').addEventListener('click', undo);
el('save').addEventListener('click', save);
el('export').addEventListener('click', download);
el('import').addEventListener('click', function () { el('file').click(); });
el('file').addEventListener('change', function () { const i = el<HTMLInputElement>('file'); if (i.files && i.files[0]) take(i.files[0]); i.value = ''; });
el('add-bar').addEventListener('click', function () { add('bar'); });
el('add-head').addEventListener('click', function () { add('head'); });
el('add-bigbar').addEventListener('click', function () { add('bigbar'); });
window.addEventListener('keydown', function (e) {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
  if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (typing) (e.target as HTMLElement).blur(); save(); return; }
  if (typing) return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); undo(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'm') mode('translate');
  else if (e.key === 't') mode('rotate');
  else if (e.key === 'i') answer();
  else if (e.key === 'Escape') room.pick(null);
  else if (e.key === 'Delete' || e.key === 'Backspace') remove();
});
window.addEventListener('beforeunload', function (e) { if (saved && rigText(rig) !== saved || !saved && before.length) e.preventDefault(); });

el('size').append(number('Radius', function () { return rig.room; }, 'radius', 0.1, 1, 50), number('Ceiling', function () { return rig.room; }, 'height', 0.1, 1, 30));
const booth = function (): Booth { return rig.booth; }, crowd = function (): Rig['audience'] { return rig.audience; };
el('booth').append(number('Left / right', booth, 'x', 0.05), number('Back / front', booth, 'z', 0.05), number('Turned', booth, 'yaw', 5),
  number('Width', booth, 'width', 0.1, 0.2), number('Depth', booth, 'depth', 0.1, 0.2), number('Height', booth, 'height', 0.05, 0.1));
el('audience').append(number('Left / right', crowd, 'x', 0.05), number('Back / front', crowd, 'z', 0.05));

room.show(rig);
panel();
(async function () {
  store = await findStore(function (text) { try { parseRig(text); return false; } catch (e) { return true; } });
  try { await inTurn(look); } catch (e) { say('The saved rig cannot be read: ' + why(e) + '. This is the one a new room starts with; Save keeps the old file beside it.'); }
  panel();
  setInterval(function () { inTurn(look).catch(function () { /* half written, or gone: the next look */ }); }, 2000);
  if (!store.line) return;
  identify = new Identify(store.line, 3000, function (e) { say(e === null ? '' : 'The light may still be lit (' + why(e) + '). Trying again until it is put back.'); });
  window.addEventListener('pagehide', function () { identify!.leave(values); });
  follow();
})();
