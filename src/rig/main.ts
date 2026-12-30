// The rig room, /live/rig/: a picture of the round room in which one drags the lights to where they stand, and saves that.
// The rig (rig.ts) is the one thing that is true; the picture (room.ts) and the panel beside it are drawn from it after
// every change, and every change goes through change().

import { Ceiling, ceilingLine, parseCeiling, unplaced, zoneColours } from './ceiling';
import { DARK, Identify, lampColour, lightsOf, mean, screenColour, Values, whiteOf } from './dmx';
import { Room, View } from './room';
import { another, Booth, bringIn, defaultRig, Fixture, isAddress, Kind, merge, outside, parseRig, Rig, rigText } from './rig';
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
  picked: function (id) { typed(); chosen = id; panel(); },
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

/** Takes in a number that is still being typed, for the light it was typed for. */
function typed(): void { const a = document.activeElement; if (a instanceof HTMLInputElement) a.blur(); }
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
  box.addEventListener('keydown', function (e) { if (e.key === 'Enter') box.blur(); }); // so that the keys are the room's again
  box.addEventListener('wheel', function () { box.blur(); }, { passive: true }); // the wheel is for the panel, not for the number under it
  numbers.push({ box, now });
  l.append(box);
  return l;
}
function button(text: string, press: () => void): HTMLButtonElement { const b = make('button', text); b.addEventListener('click', press); return b; }

