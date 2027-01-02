import type { CameraCollider } from '../../camera/camera-collider';
import { T } from './uniforms';

/** A trunk the camera would rather have beside it than between it and the player: metres. */
export interface Block {
  x: number;
  z: number;
  r: number;
}

/** Shorter sweeps than this are not the boom: the step out to the shoulder (m). */
const BOOM = 1;

/** What is higher than this (m) and as big as a tent or a hut nobody walks up to closer than */
export const HEAD_HIGH = 1.6;
/** this (m): the camera could not look over it. */
export const STAND_OFF = 0.45;

/** As high as a tent (m): the camera looks over it, and it never goes. */
export const LOOKS_OVER = 2.3;
/** The lens stays this far off the canvas (m), */
const CLEARS = 0.35;
/** which slopes up to its walls over this much more (m), or the camera would hop up at them. */
const SKIRT = 1.2;
/** The sides of a tent are this much of its height, and its poles stand a little higher. */
const EAVES = 0.55;

export interface Mound {
  /** How high its roof is over a spot (m, world), `none` where it is not. */
  top(x: number, z: number, none: number): number;
  /** Whether any of it is this near a spot (m). */
  near(x: number, z: number, reach: number): boolean;
}
/** How high a tent's roof is (m), `a` and `b` from its middle: down from a ridge along its longer side. */
export const roofOf = (w: number, h: number, d: number) => (a: number, b: number) =>
  h * (1 - (1 - EAVES) * Math.min(1, w < d ? a / w : b / d));
/** `at` stands at height `y`; `hold` is half its width, its height, half its depth. */
export function moundOf(
  at: { x: number; z: number; yaw: number; size: number },
  y: number,
  hold: readonly [number, number, number],
): Mound {
  const [w, h, d] = hold.map((v) => v * at.size) as [number, number, number];
  const [cos, sin] = [Math.cos(at.yaw), Math.sin(at.yaw)];
  const roof = roofOf(w, h, d);
  const top = (px: number, pz: number, none: number) => {
    const [x, z] = [px - at.x, pz - at.z];
    const [a, b] = [Math.abs(x * cos - z * sin), Math.abs(x * sin + z * cos)];
    const off = Math.hypot(Math.max(0, a - w), Math.max(0, b - d));
    if (off >= SKIRT) return none;
    const top = y + roof(a, b);
    const t = 1 - off / SKIRT;
    return Math.max(none, y + (top - y) * t * t * (3 - 2 * t));
  };
  const wide = Math.hypot(w, d) + SKIRT;
  return { top, near: (x, z, reach) => Math.hypot(x - at.x, z - at.z) < wide + reach };
}

/** How far above the drawn ground the camera stays (m), and how much of that the camera adds. */
export const ABOVE = 0.4;
const ADDS = 0.2;
/** The ground never brings the camera nearer than this (m): from there it slides along it. */
export const SLIDES = 2.6;

/** It starts to come in when it is this much higher still, or a rise would stop it at once (m). */
const EASE = 0.6;

/**
 * How long the boom may be so that its end stays above the ground, looking up (m). Each point along
 * it holds the boom back the more, the nearer the ground it is.
 */
export function boomOver(
  ground: (x: number, z: number) => number,
  [ox, oy, oz]: readonly [number, number, number],
  [dx, dy, dz]: readonly [number, number, number],
  want: number,
): number {
  const STEPS = 40;
  let boom = want;
  for (let i = 1; i <= STEPS; i++) {
    const s = (want * i) / STEPS;
    const over = oy + dy * s - ground(ox + dx * s, oz + dz * s) - ABOVE;
    if (over < EASE) boom = Math.min(boom, s + (want - s) * Math.max(0, over / EASE));
  }
  return Math.max(Math.min(want, SLIDES), boom);
}

/** How quickly the camera follows where it should be (1/s): half a second for a whole move. */
const FOLLOWS = 13;
/** But never quicker than this (logarithm of the distance, 1/s): a tenth nearer in a thirtieth. */
const QUICKEST = 3.2;
/** Out it goes this much slower (the same measure), once nothing was in the way for so long (s). */
const OUT = 0.5;
const HOLDS = 0.8;
/** What would let it out by less than this is left alone (logarithm of the distance). */
const DEAD = 0.12;
/** In a room the boom is this share of what it is outdoors, and so long it takes to get there (s). */
const INSIDE = 0.8;
export const COMES_IN = 0.7;
/** Longer than this between two pictures (s), or a clock set back, and it is simply there. */
const GAP = 0.5;
/** How far out to the side it still is when it is as near as it goes: the player in the middle. */
const ASIDE_NEAR = 0.3;
/** As near as it goes, as the logarithm of what it wants over what it has. */
const CLOSEST = 0.75;

