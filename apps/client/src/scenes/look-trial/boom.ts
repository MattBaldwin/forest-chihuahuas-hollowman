import type { CameraCollider } from '../../camera/camera-collider';
import { T } from './uniforms';

/** Something the camera keeps out from behind of: metres. */
export interface Block {
  x: number;
  z: number;
  r: number;
  /** How high it reaches; a trunk has no end. */
  top?: number;
  /** Where the camera may come nearer than `NEAREST`, how near (m). */
  nearest?: number;
}

/** The camera stops this far in front of a block (m), but never nearer to the player than this. */
export const CLEAR = 0.35;
export const NEAREST = 1.2;
/** What hides the player from the waist up is in the way: so far below the boom's start (m). */
const WAIST = 1;
/** For a trunk, which goes by itself when it is in the way (`Openings`): not to a head and shoulders. */
export const NEAREST_TRUNK = 2;
/** Shorter sweeps than this are not the boom: the step out to the shoulder. */
const BOOM = 1;

/** What comes this near the way back to the camera (m) is in it. */
const GRAZES = 0.2;

/**
 * How far back the camera can go before something solid is between it and the player (m). Only what
 * is behind the player counts, and only if it is in the way: not what they walk up to or pass by.
 */
export function boomTo(
  blocks: readonly Block[],
  [ox, oy, oz]: readonly [number, number, number],
  [dx, dy, dz]: readonly [number, number, number],
  want: number,
): number {
  const flat = Math.hypot(dx, dz);
  if (flat < 0.05) return want;
  let boom = want;
  for (const t of blocks) {
    const [x, z] = [t.x - ox, t.z - oz];
    const wide = t.r + GRAZES;
    const along = (x * dx + z * dz) / flat;
    if (along <= 0 || along - wide > want * flat) continue;
    const beside = Math.abs(x * dz - z * dx) / flat;
    if (beside >= wide) continue;
    const bark = along - Math.sqrt(wide * wide - beside * beside) + GRAZES - CLEAR;
    // The line of sight to the player's waist clears a low one.
    const sight = oy - WAIST + (Math.max(0, bark) * (dy * want + WAIST)) / (want * flat);
    if (t.top !== undefined && sight > t.top) continue;
    boom = Math.min(boom, Math.max(t.nearest ?? NEAREST, bark / flat));
  }
  return boom;
}

/** Higher than this (m) the camera, near the player, cannot look over it. */
export const HEAD_HIGH = 1.6;
/** Before what is that high it may come this near to the player (m), instead of behind it. */
const CLOSE = 0.7;
/** And there nobody walks up closer than this (m), or there would be no room in between. */
export const STAND_OFF = 0.45;

/**
 * A big thing as round ones: `hold` is half its width, its height, half its depth. A low one is a
 * row; a tall one has them along all its sides, so that the camera is kept from its corners too.
 */
