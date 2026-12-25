// The files Rain Window is made of (live/rain-window/, each named in the CREDITS.md there with its source and licence). A part
// asks for a file as it is built and gets the texture or the geometry at once, still empty; load() fetches them all and
// ends when every one is in. The page draws no frame of the scene before that (Scene.load, warmup.ts), and a file that
// cannot be had takes the scene out of the show: there is no picture of it with a piece missing.

import * as THREE from 'three';

const WHERE = '/live/rain-window/';
/** Seconds to wait before each try. */
const TRIES = [0, 1, 4];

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
    this.ask(file, async function (b) {
      t.image = await createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
      t.needsUpdate = true;
    });
    return t;
  }
  /** A packed model file: `then` gets its arrays. */
  model(file: string, then: (p: Packed) => void): void {
    this.ask(file, async function (b) { then(new Packed(await new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())); });
  }
  private ask(file: string, job: (b: Blob) => Promise<void>): void { (this.jobs[file] = this.jobs[file] || []).push(job); }

  /** Fetches every file asked for. Ends when all of them are in; fails, and says which file it was, when one cannot be had. */
  load(get: (url: string) => Promise<Blob> = fetched, wait: (sec: number) => Promise<void> = slept): Promise<void> {
    const jobs = this.jobs;
    return Promise.all(this.files.map(async function (file) {
      let why: unknown = null;
      for (const sec of TRIES) {
        if (sec) await wait(sec);
        try {
          const b = await get(WHERE + file);
          for (const job of jobs[file]) await job(b);
          return;
        } catch (e) { why = e; }
      }
      throw new Error(WHERE + file + ' could not be had: ' + why);
    })).then(function () { /* all in */ });
  }
}
async function fetched(url: string): Promise<Blob> {
  const r = await fetch(url);
  if (!r.ok) throw new Error('status ' + r.status);
  return r.blob();
}
function slept(sec: number): Promise<void> { return new Promise(function (go) { setTimeout(go, sec * 1000); }); }