/** A light's line in the list. */
function row(id: string): HTMLElement {
  const tr = make('tr'), dot = make('span'), first = make('td');
  tr.dataset.id = dot.dataset.light = id;
  dot.className = 'dot';
  first.append(dot);
  tr.append(first, make('td'), make('td'), make('td'));
  tr.addEventListener('click', function () { room.pick(id); });
  return tr;
}
/** Everything beside the picture, from the rig as it is now. */
function panel(): void {
  const list = el('list'), one = el('one');
  // A row stays the same element as long as its light is there: one that is replaced under the pointer cannot be clicked.
  const rows = new Map(Array.from(list.children, function (r): [string, Element] { return [(r as HTMLElement).dataset.id!, r]; }));
  const now = rig.fixtures.map(function (f) {
    const tr = rows.get(f.id) || row(f.id);
    [f.id, String(f.address), f.profile].forEach(function (t, i) { const td = tr.children[i + 1]; if (td.textContent !== t) td.textContent = t; });
    tr.classList.toggle('on', f.id === chosen);
    return tr;
  });
  if (now.length !== list.children.length || now.some(function (r, i) { return list.children[i] !== r; })) list.replaceChildren(...now);
  const out = outside(rig);
  el('outside').hidden = !out.length;
  el('outside-who').textContent = out.slice(0, 4).join(', ') + (out.length > 4 ? ' and ' + (out.length - 4) + ' more' : '') + (out.length > 1 ? ' stand' : ' stands') + ' outside the wall or over the ceiling. Is the size right?';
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
  // Of this light, whichever one is picked by the time a number is taken in.
  const own = function (): Fixture | undefined { return rig.fixtures.find(function (f) { return f.id === id; }); };
  const place = make('div'), wire = make('div'), row = make('div'), which = make('label', 'Profile'), select = make('select');
  const note = make('p'); note.className = 'note';
  place.className = 'fields'; wire.className = 'fields two'; row.className = 'row';
  place.append(number('Left / right', own, 'x', 0.05), number('Height', own, 'y', 0.05, 0), number('Back / front', own, 'z', 0.05),
    number('Turned', own, 'yaw', 5), number('Tipped up', own, 'pitch', 5), number('Rolled', own, 'roll', 5));
  if (own()!.kind === 'bigbar') place.append(number('Length', own as () => { length: number }, 'length', 0.1, 0.1, 20));
  select.id = 'profile';
  select.addEventListener('change', function () { change(function () { own()!.profile = select.value; }); });
  which.append(select);
  wire.append(number('DMX address', own, 'address', 1, 1, 512), which);
  if (store && store.line) {
    const f = own()!, ask = button('Light the real one', answer), known = whiteOf(f, rig.profiles[f.profile]) !== null;
    ask.title = 'I'; ask.disabled = !known || !store.mayLight;
    row.append(ask);
    if (!store.mayLight) note.textContent = 'The real one cannot be lit from here: the show is running the lights.';
    else if (!known) note.textContent = 'The real one cannot be lit from here yet: profile ' + f.profile + ' does not say which channels are its colours.';
  }
  row.append(button('Put on the floor', function () { change(function () { own()!.y = 0; }); }), button('Remove', remove));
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
/** The page says that it cannot be read. */
let unread = false;
/** One look or save after the other: a look that was already on its way when a rig was saved must not bring the old one back. */
let turn: Promise<void> = Promise.resolve();
function inTurn(what: () => Promise<void>): Promise<void> { const p = turn.then(what); turn = p.catch(function () { /* said by whoever asked */ }); return p; }
/** Looks whether what is kept has changed, by another hand than this page's (a second tab, a program, an editor), and takes that in: what was changed here and is not saved yet stays, down to a single number, and all else is as it is there. What can be undone keeps it too. */
async function look(): Promise<void> {
  const text = await store!.read();
  if (text === null || text === seen || dragged) return;
  seen = text;
  const there = parseRig(text), base = saved ? parseRig(saved) : defaultRig();
  rig = merge(base, rig, there);
  before = before.map(function (t) { return rigText(merge(base, parseRig(t), there)); });
  saved = rigText(there);
  if (unread) { unread = false; say(''); }
  room.show(rig);
  panel();
}
function save(): void { typed(); if (store) inTurn(write); }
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
/** The ceiling as its file has it, whether it is shown, and that file's text. */
let ceiling: Ceiling | null = null;
let overhead = true;
let ceilingText: string | null = null;
function shine(): void {
  if (!store || !store.line) return;
  const lights = lightsOf(rig, values), zones = ceiling ? zoneColours(ceiling, unheard() ? {} : values) : new Map();
  room.shine(lights, zones);
  document.querySelectorAll<HTMLElement>('#strip span').forEach(function (s) { s.style.setProperty('--now', 'rgb(' + lampColour(zones.get(s.dataset.zone!) || DARK.sections[0]).map(function (v) { return Math.round(255 * v); }).join(',') + ')'); });
  document.querySelectorAll<HTMLElement>('.dot').forEach(function (dot) {
    const l = lights.get(dot.dataset.light!) || DARK, n = l.sections.length;
    dot.style.background = !screenColour(mean(l)) ? '' : 'linear-gradient(90deg,' + l.sections.map(function (c, i) { return (screenColour(c) || '#000') + ' ' + 100 * i / n + '% ' + 100 * (i + 1) / n + '%'; }).join(',') + ')';
  });
}
/** Draws the ceiling: its lights in the room, and beside the picture a strip with the zones that have no place in it yet. */
function hang(): void {
  const shown = overhead ? ceiling : null, strip = shown ? unplaced(shown) : [];
  room.hang(shown);
  el('strip').replaceChildren(...strip.map(function (z) { const s = make('span', z.id); s.dataset.zone = z.id; return s; }));
  el('strip').hidden = !strip.length;
  el('overhead').hidden = !ceiling;
  el('overhead').setAttribute('aria-pressed', String(overhead));
  shine();
}
/** Looks every two seconds whether the ceiling file has changed. */
async function watch(): Promise<void> {
  try {
    const text = await store!.ceiling();
    if (text !== ceilingText) {
      ceilingText = text; ceiling = null;
      let line = NO_CEILING + '.';
      if (text !== null) try { ceiling = parseCeiling(text); line = ceilingLine(ceiling); } catch (e) { line = NO_CEILING + ', its file is refused: ' + why(e) + '.'; }
      el('ceiling').textContent = line;
      hang();
    }
  } catch (e) { /* the server is gone: follow() says so */ }
  setTimeout(watch, 2000);
}
const NO_CEILING = 'There is no ceiling map';
/** The line has not been read for so long that the page says so. */
function unheard(): boolean { return lost > 0 && Date.now() - lost > 2000; }
/** Reads the line ten times a second, for as long as the page is open. */
async function follow(): Promise<void> {
  try {
    const now = await store!.line!.read();
    const back = lost > 0;
    if (back) { lost = 0; el('line').hidden = true; }
    if (back || JSON.stringify(now) !== JSON.stringify(values)) { values = now; shine(); }
  } catch (e) {
    lost = lost || Date.now();
    if (unheard() && el('line').hidden) { el('line').textContent = 'The lights are not shown live: ' + why(e); el('line').hidden = false; shine(); }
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
el('overhead').addEventListener('click', function () { overhead = !overhead; hang(); });
el('undo').addEventListener('click', undo);
el('bring-in').addEventListener('click', function () { change(function () { bringIn(rig); }); });
el('save').addEventListener('click', save);
el('export').addEventListener('click', download);
el('import').addEventListener('click', function () { el('file').click(); });
el('file').addEventListener('change', function () { const i = el<HTMLInputElement>('file'); if (i.files && i.files[0]) take(i.files[0]); i.value = ''; });
el('add-bar').addEventListener('click', function () { add('bar'); });
el('add-head').addEventListener('click', function () { add('head'); });
el('add-bigbar').addEventListener('click', function () { add('bigbar'); });
window.addEventListener('keydown', function (e) {
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
  if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); return; }
  if ((e.metaKey || e.ctrlKey) && e.key === 'z') {
    // In a box it takes back what is being typed there; else the last change. (The browser's own would show one number and keep another.)
    const n = numbers.find(function (x) { return x.box === e.target; });
    e.preventDefault();
    if (n && n.box.value !== String(n.now())) n.box.value = String(n.now()); else undo();
    return;
  }
  if (typing) return;
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'm') mode('translate');
  else if (e.key === 't') mode('rotate');
  else if (e.key === 'i') answer();
  else if (e.key === 'Escape') room.pick(null);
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
  try { await inTurn(look); } catch (e) { unread = true; say('The saved rig cannot be read: ' + why(e) + '. This is the one a new room starts with; Save keeps the old file beside it.'); }
  panel();
  watch();
  setInterval(function () { inTurn(look).catch(function () { /* half written, or gone: the next look */ }); }, 2000);
  if (!store.line) return;
  if (store.mayLight) identify = new Identify(store.line, 3000, function (e) { say(e === null ? '' : 'The light may still be lit (' + why(e) + '). Trying again until it is put back.'); });
  window.addEventListener('pagehide', function () { if (identify) identify.leave(values); });
  follow();
})();