/**
 * The trial's drawn ground, and `world`: the game's own collider where the ordinary world lies
 * underneath, or null where that world is this very place. Its tents and ground would then be there
 * twice, and the second time with hard edges: the camera would jump at them.
 *
 * Nothing that stands in the way brings the camera nearer: trees and huts go (`Openings`), and over
 * tents it looks (`Rise`). Only a slope behind the player does, down to `SLIDES`, and a little of it
 * a room: its walls are left out of the picture instead (`Cutaway`).
 */
export class GroundCollider implements CameraCollider {
  private readonly world: CameraCollider | null;
  private readonly ground: (x: number, z: number) => number;
  private readonly clock: () => number;
  private readonly mounds: readonly Mound[];
  /** Whether a spot is in a room whose walls are left out of the picture (`Cutaway`). */
  private readonly within: (x: number, z: number) => boolean;
  private room = 0;
  /** How far in the camera is, as the logarithm of what it wants over what it has, and how fast. */
  private inward = 0;
  private speed = 0;
  private last = Number.NEGATIVE_INFINITY;
  /** When something was last in the way (s). */
  private needed = Number.NEGATIVE_INFINITY;
  constructor(
    world: CameraCollider | null,
    ground: (x: number, z: number) => number,
    clock: () => number = () => T.ltTime.value,
    mounds: readonly Mound[] = [],
    within: (x: number, z: number) => boolean = () => false,
  ) {
    this.within = within;
    this.mounds = mounds;
    this.ground = ground;
    this.clock = clock;
    this.world = world;
  }

  sweepSphere(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    radius: number,
  ): number | null {
    const hit = this.world?.sweepSphere(ox, oy, oz, dx, dy, dz, maxDist, radius) ?? null;
    if (maxDist < BOOM) {
      const near = Math.min(1, this.inward / CLOSEST);
      const side = maxDist * (1 - (1 - ASIDE_NEAR) * near);
      return near > 0 ? Math.min(side, hit ?? side) : hit;
    }
    const passed = this.clock() - this.last;
    const inside = this.within(ox, oz) ? 1 : 0;
    if (!(passed >= 0 && passed < GAP)) this.room = inside;
    else {
      const step = passed / COMES_IN;
      this.room += Math.max(-step, Math.min(step, inside - this.room));
    }
    const share = 1 - (1 - INSIDE) * this.room * this.room * (3 - 2 * this.room);
    const open = boomOver(this.ground, [ox, oy, oz], [dx, dy, dz], maxDist);
    const boom = this.eased(maxDist, open) * share;
    return boom < maxDist ? Math.min(boom, hit ?? boom) : hit;
  }

  /**
   * `to`, but never from one picture to the next: in with a spring that does not swing past, and
   * out only once nothing has been in the way for a while, and slowly.
   */
  private eased(want: number, to: number): number {
    const now = this.clock();
    const passed = now - this.last;
    this.last = now;
    let goal = Math.log(want / to);
    if (goal >= this.inward - DEAD && goal > 0) this.needed = now;
    // Between two things, or round in a circle, it would go out only to come in again.
    if (goal < this.inward && now - this.needed < HOLDS) goal = this.inward;
    const out = goal < this.inward;
    if (!(passed >= 0 && passed < GAP)) {
      this.inward = goal;
      this.speed = 0;
    } else if (passed > 0) {
      const off = this.inward - goal;
      const push = this.speed + FOLLOWS * off;
      const left = Math.exp(-FOLLOWS * passed);
      const next = goal + (off + push * passed) * left;
      const most = (out ? OUT : QUICKEST) * passed;
      const step = Math.min(most, Math.max(-most, next - this.inward));
      const held = Math.abs(next - this.inward) > most;
      this.speed = held ? step / passed : (this.speed - FOLLOWS * push * passed) * left;
      this.inward += step;
      if (Math.abs(this.inward - goal) < 1e-4 && Math.abs(this.speed) < 1e-3) this.inward = goal;
    }
    return want * Math.exp(-Math.max(0, this.inward));
  }

