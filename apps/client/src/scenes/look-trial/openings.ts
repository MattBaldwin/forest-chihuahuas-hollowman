import type { Vector3 } from 'three';

/**
 * A tree goes when the camera is this near its bark (m), or the line from the camera to the player
 * is this near it: a last resort, since the camera keeps out from behind trunks by itself
 * (`BlockCollider`). One that follows nobody knows no such thing, and goes by the trunk's middle.
 */
const BARK = 0.15;
const ALONE = 2.9;
/** What is smaller than a tent goes this near the box round it (m), a broad one nearer. */
const SMALL = 1.9;
const BROAD = 0.5;
/** Coming back takes this much more distance than going (m). */
const SLACK = 0.25;
/** How long anything takes to go or to come back (s): no blink, and too short to be a ghost. */
const TAKES = 0.27;
/**
 * It only comes back once it has been out of the way for this long (s), and then stays for as long
 * (from when it began to): a trunk the camera swings past would show for a picture or two, half
 * there, and go again.
 */
const CLEAR = 0.4;
const STAYS = 0.55;
/**
 * What is about to be in the way while it is still outside the picture goes at once, this long (s)
 * ahead: swung into view whole, it would fade right across the picture.
 */
const AHEAD = 0.35;
/** Half the width a thing takes up in the picture, if it is no trunk (m). */
const WIDE = 1.5;
/** Half of what a picture held sideways shows across (rad). */
const VIEW = 0.83;
/** A camera that moves this far between two updates (m) was put there, not carried. */
const JUMP = 4;
/** Side of a square of the lookup (m); no less than anything's reach. */
const SQUARE = 6;

/** At most this many go at once: more than ever stand that close to one place. */
export const OPENINGS = 8;
/** What is rooted this near a trunk (m) goes with it: its sprays, its roots, a hollow in its side. */
export const TRUNK_REACH = 0.75;

type Eye = { x: number; y: number; z: number };
/** Half a thing's width, its height and half its depth (m), before its size. */
export type Hold = readonly [number, number, number];
interface Thing {
  x: number;
  z: number;
  /** Half its width in the picture (m). */
  r: number;
  keep: number;
  going: boolean;
  /** Since when the camera is clear of it, and when it last began to come back (s). */
  clear: number;
  back: number;
  /** What `outside` was the last time (m). */
  was: number;
  /** How far the camera is outside the line where it goes (m). */
  outside: (eye: Eye, who?: Eye) => number;
}

/**
 * What hides the player because the camera has come up to it. Each thing goes over a set time, not
 * over a distance: measured by distance, either it vanishes between two frames of a walk, or
 * whoever stops half way is left with a ghost of it. The line for coming back lies further out than
 * the line for going, so nobody can stand on one and see it flicker.
 */
export class Openings {
  private readonly squares = new Map<string, Thing[]>();
  private readonly near = new Set<Thing>();
  private readonly eye = { x: Infinity, z: 0 };
  private time = 0;

  /** `r`: how thick its trunk is, from the middle to the bark (m). */
  tree(x: number, z: number, r: number): void {
    this.add(x, z, this.bark(x, z, r), r + BARK);
  }
  private bark(x: number, z: number, r: number): Thing['outside'] {
    return (eye, who) => {
      const [ax, az] = [x - eye.x, z - eye.z];
      if (!who) return Math.hypot(ax, az) - ALONE;
      const [bx, bz] = [who.x - eye.x, who.z - eye.z];
      const t = Math.min(1, Math.max(0, (ax * bx + az * bz) / (bx * bx + bz * bz || 1)));
      return Math.hypot(ax - bx * t, az - bz * t) - r - BARK;
    };
  }

  /** What hangs in a tree goes when the camera is `near` it (m), or with its tree. */
  hung(
    at: { x: number; z: number },
    near: number,
    tree?: { x: number; z: number; r: number },
  ): void {
    const gone = tree && this.bark(tree.x, tree.z, tree.r);
    this.add(at.x, at.z, (eye, who) =>
      Math.min(Math.hypot(at.x - eye.x, at.z - eye.z) - near, gone?.(eye, who) ?? Infinity),
    );
  }

