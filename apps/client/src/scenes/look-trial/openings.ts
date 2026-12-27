import type { Vector3 } from 'three';

/**
 * A tree goes when the camera is this near its trunk (m): a last resort, since the camera keeps out
 * from behind trunks by itself (`BlockCollider`). One that follows nobody knows no such thing.
 */
const TREE = 0.8;
const ALONE = 2.9;
/** A post or a chair goes this near the box round it (m), a tent only when almost touched. */
const SMALL = 1.9;
const BROAD = 0.5;
/** Coming back takes this much more distance than going (m). */
const SLACK = 0.25;
/** How long a tree and anything else takes to go or to come back (s): too short to be a ghost. */
const TREE_TAKES = 0.13;
const TAKES = 0.24;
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
  keep: number;
  going: boolean;
  takes: number;
  /** How far the camera is outside the line where it goes (m). */
  outside: (eye: Eye) => number;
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
  private bole = TREE;

  tree(x: number, z: number): void {
    this.add(x, z, (eye) => Math.hypot(x - eye.x, z - eye.z) - this.bole, TREE_TAKES);
  }

  /** What hangs in a tree: it goes with the tree, or by itself when the camera is `near` it (m). */
  hung(at: { x: number; z: number }, tree: { x: number; z: number }, near: number): void {
    this.add(at.x, at.z, (eye) =>
      Math.min(
        Math.hypot(tree.x - eye.x, tree.z - eye.z) - this.bole,
        Math.hypot(at.x - eye.x, at.z - eye.z) - near,
      ),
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

  private add(x: number, z: number, outside: Thing['outside'], takes = TAKES): void {
    const key = `${Math.floor(x / SQUARE)},${Math.floor(z / SQUARE)}`;
    const thing = { x, z, keep: 1, going: false, takes, outside };
    const square = this.squares.get(key);
    if (square) square.push(thing);
    else this.squares.set(key, [thing]);
  }

  /**
   * Writes x, z and how much is left of each thing that is not whole to `out`. `follows`: the camera
   * is on its boom behind a player.
   */
  update(eye: Eye, time: number, out: readonly Vector3[], follows = true): void {
    this.bole = follows ? TREE : ALONE;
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
      t.going = t.outside(eye) < (t.going && !jumped ? SLACK : 0);
      const step = Math.min(1, passed / t.takes);
      t.keep = Math.min(1, Math.max(0, t.keep + (t.going ? -step : step)));
      if (!t.going && t.keep === 1) this.near.delete(t);
    }
    const open = [...this.near]
      .filter((t) => t.keep < 1)
      .sort((a, b) => a.keep - b.keep || a.outside(eye) - b.outside(eye));
    out.forEach((v, n) => {
      const t = open[n];
      if (t) v.set(t.x, t.z, t.keep);
      else v.set(1e6, 1e6, 1);
    });
  }
}