  /**
   * Straight down, for the height it must keep, the camera asks for the ground and gets the drawn
   * one, or what it looks over. The world would answer with the top of whatever solid thing is there, a tent's box say,
   * and the camera would hop up onto it and down again from one frame to the next.
   */
  castRay(...ray: Parameters<CameraCollider['castRay']>): number | null {
    const [ox, oy, oz, , dy, , reach] = ray;
    if (dy > -0.999) return this.world?.castRay(...ray) ?? null;
    const low = this.ground(ox, oz);
    // Over canvas a little higher than over earth: that is `Rise`'s to do, and this is for a fight.
    const up = this.mounds.reduce((most, m) => Math.max(most, m.top(ox, oz, low)), low);
    const down = oy - up - (ABOVE - ADDS);
    return down <= reach ? Math.max(0, down) : null;
  }
}

/** What must show of the player over a tent, from this high above their feet up (m). */
const SHOWS = 0.5;
/** Never steeper than this, looking down on them (rad). */
const STEEPEST = 0.7;
/** The canvas this near the lens, before it or behind (m), must be under it. */
const LENS = 0.3;
/** How far ahead it looks along the player's way and turn (s), in so many parts. */
const FORESEES = 0.9;
const LOOKS = 4;
/** How quickly it goes up, and how much slower down again (1/s). */
const UP = 5;
const DOWN = 3;
/** Never quicker than this (rad/s), except to keep the lens off the canvas. */
const SWING = 1.2;
/** Someone who takes aim or fights gets their own view back this quickly (1/s). */
const BACK = 12;

/**
 * How much steeper the camera looks down on the player than they asked for, so that it sees them
 * over a tent behind them. It goes round them on its boom and keeps looking at them: they stay where
 * they are in the picture, no nearer and no lower, and no tent has to go.
 */
export class Rise {
  private readonly mounds: readonly Mound[];
  private readonly ground: (x: number, z: number) => number;
  private at = 0;
  private speed = 0;
  private last = Number.NEGATIVE_INFINITY;
  private readonly was = { x: 0, z: 0, yaw: 0 };
  private readonly pace = { x: 0, z: 0, yaw: 0 };

  constructor(mounds: readonly Mound[], ground: (x: number, z: number) => number) {
    this.mounds = mounds;
    this.ground = ground;
  }

  /**
   * How much to take off the pitch (rad, not negative). `down`: how steeply the boom already leads
   * up from the player (rad); `aside`: how far the camera stands beside them (m, to the right).
   */
  over(
    who: { x: number; y: number; z: number },
    yaw: number,
    down: number,
    now: number,
    { pivotHeight, distance }: { pivotHeight: number; distance: number },
    aside: number,
    calm = true,
  ): number {
    const passed = now - this.last;
    this.last = now;
    const jumped = !(passed >= 0 && passed < GAP);
    const { was, pace } = this;
    if (jumped) pace.x = pace.z = pace.yaw = 0;
    else if (passed > 0) {
      const k = Math.min(1, passed / 0.12);
      const turn = Math.atan2(Math.sin(yaw - was.yaw), Math.cos(yaw - was.yaw));
      pace.x += ((who.x - was.x) / passed - pace.x) * k;
      pace.z += ((who.z - was.z) / passed - pace.z) * k;
      pace.yaw += (turn / passed - pace.yaw) * k;
    }
    [was.x, was.z, was.yaw] = [who.x, who.z, yaw];
    let want = 0;
    if (calm)
      for (let i = 0; i <= LOOKS; i++) {
        const by = (FORESEES * i) / LOOKS;
        const [x, z] = [who.x + pace.x * by, who.z + pace.z * by];
        const y = who.y + (i ? this.ground(x, z) - this.ground(who.x, who.z) : 0);
        want = Math.max(
          want,
          this.needs(x, y, z, yaw + pace.yaw * by, down, pivotHeight, distance, aside),
        );
      }
    if (jumped) [this.at, this.speed] = [want, 0];
    else {
      const rate = want > this.at ? UP : calm ? DOWN : BACK;
      const off = this.at - want;
      const push = this.speed + rate * off;
      const left = Math.exp(-rate * passed);
      const next = want + (off + push * passed) * left;
      const most = (calm ? SWING : Infinity) * passed;
      const step = Math.min(most, Math.max(-most, next - this.at));
      const held = Math.abs(next - this.at) > most;
      this.speed = held ? step / passed : (this.speed - rate * push * passed) * left;
      this.at += step;
      if (Math.abs(this.at) < 1e-4 && want === 0) this.at = this.speed = 0;
    }
    // Whatever the player does, the lens never goes into the canvas.
    const { x, y, z } = who;
    const least = this.needs(x, y, z, yaw, down, pivotHeight, distance, aside, false);
    if (least > this.at) {
      if (passed > 0 && !jumped) this.speed = Math.min(SWING, (least - this.at) / passed);
      this.at = least;
    }
    return Math.max(0, this.at);
  }

