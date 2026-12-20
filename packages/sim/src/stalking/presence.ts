/**
 * Presence effects (#137): how strongly the world reacts to a creature near it. Every number
 * comes from a `presence` content definition (`@fch/content`). Presentation applies the
 * results (fog, ambience, light output). Nothing here changes the fire's safe radius.
 */

/** Structurally the `presence` content type. */
export interface PresenceConfig {
  readonly radius: number;
  readonly innerRadius: number;
  readonly fogDensity: number;
  readonly fogRadius: number;
  readonly ambientSilence: number;
  readonly lightGutter: { readonly depth: number; readonly hz: number; readonly band: number };
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** 0 at `radius` and beyond, 1 inside `innerRadius`. */
export function presenceStrength(p: PresenceConfig, distance: number): number {
  return 1 - smoothstep(p.innerRadius, p.radius, distance);
}

/** Volume (0..1) of nearby ambient life (insects, birds) at `distance` from the source. */
export function ambientVolume(p: PresenceConfig, distance: number): number {
  return 1 - p.ambientSilence * presenceStrength(p, distance);
}

/**
 * Uneven gusts in 0..1 at about `hz` (two incommensurate sines, sharpened), deterministic in
 * time so every client sees the same guttering.
 */
export function gust(hz: number, timeSeconds: number): number {
  const w = 2 * Math.PI * hz * timeSeconds;
  const n = 0.5 + 0.5 * (0.6 * Math.sin(w) + 0.4 * Math.sin(w * 2.37 + 1.3));
  return n * n;
}

/**
 * How near the light's edge the source stands, 0..1: 1 right on the edge, fading to 0 at
 * `band` metres either side. A source deep inside the light (it cannot be there) counts as 0.
 */
export function edgeProximity(
  p: PresenceConfig,
  distanceToLight: number,
  lightRadius: number,
): number {
  return 1 - smoothstep(0, p.lightGutter.band, Math.abs(distanceToLight - lightRadius));
}

/**
 * Multiplier (≤ 1) on a light's output while the source is near its edge. It dips by up to
 * `lightGutter.depth`, never to zero, and never moves the light's radius.
 */
export function lightGutter(
  p: PresenceConfig,
  distanceToLight: number,
  lightRadius: number,
  timeSeconds: number,
): number {
  const near = edgeProximity(p, distanceToLight, lightRadius);
  return 1 - p.lightGutter.depth * near * gust(p.lightGutter.hz, timeSeconds);
}
