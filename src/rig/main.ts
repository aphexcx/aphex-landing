// The rig room, /live/rig/: a picture of the round room in which one drags the lights to where they stand, and saves that.
// The rig (rig.ts) is the one thing that is true; the picture (room.ts) and the panel beside it are drawn from it after
// every change, and every change goes through change().

import { Book } from './book';
import { Ceiling, ceilingLine, fingerprint, parseCeiling, unplaced, zoneColours } from './ceiling';
import { alike, DARK, follow, Identify, idle, lampColour, lightsOf, mean, screenColour, Values, whiteOf } from './dmx';
import { command } from './keys';
import { Room, View } from './room';
import { another, Booth, bringIn, defaultRig, Fixture, isAddress, Kind, merge, outside, parseRig, Rig, rigText } from './rig';
import { findStore, Store } from './store';
import { bridgeOf } from '../bridge';

function el<T extends HTMLElement>(id: string): T { return document.getElementById(id) as T; }
/** One of the page's icons (its <symbol>s: Lucide's). */
function icon(name: string): SVGSVGElement {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), u = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  s.classList.add('icon'); s.setAttribute('aria-hidden', 'true');
  u.setAttribute('href', '#i-' + name); s.append(u);
  return s;
}
/** What stands in the room beside the lights. */
const NAMES: { [id: string]: string } = { booth: 'DJ Booth', audience: 'Crowd', room: 'Room' };
const ICONS: { [what: string]: string } = { bar: 'rectangle-horizontal', bigbar: 'rectangle-horizontal', head: 'spotlight', stick: 'rectangle-vertical', booth: 'disc-3', audience: 'users', room: 'circle-dashed' };
function make<K extends keyof HTMLElementTagNameMap>(tag: K, text = ''): HTMLElementTagNameMap[K] { const e = document.createElement(tag); e.textContent = text; return e; }

let rig: Rig = defaultRig();
let store: Store | null = null;
/** The rig as it was last saved, and what can be taken back. */
let saved = '';
const book = new Book();
/** What the last change did, when that is worth a word. */
let told = '';
let chosen: string | null = null;

const room = new Room(el<HTMLCanvasElement>('room'), {
  picked: function (id) {
    typed(); chosen = id; panel();
    const line = document.querySelector('tr[aria-selected=true]');
    if (line && id !== null) line.scrollIntoView({ block: 'nearest' });
  },
  moved: function (id, pose) { book.move(rig, id, pose); room.show(rig); panel(); },
  dropped: function () { if (book.drop(rig)) noted(); },
});

/** Takes in a number that is still being typed, for the light it was typed for. `stay`: and leaves one in its field. False when the number was refused. */
function typed(stay = false): boolean {
  const a = document.activeElement;
  if (!(a instanceof HTMLInputElement)) return true;
  const l = a.parentElement!;
  delete l.dataset.refused;
  a.blur();
  if (stay) a.focus();
  return !l.dataset.refused;
}
/** A change is in the book: what goes with that. */
function noted(tell = ''): void {
  told = tell;
  steps();
  if (el('trouble').dataset.passing === 'true') say('');
  state();
}
/** Every change that is not a drag: it can be undone, and everything is drawn again. `tell`: what to say of it. */
function change(how: () => void, tell = ''): void {
  const was = rigText(rig);
  how();
  room.show(rig);
  if (book.changed(was, rig)) noted(tell);
  panel();
}
/** One step back, or on again. */
function step(back: boolean): void {
  const to = book.step(back, rig);
  if (!to) return;
  rig = to;
  told = '';
  room.show(rig);
  if (chosen !== null) room.pick(chosen);
  steps();
  panel();
}
/** What is not the same in these two rigs, in a word or two. */
function between(a: string, b: string): string {
  const x = parseRig(a), y = parseRig(b), had = new Map(x.fixtures.map(function (f): [string, string] { return [f.id, JSON.stringify(f)]; }));
  const names = y.fixtures.filter(function (f) { const same = had.get(f.id) === JSON.stringify(f); had.delete(f.id); return !same; }).map(function (f) { return f.id; }).concat(Array.from(had.keys()));
  (['booth', 'audience', 'room'] as const).forEach(function (k) { if (JSON.stringify(x[k]) !== JSON.stringify(y[k])) names.push(NAMES[k]); });
  return names.length > 2 ? names.length + ' changes' : names.join(' and ');
}
/** The two buttons say what they would take back and do again. */
function steps(): void {
  ([['undo', 'Undo'], ['redo', 'Redo']]).forEach(function (s) {
    const b = el<HTMLButtonElement>(s[0]), last = book.next(s[0] === 'undo'), what = last === undefined ? '' : ': ' + between(last, rigText(rig));
    b.disabled = last === undefined;
    b.dataset.tip = s[1] + what;
    b.setAttribute('aria-label', s[1] + what);
  });
}

