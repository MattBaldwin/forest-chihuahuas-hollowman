/**
 * Which enemies out of the picture get an arrow at its edge (#484): the view no longer turns by itself,
 * so one the player knows of, or who comes for them, is told of there. One they never saw, and who only
 * stands or stalks, is not: a surprise stays one.
 *
 * Allocates nothing per frame but for the first sight of somebody.
 */
import type { EntityId } from '@fch/protocol';

/** Within this (m), and a little more for one who has an arrow already, so that it does not flicker. */
export const TOLD_WITHIN = 10;
const AND_ON = 0.5;
/** One they had in the picture is known for so long (ms). */
export const KNOWN_FOR = 10_000;
/** One who came for them keeps the arrow for so long after the last step or blow (ms). */
const CAME_FOR = 1000;
/**
 * Coming at the player faster than this (m/s) is running at them: between every enemy's walk and its
 * run (`foes-behind.test.ts` holds the content to that).
 */
export const RUNS_AT = 2.4;
/** An arrow is given to another only if that one is nearer by this (m). */
const NEARER = 0.5;
/** So many arrows at most. */
export const MOST_TOLD = 2;

/** With more than this many remembered, those out of date go. */
const REMEMBERED = 64;

export class FoesBehind {
  /** Whom the arrows are for, each in its own place: one that stays does not change places. */
  readonly told: (EntityId | null)[] = [null, null];
  private readonly next: (EntityId | null)[] = [null, null];
  /** How far off those in `next` are (m). */
  private readonly off = new Float64Array(MOST_TOLD);
  /** When each was last in the picture, and when each last came at the player (ms, whole). */
  private readonly seen = new Map<EntityId, number>();
  private readonly came = new Map<EntityId, number>();
  private readonly clock = new Float64Array(1);
  private now = 0;

  /** Begin a picture, `dt` s after the last. */
  begin(dt: number): void {
    this.clock[0] = this.clock[0]! + dt * 1000;
    this.now = Math.round(this.clock[0]);
    this.next.fill(null);
    this.off.fill(Infinity);
    // (Those who went away are forgotten: a long night has hundreds.)
    if (this.seen.size > REMEMBERED)
      for (const [id, at] of this.seen) if (this.now - at > KNOWN_FOR) this.forget(id);
    if (this.came.size > REMEMBERED)
      for (const [id, at] of this.came) if (this.now - at > KNOWN_FOR) this.forget(id);
  }

  /** The time since the start (ms, whole). */
  get time(): number {
    return this.now;
  }

  /** The player has this one in the picture, in plain sight. */
  inSight(id: EntityId): void {
    this.seen.set(id, this.now);
  }

  /**
   * One out of the picture, (x, z) from the player (m), going (vx, vz) (m/s). `strikes`: winding up or
   * striking.
   */
  out(id: EntityId, x: number, z: number, vx: number, vz: number, strikes: boolean): void {
    const off = Math.sqrt(x * x + z * z);
    const had = this.told[0] === id || this.told[1] === id;
    if (off > TOLD_WITHIN + (had ? AND_ON : 0)) return;
    if (strikes || -(x * vx + z * vz) > RUNS_AT * off) this.came.set(id, this.now);
    const known = this.now - (this.seen.get(id) ?? -Infinity) <= KNOWN_FOR;
    const comes = this.now - (this.came.get(id) ?? -Infinity) <= CAME_FOR;
    if (!known && !comes) return;
    const far = off - (had ? NEARER : 0);
    for (let i = 0; i < MOST_TOLD; i++) {
      if (far >= this.off[i]!) continue;
      if (i === 0) {
        this.next[1] = this.next[0]!;
        this.off[1] = this.off[0]!;
      }
      this.next[i] = id;
      this.off[i] = far;
      break;
    }
  }

  /** The one they fight is out of the picture: an arrow before all others, however far off. */
  fights(id: EntityId): void {
    if (this.off[0]! < Infinity) {
      this.next[1] = this.next[0]!;
      this.off[1] = this.off[0]!;
    }
    this.next[0] = id;
    this.off[0] = -1;
  }

  /** End the picture: `told` is who has an arrow now. */
  end(): void {
    const { told, next } = this;
    for (let i = 0; i < MOST_TOLD; i++)
      if (told[i] !== null && told[i] !== next[0] && told[i] !== next[1]) told[i] = null;
    for (const id of next) {
      if (id === null || told[0] === id || told[1] === id) continue;
      told[told[0] === null ? 0 : 1] = id;
    }
  }

  /** That one is gone, or down. */
  forget(id: EntityId): void {
    this.seen.delete(id);
    this.came.delete(id);
  }
}
