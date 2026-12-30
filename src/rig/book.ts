// What was done to the rig and can be taken back, and the drag that is going on. It keeps the rig as text (rig.ts) from
// before each change: what is put back is the whole of it, exactly as it was, and never what something else remembers.

import { parseRig, Rig, rigText } from './rig';

const MOST = 200;
export interface Pose { x: number; y: number; z: number; yaw: number; pitch: number; roll: number }

export class Book {
  private before: string[] = [];
  private after: string[] = [];
  /** The rig as it was when the drag began that is going on; '' when none is. */
  private held = '';

  /** A step of a drag: this light, the booth or the crowd ('audience') is there now. */
  move(rig: Rig, id: string, p: Pose): void {
    if (!this.held) this.held = rigText(rig);
    if (id === 'booth') Object.assign(rig.booth, { x: p.x, z: p.z, yaw: p.yaw });
    else if (id === 'audience') Object.assign(rig.audience, { x: p.x, z: p.z });
    else Object.assign(rig.fixtures.find(function (f) { return f.id === id; })!, p);
  }
  get dragging(): boolean { return this.held !== ''; }
  /** The drag has ended: it is one change. True if it was any. */
  drop(rig: Rig): boolean { const was = this.held; this.held = ''; return was !== '' && this.changed(was, rig); }
  /** The drag is given up: the rig to go back to, or null when nothing had moved yet. */
  giveUp(): Rig | null { const was = this.held; this.held = ''; return was ? parseRig(was) : null; }

  /** Notes a change, by what the rig was before it. True if it was any. */
  changed(was: string, rig: Rig): boolean {
    if (was === rigText(rig)) return false;
    this.before = this.before.concat(was).slice(-MOST);
    this.after = [];
    return true;
  }
  /** One step back, or on again: the rig as it is then, or null when there is none. */
  step(back: boolean, rig: Rig): Rig | null {
    const [from, to] = back ? [this.before, this.after] : [this.after, this.before];
    if (this.held || !from.length) return null;
    to.push(rigText(rig));
    return parseRig(from.pop()!);
  }
  /** What that step would lead to, as text; undefined when there is none. */
  next(back: boolean): string | undefined { const all = back ? this.before : this.after; return all[all.length - 1]; }
  /** Does this to every rig that can still come back. */
  rewrite(how: (rig: Rig) => Rig): void {
    const all = function (t: string): string { return rigText(how(parseRig(t))); };
    this.before = this.before.map(all); this.after = this.after.map(all);
  }
}
