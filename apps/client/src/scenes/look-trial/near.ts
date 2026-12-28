/** A spot on the ground, `size` 1 unless it says otherwise. */
interface Spot {
  readonly x: number;
  readonly z: number;
  readonly size?: number;
}

/** Whether something of a list stands close by, without looking through all of it. */
export class Spots {
  private readonly cells = new Map<number, Spot[]>();
  private readonly cell: number;

  /** `cell` is as far as `within` can look (m). */
  constructor(cell: number, spots: Iterable<Spot> = []) {
    this.cell = cell;
    for (const s of spots) this.add(s);
  }

  private key(x: number, z: number): number {
    return (Math.floor(x / this.cell) + 0x8000) * 0x10000 + Math.floor(z / this.cell) + 0x8000;
  }

  add(s: Spot): void {
    const key = this.key(s.x, s.z);
    const there = this.cells.get(key);
    if (there) there.push(s);
    else this.cells.set(key, [s]);
  }

  /** Whether one is nearer than `r` metres, or `r` times its own size. */
  within(x: number, z: number, r: number, sized = false): boolean {
    const middle = this.key(x, z);
    for (let a = -1; a <= 1; a++)
      for (let b = -1; b <= 1; b++) {
        const there = this.cells.get(middle + a * 0x10000 + b);
        if (!there) continue;
        for (const s of there) {
          const most = sized ? r * (s.size ?? 1) : r;
          if ((s.x - x) ** 2 + (s.z - z) ** 2 < most * most) return true;
        }
      }
    return false;
  }
}