  /**
   * Takes the last rise out of where the camera is and where it looks: the beam and what the player
   * points at go by where they look themselves.
   */
  without(
    eye: { x: number; y: number; z: number },
    dir: { x: number; y: number; z: number },
    who: { x: number; y: number; z: number },
    yaw: number,
    { pivotHeight }: { pivotHeight: number },
  ): void {
    if (!(this.at > 0)) return;
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const [s, c] = [Math.sin(this.at), Math.cos(this.at)];
    // Round the axis across the picture, through the player's pivot.
    const turn = (v: { x: number; y: number; z: number }, x: number, y: number, z: number) => {
      const [on, up] = [-(v.x - x) * sin - (v.z - z) * cos, v.y - y];
      const by = on * c - up * s - on;
      v.x -= by * sin;
      v.z -= by * cos;
      v.y = y + on * s + up * c;
    };
    turn(eye, who.x, who.y + pivotHeight, who.z);
    turn(dir, 0, 0, 0);
  }

  /**
   * The least that clears every roof between here and the camera, and under the camera itself; or,
   * without `sight`, only under the camera.
   */
  private needs(
    x: number,
    y: number,
    z: number,
    yaw: number,
    down: number,
    pivot: number,
    boom: number,
    aside: number,
    sight = true,
  ): number {
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const near = this.mounds.filter((m) => m.near(x, z, boom + 2));
    if (!near.length) return 0;
    /** The highest canvas at each of so many places behind the player, as far as the lens reaches. */
    const PARTS = 16;
    const part = (boom + LENS + 0.3) / PARTS;
    const tops: number[] = [];
    for (let i = 1; i <= PARTS; i++) {
      let top = -Infinity;
      // A little to either side of the line of sight: the player is no line.
      for (const beside of [-0.3, 0, 0.3]) {
        const q = (aside * i * part) / boom + beside;
        const [at, on] = [x + sin * i * part + cos * q, z + cos * i * part - sin * q];
        for (const m of near) top = Math.max(top, m.top(at, on, -Infinity));
      }
      tops.push(top - y);
    }
    /** Steeper only ever clears more, so half and half again finds the least that does. */
    const clears = (by: number) => {
      const [far, high] = [boom * Math.cos(down + by), pivot + boom * Math.sin(down + by)];
      return tops.every((top, i) => {
        const s = (i + 1) * part;
        // Over everything up to the lens and just behind it; what is further off counts less.
        if (top > high - CLEARS + 2 * Math.max(0, s - far - LENS)) return false;
        return !sight || s >= far || top <= SHOWS + ((high - SHOWS) * s) / far - 0.05;
      });
    };
    if (clears(0)) return 0;
    let [low, by] = [0, Math.max(0, STEEPEST - down)];
    for (let i = 0; i < 9; i++) {
      const half = (low + by) / 2;
      if (clears(half)) by = half;
      else low = half;
    }
    return by;
  }
}

/** A trunk's bark this near the line from the camera past the player is in the way (m). */
const ROOM = 0.9;
/** So far ahead of the player it begins to count, and how far on it counts in full (m). */
const AHEAD = 4.5;
const FULL = 1.5;
/** The other shoulder must be this much better, for this long (s), before the camera goes over. */
const BETTER = 0.18;
const WAITS = 0.12;
/** Once over, it stays there at least this long (s). */
const STAYS = 1.2;
/** How quickly it goes over (1/s): about half a second, gently at both ends. */
const OVER = 9;
/** Turning faster than this (rad/s) sweeps things past that nobody walks up to, */
const TURNS = 0.5;
/** and this long after a turn (s) it is still one: a thumb on the glass goes in jerks. */
const SETTLES = 0.2;

