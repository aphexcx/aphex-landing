// The files a scene is made of: pictures and packed models in the scene's own folder under live/, each named in the
// CREDITS.md there with its source and licence (test/scene-files.test.ts holds every folder to that, and to a size). A scene
// makes one Stock with its folder. It asks for a file as it is built and gets the texture or the geometry at once, still
// empty; load() fetches them all and ends when every one is in. The page draws no frame of the scene before that
// (Scene.load, warmup.ts), and a file that cannot be had takes the scene out of the show: there is no picture of it with a
// piece missing. Once load() has ended nothing more is put in: what is still on its way is given up, and what comes all
// the same is thrown away.
//
// Every scene's load() starts as the page opens, and a browser asks a host for a few files at a time (six, from the deck
// bridge): a scene may wait long for its first byte while the others' files come in. So a hang is silence of the whole
// page, not of one scene's files.

import * as THREE from 'three';
import { LOAD_WAIT } from './warmup';

/** Seconds to wait before each try. */
const TRIES = [0, 1, 4];
/** Seconds without a byte of any scene's files, after which those still missing are asked for again (their last try has until LOAD_WAIT). */
const HUSH = 10;
/** How many times something of a file has come in, whichever scene's. */
let heard = 0;
/** Gets a file: `stop` takes the request back, `came` says that something of it came in. */
type Get = (url: string, stop: AbortSignal, came: () => void) => Promise<Blob>;

/** An array of a packed model file: its type, how many numbers an item has, where it lies, and what a whole step is worth. */
interface Head { t: string; i: number; o: number; n: number; k?: number; m?: number[] }
type Numbers = Float32Array | Int16Array | Uint16Array | Uint32Array | Int8Array | Uint8Array;
const TYPES: { [t: string]: { new(b: ArrayBuffer, o: number, n: number): Numbers } } = {
  float32: Float32Array, int16: Int16Array, uint16: Uint16Array, uint32: Uint32Array, int8: Int8Array, uint8: Uint8Array,
};
/** A packed model file, unpacked: its arrays by name. */
export class Packed {
  private heads: { [name: string]: Head };
  private from: number;
  constructor(private b: ArrayBuffer) {
    const n = new DataView(b).getUint32(0, true);
    this.heads = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) as { [name: string]: Head };
    this.from = 4 + n;
  }
  head(name: string): Head { const h = this.heads[name]; if (!h) throw new Error('no ' + name + ' in this file'); return h; }
  numbers(name: string): Numbers { const h = this.head(name); return new TYPES[h.t](this.b, this.from + h.o, h.n * h.i); }
  /** Places: whole numbers back to what they measure. */
  places(name: string): Float32Array {
    const h = this.head(name), a = this.numbers(name), o = new Float32Array(a.length), k = (h.k || 1) / 32767, m = h.m || [0, 0, 0];
    for (let i = 0; i < a.length; i++) o[i] = a[i] * k + m[i % h.i];
    return o;
  }
  /** Fills `g` with the mesh of this name: position, normal, uv (when it has one; v runs down the picture) and its faces. */
  into(g: THREE.BufferGeometry, name: string): THREE.BufferGeometry {
    g.setAttribute('position', new THREE.BufferAttribute(this.places(name + '.p'), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.numbers(name + '.n') as Int8Array, 4, true));
    if (this.heads[name + '.t']) g.setAttribute('uv', new THREE.BufferAttribute(this.numbers(name + '.t') as Uint16Array, 2, true));
    g.setIndex(new THREE.BufferAttribute(this.numbers(name + '.i') as Uint16Array, 1));
    return g;
  }
}

/** How a picture is read: does it repeat; are its numbers colours as a screen shows them (else they are plain numbers). */
export interface Reads { repeat?: boolean; colour?: boolean }

export class Stock {
  private jobs: { [file: string]: Array<(b: Blob) => Promise<void>> } = {};
  private textures: { [key: string]: THREE.Texture } = {};
  private begun = false;
  private over = false; // the load has ended

  /** `folder`: the scene's own, under live/. */
  constructor(private folder: string) {}

  /** The files asked for so far. */
  get files(): string[] { return Object.keys(this.jobs); }