export function rowOf(
  at: { x: number; z: number; yaw: number; size: number },
  y: number,
  hold: readonly [number, number, number],
): Block[] {
  const [w, h, d] = hold.map((v) => v * at.size) as [number, number, number];
  const tall = h > HEAD_HIGH;
  const r = Math.min(w, d) * (tall ? 0.5 : 1);
  const line = (half: number) => {
    const n = Math.ceil((half - r) / (r * 0.8));
    return Array.from({ length: 2 * n + 1 }, (_, i) => (n ? ((half - r) * (i - n)) / n : 0));
  };
  const [cos, sin] = [Math.cos(at.yaw), Math.sin(at.yaw)];
  const more = tall ? { nearest: CLOSE } : {};
  // Along its x and its z, turned about the upright axis the way the scene turns it.
  return line(w).flatMap((a) =>
    line(d).map((b) => ({
      x: at.x + a * cos + b * sin,
      z: at.z - a * sin + b * cos,
      r,
      top: y + h,
      ...more,
    })),
  );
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
/** Turning faster than this (rad/s) sweeps things past that nobody walks up to. */
const TURNS = 0.5;
/** It looks this far ahead (s), at the pace of about so long (s). */
const SOON = [0, 0.15, 0.3] as const;
const LATELY = 0.12;
/** Longer than this between two pictures (s), or a clock set back, and it is simply there. */
const GAP = 0.5;
/** How far out to the side it still is when it is as near as it goes: the player in the middle. */
const ASIDE_NEAR = 0.3;

/**
 * The trial's trunks, big props and drawn ground, and `world`: the game's own collider where the
 * ordinary world lies underneath, or null where that world is this very place. Its tents and ground
 * would then be there twice, and the second time with hard edges: the camera would jump at them.
 */
export class BlockCollider implements CameraCollider {
  private readonly world: CameraCollider | null;
  private readonly blocks: readonly Block[];

  private readonly ground: (x: number, z: number) => number;
  private readonly clock: () => number;
  /** How far in the camera is, as the logarithm of what it wants over what it has, and how fast. */
  private inward = 0;
  private speed = 0;
  private last = Number.NEGATIVE_INFINITY;
  /** When something was last in the way (s). */
  private needed = Number.NEGATIVE_INFINITY;
  /** Where the boom started last, and how it moves of late (m/s, rad/s). */
  private x = 0;
  private z = 0;
  private yaw = 0;
  private vx = 0;
  private vz = 0;
  private spin = 0;

  constructor(
    world: CameraCollider | null,
    blocks: readonly Block[],
    ground: (x: number, z: number) => number,
    clock: () => number = () => T.ltTime.value,
  ) {
    this.ground = ground;
    this.clock = clock;
    this.world = world;
    this.blocks = blocks;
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
      const near = Math.min(1, this.inward / 1.2);
      const side = maxDist * (1 - (1 - ASIDE_NEAR) * near);
      return near > 0 ? Math.min(side, hit ?? side) : hit;
    }
    const boom = this.eased(
      maxDist,
      Math.min(
        this.clearOf([ox, oy, oz], [dx, dy, dz], maxDist),
        boomOver(this.ground, [ox, oy, oz], [dx, dy, dz], maxDist),
      ),
    );
    return boom < maxDist ? Math.min(boom, hit ?? boom) : hit;
  }

  /** The same a moment ahead, as the player and the camera are going, so that it is in in time. */
  private clearOf(
    from: readonly [number, number, number],
    way: readonly [number, number, number],
    want: number,
  ): number {
    const passed = this.clock() - this.last;
    const yaw = Math.atan2(way[0], way[2]);
    if (passed > 0) {
      const part = passed < GAP ? 1 - Math.exp(-passed / LATELY) : 0;
      const turn = Math.atan2(Math.sin(yaw - this.yaw), Math.cos(yaw - this.yaw));
      this.vx = part && this.vx + ((from[0] - this.x) / passed - this.vx) * part;
      this.vz = part && this.vz + ((from[2] - this.z) / passed - this.vz) * part;
      this.spin = part && this.spin + (turn / passed - this.spin) * part;
      [this.x, this.z, this.yaw] = [from[0], from[2], yaw];
    }
    const flat = Math.hypot(way[0], way[2]);
    let boom = want;
    for (const t of SOON) {
      const a = yaw + this.spin * t;
      boom = Math.min(
        boom,
        boomTo(
          this.blocks,
          [from[0] + this.vx * t, from[1], from[2] + this.vz * t],
          [Math.sin(a) * flat, way[1], Math.cos(a) * flat],
          want,
        ),
      );
    }
    return boom;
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
    const turning = Math.abs(this.spin) > TURNS && Math.hypot(this.vx, this.vz) < 0.5;
    if ((goal >= this.inward - DEAD && goal > 0) || turning) this.needed = now;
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
   * one. The world would answer with the top of whatever solid thing is there, a tent's box say,
   * and the camera would hop up onto it and down again from one frame to the next.
   */
  castRay(...ray: Parameters<CameraCollider['castRay']>): number | null {
    const [ox, oy, oz, , dy, , reach] = ray;
    if (dy > -0.999) return this.world?.castRay(...ray) ?? null;
    const down = oy - this.ground(ox, oz) - (ABOVE - ADDS);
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
/** And this long after a turn (s) it is still one: a thumb on the glass goes in jerks. */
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
    this.blocks = blocks.filter((b) => b.top === undefined);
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