/** Says what went wrong, until it is right, closed, or, when it is `passing`, something else is done. */
function say(what: string, passing = false): void { el('trouble-what').textContent = what; el('trouble').hidden = !what; el('trouble').dataset.passing = String(passing); }
function why(e: unknown): string { return e instanceof Error ? e.message : String(e); }
function state(): void {
  const fresh = rigText(rig) !== saved, s = el('state');
  s.replaceChildren(...(!store ? [] : [icon(fresh ? 'circle-dashed' : 'check'), make('span', (told ? told + ' ' : '') + (fresh ? saved ? 'Changes not saved' : 'Not saved yet' : 'Saved ' + store.where))]));
  s.classList.toggle('new', fresh);
}

/** The numbers beside the picture: each is written again from the rig after every change, and stays in its place. */
let numbers: Array<{ box: HTMLInputElement; now: () => number | undefined }> = [];
/** A labelled number of the rig (`of` finds the thing it belongs to), which changes it when it is typed. */
function number<K extends string>(label: string, of: () => { [k in K]: number } | undefined, key: K, how: { unit?: string; step: number; min?: number; max?: number }): HTMLLabelElement {
  const l = make('label', label), box = make('input'), min = how.min === undefined ? -Infinity : how.min, max = how.max === undefined ? Infinity : how.max;
  const now = function (): number | undefined { const o = of(); return o && o[key]; };
  if (how.unit) l.dataset.unit = how.unit;
  box.type = 'number'; box.step = String(how.step);
  if (isFinite(min)) box.min = String(min);
  if (isFinite(max)) box.max = String(max);
  box.value = String(now());
  box.addEventListener('change', function () {
    const v = box.valueAsNumber, o = of();
    if (!o || !isFinite(v) || v < min || v > max || key === 'address' && !isAddress(v)) {
      box.value = String(now());
      told = label + (isFinite(max) ? ' goes from ' + min + ' to ' + max : isFinite(min) ? ' is ' + min + ' or more' : ' is a number') + '.';
      l.dataset.refused = told;
      state();
      return;
    }
    change(function () { o[key] = v as typeof o[K]; });
  });
  // As everywhere on a Mac: Return takes the number in and leaves it marked, for the next one; Escape takes back what is typed and leaves.
  box.addEventListener('keydown', function (e) {
    if (e.key === 'Escape') { box.value = String(now()); box.blur(); e.stopPropagation(); }
    if (e.key === 'Enter') setTimeout(function () { box.select(); });
  });
  box.addEventListener('focus', function () { box.select(); });
  box.addEventListener('wheel', function (e) { if (document.activeElement === box) e.preventDefault(); }, { passive: false }); // it would turn the number
  // The browser's own undo reaches back into a field one has left: that one goes on showing what the rig has.
  box.addEventListener('input', function () { delete l.dataset.refused; if (document.activeElement !== box) box.value = String(now()); });
  numbers.push({ box, now });
  l.append(box);
  return l;
}
/** A button made here: with words, or an icon that has its name in a tip. */
function button(name: string, press: () => void, look: { icon: string; key?: string; words?: boolean; kind?: string }): HTMLButtonElement {
  const b = make('button');
  b.append(icon(look.icon));
  if (look.words) b.append(name); else { b.dataset.tip = name; b.classList.add('only', 'beside'); }
  if (look.key) b.dataset.key = look.key;
  if (look.kind) b.classList.add(...look.kind.split(' '));
  b.setAttribute('aria-label', name);
  b.addEventListener('click', press);
  return b;
}