  /** What people left, standing at height `y`. */
  prop(at: { x: number; z: number; yaw: number; size: number }, y: number, hold: Hold): void {
    const [cos, sin] = [Math.cos(at.yaw), Math.sin(at.yaw)];
    const [w, h, d] = hold.map((v) => v * at.size) as [number, number, number];
    const broad = Math.min(1, Math.max(0, (hold[0] + hold[2] - 0.9) / 1.3));
    const line = SMALL + (BROAD - SMALL) * broad;
    this.add(at.x, at.z, (eye) => {
      const [x, z] = [eye.x - at.x, eye.z - at.z];
      const across = Math.max(0, Math.abs(x * cos - z * sin) - w);
      const along = Math.max(0, Math.abs(x * sin + z * cos) - d);
      return Math.hypot(across, Math.max(0, eye.y - y - h), along) - line;
    });
  }

  private add(x: number, z: number, outside: Thing['outside'], r = WIDE): void {
    const key = `${Math.floor(x / SQUARE)},${Math.floor(z / SQUARE)}`;
    const thing = {
      x,
      z,
      r,
      keep: 1,
      going: false,
      clear: Infinity,
      back: -Infinity,
      was: NaN,
      outside,
    };
    const square = this.squares.get(key);
    if (square) square.push(thing);
    else this.squares.set(key, [thing]);
  }

  /**
   * Writes x, z and how much is left of each thing that is not whole to `out`. `who`: the player
   * the camera follows on its boom. `view`: half of what the picture shows across (rad).
   */
  update(eye: Eye, time: number, out: readonly Vector3[], who?: Eye, view = VIEW): void {
    const jumped = !(Math.hypot(eye.x - this.eye.x, eye.z - this.eye.z) < JUMP);
    const passed = jumped ? Infinity : Math.max(0, time - this.time);
    this.eye.x = eye.x;
    this.eye.z = eye.z;
    this.time = time;
    const [i, k] = [Math.floor(eye.x / SQUARE), Math.floor(eye.z / SQUARE)];
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = k - 1; b <= k + 1; b++)
        for (const t of this.squares.get(`${a},${b}`) ?? []) this.near.add(t);
    for (const t of this.near) {
      if (jumped) [t.clear, t.back] = [-Infinity, -Infinity];
      const off = t.outside(eye, who);
      const unseen = !jumped && !!who && outOfView(t, eye, who, view);
      const coming = unseen && passed > 0 ? Math.min(0, (off - t.was) / passed) * AHEAD : 0;
      t.was = off;
      const hides = off + (coming || 0) < (t.going && !jumped ? SLACK : 0);
      if (hides) t.clear = Infinity;
      else t.clear = Math.min(t.clear, time);
      if (t.going && time - t.clear >= CLEAR) [t.going, t.back] = [false, time];
      else if (!t.going && hides && (unseen || time - t.back >= STAYS)) t.going = true;
      const step = unseen ? 1 : Math.min(1, passed / TAKES);
      t.keep = Math.min(1, Math.max(0, t.keep + (t.going ? -step : step)));
      if (!t.going && t.keep === 1 && time - t.back >= STAYS) {
        this.near.delete(t);
        // Only what is still close by is seen again with the next picture.
        if (off > SQUARE) t.was = NaN;
      }
    }
    const open = [...this.near]
      .filter((t) => t.keep < 1)
      .sort((a, b) => a.keep - b.keep || a.outside(eye, who) - b.outside(eye, who));
    out.forEach((v, n) => {
      const t = open[n];
      if (t) v.set(t.x, t.z, t.keep);
      else v.set(1e6, 1e6, 1);
    });
  }
}

function outOfView(t: Thing, eye: Eye, who: Eye, view: number): boolean {
  const [ax, az, bx, bz] = [t.x - eye.x, t.z - eye.z, who.x - eye.x, who.z - eye.z];
  const off = Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
  // The player stands a little beside the middle of the picture.
  return off > view + 0.12 + Math.atan2(t.r, Math.hypot(ax, az));
}
