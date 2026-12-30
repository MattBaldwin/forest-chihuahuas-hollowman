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
/** A turn is taken over no more than this (s): once it stops, that has to be known at once. */
const TURNED = 0.06;
/** Where on the player it looks, to either side and up from their feet (m); `who` is their chest. */
const ACROSS = [-0.27, -0.16, -0.05, 0.05, 0.16, 0.27] as const;
const UP = [0.15, 0.5, 0.85, 1.2, 1.55] as const;
const CHEST = 1.1;
const ALONG = [0.1, 0.25, 0.4, 0.55, 0.7, 0.85, 0.95] as const;
/**
 * A tree goes when it covers this much of the player, or is about to, and still will a little later
 * (s): beside them it is left alone, and so is one that only sweeps past as the camera turns.
 */
const HALF = 0.5;
const SOON = 0.2;
const STILL = 0.35;
/** One tree gone, the next in line goes with it if it would hide them by then (s). */
const TOGETHER = [0.5, 0.65] as const;
/** It turns back if it has hardly begun and would now cover no more than this. */
const SPARED = 0.3;
const BEGUN = 0.5;
/** It does neither sooner than this after the other (s), unless it hides them now: no flicker. */
const TURNS = 0.1;
const AGAIN = 0.3;
/**
 * It only comes back once it is clear of the player by their own width on either side (m), has been
 * for this long and will be (s); and in a fight not before so long (s) after it went.
 */