/** Picks what this line stands for. The room is what there is when nothing in it is picked. */
function choose(id: string): void { room.pick(id === 'room' ? null : id); }
/** A line in the list: a light, the booth, the crowd or the room. */
function row(id: string): HTMLElement {
  const tr = make('tr'), first = make('td'), dot = make('span');
  tr.dataset.id = dot.dataset.light = id;
  dot.className = 'dot';
  first.append(NAMES[id] ? icon(ICONS[id]) : dot);
  tr.append(first, make('td'), make('td'), make('td'));
  tr.addEventListener('click', function () { choose(id); });
  return tr;
}
/** Makes these the lines of this part of the list. One stays the same element as long as its thing is there: a line that is replaced under the pointer cannot be clicked. */
function lines(list: HTMLElement, all: Array<[string, string, string, string]>): void {
  const rows = new Map(Array.from(list.children, function (r): [string, HTMLElement] { return [(r as HTMLElement).dataset.id!, r as HTMLElement]; }));
  const now = all.map(function (t) {
    const tr = rows.get(t[0]) || row(t[0]);
    t.slice(1).forEach(function (text, i) { const td = tr.children[i + 1]; if (td.textContent !== text) td.textContent = text; });
    tr.setAttribute('aria-selected', String(t[0] === (chosen || 'room')));
    tr.tabIndex = t[0] === (chosen || 'room') ? 0 : -1;
    return tr;
  });
  if (now.length !== list.children.length || now.some(function (r, i) { return list.children[i] !== r; })) list.replaceChildren(...now);
}
/** With the arrow keys from line to line. */
function along(e: KeyboardEvent): void {
  const d = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0, all = Array.from(document.querySelectorAll<HTMLElement>('tbody tr')), i = all.indexOf(e.target as HTMLElement);
  if (i < 0 || !d && e.key !== 'Enter' && e.key !== ' ') return;
  e.preventDefault();
  const to = all[Math.min(all.length - 1, Math.max(0, i + d))];
  choose(to.dataset.id!);
  to.focus();
}
/** Everything beside the picture, from the rig as it is now. */
function panel(): void {
  const one = el('one');
  document.querySelectorAll<HTMLElement>('[data-refused]').forEach(function (l) { delete l.dataset.refused; });
  lines(el('list'), rig.fixtures.map(function (f): [string, string, string, string] { return [f.id, f.id, String(f.address), f.profile]; }));
  lines(el('things'), [['booth', NAMES.booth, '', ''], ['audience', NAMES.audience, '', ''], ['room', NAMES.room, '', '']]);
  const out = outside(rig);
  el('outside').hidden = !out.length;
  el('outside-who').textContent = out.slice(0, 4).join(', ').replace(/^the /, 'The ') + (out.length > 4 ? ' and ' + (out.length - 4) + ' more' : '') + (out.length > 1 ? ' stand' : ' stands') + ' outside the wall or over the ceiling. Is the size right?';
  const f = light(), id = f ? f.id : chosen !== null && NAMES[chosen] ? chosen : 'room';
  const which = f ? id + ' ' + (whiteOf(f, rig.profiles[f.profile]) !== null) + ' ' + !!store : id;
  if (one.dataset.of !== which) {
    one.dataset.of = which;
    numbers = numbers.filter(function (n) { return !one.contains(n.box); });
    one.replaceChildren(...(f ? fields(id) : place(id)));
  }
  if (f) el<HTMLSelectElement>('profile').replaceChildren(...Object.keys(rig.profiles).concat(f.profile in rig.profiles ? [] : f.profile).map(function (p) { return new Option(p, p, false, p === f.profile); }));
  const floor = one.querySelector<HTMLButtonElement>('.floor');
  if (f && floor) floor.disabled = f.y === 0;
  const says = one.querySelector<HTMLElement>('.says');
  if (f && says) says.textContent = about(f);
  aside();
  shine();
  numbers.forEach(function (n) { const v = String(n.now()); if (n.box.value !== v) n.box.value = v; });
  state();
}

