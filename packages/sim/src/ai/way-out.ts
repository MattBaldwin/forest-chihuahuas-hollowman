interface Spot {
  x: number;
  z: number;
}

/** Ways out tried, radians from straight out... */
const WAYS = [0, 0.35, -0.35, 0.7, -0.7, 1.1, -1.1, 1.6, -1.6, 2.2, -2.2, Math.PI];
/** ...each as far as asked, then nearer, shares of that way. */
const HOW_FAR = [1, 0.8, 0.6, 0.45];

/**
 * Where an enemy at `p` leaves to: `far` metres from `from`, straight out, or as near that as it can
 * stand. Sent into a lake or off the map it finds no way, and stands about for good (#394).
 */
export function wayOut(
  from: Spot,
  p: Spot,
  far: number,
  walkable: (x: number, z: number) => boolean,
): Spot {
  const out = Math.atan2(p.z - from.z, p.x - from.x);
  for (const share of HOW_FAR) {
    for (const by of WAYS) {
      const x = from.x + Math.cos(out + by) * far * share;
      const z = from.z + Math.sin(out + by) * far * share;
      if (walkable(x, z)) return { x, z };
    }
  }
  return { x: from.x + Math.cos(out) * far, z: from.z + Math.sin(out) * far };
}
