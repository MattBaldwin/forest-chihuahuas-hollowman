/**
 * A bounded set of voices for the nearest stretches of water (#242). Each slot stands for one
 * stretch at a time. When the nearest set changes, a slot whose stretch fell out fades down and
 * only then takes a new one, so a sound never jumps from one place to another while audible, and
 * never more than `size` stretches sound at once.
 */
export class StretchSlots {
  /** The stretch each slot stands for (-1: free). */
  readonly stretch: Int32Array;
  /** Each slot's level, 0..1 (fades in and out over `fadeSeconds`). */
  readonly level: Float64Array;
  private readonly wanted: Int32Array;
  private wantedCount = 0;
  private readonly fadeSeconds: number;
  readonly size: number;

  constructor(size: number, fadeSeconds = 0.8) {
    this.size = size;
    this.stretch = new Int32Array(size).fill(-1);
    this.level = new Float64Array(size);
    this.wanted = new Int32Array(size);
    this.fadeSeconds = fadeSeconds;
  }

  /** The stretches that should sound now (at most `size`; more are ignored). */
  want(stretches: ArrayLike<number>, count: number): void {
    this.wantedCount = Math.min(count, this.size);
    for (let i = 0; i < this.wantedCount; i++) this.wanted[i] = stretches[i]!;
  }

  private isWanted(s: number): boolean {
    for (let i = 0; i < this.wantedCount; i++) if (this.wanted[i] === s) return true;
    return false;
  }

  private held(s: number): boolean {
    for (let i = 0; i < this.size; i++) if (this.stretch[i] === s) return true;
    return false;
  }

  /** Advance the fades, free drained slots and give wanted stretches to free ones. */
  step(dt: number): void {
    const rate = this.fadeSeconds > 0 ? dt / this.fadeSeconds : 1;
    for (let i = 0; i < this.size; i++) {
      const s = this.stretch[i]!;
      if (s === -1) continue;
      if (this.isWanted(s)) this.level[i] = Math.min(1, this.level[i]! + rate);
      else {
        this.level[i] = Math.max(0, this.level[i]! - rate);
        if (this.level[i] === 0) this.stretch[i] = -1;
      }
    }
    for (let w = 0; w < this.wantedCount; w++) {
      const s = this.wanted[w]!;
      if (this.held(s)) continue;
      const free = this.stretch.indexOf(-1);
      if (free === -1) break;
      this.stretch[free] = s;
      this.level[free] = 0;
    }
  }

  /** How many slots are sounding (holding a stretch with a level above zero). */
  get active(): number {
    let n = 0;
    for (let i = 0; i < this.size; i++) if (this.stretch[i] !== -1 && this.level[i]! > 0) n++;
    return n;
  }
}
