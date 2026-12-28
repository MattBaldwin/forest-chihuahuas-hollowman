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

/** As high as a tent (m): the camera rises over it instead of coming in, and it never has to go. */
export const LOOKS_OVER = 2.3;
/** It clears its top by this much (m), and is up there gently from this far beside it on (m). */
const CLEARS = 0.15;
const SLOPE = 2.6;
/** What the camera rises over: how high the ground is for it at a spot that is `low` by itself. */
export type Mound = (x: number, z: number, low: number) => number;
/** `at` stands at height `y`; `hold` is half its width, its height, half its depth. */
export function moundOf(
  at: { x: number; z: number; yaw: number; size: number },
  y: number,
  hold: readonly [number, number, number],
): Mound {
  const [w, h, d] = hold.map((v) => v * at.size) as [number, number, number];
  const [cos, sin] = [Math.cos(at.yaw), Math.sin(at.yaw)];
  return (px, pz, low) => {
    const [x, z] = [px - at.x, pz - at.z];
    const off = Math.hypot(
      Math.max(0, Math.abs(x * cos - z * sin) - w),
      Math.max(0, Math.abs(x * sin + z * cos) - d),
    );
    if (off >= SLOPE) return low;
    const t = 1 - off / SLOPE;
    return low + Math.max(0, y + h + CLEARS - low) * t * t * (3 - 2 * t);
  };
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

/**
 * The trial's drawn ground, and `world`: the game's own collider where the ordinary world lies
 * underneath, or null where that world is this very place. Its tents and ground would then be there
 * twice, and the second time with hard edges: the camera would jump at them.
 *
 * Nothing that stands in the way brings the camera nearer: trees and huts go (`Openings`), and over
 * tents it rises. Only a slope behind the player does, down to `SLIDES`.
 */
export class GroundCollider implements CameraCollider {
  private readonly world: CameraCollider | null;
  private readonly ground: (x: number, z: number) => number;
  private readonly clock: () => number;
  private readonly mounds: readonly Mound[];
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
  ) {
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
    const boom = this.eased(maxDist, boomOver(this.ground, [ox, oy, oz], [dx, dy, dz], maxDist));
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
    const up = this.mounds.reduce((most, m) => Math.max(most, m(ox, oz, low)), low);
    const down = oy - up - (ABOVE - ADDS);
    return down <= reach ? Math.max(0, down) : null;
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
