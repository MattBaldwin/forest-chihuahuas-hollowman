import type { Vector3 } from 'three';
import { leftOut, UPRIGHT, type Hold } from './openings';

/**
 * A tree goes when the camera is this near its bark (m), or the line from the camera to the player
 * is this near it: a last resort, since the camera keeps out from behind trunks by itself
 * (`BlockCollider`). One that follows nobody knows no such thing, and goes by the trunk's middle.
 */
const BARK = 0.15;
const ALONE = 2.9;
/** Coming back takes this much more distance than going (m). */
const SLACK = 0.25;
/** How long anything takes to go or to come back (s): no blink, and too short to be a ghost. */
const TAKES = 0.27;
/** A camera that moves this far between two updates (m) was put there, not carried. */
const JUMP = 4;
/** What covers the player from this far below the chest up is in the way (m). */
const BACK = 0.55;
/**
 * It starts to go this long before it would cover them (s), if camera and player go on as they do:
 * most of the time it takes.
 */
const AHEAD = 0.2;
/**
 * A trunk goes that early only if the camera is this near the player (m): from further off it can
 * still come in before the trunk, and mostly does. Nor if it would only just be touched (m).
 */
const CLOSE = 2.2;
/** A trunk goes sooner still, beside the player and not on them: this many times `AHEAD`. */
const SOONER = 1.65;
const GRAZES = 0.02;
/**
 * A trunk that will be broader than this share of the picture's longer side goes before it is, if its
 * bark comes this near the line to the player (m): so near the lens it was a huge double exposure.
 * One further to the side stays, however broad. Told from where the camera will be so long ahead (s).
 */
const BROAD = 0.25;
const PASSES = 0.6;
const PATH = [0, 0.15, 0.3, 0.45, 0.65] as const;
/** Not while it is still this narrow: then it is too far off to tell. */
const NARROW = 0.07;
/** For how long it has to look that way (s). */
const SURE = 0.02;
/** A bush goes whole when the lens is this near its leaves (m). */
const LEAVES = 0.6;
/** Half the player's width, with a little air (m). */
const HALF = 0.35;
/** How far into a young tree's boughs the player walks before it goes, of how far they reach. */
const INTO = 0.4;
/** Side of a square of the lookup (m); no less than anything's reach. */
const SQUARE = 6;

type Eye = { x: number; y: number; z: number };
interface Thing {
  x: number;
  z: number;
  keep: number;
  going: boolean;
  /** How far the camera is outside the line where it goes (m). */
  outside: (eye: Eye, who?: Eye) => number;
  /** The same for where it opens before the player, if only a part of it goes; how far it is open. */
  before?: (eye: Eye, who?: Eye) => number;
  opening: boolean;
  open: number;
}

/**
 * What goes without `&shoulder=over`, where the camera keeps in front of trunks by itself
 * (`BlockCollider`). What hides the player because the camera has come up to it. Each thing goes over a set time, not
 * over a distance: measured by distance, either it vanishes between two frames of a walk, or
 * whoever stops half way is left with a ghost of it. The line for coming back lies further out than
 * the line for going, so nobody can stand on one and see it flicker.
 */
export class LastResort {
  /** All it was given by `cover`, by where it stands. */
  readonly covers = new Map<string, { x: number; z: number }>();
  /** What stands on a post, by where: it goes for the player, and whom they fight, from further off. */
  readonly posts = new Map<string, { x: number; z: number }>();
  /** How far those of `out` are open that open before the player, by their place in it. */
  readonly opened = new Map<number, number>();
  private readonly squares = new Map<string, Thing[]>();
  private readonly near = new Set<Thing>();
  private readonly eye = { x: Infinity, z: 0 };
  private time = 0;
  /** Whoever the player fights, if anyone, at the height of their chest. */
  private foe: Eye | null = null;
  /** Where the camera and the player are `AHEAD`, and where the player was last. */
  private readonly soon = { eye: { x: 0, y: 0, z: 0 }, who: { x: 0, y: 0, z: 0 } };
  private readonly sooner = { eye: { x: 0, y: 0, z: 0 }, who: { x: 0, y: 0, z: 0 } };
  private readonly path = PATH.map(() => ({
    eye: { x: 0, y: 0, z: 0 },
    who: { x: 0, y: 0, z: 0 },
  }));
  private readonly last = { x: 0, z: 0, there: false };
  /** Half of what the picture shows across, and along its longer side, a metre away (m). */
  private across = 1;
  private longer = 1;

