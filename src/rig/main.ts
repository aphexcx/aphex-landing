// The rig room, /live/rig/: a picture of the round room in which one drags the lights to where they stand, and saves that.
// The rig (rig.ts) is the one thing that is true; the picture (room.ts) and the panel beside it are drawn from it after
// every change, and every change goes through change().

import { Room, View } from './room';
import { another, Booth, defaultRig, Fixture, isAddress, Kind, parseRig, Rig, rigText } from './rig';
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
    change(function () { o[key] = v as typeof o[K]; });
  });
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
  if (one.dataset.id !== (f ? f.id : '')) {
    one.dataset.id = f ? f.id : '';
    one.hidden = !f;
    numbers = numbers.filter(function (n) { return !one.contains(n.box); });
    one.replaceChildren(...(f ? fields(f.id) : []));
  }
  if (f) el<HTMLSelectElement>('profile').replaceChildren(...Object.keys(rig.profiles).concat(f.profile in rig.profiles ? [] : f.profile).map(function (p) { return new Option(p, p, false, p === f.profile); }));
  numbers.forEach(function (n) { const v = String(n.now()); if (n.box.value !== v) n.box.value = v; });
  state();
}

function light(): Fixture | undefined { return rig.fixtures.find(function (f) { return f.id === chosen; }); }
/** What can be typed about the light that is picked. */
function fields(id: string): HTMLElement[] {
  const place = make('div'), wire = make('div'), row = make('div'), which = make('label', 'Profile'), select = make('select');
  place.className = 'fields'; wire.className = 'fields two'; row.className = 'row';
  place.append(number('Left / right', light, 'x', 0.05), number('Height', light, 'y', 0.05, 0), number('Back / front', light, 'z', 0.05),
    number('Turned', light, 'yaw', 5), number('Tipped up', light, 'pitch', 5), number('Rolled', light, 'roll', 5));
  select.id = 'profile';
  select.addEventListener('change', function () { change(function () { light()!.profile = select.value; }); });
  which.append(select);
  wire.append(number('DMX address', light, 'address', 1, 1, 512), which);
  row.append(button('Put on the floor', function () { change(function () { light()!.y = 0; }); }), button('Remove', remove));
  return [make('h2', id), place, wire, row];
}

function remove(): void {
  if (!rig.fixtures.some(function (f) { return f.id === chosen; })) return;
  change(function () { rig.fixtures = rig.fixtures.filter(function (f) { return f.id !== chosen; }); });
}
function add(kind: Kind): void {
  const f = another(rig, kind);
  change(function () { rig.fixtures.push(f); });
  room.pick(f.id);
}

async function save(): Promise<void> {
  if (!store) return;
  const text = rigText(rig);
  try { await store.write(text); saved = text; say(''); } catch (e) { say('Not saved: ' + why(e) + '. The rig is still here: press Save again, or Export it.'); }
  state();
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
window.addEventListener('keydown', function (e) {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
  if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); if (typing) (e.target as HTMLElement).blur(); save(); return; }
  if (typing) return;
  if ((e.metaKey || e.ctrlKey) && e.key === 'z') { e.preventDefault(); undo(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'm') mode('translate');
  else if (e.key === 't') mode('rotate');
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
  const at = await findStore(function (text) { try { parseRig(text); return false; } catch (e) { return true; } });
  try {
    const text = await at.read();
    if (text !== null) { rig = parseRig(text); saved = rigText(rig); room.show(rig); }
  } catch (e) { say('The saved rig cannot be read: ' + why(e) + '. This is the one a new room starts with; Save keeps the old file beside it.'); }
  store = at;
  panel();
})();
