import { Raycaster, Vector3, type Object3D } from 'three';

/**
 * Whether the foe the diamond marks is hidden from the camera (#397 blind review: the diamond sat
 * on a lantern's roof, its enemy behind the lantern). Display only: the diamond is dimmed, not
 * moved or removed, so the player still knows a blow would land there.
 */

/** The camera world's ray tests (`CameraWorld`): the solid static parts and the terrain, the trunks. */
export interface SightWorld {
  castStaticRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
  ): number | null;
  thinEntry(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    dist: number,
    margin: number,
    out: Float64Array,
  ): boolean;
}

/**
 * Simple shapes that hide a foe besides the world and the props (#397: the look trial draws its
 * own lanterns, trunks, tents and huts, not in the camera world): balls (a lantern's head) and
 * upright columns on the ground (a trunk, with no top; a tent or hut, its top an absolute height).
 */
export interface SightShapes {
  readonly balls: readonly { x: number; y: number; z: number; r: number }[];
  readonly columns: readonly { x: number; z: number; r: number; top?: number }[];
}

/** Metres short of the point the line stops: the foe's own spot (the ground at its feet, a log it stands in). */
export const SIGHT_SHORT = 0.35;

const ray = new Raycaster();
const dir = new Vector3();
const hits: ReturnType<Raycaster['intersectObjects']> = [];
const thinOut = new Float64Array(1);
const inScene: Object3D[] = [];

/** Whether anything in `world` or among `props` lies on the line from `from` to `to`. */
export function sightBlocked(
  world: SightWorld | null,
  props: readonly Object3D[],
  from: Vector3,
  to: Vector3,
  shapes: SightShapes | null = null,
): boolean {
  dir.subVectors(to, from);
  const dist = dir.length() - SIGHT_SHORT;
  if (dist <= 0) return false;
  dir.normalize();
  if (shapes && shapesBlock(shapes, from, dir, dist)) return true;
  if (world) {
    if (world.castStaticRay(from.x, from.y, from.z, dir.x, dir.y, dir.z, dist) !== null)
      return true;
    if (world.thinEntry(from.x, from.y, from.z, dir.x, dir.y, dir.z, dist, 0, thinOut)) return true;
  }
  // Only props in the scene (the look trial takes the lantern out).
  inScene.length = 0;
  for (const o of props) if (o.parent) inScene.push(o);
  if (inScene.length === 0) return false;
  ray.set(from, dir);
  ray.far = dist;
  hits.length = 0;
  ray.intersectObjects(inScene, true, hits);
  return hits.length > 0;
}

/** Whether a ball or a column lies on the line from `o`, along the unit `d`, `len` metres. */
function shapesBlock(shapes: SightShapes, o: Vector3, d: Vector3, len: number): boolean {
  const ex = o.x + d.x * len;
  const ez = o.z + d.z * len;
  const minX = Math.min(o.x, ex);
  const maxX = Math.max(o.x, ex);
  const minZ = Math.min(o.z, ez);
  const maxZ = Math.max(o.z, ez);
  for (const b of shapes.balls) {
    if (b.x + b.r < minX || b.x - b.r > maxX || b.z + b.r < minZ || b.z - b.r > maxZ) continue;
    const t = Math.min(len, Math.max(0, (b.x - o.x) * d.x + (b.y - o.y) * d.y + (b.z - o.z) * d.z));
    const px = o.x + d.x * t - b.x;
    const py = o.y + d.y * t - b.y;
    const pz = o.z + d.z * t - b.z;
    if (t > 0 && px * px + py * py + pz * pz < b.r * b.r) return true;
  }
  // Columns in plan: the closest point of the line's plan to the column's centre.
  const flat = d.x * d.x + d.z * d.z;
  if (flat < 1e-9) return false;
  for (const c of shapes.columns) {
    if (c.x + c.r < minX || c.x - c.r > maxX || c.z + c.r < minZ || c.z - c.r > maxZ) continue;
    const t = Math.min(len, Math.max(0, ((c.x - o.x) * d.x + (c.z - o.z) * d.z) / flat));
    // Not one the camera stands in (its start), which hides nothing in front of it.
    if (t <= 0.05) continue;
    const px = o.x + d.x * t - c.x;
    const pz = o.z + d.z * t - c.z;
    if (px * px + pz * pz >= c.r * c.r) continue;
    if (c.top === undefined || o.y + d.y * t <= c.top) return true;
  }
  return false;
}

/**
 * The foe is covered when neither its head nor its middle can be seen: one of them showing is
 * enough to see where it is.
 */
export function foeCovered(
  world: SightWorld | null,
  props: readonly Object3D[],
  camera: Vector3,
  head: Vector3,
  middle: Vector3,
  shapes: SightShapes | null = null,
): boolean {
  return (
    sightBlocked(world, props, camera, head, shapes) &&
    sightBlocked(world, props, camera, middle, shapes)
  );
}
