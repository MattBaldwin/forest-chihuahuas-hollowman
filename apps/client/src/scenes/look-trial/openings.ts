import type { Vector3 } from 'three';
import { roofOf } from './boom';

/**
 * A tree goes when the camera is this near its bark (m), or the line from the camera to the player
 * is this near it: the camera keeps its distance and never comes in for a tree. One that follows
 * nobody goes by the trunk's middle.
 */
const BARK = 0.15;
const ALONE = 2.9;
/** What is smaller than a tent goes this near the box round it (m), a broad or low one nearer. */
const SMALL = 1.9;
const BROAD = 0.5;
/** What stands higher than this (m) goes when it is this near the line to the player (m). */
const UPRIGHT = 1.2;
const HIDES = 0.15;
/** A young tree goes when its needles are this near the line to the player (m). */
const NEEDLES = 0.2;
/** taken from so far under their chest (m), up to their back; and only comes back this far off (m). */
const LEGS = 0.7;
const BACK = 0.2;
const AWAY = 1;
/** Half as wide as a trail sign's post with its boards, or wider (m): the camera goes round it. */
export const SLIM = 0.75;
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
/** A tent stays a little longer (s): so much cloth there and gone again is a blink. */
const RESTS = 0.7;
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
/** and a tent in a fight when the lens is this near it (m): it would fill half the picture. */
const OVER = 0.9;
/** taken up to this far from them: what they stand against hides nothing (m). */
const AGAINST = 0.55;
/** Nearer than this to a trunk's line (m) a player has run into it. */
const TOUCH = 0.15;
/** Over how long (s) its pace is taken: one uneven step is no pace. */
const LATELY = 0.1;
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
  /** In the picture it only comes back this far out of the way (m). */
  well: number;
  /** Whether it may begin to go at all now; else always. */
  may?: () => boolean;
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
  /** How much lower than standing the player's chest is now (m): crouched, or down. */
  lower = 0;
  /** In a fight, or aiming, the camera does not rise over a tent (`Rise`): so there tents go. */
  still = false;

  /** `r`: how thick its trunk is, from the middle to the bark (m). */
  tree(x: number, z: number, r: number): void {
    this.add(x, z, this.bark(x, z, r), r + BARK, true, {
      stops: (who) => Math.hypot(who.x - x, who.z - z) < r + BARK + TOUCH,
      well: WELL,
    });
  }
  /**
   * A young tree, needled down to the grass and standing at height `y`: `r` wide at its foot and
   * `tall` (m), to a point. It hides somebody with its needles, not with its stem (`stem`, m).
   */
  young(x: number, z: number, y: number, r: number, tall: number, stem: number): void {
    const off = (px: number, py: number, pz: number) => {
      const wide = r * Math.min(1, Math.max(0, 1 - (py - y) / tall));
      return Math.hypot(px - x, pz - z) - wide;
    };
    // It is widest at their legs, and they walk right through it.
    const outside = (eye: Eye, who?: Eye) => {
      if (!who) return off(eye.x, eye.y, eye.z) - SMALL;
      const legs = { x: who.x, y: who.y - LEGS, z: who.z };
      return Math.min(between(off, eye, who, BACK), between(off, eye, legs, BACK)) - NEEDLES;
    };
    this.add(x, z, outside, r, true, {
      stops: (who) => Math.hypot(who.x - x, who.z - z) < stem + BARK + TOUCH,
      well: AWAY,
    });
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
    this.add(at.x, at.z, (eye, who) => outside(eye, who, this.foe, this.lower));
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
   * A tent, standing at height `y`, which the camera looks over on a walk. In a fight it goes once its
   * canvas is between the lens and the player's chest or shins, or at the lens. `hold` as `moundOf` has it.
   */
  tent(at: { x: number; z: number; yaw: number; size: number }, y: number, hold: Hold): void {
    const [cos, sin] = [Math.cos(at.yaw), Math.sin(at.yaw)];
    const [w, , d] = hold.map((v) => v * at.size) as [number, number, number];
    const roof = roofOf(w, hold[1] * at.size, d);
    const off = (px: number, py: number, pz: number) => {
      const [x, z] = [px - at.x, pz - at.z];
      const [a, b] = [Math.abs(x * cos - z * sin), Math.abs(x * sin + z * cos)];
      return Math.hypot(Math.max(0, a - w), Math.max(0, py - y - roof(a, b)), Math.max(0, b - d));
    };
    const outside = (eye: Eye, who?: Eye) => {
      if (!who) return off(eye.x, eye.y, eye.z) - BROAD;
      const legs = { x: who.x, y: who.y - LEGS, z: who.z };
      const hides = Math.min(between(off, eye, who, BACK), between(off, eye, legs, BACK)) - HIDES;
      return Math.min(hides, off(eye.x, eye.y, eye.z) - OVER);
    };
    const stops = (who: Eye) => off(who.x, y, who.z) < TOUCH;
    this.add(at.x, at.z, outside, Math.hypot(w, d), true, {
      stops,
      well: SLACK,
      may: () => this.still,
    });
  }

  private add(
    x: number,
    z: number,
    outside: Thing['outside'],
    r = WIDE,
    tree = false,
    { stops, well, may }: Partial<Thing> & Pick<Thing, 'well'> = { well: 0 },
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
      may,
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
      const hides = least < (t.going && !jumped ? SLACK : 0) && (t.going || (t.may?.() ?? true));
      if (hides) t.clear = Infinity;
      else t.clear = Math.min(t.clear, time);
      const may = !t.tree || !who || unseen || jumped || off > t.well;
      if (t.going && may && time - t.clear >= CLEAR) [t.going, t.back] = [false, time];
      else if (!t.going && hides && (unseen || time - t.back >= (t.may ? RESTS : STAYS)))
        t.going = true;
      const step = unseen ? 1 : Math.min(1, passed / TAKES);
      t.keep = Math.min(1, Math.max(0, t.keep + (t.going ? -step : step)));
      if (!t.going && t.keep === 1 && time - t.back >= RESTS) {
        this.near.delete(t);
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

/**
 * How far the camera is outside the line where something people left goes (m); below 0 it goes.
 * The same for either camera. `hold`, `head`: as `prop` has them.
 */
export function leftOut(
  at: { x: number; z: number; yaw: number; size: number },
  y: number,
  hold: Hold,
  head?: readonly [number, number, number],
): (eye: Eye, who?: Eye, foe?: Eye | null, lower?: number) => number {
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
  return (eye, who, foe, lower = 0) => {
    const to = off(eye.x, eye.y, eye.z);
    if (!who) return to - line;
    // The camera behind them looks over what is waist-high: that goes only at the lens or if it
    // hides them. By its distance alone a chair they walk past went and came back in full view.
    // Nor does a slim post or sign: beside them it covers nothing, and it faded in full view.
    const low = h <= UPRIGHT || Math.max(w, d) < SLIM;
    const near = to - (low ? BROAD : line);
    const hides = low ? 0.02 : HIDES;
    // A lamp on its post, a sign or a line of washing hides them from further off, and whoever
    // they fight, who stands beside that line.
    const least = Math.min(
      near,
      between(covers, eye, { x: who.x, y: who.y - lower, z: who.z }) - hides,
    );
    return foe ? Math.min(least, between(covers, eye, foe) - hides) : least;
  };
}

/** How near the line from the camera to the player comes to what `off` measures from (m). */
function between(
  off: (x: number, y: number, z: number) => number,
  eye: Eye,
  who: Eye,
  against = AGAINST,
): number {
  const [bx, by, bz] = [who.x - eye.x, who.y - eye.y, who.z - eye.z];
  const far = Math.max(0, 1 - against / Math.max(Math.hypot(bx, bz), against));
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
  const far = Math.hypot(ax, az);
  // Right above a tent its cloth is at the foot of the picture, wherever its middle lies.
  if (t.may && far < t.r + OVER) return 0.5;
  const wide = Math.atan2(t.r, far);
  return off > view + 0.12 + wide ? 0 : off + wide > view - 0.12 ? 0.5 : 1;
}
