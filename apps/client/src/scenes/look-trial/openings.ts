import type { Vector3 } from 'three';

/**
 * A tree goes when the camera is this near its bark (m), or the line from the camera to the player
 * is this near it: the camera keeps its distance and never comes in for a tree. One that follows
 * nobody goes by the trunk's middle.
 */
const BARK = 0.15;
const ALONE = 2.9;
/** What is smaller than a tent goes this near the box round it (m), a broad one nearer. */
const SMALL = 1.9;
const BROAD = 0.5;
/** What stands higher than this (m) goes when it is this near the line to the player (m). */
export const UPRIGHT = 1.2;
const HIDES = 0.15;
/** Half as wide as a lantern (m). */
const HEAD = 0.15;
/** Coming back takes this much more distance than going (m). */
const SLACK = 0.25;
/** How long anything takes to go or to come back (s): no blink, and too short to be a ghost. */
const TAKES = 0.28;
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
const AHEAD = 0.7;
/**
 * A tree already in the picture, but still cut by its edge, starts to go this long (s) ahead: it is
 * gone when it would reach the player, and never melts in the middle of the picture.
 */
const EDGE = 0.3;
/** And this long (s) if it is all in the picture, beside the player or in front of them. */
const MID = 0.3;
/**
 * A trunk that crosses the player this quickly (s) stays as it is: to go and come back would show
 * more than it does. Unless it does so this near the lens (m, from its bark), where it is a wall.
 */