  /** `r`: how thick its trunk is, from the middle to the bark (m). */
  tree(x: number, z: number, r: number): void {
    const now = this.bark(x, z, r);
    let since = Infinity;
    this.add(x, z, (eye, who) => {
      if (!who) return now(eye);
      const fills = this.fills(eye, x, z, r);
      // Said once, by an uneven step, it is not yet so: it would only flinch.
      if (fills >= 0) since = Infinity;
      else since = Math.min(since, this.time);
      const near = Math.min(now(eye, who), this.time - since > SURE ? fills : Math.max(0, fills));
      if (Math.hypot(who.x - eye.x, who.z - eye.z) > CLOSE) return near;
      return Math.min(near, now(this.sooner.eye, this.sooner.who) + GRAZES);
    });
  }
  /** How far a trunk is from filling too much of the picture on the camera's way (m). */
  private fills(from: Eye, x: number, z: number, r: number): number {
    let least = Infinity;
    if (r / (Math.hypot(x - from.x, z - from.z) * this.longer) < NARROW) return least;
    for (const { eye, who } of this.path) {
      const [ax, az] = [x - eye.x, z - eye.z];
      const [bx, bz] = [who.x - eye.x, who.z - eye.z];
      const far = Math.hypot(bx, bz) || 1;
      const deep = (ax * bx + az * bz) / far;
      const aside = Math.abs(ax * bz - az * bx) / far;
      // Behind the lens, or past the edge of the picture, it is no longer seen.
      if (deep <= 0 || aside - r > deep * this.across) continue;
      least = Math.min(least, Math.max(deep - r / (BROAD * this.longer), aside - r - PASSES));
    }
    return least;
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

  /** A bush, `r` broad (from its middle, m) and `top` high in the world. Only what stands before the
   * player's back opens (`Seen.open`); it goes whole, all its leaves at once, when the lens is almost in it. */
  bush(x: number, z: number, r: number, top: number): void {
    this.covers.set(`${x},${z}`, { x, z });
    const inside = this.inside(x, z, r + LEAVES, top);
    this.add(x, z, this.early(inside), this.early(this.hides(x, z, r, top)));
  }

  /**
   * A young tree, the same: it goes whole, and also when the player walks into its boughs, which
   * reach past them towards the lens.
   */
  cover(x: number, z: number, r: number, top: number): void {
    this.covers.set(`${x},${z}`, { x, z });
    const [inside, hides] = [this.inside(x, z, r, top), this.hides(x, z, r, top)];
    const into = (eye: Eye, who?: Eye) =>
      who ? Math.hypot(who.x - x, who.z - z) - (1 - INTO) * r : Infinity;
    this.add(
      x,
      z,
      this.early((eye, who) => Math.min(inside(eye), hides(eye, who), into(eye, who))),
    );
  }

  private inside(x: number, z: number, r: number, top: number) {
    return (eye: Eye) => Math.hypot(Math.hypot(x - eye.x, z - eye.z), Math.max(0, eye.y - top)) - r;
  }
  private hides(x: number, z: number, r: number, top: number): Thing['outside'] {
    return (eye, who) => {
      if (!who) return Infinity;
      const [ax, az] = [x - eye.x, z - eye.z];
      const [bx, bz] = [who.x - eye.x, who.z - eye.z];
      const t = (ax * bx + az * bz) / (bx * bx + bz * bz || 1);
      if (t < 0 || t > 1) return Infinity;
      // Seen from the lens the player is as broad half way as half of them is.
      const beside = Math.hypot(ax - bx * t, az - bz * t) - r - HALF * t;
      return Math.max(beside, eye.y + (who.y - BACK - eye.y) * t - top);
    };
  }
  /** It counts where the camera and the player will be `AHEAD`, too. */
  private early(outside: Thing['outside']): Thing['outside'] {
    return (eye, who) =>
      who ? Math.min(outside(eye, who), outside(this.soon.eye, this.soon.who)) : outside(eye);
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

  /**
   * What people left, standing at height `y`. `head`: what hangs from it, off to a side, as a
   * lantern does. On a post it goes too when it hides the player, or whoever the player fights.
   */
  prop(
    at: { x: number; z: number; yaw: number; size: number },
    y: number,
    hold: Hold,
    head?: readonly [number, number, number],
  ): void {
    const outside = leftOut(at, y, hold, head);
    if (hold[1] * at.size > UPRIGHT) this.posts.set(`${at.x},${at.z}`, { x: at.x, z: at.z });
    this.add(at.x, at.z, (eye, who) => {
      const now = outside(eye, who, this.foe);
      return who ? Math.min(now, outside(this.soon.eye, this.soon.who, this.foe)) : now;
    });
  }

  /**
   * The camera swings round the player: carried straight on, it would come up to trees outside. How
   * far off it is stays: it comes in for what is behind it by itself, and stops.
   */
  private ahead(eye: Eye, who: Eye | undefined, on: number, soon = this.soon, boom?: number): void {
    const { last } = this;
    const turns = on && who && last.there;
    if (who) {
      soon.who.x = who.x + (turns ? (who.x - last.x) * on : 0);
      soon.who.y = who.y;
      soon.who.z = who.z + (turns ? (who.z - last.z) * on : 0);
    }
    soon.eye.y = eye.y;
    if (turns) {
      const [x, z] = [eye.x - who.x, eye.z - who.z];
      const [a, b] = [this.eye.x - last.x, this.eye.z - last.z];
      // Along its way it is carried on straight: a turn is over sooner than one can tell.
      const turn = boom === undefined ? Math.atan2(a * z - b * x, a * x + b * z) * on : 0;
      const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
      const comes = Math.min(1, (boom ?? Infinity) / (Math.hypot(x, eye.y - who.y, z) || 1));
      soon.eye.x = soon.who.x + (x * cos - z * sin) * comes;
      soon.eye.z = soon.who.z + (x * sin + z * cos) * comes;
    } else {
      soon.eye.x = eye.x + (on ? (eye.x - this.eye.x) * on : 0);
      soon.eye.z = eye.z + (on ? (eye.z - this.eye.z) * on : 0);
    }
  }

  private add(x: number, z: number, outside: Thing['outside'], before?: Thing['before']): void {
    const key = `${Math.floor(x / SQUARE)},${Math.floor(z / SQUARE)}`;
    const thing = { x, z, keep: 1, going: false, outside, before, opening: false, open: 0 };
    const square = this.squares.get(key);
    if (square) square.push(thing);
    else this.squares.set(key, [thing]);
  }

  /**
   * Writes x, z and how much is left of each thing that is not whole to `out`. `who`: the player
   * the camera follows on its boom. `foe`: whom the player fights. `view`: half of what the picture
   * shows across, and up (rad). `boom`: how long the boom is about to be, if it knows (m).
   */
  update(
    eye: Eye,
    time: number,
    out: readonly Vector3[],
    who?: Eye,
    foe: Eye | null = null,
    [across, up]: readonly [number, number] = [Math.PI / 4, Math.PI / 4],
    boom = Infinity,
  ): void {
    this.foe = foe;
    this.across = Math.tan(across);
    this.longer = Math.max(this.across, Math.tan(up));
    const jumped = !(Math.hypot(eye.x - this.eye.x, eye.z - this.eye.z) < JUMP);
    const passed = jumped ? Infinity : Math.max(0, time - this.time);
    // Two pictures close together say little of how fast anything goes.
    const on = jumped || passed < 1e-3 ? 0 : AHEAD / Math.max(passed, 0.008);
    this.ahead(eye, who, on);
    this.ahead(eye, who, on * SOONER, this.sooner);
    PATH.forEach((s, i) => this.ahead(eye, who, (on * s) / AHEAD, this.path[i], boom));
    this.last.there = !!who;
    if (who) [this.last.x, this.last.z] = [who.x, who.z];
    this.eye.x = eye.x;
    this.eye.z = eye.z;
    this.time = time;
    const [i, k] = [Math.floor(eye.x / SQUARE), Math.floor(eye.z / SQUARE)];
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = k - 1; b <= k + 1; b++)
        for (const t of this.squares.get(`${a},${b}`) ?? []) this.near.add(t);
    for (const t of this.near) {
      t.going = t.outside(eye, who) < (t.going && !jumped ? SLACK : 0);
      const step = Math.min(1, passed / TAKES);
      t.keep = Math.min(1, Math.max(0, t.keep + (t.going ? -step : step)));
      if (t.before) {
        t.opening = t.before(eye, who) < (t.opening && !jumped ? SLACK : 0);
        t.open = Math.min(1, Math.max(0, t.open + (t.opening ? step : -step)));
      }
      if (!t.going && t.keep === 1 && !t.opening && !t.open) this.near.delete(t);
    }
    const open = [...this.near]
      .filter((t) => t.keep < 1 || t.open > 0)
      .sort(
        (a, b) => a.keep - b.keep || b.open - a.open || a.outside(eye, who) - b.outside(eye, who),
      );
    this.opened.clear();
    out.forEach((v, n) => {
      const t = open[n];
      if (t?.before) this.opened.set(n, t.open);
      if (t) v.set(t.x, t.z, t.keep);
      else v.set(1e6, 1e6, 1);
    });
  }
}