/** What the player is doing, as far as the shoulder goes. */
export interface Going {
  /** The stick is held: the picture never slides by itself while the player stands. */
  walking: boolean;
  /** Nobody is fighting. A fight has a camera of its own, so then it is the player's own side. */
  calm?: boolean;
}

/**
 * Over which shoulder the camera looks, so that a trunk the player passes closely goes by beside
 * the camera and not between it and the player. Only the side changes, never where one looks.
 */
export class Shoulder {
  private readonly blocks: readonly Block[];
  private want = 1;
  private at = 1;
  private speed = 0;
  private last = Number.NEGATIVE_INFINITY;
  private changed = Number.NEGATIVE_INFINITY;
  private better = 0;
  /** Where the camera itself has got to: it follows `at` a little behind. */
  private shown = 1;
  private yaw = 0;
  private turned = Number.NEGATIVE_INFINITY;

  constructor(blocks: readonly Block[]) {
    this.blocks = blocks;
  }

  /**
   * `own`: the shoulder the player chose, 1 right or -1 left; `wide`, `boom`: how far the camera
   * stands out to the side and behind (m), `shoulderRate` how fast it follows (1/s). Returns where it is between the two, 1 to -1.
   *
   * It goes over only while the player walks, and stops where it is when they stop. While they turn
   * it neither goes over nor back: what is beside them then is not what they walk up to.
   */
  side(
    who: { x: number; z: number },
    yaw: number,
    own: 1 | -1,
    now: number,
    {
      shoulder,
      distance,
      shoulderRate,
    }: { shoulder: number; distance: number; shoulderRate: number },
    { walking, calm = true }: Going,
  ): number {
    const passed = now - this.last;
    this.last = now;
    const jumped = !(passed >= 0 && passed < GAP);
    const swung = Math.abs(Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw)));
    this.yaw = yaw;
    if (!jumped && swung > TURNS * passed) this.turned = now;
    const turning = now - this.turned < SETTLES;
    const [bad, other] = [
      this.trouble(who, yaw, this.want * shoulder, distance),
      this.trouble(who, yaw, -this.want * shoulder, distance),
    ];
    // The player's own side wins if nothing speaks against it.
    const gain = bad - other + (this.want === own ? 0 : other < 0.02 ? 2 * BETTER : 0);
    this.better = gain > BETTER && walking && !turning ? this.better + (jumped ? 0 : passed) : 0;
    if (jumped) this.want = this.at = this.shown = own;
    else if (!calm) this.want = own;
    else if (this.better >= WAITS && now - this.changed >= STAYS) {
      this.want = -this.want;
      this.changed = now;
      this.better = 0;
    }
    // Out of a trunk's way it goes on through a turn; back it waits until the turn is over.
    if (jumped || (calm && (!walking || (turning && this.want === own)))) {
      this.speed = 0;
      this.at = this.shown;
    } else {
      const off = this.at - this.want;
      const push = this.speed + OVER * off;
      const left = Math.exp(-OVER * passed);
      this.at = this.want + (off + push * passed) * left;
      this.speed = (this.speed - OVER * push * passed) * left;
      if (Math.abs(this.at - this.want) < 1e-3 && Math.abs(this.speed) < 1e-2) this.at = this.want;
      this.shown = this.at + (this.shown - this.at) * Math.exp(-shoulderRate * passed);
    }
    return this.at;
  }

  /** How much the worst trunk would be in the way with the camera `aside` of the player (m). */
  private trouble(who: { x: number; z: number }, yaw: number, aside: number, boom: number): number {
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    let most = 0;
    for (const t of this.blocks) {
      const [x, z] = [t.x - who.x, t.z - who.z];
      if (Math.abs(x) > 8 || Math.abs(z) > 8) continue;
      const ahead = -x * sin - z * cos;
      if (ahead > AHEAD || ahead < -boom) continue;
      const line = x * cos - z * sin;
      // The line of sight runs from the camera's shoulder to the player, and on beside them.
      const back = Math.min(1, Math.max(0, -ahead / boom));
      const near = Math.max(0, Math.abs(line - aside * (0.5 + 0.5 * back)) - t.r);
      const counts = Math.min(1, (AHEAD - ahead) / (AHEAD - FULL));
      most = Math.max(most, counts * Math.max(0, 1 - near / ROOM));
    }
    return most;
  }
}
