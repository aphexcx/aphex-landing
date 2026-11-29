// Keeps the screen awake: one wake-lock sentinel, taken again whenever it is let go while the page is
// visible, and never a second request while one is held or on its way.

export interface Sentinel {
  readonly released?: boolean;
  addEventListener(type: 'release', fn: () => void): void;
}
export interface WakeLockApi { request(type: 'screen'): Promise<Sentinel> }

export class Wake {
  private held: Sentinel | null = null;
  private pending = false;

  constructor(private api: WakeLockApi | undefined, private visible: () => boolean) {}

  /** Ask for the lock if it can be had now and is neither held nor asked for: on load, on showing, on a timer. */
  keep(): void {
    if (!this.api || this.held || this.pending || !this.visible()) return;
    const self = this;
    let p: Promise<Sentinel>;
    try { p = this.api.request('screen'); } catch (e) { return; }
    this.pending = true;
    p.then(function (s) {
      self.pending = false;
      if (s.released) { self.keep(); return; } // let go before it arrived (the page hid meanwhile)
      self.held = s;
      s.addEventListener('release', function () {
        if (self.held === s) self.held = null;
        self.keep();
      });
    }, function () { self.pending = false; }); // refused: the next keep() asks again
  }

  get state(): 'held' | 'pending' | 'none' { return this.held ? 'held' : this.pending ? 'pending' : 'none'; }
}
