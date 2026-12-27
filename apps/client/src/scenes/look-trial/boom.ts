import type { CameraCollider } from '../../camera/camera-collider';
import { T } from './uniforms';

/** Something the camera keeps out from behind of: metres. */
export interface Block {
  x: number;
  z: number;
  r: number;
  /** How high it reaches; a trunk has no end. */
  top?: number;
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
/** The camera is as far in as it goes while the bark is from the first to the second behind (m). */
const WORST = [NEAREST, NEAREST + CLEAR] as const;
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
  const full = Math.log(want / NEAREST);
  if (full <= 0) return want;
  const far = full / PASSING + WORST[1];
  const near: { along: number; peak: number }[] = [];
  let press = 0;
  for (const t of blocks) {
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
    const off = Math.max(0, WORST[0] - along, along - WORST[1]);
    // As it falls behind, the camera goes out no faster than it came in, and never past it.
    const stop = Math.log(want / Math.max(NEAREST, (along - CLEAR) / flat));
    const need = along > WORST[0] ? Math.max(full - PASSING * off, stop) : full - PASSING * off;
    press = Math.max(press, need - (full - peak));
    near.push({ along, peak });
  }
  // One past, the next not yet behind: in between it would go out only to come in again.
  for (const a of near)
    for (const b of near)
      if (a.along > WORST[1] && b.along < WORST[0])
        press = Math.max(
          press,
          Math.min(a.peak, b.peak) * (1 - smooth(...PAIR, a.along - b.along)),
        );
  return want * Math.exp(-Math.min(full, press));
}

/** A long, low thing as a row of round ones: `hold` is half its width, its height, half its depth. */
export function rowOf(
  at: { x: number; z: number; yaw: number; size: number },
  y: number,
  hold: readonly [number, number, number],
): Block[] {
  const [w, h, d] = hold.map((v) => v * at.size) as [number, number, number];
  const r = Math.min(w, d);
  const long = Math.max(w, d) - r;
  const n = Math.ceil(long / (r * 0.8));
  // Along its x or its z, turned about the upright axis the way the scene turns it.
  const [ux, uz] =
    w > d ? [Math.cos(at.yaw), -Math.sin(at.yaw)] : [Math.sin(at.yaw), Math.cos(at.yaw)];
  return Array.from({ length: 2 * n + 1 }, (_, i) => {
    const s = n ? (long * (i - n)) / n : 0;
    return { x: at.x + ux * s, z: at.z + uz * s, r, top: y + h };
  });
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

/** How quickly the camera follows where it should be (1/s): a third of a second for a whole move. */
const FOLLOWS = 20;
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