const BRIEF = 0.22;
const WALL = 0.45;
/** A tree in the picture only grows back where it stands once it is this far out of the way (m). */
const WELL = 1.6;
/** A hut goes when it is this near the line to the player (m), */
const CANVAS = 0.3;
/** taken up to this far from them: what they stand against hides nothing (m). */
const AGAINST = 0.55;
/** Nearer than this to a trunk's line (m) a player has run into it. */
const TOUCH = 0.15;
/** Over how long (s) its pace is taken: one uneven step is no pace. */
const LATELY = 0.1;
/** Half as wide as the player's shoulders (m): a trunk hides them once its edge comes that near. */
const BODY = 0.3;
/** A trunk begins to fade this long (s) before it reaches the player: any earlier it hides nothing. */
const REACHES = 0.14;
/** How long it takes to fade, or to come back (s). */
const FADES = 0.3;
/** It comes back as soon as it is this far out of the way (m), unless it would be again this soon (s). */
const PAST = 0.12;
const AGAIN = 0.5;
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
  /** How far beside the player it was in the picture (rad). */
  beside: number;
  /** Whether it is a trunk: those stay away until nobody sees them come back. */
  tree: boolean;
  /** Whether someone at that spot would stand in it: there nobody walks. */
  stops?: (who: Eye) => boolean;
  /** How thick a trunk is, middle to bark (m); 0 for what is none. */
  bark: number;
  /** In the picture it only comes back this far out of the way (m). */
  well: number;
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
  /** Trees that fade now, each as one thing (`Through`): the forest leaves those out at once. */
  readonly seen: { x: number; z: number; keep: number }[] = [];
  private readonly squares = new Map<string, Thing[]>();
  private readonly near = new Set<Thing>();
  private readonly eye = { x: Infinity, z: 0 };
  private readonly who = { x: Infinity, z: 0 };
  /** How fast the camera and the player have been moving of late (m/s). */
  private readonly pace = { x: 0, z: 0 };
  private readonly goes = { x: 0, z: 0 };
  /** Where they will be soon if they go on like that. */
  private readonly soon = { x: 0, y: 0, z: 0 };
  private readonly then = { x: 0, y: 0, z: 0 };
  private time = 0;
  /** Whoever the player fights, if anyone. */
  private foe: Eye | null = null;

  /** `r`: how thick its trunk is, from the middle to the bark (m). */
  tree(x: number, z: number, r: number): void {
    this.add(x, z, this.bark(x, z, r), r + BARK, true, {
      stops: (who) => Math.hypot(who.x - x, who.z - z) < r + BARK + TOUCH,
      well: WELL,
      bark: r,
    });
  }
  private bark(x: number, z: number, r: number): Thing['outside'] {
    return (eye, who) => {
      const [ax, az] = [x - eye.x, z - eye.z];
      if (!who) return Math.hypot(ax, az) - ALONE;
      const [bx, bz] = [who.x - eye.x, who.z - eye.z];
      const far = bx * bx + bz * bz || 1;
      const along = (ax * bx + az * bz) / far;
      // Behind the player it hides nothing.
      if ((along - 1) * Math.sqrt(far) > r * 0.4) return Infinity;
      const t = Math.min(1, Math.max(0, along));
      return Math.hypot(ax - bx * t, az - bz * t) - r - Math.max(BARK, BODY * t);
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

  /**
   * What people left, standing at height `y`. `head`: what hangs from it, off to a side of the box
   * (in its own space), as a lantern does from its post's arm.
   */
  prop(
    at: { x: number; z: number; yaw: number; size: number },
    y: number,
    hold: Hold,
    head?: readonly [number, number, number],
  ): void {
    const [cos, sin] = [Math.cos(at.yaw), Math.sin(at.yaw)];
    const [w, h, d] = hold.map((v) => v * at.size) as [number, number, number];
    const broad = Math.min(1, Math.max(0, (hold[0] + hold[2] - 0.9) / 1.3));
    const line = SMALL + (BROAD - SMALL) * broad;
    const off = (px: number, py: number, pz: number) => {
      const [x, z] = [px - at.x, pz - at.z];
      const across = Math.max(0, Math.abs(x * cos - z * sin) - w);
      const along = Math.max(0, Math.abs(x * sin + z * cos) - d);
      return Math.hypot(across, Math.max(0, py - y - h), along);
    };
    const hung = head?.map((v) => v * at.size) as [number, number, number] | undefined;
    const covers = (px: number, py: number, pz: number) => {
      if (!hung) return off(px, py, pz);
      const [x, z] = [px - at.x, pz - at.z];
      const [a, b] = [x * cos - z * sin - hung[0], x * sin + z * cos - hung[2]];
      return Math.min(off(px, py, pz), Math.max(0, Math.hypot(a, py - y - hung[1], b) - HEAD));
    };
    this.add(at.x, at.z, (eye, who) => {
      const near = off(eye.x, eye.y, eye.z) - line;
      // A lamp on its post, a sign or a line of washing hides them from further off as well, and
      // whoever they fight, who stands beside that line.
      if (!who || h <= UPRIGHT) return near;
      const least = Math.min(near, between(covers, eye, who) - HIDES);
      return this.foe ? Math.min(least, between(covers, eye, this.foe) - HIDES) : least;
    });
  }

  /**
   * A hut, standing at height `y`: it goes whole once it is between the camera and the player, or
   * the camera is in it. So it never brings the camera nearer.
   */
  big(at: { x: number; z: number; yaw: number; size: number }, y: number, hold: Hold): void {
    const [cos, sin] = [Math.cos(at.yaw), Math.sin(at.yaw)];
    const [w, h, d] = hold.map((v) => v * at.size) as [number, number, number];
    const off = (px: number, py: number, pz: number) => {
      const [x, z] = [px - at.x, pz - at.z];
      const [a, b] = [Math.abs(x * cos - z * sin), Math.abs(x * sin + z * cos)];
      return Math.hypot(Math.max(0, a - w), Math.max(0, py - y - h), Math.max(0, b - d));
    };
    const outside = (eye: Eye, who?: Eye) => {
      if (!who) return off(eye.x, eye.y, eye.z) - BROAD;
      return between(off, eye, who) - CANVAS;
    };
    // It only hides what is behind it, so it may be back as soon as it does not.
    const stops = (who: Eye) => off(who.x, y, who.z) < TOUCH;
    this.add(at.x, at.z, outside, Math.hypot(w, d), true, { stops, well: SLACK });
  }

  /** Whether a trunk only sweeps past the player, in the picture, as the camera turns. */
  private passes(t: Thing, eye: Eye, who: Eye | undefined, ahead: number): boolean {
    if (!who || !t.tree || t.going || !t.bark || ahead > EDGE) return false;
    const PARTS = 6;
    let since = -1;
    for (let s = 0; s <= 2 * PARTS; s++) {
      const by = ((EDGE + BRIEF) * s) / (2 * PARTS);
      moved(this.soon, eye, this.pace, by);
      moved(this.then, who, this.goes, by);
      const covers = t.outside(this.soon, this.then) < 0;
      if (covers && Math.hypot(t.x - this.soon.x, t.z - this.soon.z) < t.bark + WALL) return false;
      if (covers && since < 0) since = by;
      if (!covers && since >= 0) return by - since <= BRIEF;
    }
    return false;
  }

  /** Whether a trunk hides the player, or will `soon` (s) if all goes on as it does. */
  private covers(t: Thing, eye: Eye, who: Eye, slack: number, soon: number): boolean {
    const PARTS = 6;
    for (let s = 0; s <= PARTS; s++) {
      moved(this.soon, eye, this.pace, (soon * s) / PARTS);
      moved(this.then, who, this.goes, (soon * s) / PARTS);
      if (s && t.stops?.(this.then)) return false;
      if (t.outside(this.soon, this.then) < slack) return true;
    }
    return false;
  }

  /** A trunk the camera follows someone past: away only for as long as it hides them. */
  private trunk(t: Thing, eye: Eye, who: Eye, passed: number): void {
    // What has begun is finished: half way and back again is a flicker.
    if (t.going) t.going = t.keep > 0 || this.covers(t, eye, who, PAST, AGAIN);
    else if (t.keep === 1)
      t.going = this.covers(t, eye, who, 0, REACHES) && !this.passes(t, eye, who, 0);
    const step = Math.min(1, passed / FADES);
    t.keep = Math.min(1, Math.max(0, t.keep + (t.going ? -step : step)));
    if (!t.going && t.keep === 1) this.near.delete(t);
  }

  private add(
    x: number,
    z: number,
    outside: Thing['outside'],
    r = WIDE,
    tree = false,
    { stops, well, bark = 0 }: Partial<Thing> & Pick<Thing, 'well'> = { well: 0 },
  ): void {
    const key = `${Math.floor(x / SQUARE)},${Math.floor(z / SQUARE)}`;
    const thing = {
      x,
      z,
      r,
      keep: 1,
      going: false,
      clear: Infinity,
      back: -Infinity,
      beside: Infinity,
      tree,
      stops,
      well,
      bark,
      outside,
    };
    const square = this.squares.get(key);
    if (square) square.push(thing);
    else this.squares.set(key, [thing]);
  }

  /**
   * Writes x, z and how much is left of each thing that is not whole to `out`. `who`: the player
   * the camera follows on its boom. `view`: half of what the picture shows across (rad). `foe`:
   * whom the player fights, at the height of their chest.
   */
  update(
    eye: Eye,
    time: number,
    out: readonly Vector3[],
    who?: Eye,
    view = VIEW,
    foe: Eye | null = null,
    shade?: readonly Vector3[],
  ): void {
    this.foe = foe;
    const jumped = !(Math.hypot(eye.x - this.eye.x, eye.z - this.eye.z) < JUMP);
    const passed = jumped ? Infinity : Math.max(0, time - this.time);
    pace(this.pace, this.eye, eye, passed);
    if (who) pace(this.goes, this.who, who, passed);
    this.eye.x = eye.x;
    this.eye.z = eye.z;
    this.who.x = who?.x ?? Infinity;
    this.who.z = who?.z ?? 0;
    this.time = time;
    const [i, k] = [Math.floor(eye.x / SQUARE), Math.floor(eye.z / SQUARE)];
    for (let a = i - 1; a <= i + 1; a++)
      for (let b = k - 1; b <= k + 1; b++)
        for (const t of this.squares.get(`${a},${b}`) ?? []) this.near.add(t);
    for (const t of this.near) {
      if (jumped) [t.clear, t.back] = [-Infinity, -Infinity];
      if (who && t.bark > 0) {
        this.trunk(t, eye, who, passed);
        continue;
      }
      const off = t.outside(eye, who);
      const across = who && !jumped ? inView(t, eye, who, view) : 1;
      const unseen = across === 0;
      const edge = t.tree && across < 1;
      let least = off;
      // On its way out of the picture it is let go: it would only melt on the way.
      const beside = who ? besideOf(t, eye, who) : 0;
      const leaves = t.tree && beside > t.beside;
      t.beside = beside;
      const ahead = unseen ? AHEAD : leaves && off > 0.25 ? 0 : edge ? EDGE : t.tree ? MID : 0;
      if (who)
        for (let s = 1; s <= 4 && ahead; s++) {
          const by = (ahead * s) / 4;
          moved(this.soon, eye, this.pace, by);
          moved(this.then, who, this.goes, by);
          // Nobody walks through a trunk: whoever heads for one comes round it, and which way is open.
          if (t.stops?.(this.then)) break;
          least = Math.min(least, t.outside(this.soon, this.then));
        }
      const hides = least < (t.going && !jumped ? SLACK : 0) && !this.passes(t, eye, who, ahead);
      if (hides) t.clear = Infinity;
      else t.clear = Math.min(t.clear, time);
      const may = !t.tree || !who || unseen || jumped || off > t.well;
      if (t.going && may && time - t.clear >= CLEAR) [t.going, t.back] = [false, time];
      else if (!t.going && hides && (unseen || time - t.back >= STAYS)) t.going = true;
      const step = unseen ? 1 : Math.min(1, passed / TAKES);
      t.keep = Math.min(1, Math.max(0, t.keep + (t.going ? -step : step)));
      if (!t.going && t.keep === 1 && time - t.back >= STAYS) {
        this.near.delete(t);
      }
    }
    const open = [...this.near]
      .filter((t) => t.keep < 1)
      .sort((a, b) => a.keep - b.keep || a.outside(eye, who) - b.outside(eye, who));
    this.seen.length = 0;
    out.forEach((v, n) => {
      const t = open[n];
      const whole = !!t && t.bark > 0;
      if (t) v.set(t.x, t.z, whole ? 0 : t.keep);
      else v.set(1e6, 1e6, 1);
      // Its shadow stays: the tree is still there.
      shade?.[n]?.set(whole ? 1e6 : v.x, whole ? 1e6 : v.y, whole ? 1 : v.z);
      if (whole) this.seen.push({ x: t.x, z: t.z, keep: t.keep });
    });
  }
}

/** How near the line from the camera to the player comes to what `off` measures from (m). */
function between(off: (x: number, y: number, z: number) => number, eye: Eye, who: Eye): number {
  const [bx, by, bz] = [who.x - eye.x, who.y - eye.y, who.z - eye.z];
  const far = Math.max(0, 1 - AGAINST / Math.max(Math.hypot(bx, bz), AGAINST));
  let least = Infinity;
  for (let i = 0; i <= 10; i++) {
    const t = (far * i) / 10;
    least = Math.min(least, off(eye.x + bx * t, eye.y + by * t, eye.z + bz * t));
  }
  return least;
}

type Flat = { x: number; z: number };
function pace(of: Flat, was: Flat, now: Flat, passed: number): void {
  if (!(passed > 0)) return;
  const [x, z] = [(now.x - was.x) / passed, (now.z - was.z) / passed];
  // Put there, not carried: it has no pace.
  if (!Number.isFinite(passed) || !(Math.hypot(x, z) < 40)) of.x = of.z = 0;
  else {
    const k = Math.min(1, passed / LATELY);
    of.x += (x - of.x) * k;
    of.z += (z - of.z) * k;
  }
}
function moved(to: Eye, from: Eye, by: Flat, seconds: number): void {
  to.x = from.x + by.x * seconds;
  to.y = from.y;
  to.z = from.z + by.z * seconds;
}

/** How far it is beside the player in the picture (rad). */
function besideOf(t: Flat, eye: Eye, who: Eye): number {
  const [ax, az, bx, bz] = [t.x - eye.x, t.z - eye.z, who.x - eye.x, who.z - eye.z];
  return Math.abs(Math.atan2(ax * bz - az * bx, ax * bx + az * bz));
}

/** 0 outside the picture, 1 wholly in it, 0.5 where its edge cuts through the thing. */
function inView(t: Thing, eye: Eye, who: Eye, view: number): 0 | 0.5 | 1 {
  const [ax, az] = [t.x - eye.x, t.z - eye.z];
  const off = besideOf(t, eye, who);
  // The player stands a little beside the middle of the picture.
  const wide = Math.atan2(t.r, Math.hypot(ax, az));
  return off > view + 0.12 + wide ? 0 : off + wide > view - 0.12 ? 0.5 : 1;
}
