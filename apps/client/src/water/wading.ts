/**
 * When a figure in water plants a foot, splashes or lands (#242). Presentation only: it reads the
 * figure's drawn position, its movement mode from the sim's snapshot (or the local prediction)
 * and the water depth from the shared world, and says what the water should show. Foot plants are
 * paced by distance travelled (a stride per mode), not by the animation's feet, so this works for
 * every player, local and remote, whatever rig draws them.
 */
import type { MovementMode } from '@fch/protocol';

export type WadeEventKind = 'STEP' | 'SPLASH' | 'LAND' | 'STILL';

export interface WadeEvent {
  kind: WadeEventKind;
  x: number;
  z: number;
  /** Ring/splash size, ~0.3..1.5. */
  strength: number;
}

/** Metres travelled per foot plant, by movement mode. Agent's choice (#242). */
export const STRIDE: Readonly<Record<MovementMode, number>> = {
  IDLE: 0.7,
  WALK: 0.7,
  SPRINT: 1.15,
  CROUCH: 0.5,
  AIRBORNE: Infinity,
};

/** Seconds between the faint rings of someone standing still in water. */
export const STILL_RING_SECONDS = 1.7;
/**
 * A jump between frames longer than this is a teleport (respawn, a move between zones): no
 * splash. Generous, because a slow frame on a phone can carry a runner several metres, and the
 * frame step is capped (`MAX_FRAME_DT`) while the sim runs on in real time, so `dt` alone cannot
 * say how far a figure could have gone.
 */
const TELEPORT_METRES = 20;

/** Whether moving `moved` metres between two frames is a teleport, not a walk or run. */
export function isTeleport(moved: number): boolean {
  return moved > TELEPORT_METRES;
}

/** Feet sit this far either side of the path. */
const FOOT_OFFSET = 0.13;

export interface WadeTracker {
  x: number;
  z: number;
  travelled: number;
  foot: 1 | -1;
  still: number;
  airborne: boolean;
  placed: boolean;
}

export function createWadeTracker(): WadeTracker {
  return { x: 0, z: 0, travelled: 0, foot: 1, still: 0, airborne: false, placed: false };
}

/**
 * Advance a figure by one frame. `depth` is the water depth at its feet (0 on dry ground).
 * Appends what happened to `out` and returns how many events it added.
 */
export function stepWade(
  tr: WadeTracker,
  x: number,
  z: number,
  movement: MovementMode,
  depth: number,
  wetDepth: number,
  dt: number,
  out: WadeEvent[],
): number {
  const before = out.length;
  const dx = x - tr.x;
  const dz = z - tr.z;
  const moved = Math.hypot(dx, dz);
  const airborne = movement === 'AIRBORNE';
  if (!tr.placed || isTeleport(moved)) {
    tr.x = x;
    tr.z = z;
    tr.travelled = 0;
    tr.still = 0;
    tr.airborne = airborne;
    tr.placed = true;
    return 0;
  }
  tr.x = x;
  tr.z = z;
  const wet = depth > wetDepth;
  // Deeper water throws a bigger splash, up to thigh depth.
  const deepness = Math.min(1, depth / 0.6);
  if (tr.airborne && !airborne) {
    tr.airborne = false;
    tr.travelled = 0;
    if (wet) out.push({ kind: 'LAND', x, z, strength: 1.1 + 0.4 * deepness });
    return out.length - before;
  }
  tr.airborne = airborne;
  if (!wet || airborne) {
    tr.travelled = 0;
    tr.still = 0;
    return 0;
  }
  if (dt <= 0) return 0;
  if (moved / dt < 0.15) {
    // Standing in the water: a faint ring now and then where the legs break the surface.
    tr.still += dt;
    if (tr.still >= STILL_RING_SECONDS) {
      tr.still = 0;
      out.push({ kind: 'STILL', x, z, strength: 0.3 + 0.2 * deepness });
    }
    return out.length - before;
  }
  tr.still = 0;
  tr.travelled += moved;
  const stride = STRIDE[movement];
  if (tr.travelled >= stride) {
    tr.travelled -= stride;
    if (tr.travelled > stride) tr.travelled = 0;
    // The foot lands either side of the path.
    const nx = -dz / moved;
    const nz = dx / moved;
    tr.foot = tr.foot === 1 ? -1 : 1;
    const fx = x + nx * FOOT_OFFSET * tr.foot;
    const fz = z + nz * FOOT_OFFSET * tr.foot;
    const run = movement === 'SPRINT';
    out.push({ kind: 'STEP', x: fx, z: fz, strength: (run ? 0.85 : 0.55) + 0.3 * deepness });
    if (run) out.push({ kind: 'SPLASH', x: fx, z: fz, strength: 0.6 + 0.5 * deepness });
  }
  return out.length - before;
}
