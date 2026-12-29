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
/** `at` stands at height `y`; `hold` is half its width, its height, half its depth. */
export function moundOf(
  at: { x: number; z: number; yaw: number; size: number },
  y: number,
  hold: readonly [number, number, number],
): Mound {
  const [w, h, d] = hold.map((v) => v * at.size) as [number, number, number];
  const [cos, sin] = [Math.cos(at.yaw), Math.sin(at.yaw)];
  const top = (px: number, pz: number, none: number) => {
    const [x, z] = [px - at.x, pz - at.z];
    const [a, b] = [Math.abs(x * cos - z * sin), Math.abs(x * sin + z * cos)];
    const off = Math.hypot(Math.max(0, a - w), Math.max(0, b - d));
    if (off >= SKIRT) return none;
    // Down from a ridge along its longer side.
    const down = Math.min(1, w < d ? a / w : b / d);
    const top = y + h * (1 - (1 - EAVES) * down);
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
/** Longer than this between two pictures (s), or a clock set back, and it is simply there. */
const GAP = 0.5;
/** How far out to the side it still is when it is as near as it goes: the player in the middle. */
const ASIDE_NEAR = 0.3;
/** As near as it goes, as the logarithm of what it wants over what it has. */
const CLOSEST = 0.75;

/** The lens stays this far before a trunk's bark (m), which counts this much broader than it is. */
const BEFORE = 0.35;
const BROADER = 0.5;
/** Nearer than this to the player it never comes (m). */
const NEAREST = 0.9;
/** It looks this far ahead (s), in so many parts, */
const SEES = 1.1;
const PARTS = 14;
/** so that it comes in no quicker than this (logarithm of the distance, 1/s) and is there in time */
const GENTLY = 2.4;
/** with this much to spare (s): it follows a little behind. */
const SPARE = 0.24;
/** What only sweeps past the player this quickly (s) is let by, */
const SWEEPS = 0.2;
/** unless it does so this near the lens (m). */
const WALL = 0.5;

/**
 * How long the boom may be so that no trunk stands between its end and the player: the camera
 * comes in front of it. It goes by where the player will be, so it starts early and never jumps.
 */
export class Front {
  private readonly blocks: readonly Block[];
  private readonly was = { x: 0, z: 0, yaw: 0, time: Number.NEGATIVE_INFINITY };
  private readonly pace = { x: 0, z: 0, yaw: 0 };
  constructor(blocks: readonly Block[]) {
    this.blocks = blocks;
  }

  /** From the pivot at `x`, `z`, along (`dx`, `dz`), whose length is how level the boom lies. */
  boom(x: number, z: number, dx: number, dz: number, want: number, now: number): number {
    const { was, pace } = this;
    const passed = now - was.time;
    const yaw = Math.atan2(dx, dz);
    if (!(passed >= 0 && passed < GAP)) pace.x = pace.z = pace.yaw = 0;
    else if (passed > 0) {
      const k = Math.min(1, passed / 0.12);
      const turn = Math.atan2(Math.sin(yaw - was.yaw), Math.cos(yaw - was.yaw));
      pace.x += ((x - was.x) / passed - pace.x) * k;
      pace.z += ((z - was.z) / passed - pace.z) * k;
      pace.yaw += (turn / passed - pace.yaw) * k;
    }
    if (passed !== 0) [was.x, was.z, was.yaw, was.time] = [x, z, yaw, now];
    const level = Math.max(0.2, Math.hypot(dx, dz));
    const reach = want + 2 + Math.hypot(pace.x, pace.z) * SEES;
    let inward = 0;
    for (const b of this.blocks) {
      if (Math.hypot(b.x - x, b.z - z) > reach) continue;
      const ends = Array.from({ length: PARTS + 1 }, (_, i) => {
        const by = (SEES * i) / PARTS;
        return this.end(b, x + pace.x * by, z + pace.z * by, yaw + pace.yaw * by, want * level);
      });
      // From when to when it is in the way.
      const first = ends.findIndex((e) => e < Infinity);
      if (first < 0) continue;
      const wall = ends.some((e) => e < Infinity && e > want * level - WALL - BEFORE);
      const after = ends.findIndex((e, i) => i > first && e === Infinity);
      const brief = after > 0 && ((after - first) * SEES) / PARTS <= SWEEPS;
      if (first > 0 && brief && !wall) continue;
      ends.forEach((e, i) => {
        if (e === Infinity) return;
        const wait = Math.max(0, (SEES * i) / PARTS - SPARE);
        inward = Math.max(inward, Math.log(want / Math.max(NEAREST, e / level)) - GENTLY * wait);
      });
    }
    return want * Math.exp(-Math.max(0, inward));
  }

  /** How far along the ground the lens may be from the player, or Infinity if nothing is there. */
  private end(b: Block, x: number, z: number, yaw: number, far: number): number {
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const [ax, az] = [b.x - x, b.z - z];
    const r = b.r + BROADER;
    const [on, off] = [ax * sin + az * cos, Math.abs(ax * cos - az * sin)];
    if (off >= r || on <= 0) return Infinity;
    const bark = on - Math.sqrt(r * r - off * off);
    return bark - BEFORE < far ? Math.max(0, bark - BEFORE) : Infinity;
  }
}

/**
 * The trial's drawn ground, and `world`: the game's own collider where the ordinary world lies
 * underneath, or null where that world is this very place. Its tents and ground would then be there
 * twice, and the second time with hard edges: the camera would jump at them.
 *
 * Nothing that stands in the way brings the camera nearer: trees and huts go (`Openings`), and over
 * tents it looks (`Rise`). Only a slope behind the player does, down to `SLIDES`.
 */
export class GroundCollider implements CameraCollider {
  private readonly world: CameraCollider | null;
  private readonly ground: (x: number, z: number) => number;
  private readonly clock: () => number;
  private readonly mounds: readonly Mound[];
  private readonly front: Front | null;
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
    front: Front | null = null,
  ) {
    this.front = front;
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
    const clear = this.front?.boom(ox, oz, dx, dz, maxDist, this.clock()) ?? maxDist;
    const over = boomOver(this.ground, [ox, oy, oz], [dx, dy, dz], maxDist);
    const boom = this.eased(maxDist, Math.min(clear, over));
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
const FORESEES = 0.64;
const LOOKS = 4;
/** How quickly it goes up, and how much slower down again (1/s). */
const UP = 6;
const DOWN = 5;
/** Never quicker than this (rad/s), except to keep the lens off the canvas. */
const SWING = 1.35;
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

/** As far round the player as the camera ever goes for a trunk (rad), */
const ROUND = 0.5;
/** in steps this wide (rad), */
const NOTCH = 0.05;
/** never quicker than this (rad/s), and picking up speed no quicker than this (rad/s²). */
const AROUND = 1.1;
const GATHERS = 7;
/** It plans so many steps of so long (s) along the player's way and turn. */
const STEPS = 10;
const STEP = 0.16;
/** Bark this near the line to the player lets the trunk go (m), and it would rather have this. */
const TIGHT = 0.25;
const ROOM = 0.55;
/** What a trunk in the way costs, against being off by a radian and moving by a radian a second. */
const COVERS = 1;
const OFF = 0.08;
const MOVES = 0.03;
/** Turning faster than this (rad/s) is the player's own doing: the picture may move with it. */
const TURNS = 0.1;

/** What the player is doing, as far as the camera goes. */
export interface Going {
  /** The stick is held: the picture never slides by itself while the player stands. */
  walking: boolean;
  /** Nobody is fighting. A fight has a camera of its own, so then it is the player's own view. */
  calm?: boolean;
}

/**
 * How far round the player the camera swings, so that a trunk it passes goes by beside the line to
 * them and need not go away. It looks a good second ahead and weighs every way round: which side,
 * how early, and whether it is worth it at all. The player stays where they are in the picture.
 */
export class Round {
  private readonly blocks: readonly Block[];
  private at = 0;
  private speed = 0;
  private last = Number.NEGATIVE_INFINITY;
  private readonly was = { x: 0, z: 0, yaw: 0 };
  private readonly pace = { x: 0, z: 0, yaw: 0 };

  constructor(blocks: readonly Block[]) {
    this.blocks = blocks;
  }

  /** How much to add to the yaw (rad). `aside`: how far the camera stands to the right (m). */
  by(
    who: { x: number; z: number },
    yaw: number,
    now: number,
    distance: number,
    aside: number,
    { walking, calm = true }: Going,
  ): number {
    const passed = now - this.last;
    this.last = now;
    const { was, pace } = this;
    if (!(passed >= 0 && passed < GAP)) {
      this.at = this.speed = pace.x = pace.z = pace.yaw = 0;
    } else if (passed > 0) {
      const k = Math.min(1, passed / 0.12);
      const turn = Math.atan2(Math.sin(yaw - was.yaw), Math.cos(yaw - was.yaw));
      pace.x += ((who.x - was.x) / passed - pace.x) * k;
      pace.z += ((who.z - was.z) / passed - pace.z) * k;
      pace.yaw += (turn / passed - pace.yaw) * k;
      const still = calm && !walking && Math.abs(pace.yaw) < TURNS;
      const goal = !calm ? -BACK * this.at : still ? 0 : this.plan(who, yaw, distance, aside);
      const most = (calm ? GATHERS : Infinity) * passed;
      this.speed += Math.min(most, Math.max(-most, goal - this.speed));
      const next = this.at + this.speed * passed;
      this.at = Math.min(ROUND, Math.max(-ROUND, next));
      if (this.at !== next) this.speed = 0;
      if (Math.abs(this.at) < 1e-4 && Math.abs(goal) < 1e-3) this.at = this.speed = 0;
    }
    [was.x, was.z, was.yaw] = [who.x, who.z, yaw];
    return this.at;
  }

  /** The best way through the next steps, worked out from its end; returns how fast to start (rad/s). */
  private plan(who: { x: number; z: number }, yaw: number, boom: number, aside: number): number {
    const home = Math.max(-AROUND, Math.min(AROUND, -2.5 * this.at));
    const reach = boom + 2 + Math.hypot(this.pace.x, this.pace.z) * STEPS * STEP;
    const near = this.blocks.filter((b) => Math.hypot(b.x - who.x, b.z - who.z) < reach);
    if (!near.length) return home;
    const notches = Math.round(ROUND / NOTCH);
    const offs = Array.from({ length: 2 * notches + 1 }, (_, i) => (i - notches) * NOTCH);
    const far = Math.floor((AROUND * STEP) / NOTCH + 1e-6);
    let any = false;
    let after = offs.map(() => 0);
    for (let n = STEPS; n >= 1; n--) {
      const by = n * STEP;
      const [x, z] = [who.x + this.pace.x * by, who.z + this.pace.z * by];
      const here = offs.map((a) => {
        const bad = this.covered(near, x, z, yaw + this.pace.yaw * by + a, boom, aside);
        any ||= bad > 0;
        return COVERS * bad + OFF * Math.abs(a);
      });
      const best = here.map((cost, i) => {
        let least = Infinity;
        for (let k = Math.max(0, i - far); k <= Math.min(offs.length - 1, i + far); k++)
          least = Math.min(least, after[k]! + MOVES * ((k - i) / far) ** 2);
        return cost + (n === STEPS ? 0 : least);
      });
      after = best;
    }
    if (!any) return home;
    // From where it is, between two notches, to the one that is best to be at in a step's time.
    let [goal, least] = [0, Infinity];
    for (let v = -6; v <= 6; v++) {
      const speed = (AROUND * v) / 6;
      const to = (this.at + speed * STEP) / NOTCH + notches;
      if (to < 0 || to > offs.length - 1) continue;
      const i = Math.min(offs.length - 2, Math.floor(to));
      const then = after[i]! + (after[i + 1]! - after[i]!) * (to - i);
      const cost = then + MOVES * (v / 6) ** 2;
      if (cost < least - 1e-9) [goal, least] = [speed, cost];
    }
    return goal;
  }

  /** How much trunks are in the way between the player and a camera that looks along `yaw` (0..). */
  private covered(
    near: readonly Block[],
    x: number,
    z: number,
    yaw: number,
    boom: number,
    aside: number,
  ): number {
    const [sin, cos] = [Math.sin(yaw), Math.cos(yaw)];
    const [bx, bz] = [boom * sin + aside * cos, boom * cos - aside * sin];
    const all = bx * bx + bz * bz;
    let sum = 0;
    for (const t of near) {
      const [ax, az] = [t.x - x, t.z - z];
      // Someone runs up against it: they will come round it, and nobody knows on which side.
      if (Math.hypot(ax, az) < t.r + 0.3) continue;
      const on = Math.min(1, Math.max(0, (ax * bx + az * bz) / all));
      const gap = Math.hypot(ax - bx * on, az - bz * on) - t.r;
      if (gap < TIGHT) sum += 1;
      else if (gap < ROOM) sum += 0.3 * ((ROOM - gap) / (ROOM - TIGHT)) ** 2;
    }
    return sum;
  }

  /** Takes it out of where the camera is and where it looks, as `Rise.without` does. */
  without(
    eye: { x: number; z: number },
    dir: { x: number; z: number },
    who: { x: number; z: number },
  ): void {
    if (this.at === 0) return;
    const [s, c] = [Math.sin(-this.at), Math.cos(-this.at)];
    const turn = (v: { x: number; z: number }, x: number, z: number) => {
      const [a, b] = [v.x - x, v.z - z];
      v.x = x + a * c + b * s;
      v.z = z - a * s + b * c;
    };
    turn(eye, who.x, who.z);
    turn(dir, 0, 0);
  }
}
