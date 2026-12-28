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
/** Shorter sweeps than this are not the boom: the step out to the shoulder. */
const BOOM = 1;

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};
/**
 * How much the player may grow or shrink on the screen, as a share of their height: for a metre
 * walked towards a block or away from it, and for a metre that it is further out to the side. In a
 * thirtieth of a second that is 4 % at a walk and 7 % at a run; turning, under 5 % a degree.
 */
const PASSING = 0.33;
const ASIDE = 1;
/** Blocks this close behind one another count as one, and hardly at all from the second on (m). */
const PAIR = [3.3, 4.6] as const;

/**
 * How long the camera's boom may be so that nothing big comes between it and the player (m).
 * `ox, oy, oz` is where it starts, `dx, dy, dz` how far it goes for each metre of its length. A
 * function of where everything is, not of time: the camera comes in long before a trunk is behind
 * the player and goes out again after it, however fast or slow they turn or walk. The player's
 * size on the screen goes with one over the distance, so it is the logarithm that has set slopes:
 * of several blocks the most pressing counts, and between two close together it stays in.
 */
export function boomPast(
  blocks: readonly Block[],
  [ox, oy, oz]: readonly [number, number, number],
  [dx, dy, dz]: readonly [number, number, number],
  want: number,
): number {
  const flat = Math.hypot(dx, dz);
  if (flat < 0.05) return want;
  const near: { along: number; peak: number; least: number }[] = [];
  let [press, most] = [0, 0];
  for (const t of blocks) {
    // The camera is as far in as it goes while the bark is from `least` to `CLEAR` more behind.
    const least = t.nearest ?? NEAREST;
    const full = Math.log(want / least);
    if (full <= 0) continue;
    const far = full / PASSING + least + CLEAR;
    const [x, z] = [t.x - ox, t.z - oz];
    if (Math.abs(x) > far + t.r || Math.abs(z) > far + t.r) continue;
    // How far behind the player its bark is, and how far beside the way back to the camera.
    const along = (x * dx + z * dz) / flat - t.r;
    const beside = Math.abs(x * dz - z * dx) / flat - t.r - CLEAR;
    // The line of sight clears a low one: the more so, the further back it stands.
    const sight = oy - WAIST + (Math.max(0, along) * (dy * want + WAIST)) / (want * flat);
    const over = t.top === undefined ? 0 : Math.max(0, sight - t.top);
    // Straight ahead of the player it is in nobody's way, and nobody walks through it.
    const front = Math.min(1, Math.max(0, -along)) * Math.max(0, -beside);
    // Far back, by the angle: a turn sweeps what is far across faster.
    const slope = ASIDE / Math.max(1, Math.hypot(x, z) / 3.6);
    const peak = full - slope * (Math.max(0, beside) + front) - 2 * over;
    if (peak <= 0) continue;
    const off = Math.max(0, least - along, along - least - CLEAR);
    // As it falls behind, the camera goes out no faster than it came in, and never past it.
    const stop = Math.log(want / Math.max(least, (along - CLEAR) / flat));
    const need = along > least ? Math.max(full - PASSING * off, stop) : full - PASSING * off;
    press = Math.max(press, need - (full - peak));
    most = Math.max(most, full);
    near.push({ along, peak, least });
  }
  // One past, the next not yet behind: in between it would go out only to come in again.
  for (const a of near)
    for (const b of near)
      if (a.along > a.least + CLEAR && b.along < b.least)
        press = Math.max(
          press,
          Math.min(a.peak, b.peak) * (1 - smooth(...PAIR, a.along - b.along)),
        );
  return want * Math.exp(-Math.min(most, press));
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
        boomPast(this.blocks, [ox, oy, oz], [dx, dy, dz], maxDist),
        boomOver(this.ground, [ox, oy, oz], [dx, dy, dz], maxDist),
      ),
    );
    return boom < maxDist ? Math.min(boom, hit ?? boom) : hit;
  }

  /** `to`, but never from one picture to the next: a spring that does not swing past. */
  private eased(want: number, to: number): number {
    const now = this.clock();
    const passed = now - this.last;
    this.last = now;
    const goal = Math.log(want / to);
    if (!(passed >= 0 && passed < GAP)) {
      this.inward = goal;
      this.speed = 0;
    } else if (passed > 0) {
      const off = this.inward - goal;
      const push = this.speed + FOLLOWS * off;
      const left = Math.exp(-FOLLOWS * passed);
      const next = goal + (off + push * passed) * left;
      const most = QUICKEST * passed;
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
/** Turning faster than this (rad/s) sweeps trunks past that nobody walks up to. */
const TURNS = 0.5;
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
