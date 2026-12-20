import { len2 } from '../det-math';

const BUCKET = 32;

/**
 * A uniform grid over polyline segments, for "how far is (x, z) from the nearest trail?".
 * Pure data in, so every machine builds the same index.
 */
export class SegmentGrid {
  private readonly ax: number[] = [];
  private readonly az: number[] = [];
  private readonly bx: number[] = [];
  private readonly bz: number[] = [];
  private readonly owner: number[] = [];
  private readonly buckets = new Map<number, number[]>();
  private readonly pad: number;

  /** `pad`: the largest distance `distance()` is asked about (segments are bucketed with it). */
  constructor(lines: readonly (readonly { x: number; z: number }[])[], pad: number) {
    this.pad = pad;
    lines.forEach((pts, li) => {
      for (let i = 0; i + 1 < pts.length; i++) {
        const a = pts[i] as { x: number; z: number };
        const b = pts[i + 1] as { x: number; z: number };
        const s = this.ax.length;
        this.ax.push(a.x);
        this.az.push(a.z);
        this.bx.push(b.x);
        this.bz.push(b.z);
        this.owner.push(li);
        const x0 = Math.floor((Math.min(a.x, b.x) - pad) / BUCKET);
        const x1 = Math.floor((Math.max(a.x, b.x) + pad) / BUCKET);
        const z0 = Math.floor((Math.min(a.z, b.z) - pad) / BUCKET);
        const z1 = Math.floor((Math.max(a.z, b.z) + pad) / BUCKET);
        for (let cz = z0; cz <= z1; cz++) {
          for (let cx = x0; cx <= x1; cx++) {
            const key = cz * 4096 + cx;
            let list = this.buckets.get(key);
            if (!list) this.buckets.set(key, (list = []));
            list.push(s);
          }
        }
      }
    });
  }

  /**
   * Distance from (x, z) to the nearest segment, or `Infinity` if none is within the grid's
   * `pad`. `line` receives the index of the polyline it belongs to.
   */
  distance(x: number, z: number, line?: { index: number }): number {
    const list = this.buckets.get(Math.floor(z / BUCKET) * 4096 + Math.floor(x / BUCKET));
    if (!list) return Infinity;
    let best = Infinity;
    for (const s of list) {
      const ax = this.ax[s] as number;
      const az = this.az[s] as number;
      const dx = (this.bx[s] as number) - ax;
      const dz = (this.bz[s] as number) - az;
      const l2 = dx * dx + dz * dz;
      let t = l2 > 0 ? ((x - ax) * dx + (z - az) * dz) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const d = len2(x - ax - dx * t, z - az - dz * t);
      if (d < best) {
        best = d;
        if (line) line.index = this.owner[s] as number;
      }
    }
    return best <= this.pad ? best : Infinity;
  }
}
