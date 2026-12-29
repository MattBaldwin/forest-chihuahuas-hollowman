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
): boolean {
  dir.subVectors(to, from);
  const dist = dir.length() - SIGHT_SHORT;
  if (dist <= 0) return false;
  dir.normalize();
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
): boolean {
  return sightBlocked(world, props, camera, head) && sightBlocked(world, props, camera, middle);
}
