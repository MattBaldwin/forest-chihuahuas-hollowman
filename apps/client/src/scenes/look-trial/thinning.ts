/**
 * What covers the ground stands thinner with distance (`&thin=1`): seen from afar and flat, a
 * meadow hides most of its own blades, and a phone paints every one of them.
 *
 * Each plant has a rank of its own, and grows out of the ground over the last metres before the
 * distance at which its rank is due. So how much there is of it follows from where the camera is
 * alone: nothing appears at once, and going back undoes it exactly. `Scatter` leaves out what has
 * shrunk to nothing, `trialMaterial` does the shrinking, and both follow the same curve.
 */
export const THIN = { from: 15, to: 34, few: 0.35 } as const;
/** The part of the ranks that is just growing. */
const GROWING = 0.14;
/** Those that stay spread out a little to cover for the rest. */
const WIDER = 0.3;

/** The ranks (0..1) of which something shows at `d` metres: all below this. */
export function kept(d: number): number {
  const t = Math.min(1, Math.max(0, (d - THIN.from) / (THIN.to - THIN.from)));
  return (1 + GROWING) * (1 - (1 - THIN.few) * t * t * (3 - 2 * t));
}

/** How much of a plant there is, by its rank, at `d` metres. */
export function grown(rank: number, d: number): number {
  const t = Math.min(1, Math.max(0, (kept(d) - rank) / GROWING));
  return t * t * (3 - 2 * t);
}

/** A plant's rank, from where it stands. */
export function rankAt(x: number, z: number): number {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** `aRank` is one more than the rank, and 0 (or missing) on what never thins out. */
export const THIN_PARS = 'attribute float aRank;';
/** Scales `transformed` about the foot; `foot` is where the plant stands in the world. */
export const THIN_MAIN = /* glsl */ `if ( aRank > 0.0 ) {
  float few = 1.0 - ${(1 - THIN.few).toFixed(3)} * smoothstep( ${THIN.from.toFixed(1)}, ${THIN.to.toFixed(1)}, distance( foot.xz, cameraPosition.xz ) );
  float there = smoothstep( 0.0, ${GROWING.toFixed(3)}, ${(1 + GROWING).toFixed(3)} * few - ( aRank - 1.0 ) );
  near *= there;
  transformed.xz *= 1.0 + ${WIDER.toFixed(2)} * ( 1.0 - few );
}`;