function light(): Fixture | undefined { return rig.fixtures.find(function (f) { return f.id === chosen; }); }
const METRES = { unit: 'm', step: 0.05 }, DEGREES = { unit: '°', step: 5 };
/** The head of what is picked: what it is, and what can be done with it. */
function head(kind: string, name: string, ...does: HTMLElement[]): HTMLElement { const h = make('div'); h.className = 'head'; h.append(icon(ICONS[kind]), make('h2', name), ...does); return h; }
function set(...all: HTMLElement[]): HTMLElement { const d = make('div'); d.className = 'fields'; d.append(...all); return d; }
function note(text: string): HTMLElement { const p = make('p', text); p.className = 'note'; return p; }
/** What can be typed about the booth, the crowd, or, when nothing is picked, the room. */
function place(id: string): HTMLElement[] {
  const booth = function (): Booth { return rig.booth; }, crowd = function (): Rig['audience'] { return rig.audience; }, size = { unit: 'm', step: 0.1, min: 0.2 };
  if (id === 'booth') return [head(id, NAMES[id]), set(number('Left / Right', booth, 'x', METRES), number('Back / Front', booth, 'z', METRES), number('Turned', booth, 'yaw', DEGREES),
    number('Width', booth, 'width', size), number('Depth', booth, 'depth', size), number('Height', booth, 'height', { unit: 'm', step: 0.05, min: 0.1 }))];
  if (id === 'audience') return [head(id, NAMES[id]), set(number('Left / Right', crowd, 'x', METRES), number('Back / Front', crowd, 'z', METRES)), note('Left and right are as seen from here, looking at the booth.')];
  return [head(id, NAMES[id]), set(number('Radius', function () { return rig.room; }, 'radius', { unit: 'm', step: 0.1, min: 1, max: 50 }), number('Ceiling Height', function () { return rig.room; }, 'height', { unit: 'm', step: 0.1, min: 1, max: 30 })),
    note('Drag a light, or its number, to where it stands. The green arrow lifts it; Turn (T) turns it.'), note('Drag beside it to look around, with Shift to slide, and scroll to come closer.')];
}
/** Why this one is a stick that the show does not play; '' for all others. */
function resting(f: Fixture): string { return idle(rig, f, ceiling ? ceiling.zones : []); }
/** The sticks that are not played, below the list. */
function aside(): void {
  const all = (rig.odd || []).map(function (o) { return o.why; }).concat(rig.fixtures.map(resting).filter(Boolean));
  el('aside').textContent = 'Not played: ' + all.join('; ') + '.';
  el('aside').hidden = !all.length;
}
/** What there is to say of a light beside its button. */
function about(f: Fixture): string {
  const same = rig.fixtures.filter(function (g) { return g !== f && alike(f, g); }).map(function (g) { return g.id; });
  return resting(f) ? 'Not played: see below the list.' : same.length ? 'Shows the same as ' + same.join(' and ') + '.' : !store || !store.line ? ''
    : !store.mayLight ? 'The show is running the lights.' : whiteOf(f, rig.profiles[f.profile]) === null ? 'Profile ' + f.profile + ' names no colours.' : 'White for 3 seconds (I)';
}
/** What can be typed about the light that is picked, and done with it. */
function fields(id: string): HTMLElement[] {
  // Of this light, whichever one is picked by the time a number is taken in.
  const own = function (): Fixture | undefined { return rig.fixtures.find(function (f) { return f.id === id; }); };
  const f = own()!, big = f.kind === 'bigbar', which = make('label', 'Profile'), select = make('select'), out: HTMLElement[] = [];
  select.id = 'profile';
  select.addEventListener('change', function () { change(function () { own()!.profile = select.value; }); });
  which.append(select);
  if (!big) which.className = 'two';
  out.push(head(f.kind, id, button('To Floor', function () { change(function () { own()!.y = 0; }); }, { icon: 'arrow-down-to-line', words: true, kind: 'plain floor' }), button('Remove ' + id, remove, { icon: 'trash-2', key: '⌫', kind: 'plain away' })));
  out.push(set(number('Left / Right', own, 'x', METRES), number('Height', own, 'y', { unit: 'm', step: 0.05, min: 0 }), number('Back / Front', own, 'z', METRES),
    number('Turned', own, 'yaw', DEGREES), number('Tipped Up', own, 'pitch', DEGREES), number('Rolled', own, 'roll', DEGREES),
    number('DMX Address', own, 'address', { step: 1, min: 1, max: 512 }), ...(big ? [number('Length', own as () => { length: number }, 'length', { unit: 'm', step: 0.1, min: 0.1, max: 20 })] : []), which));
  const says = note(about(f));
  says.classList.add('says');
  if (store && store.line) {
    const known = whiteOf(f, rig.profiles[f.profile]) !== null, ask = button('Light the Real One', answer, { icon: 'lightbulb', words: true });
    ask.setAttribute('aria-keyshortcuts', 'I');
    ask.disabled = !known || !store.mayLight;
    const act = make('div'); act.className = 'act';
    act.append(ask, says);
    out.push(act);
  } else if (f.kind === 'stick') out.push(says);
  return out;
}