  /** A picture: v runs down it, as in the models' own places. */
  picture(file: string, how: Reads = {}): THREE.Texture {
    const key = file + (how.repeat ? ' repeat' : '') + (how.colour ? ' colour' : '');
    if (this.textures[key]) return this.textures[key];
    const t = this.textures[key] = new THREE.Texture();
    if (how.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (how.colour) t.colorSpace = THREE.SRGBColorSpace;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.flipY = false;
    this.ask(file, async (b) => {
      const image = await createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      if (this.over) return;
      t.image = image;
      t.needsUpdate = true;
    });
    return t;
  }
  /** A packed model file: `then` gets its arrays. */
  model(file: string, then: (p: Packed) => void): void {
    this.ask(file, async (b) => {
      const all = await new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
      if (!this.over) then(new Packed(all));
    });
  }
  private ask(file: string, job: (b: Blob) => Promise<void>): void {
    if (this.begun) throw new Error(file + ' is asked for after load(): it would never come in');
    (this.jobs[file] = this.jobs[file] || []).push(job);
  }

  /** Fetches every file asked for. Ends when all of them are in; fails, and says which were missing, when one cannot be had or LOAD_WAIT is over. */
  load(get: Get = fetched, wait: (sec: number) => Promise<void> = slept): Promise<void> {
    this.begun = true;
    const jobs = this.jobs, where = '/live/' + this.folder + '/', missing = new Set(this.files);
    const trying = new Map<AbortController, boolean>(); // the tries under way: is it left alone to the end
    let hush = 0, known = heard;
    const one = async (file: string): Promise<void> => {
      let why: unknown = null;
      for (let i = 0; i < TRIES.length && !this.over; i++) {
        if (TRIES[i]) await wait(TRIES[i]);
        if (this.over) break;
        const t = new AbortController();
        trying.set(t, i === TRIES.length - 1);
        hush = 0;
        try {
          const b = await unless(t.signal, get(where + file, t.signal, function () { heard++; }));
          trying.set(t, true); // it is here: the time it takes to be read (many scenes' pictures are read side by side) is no silence
          for (const job of jobs[file]) await unless(t.signal, job(b));
          missing.delete(file);
          return;
        } catch (e) { why = e; } finally { trying.delete(t); }
      }
      throw new Error(where + file + ' could not be had: ' + why);
    };
    return new Promise((yes, no) => {
      const end = (why: Error | null): void => {
        if (this.over) return;
        this.over = true;
        clearTimeout(late); clearInterval(ear);
        trying.forEach(function (_, t) { t.abort(new Error('the load is over')); });
        if (why) no(why); else yes();
      };
      const late = setTimeout(function () { end(new Error('not in after ' + LOAD_WAIT + ' s: ' + Array.from(missing, function (f) { return where + f; }).join(', '))); }, LOAD_WAIT * 1000);
      // (counted in seconds the page could listen: one long step of the warm-up is no silence)
      const ear = setInterval(function () {
        if (known !== heard) { known = heard; hush = 0; }
        if (++hush >= HUSH) trying.forEach(function (alone, t) { if (!alone) t.abort(new Error('nothing came for ' + HUSH + ' s')); });
      }, 1000);
      Promise.all(this.files.map(one)).then(function () { end(null); }, end);
    });
  }
}
/** What `p` comes to, unless it is stopped first. */
function unless<T>(stop: AbortSignal, p: Promise<T>): Promise<T> {
  return new Promise(function (yes, no) {
    if (stop.aborted) no(stop.reason); else stop.addEventListener('abort', function () { no(stop.reason); });
    p.then(yes, no);
  });
}
async function fetched(url: string, stop: AbortSignal, came: () => void): Promise<Blob> {
  const r = await fetch(url, { signal: stop });
  if (!r.ok) throw new Error('status ' + r.status);
  const from = r.body!.getReader(), parts: BlobPart[] = [];
  for (let p = await from.read(); !p.done; p = await from.read()) { came(); parts.push(p.value); }
  return new Blob(parts, { type: r.headers.get('content-type') || '' });
}
function slept(sec: number): Promise<void> { return new Promise(function (go) { setTimeout(go, sec * 1000); }); }