const ASIDE = [-0.81, -0.54, -0.27, 0, 0.27, 0.54, 0.81] as const;
const RESTS = 0.2;
const FIGHT = 1;
/** Whoever they fight is this near them (m). */
const CLOSE = 5;
/** How long it takes to go and to come back (s). */
const GOES = 0.2;
/** The same if it already hides them as it starts: a turn that stopped dead behind it. */
const LATE = 0.1;
const COMES = 0.3;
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
  tall: number;
  top: number;
  /** For how long it has been clear of the player (s), when it went, and whether with another. */
  little: number;
  went: number;
  joined: boolean;
  late: boolean;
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
  private readonly trees = new Map<string, Thing>();
  private readonly squares = new Map<string, Thing[]>();
  private readonly near = new Set<Thing>();
  private readonly eye = { x: Infinity, z: 0 };
  private readonly who = { x: Infinity, z: 0 };
  /** How fast the camera and the player have been moving of late (m/s). */
  private readonly pace = { x: 0, z: 0 };
  private readonly goes = { x: 0, z: 0 };
  /** And how fast the camera goes round the player (rad/s). */
  private turns = 0;
  private bearing = 0;
  /** By how much it turned (rad) in how long (s), the latest first. */
  private readonly turned: [number, number][] = [];
  /** Where they will be soon if they go on like that. */
  private readonly soon = { x: 0, y: 0, z: 0 };
  private readonly then = { x: 0, y: 0, z: 0 };
  private time = 0;
  /** Whoever the player fights, if anyone. */
  private foe: Eye | null = null;

  /**
   * `r`: how thick its trunk is, from the middle to the bark (m); `tall`: how high all of it is,
   * if not as good as without end, and `y`: where it stands (m).
   */
  tree(x: number, z: number, r: number, tall = Infinity, y = 0): void {
    // Through the needles of a young one they walk; its stem is a tenth as thick.
    const stem = tall < Infinity ? r / 10 : r;
    const tree = this.add(x, z, this.bark(x, z, r), r + BARK, true, {
      stops: (who) => Math.hypot(who.x - x, who.z - z) < stem + BARK + TOUCH,
      well: WELL,
      bark: r,
      top: y + tall,
      tall,
    });
    this.trees.set(`${x},${z}`, tree);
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
  hung(at: { x: number; z: number }, near: number, tree?: { x: number; z: number }): void {
    const its = tree && this.trees.get(`${tree.x},${tree.z}`);
    this.add(at.x, at.z, (eye) =>
      its?.going ? -1 : Math.hypot(at.x - eye.x, at.z - eye.z) - near,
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
    const outside = leftOut(at, y, hold, head);
    this.add(at.x, at.z, (eye, who) => outside(eye, who, this.foe));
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

  /**
   * How much of the player a tree covers (0..1), by lines from the lens to all over their body: a
   * trunk goes straight up, a young tree with its needles (`tall`) to a point.
   */
  private covers(t: Thing, eye: Eye, who: Eye, over: readonly number[] = ACROSS): number {
    const [bx, bz] = [who.x - eye.x, who.z - eye.z];
    const far = Math.hypot(bx, bz) || 1;
    const foot = who.y - CHEST;
    let hidden = 0;
    for (const across of over) {
      const [dx, dz] = [bx + (across * bz) / far, bz - (across * bx) / far];
      const [px, pz] = [t.x - eye.x, t.z - eye.z];
      const along = (px * dx + pz * dz) / (dx * dx + dz * dz);
      // Behind the player it hides nothing; round the lens it hides all.
      if (along > 1) continue;
      const nearest = Math.max(0, along);
      if (Math.hypot(px - dx * nearest, pz - dz * nearest) >= t.bark) continue;
      for (const up of UP) {
        const clear = (on: number) => {
          const under = t.top - eye.y - (foot + up - eye.y) * on;
          const wide = t.bark * (t.tall < Infinity ? Math.min(1, under / t.tall) : 1);
          return Math.hypot(px - dx * on, pz - dz * on) >= wide;
        };
        // The line comes down to the player, and further on a young tree is wider.
        if (!clear(nearest) || (t.tall < Infinity && ALONG.some((on) => !clear(on)))) hidden++;
      }
    }
    return hidden / (over.length * UP.length);
  }

  /** How much of the player a tree covers in `s` seconds, if camera and player go on like this. */
  private later(t: Thing, eye: Eye, who: Eye, s: number, over?: readonly number[]): number {
    if (s === 0) return this.covers(t, eye, who, over);
    const { soon, then } = this;
    moved(then, who, this.goes, s);
    // Nobody walks through a trunk: whoever heads for one comes round it, and which way is open.
    if (t.stops?.(then)) return this.covers(t, eye, who, over);
    // The camera goes with the player and round them, not straight on.
    const [x, z] = [eye.x - who.x, eye.z - who.z];
    const [sin, cos] = [Math.sin(this.turns * s), Math.cos(this.turns * s)];
    soon.x = then.x + x * cos - z * sin;
    soon.y = eye.y;
    soon.z = then.z + x * sin + z * cos;
    return this.covers(t, soon, then, over);
  }

  /** The trees the camera follows someone past: out of the way only while they really hide them. */
  private trunks(eye: Eye, who: Eye, passed: number, view: number): void {
    const near = [...this.near].filter((t) => t.bark > 0);
    let starts = false;
    for (const t of near) {
      const [now, soon, still] = [0, SOON, STILL].map((s) => this.later(t, eye, who, s));
      const hides = Math.max(now!, soon!) >= HALF && still! >= HALF;
      if (!t.going && hides && (now! >= HALF || this.time - t.back >= AGAIN)) {
        [t.going, t.joined, t.went, t.late] = [true, false, this.time, now! >= HALF];
        starts = true;
      } else if (t.going && t.keep > BEGUN && this.time - t.went >= TURNS) {
        const most = Math.max(now!, soon!, still!, ...(t.joined ? this.joining(t, eye, who) : []));
        if (most < SPARED) [t.going, t.back] = [false, this.time];
      }
    }
    const fights = !!this.foe && Math.hypot(this.foe.x - who.x, this.foe.z - who.z) < CLOSE;
    for (const t of near) {
      if (
        starts &&
        !t.going &&
        this.time - t.back >= AGAIN &&
        Math.max(...this.joining(t, eye, who)) >= HALF
      )
        [t.going, t.joined, t.went, t.late] = [true, true, this.time, false];
      if (t.going && t.keep === 0) {
        const clear = [0, SOON, STILL].every((s) => this.later(t, eye, who, s, ASIDE) === 0);
        // One that was in line only: it has yet to come before them.
        const waits = t.joined && Math.max(...this.joining(t, eye, who)) >= HALF;
        // Nor does it come back before whoever they fight.
        const foe = fights && this.covers(t, eye, this.foe!) > 0;
        t.little = clear && !waits && !foe ? t.little + passed : 0;
        const rested = t.little >= RESTS - 1e-6 && this.time - t.went >= (fights ? FIGHT : 0);
        if (rested) [t.going, t.joined, t.back] = [false, false, this.time];
      } else t.little = 0;
      const unseen = inView(t, eye, who, view) === 0;
      const step = unseen ? 1 : Math.min(1, passed / (!t.going ? COMES : t.late ? LATE : GOES));
      // Fifths and sixths never add up to quite nothing: left at that, it is drawn once more.
      const left = Math.round((t.keep + (t.going ? -step : step)) * 1e4) / 1e4;
      t.keep = Math.min(1, Math.max(0, left));
      if (!t.going && t.keep === 1) this.near.delete(t);
    }
  }
  private joining(t: Thing, eye: Eye, who: Eye): number[] {
    return TOGETHER.map((s) => this.later(t, eye, who, s));
  }

  private add(
    x: number,
    z: number,
    outside: Thing['outside'],
    r = WIDE,
    tree = false,
    {
      stops,
      well,
      bark = 0,
      tall = Infinity,
      top = Infinity,
    }: Partial<Thing> & Pick<Thing, 'well'> = { well: 0 },
  ): Thing {
    const key = `${Math.floor(x / SQUARE)},${Math.floor(z / SQUARE)}`;
    const thing: Thing = {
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
      tall,
      top,
      little: 0,
      went: -Infinity,
      joined: false,
      late: false,
      outside,
    };
    const square = this.squares.get(key);
    if (square) square.push(thing);
    else this.squares.set(key, [thing]);
    return thing;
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
    if (who) {
      pace(this.goes, this.who, who, passed);
      const bearing = Math.atan2(eye.z - who.z, eye.x - who.x);
      const by = Math.atan2(Math.sin(bearing - this.bearing), Math.cos(bearing - this.bearing));
      if (jumped) this.turned.length = this.turns = 0;
      else if (passed > 0) {
        this.turned.unshift([by, passed]);
        let [all, took, n] = [0, 0, 0];
        for (; n < this.turned.length && took < TURNED - 1e-3; n++) {
          all += this.turned[n]![0];
          took += this.turned[n]![1];
        }
        this.turned.length = n;
        this.turns = all / took;
      }
      this.bearing = bearing;
    }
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
      if (who && t.bark > 0) continue;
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
      const hides = least < (t.going && !jumped ? SLACK : 0);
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
    if (who) this.trunks(eye, who, passed, view);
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

/**
 * How far the camera is outside the line where something people left goes (m); below 0 it goes.
 * The same for either camera. `hold`, `head`: as `prop` has them.
 */
export function leftOut(
  at: { x: number; z: number; yaw: number; size: number },
  y: number,
  hold: Hold,
  head?: readonly [number, number, number],
): (eye: Eye, who?: Eye, foe?: Eye | null) => number {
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
  return (eye, who, foe) => {
    const near = off(eye.x, eye.y, eye.z) - line;
    // A lamp on its post, a sign or a line of washing hides them from further off as well, and
    // whoever they fight, who stands beside that line.
    if (!who || h <= UPRIGHT) return near;
    const least = Math.min(near, between(covers, eye, who) - HIDES);
    return foe ? Math.min(least, between(covers, eye, foe) - HIDES) : least;
  };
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