function remove(): void {
  if (!rig.fixtures.some(function (f) { return f.id === chosen; })) return;
  const id = chosen;
  change(function () { rig.fixtures = rig.fixtures.filter(function (f) { return f.id !== id; }); }, id + ' removed (⌘Z brings it back).');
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
  if (text === null || text === seen || book.dragging) return;
  seen = text;
  const there = parseRig(text), base = saved ? parseRig(saved) : defaultRig();
  rig = merge(base, rig, there);
  book.rewrite(function (r) { return merge(base, r, there); });
  steps();
  saved = rigText(there);
  if (unread) { unread = false; say(''); }
  room.show(rig);
  panel();
}
function save(): void { typed(true); if (store) inTurn(write); }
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
/** The ceiling as its file has it, whether it is shown, and that file's fingerprint. */
let ceiling: Ceiling | null = null;
let overhead = true;
let ceilingMark: string | null = null;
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
  el('overhead').dataset.tip = (overhead ? 'Hide' : 'Show') + ' the Ceiling Lights';
  shine();
}
/** Looks every two seconds whether the ceiling file has changed. */
async function watch(): Promise<void> {
  try {
    const text = await store!.ceiling(), mark = text === null ? null : await fingerprint(text);
    if (mark !== ceilingMark) {
      ceilingMark = mark; ceiling = null;
      let line = NO_CEILING + '.';
      if (text !== null) try { ceiling = parseCeiling(text); line = ceilingLine(ceiling); } catch (e) { line = NO_CEILING + ', its file is refused: ' + why(e) + '.'; }
      el('ceiling').textContent = line;
      hang();
      aside();
    }
  } catch (e) { /* the server is gone: missed() says so */ }
  setTimeout(watch, 2000);
}
const NO_CEILING = 'There is no ceiling map';
/** The line has not been read for so long that the page says so. */
function unheard(): boolean { return lost > 0 && Date.now() - lost > 2000; }
/** The line has been read. */
function heard(now: Values): void {
  const back = lost > 0;
  if (back) { lost = 0; el('line').hidden = true; }
  if (back || JSON.stringify(now) !== JSON.stringify(values)) { values = now; shine(); }
}
/** It could not be read. */
function missed(e: unknown): void {
  lost = lost || Date.now();
  if (unheard() && el('line').hidden) { el('line').replaceChildren(icon('unplug'), 'The lights are not shown live: ' + why(e)); el('line').hidden = false; shine(); }
}
function answer(): void {
  const f = light(), set = f && whiteOf(f, rig.profiles[f.profile]);
  if (!identify || !set || resting(f!)) return;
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
  } catch (e) { say('Nothing was changed. ' + file.name + ': ' + why(e) + '.', true); }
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
el('undo').addEventListener('click', function () { step(true); });
el('redo').addEventListener('click', function () { step(false); });
el('trouble-close').addEventListener('click', function () { say(''); });
el('to-room').addEventListener('click', function () { room.pick(null); el('one').querySelector('input')!.focus(); });
// Who clicks a button goes on with the mouse: the next key is not for that button.
document.addEventListener('click', function (e) { const b = e.detail && e.target instanceof Element && e.target.closest('button'); if (b) b.blur(); });
document.querySelector('table')!.addEventListener('keydown', along);
el('bring-in').addEventListener('click', function () { change(function () { bringIn(rig); }); });
el('save').addEventListener('click', save);
el('export').addEventListener('click', download);
el('import').addEventListener('click', function () { el('file').click(); });
el('file').addEventListener('change', function () { const i = el<HTMLInputElement>('file'); if (i.files && i.files[0]) take(i.files[0]); i.value = ''; });
el('add-bar').addEventListener('click', function () { add('bar'); });
el('add-head').addEventListener('click', function () { add('head'); });
el('add-bigbar').addEventListener('click', function () { add('bigbar'); });
el('add-stick').addEventListener('click', function () { add('stick'); });
/** Escape: a drag that is going on is given up, and the rig is what it was when it began; else what is picked is let go. */
function leave(): void {
  const was = book.giveUp();
  if (room.cancel()) {
    if (was) rig = was;
    room.show(rig);
    panel();
    return;
  }
  if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  room.pick(null);
}
const DOES = {
  save, remove, leave, identify: answer, undo: function () { step(true); }, redo: function () { step(false); },
  move: function () { mode('translate'); }, turn: function () { mode('rotate'); },
};
window.addEventListener('keydown', function (e) {
  const c = command(e, e.target instanceof Element ? e.target.tagName : '', function () { e.preventDefault(); return typed(true); }); // typed into a marked number, the letter would empty it
  if (!c) return;
  e.preventDefault();
  DOES[c]();
});
window.addEventListener('beforeunload', function (e) { if (saved && rigText(rig) !== saved || !saved && book.next(true) !== undefined) e.preventDefault(); });

room.show(rig);
panel();
(async function () {
  store = await findStore(function (text) { try { parseRig(text); return false; } catch (e) { return true; } }, bridgeOf(location));
  try { await inTurn(look); } catch (e) { unread = true; say('The saved rig cannot be read: ' + why(e) + '. This is the one a new room starts with; Save keeps the old file beside it.'); }
  panel();
  watch();
  setInterval(function () { inTurn(look).catch(function () { /* half written, or gone: the next look */ }); }, 2000);
  if (!store.line) return;
  if (store.mayLight) identify = new Identify(store.line, 3000, function (e) { say(e === null ? '' : 'The light may still be lit (' + why(e) + '). Trying again until it is put back.'); });
  window.addEventListener('pagehide', function () { if (identify) identify.leave(values); });
  follow(store.line, heard, missed);
})();
