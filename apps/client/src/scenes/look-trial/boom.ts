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

/** The game's own collider, and the trial's trunks, which the ordinary world knows nothing of. */
export class TrunkCollider implements CameraCollider {
  private readonly world: CameraCollider;
  private readonly trunks: readonly Trunk[];

  constructor(world: CameraCollider, trunks: readonly Trunk[]) {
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
    const boom = boomPast(this.trunks, ox, oz, dx, dz, maxDist);
    return boom < maxDist ? Math.min(boom, hit ?? boom) : hit;
  }

  castRay(...ray: Parameters<CameraCollider['castRay']>): number | null {
    return this.world.castRay(...ray);
  }
}
