import type { CameraCollider } from '../../camera/camera-collider';

/** A trunk the camera keeps out of the way of: metres. */
export interface Trunk {
  x: number;
  z: number;
  r: number;
}

/** The camera stops this far in front of the bark (m), but never nearer to the player than this. */
export const CLEAR = 0.35;
export const NEAREST = 0.9;
/** From this far beside the bark (m) the camera starts to come in; at `CLEAR` it is past. */
const EARLY = 1.5;
/** Shorter sweeps than this are not the boom: the step out to the shoulder. */
const BOOM = 1;

const smooth = (from: number, to: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/**
 * How long the camera's boom may be so that no trunk comes between it and the player (m). `ox, oz`
 * is where it starts, `dx, dz` how far it goes sideways for each metre of its length. A smooth
 * function of where everything is, not of time: turning past a tree, the camera comes in before
 * the trunk is behind the player and goes out again after it, however fast or slow the turn.
 */
export function boomPast(
  trunks: readonly Trunk[],
  ox: number,
  oz: number,
  dx: number,
  dz: number,
  want: number,
): number {
  const flat = Math.hypot(dx, dz);
  if (flat < 0.05) return want;
  let boom = want;
  for (const t of trunks) {
    const [x, z] = [t.x - ox, t.z - oz];
    const along = (x * dx + z * dz) / flat;
    if (along <= 0 || along - t.r - CLEAR >= want * flat) continue;
    const beside = Math.abs(x * dz - z * dx) / flat - t.r;
    if (beside >= EARLY) continue;
    const stop = Math.max(NEAREST, (along - t.r - CLEAR) / flat);
    if (stop >= want) continue;
    // Beside the player it is in nobody's way.
    const between = (1 - smooth(CLEAR, EARLY, beside)) * smooth(0.1, 0.6, along);
    boom = Math.min(boom, want + (stop - want) * between);
  }
  return boom;
}

/** How far above the drawn ground the camera stays (m). */
export const ABOVE = 0.4;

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
  return Math.max(Math.min(want, NEAREST), boom);
}

/** The game's own collider, and the trial's trunks and drawn ground, which the ordinary world knows nothing of. */
export class TrunkCollider implements CameraCollider {
  private readonly world: CameraCollider;
  private readonly trunks: readonly Trunk[];

  private readonly ground: (x: number, z: number) => number;

  constructor(
    world: CameraCollider,
    trunks: readonly Trunk[],
    ground: (x: number, z: number) => number,
  ) {
    this.ground = ground;
    this.world = world;
    this.trunks = trunks;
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
    const hit = this.world.sweepSphere(ox, oy, oz, dx, dy, dz, maxDist, radius);
    if (maxDist < BOOM) return hit;
    const boom = Math.min(
      boomPast(this.trunks, ox, oz, dx, dz, maxDist),
      boomOver(this.ground, [ox, oy, oz], [dx, dy, dz], maxDist),
    );
    return boom < maxDist ? Math.min(boom, hit ?? boom) : hit;
  }

  castRay(...ray: Parameters<CameraCollider['castRay']>): number | null {
    return this.world.castRay(...ray);
  }
}
