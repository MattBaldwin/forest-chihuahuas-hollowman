import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import {
  foeCovered,
  sightBlocked,
  type SightShapes,
  type SightWorld,
} from '../src/scenes/foe-sight';

/*
 * #397 blind review (10 sideways): the enemy diamond sat on a lantern's roof, its enemy behind
 * the lantern. The diamond is dimmed while its foe is hidden: by the world (terrain, rocks, a
 * trunk) or by a loose prop in the scene, and only when neither its head nor its middle shows.
 */

/** A world with a wall across x = `wallX` (or none), as the camera world answers rays. */
const world = (wallX: number | null, trunkX: number | null = null): SightWorld => ({
  castStaticRay: (ox, _oy, _oz, dx, _dy, _dz, max) => {
    if (wallX === null || dx === 0) return null;
    const t = (wallX - ox) / dx;
    return t > 0 && t <= max ? t : null;
  },
  thinEntry: (ox, _oy, _oz, dx, _dy, _dz, dist, _m, out) => {
    if (trunkX === null || dx === 0) return false;
    const t = (trunkX - ox) / dx;
    if (t <= 0 || t > dist) return false;
    out[0] = t;
    return true;
  },
});

const camera = new Vector3(0, 1.6, 0);
const head = new Vector3(6, 1.7, 0);
const middle = new Vector3(6, 1.0, 0);

/** A lantern-sized box at x = 3 between the camera and the foe, at height `y`. */
function lantern(y: number, inScene = true): Group {
  const g = new Group();
  const box = new Mesh(new BoxGeometry(0.6, 0.6, 0.6), new MeshBasicMaterial());
  box.position.set(3, y, 0);
  g.add(box);
  if (inScene) new Scene().add(g);
  g.updateMatrixWorld(true);
  return g;
}

describe('the foe hidden from the camera (#397 blind review)', () => {
  it('is in sight with nothing between', () => {
    expect(foeCovered(world(null), [], camera, head, middle)).toBe(false);
  });
  it('is hidden behind the world: a wall, or a trunk', () => {
    expect(foeCovered(world(3), [], camera, head, middle)).toBe(true);
    expect(foeCovered(world(null, 3), [], camera, head, middle)).toBe(true);
  });
  it('is hidden behind a prop covering both its head and its middle', () => {
    const big = new Group();
    const box = new Mesh(new BoxGeometry(0.6, 2, 0.6), new MeshBasicMaterial());
    box.position.set(3, 1.3, 0);
    big.add(box);
    new Scene().add(big);
    big.updateMatrixWorld(true);
    expect(foeCovered(world(null), [big], camera, head, middle)).toBe(true);
  });
  it('is in sight while its middle shows past a prop over its head', () => {
    // The lantern hides the line to the head (1.6 -> 1.7 m at x = 3: 1.65), not to the middle.
    const l = lantern(1.65);
    expect(sightBlocked(world(null), [l], camera, head)).toBe(true);
    expect(foeCovered(world(null), [l], camera, head, middle)).toBe(false);
  });
  it('ignores a wall beyond the foe, and props taken out of the scene', () => {
    expect(foeCovered(world(8), [], camera, head, middle)).toBe(false);
    const gone = lantern(1.3, false);
    expect(sightBlocked(world(null), [gone], camera, middle)).toBe(false);
  });
});

describe("the look trial's own lanterns, trunks and tents (#397 blind review, 10 sideways)", () => {
  const none: SightShapes = { balls: [], columns: [] };
  const shapes = (s: Partial<SightShapes>): SightShapes => ({ ...none, ...s });
  it('a lantern head between hides the head; with the middle in sight the foe still shows', () => {
    const lantern = shapes({ balls: [{ x: 3, y: 1.65, z: 0, r: 0.3 }] });
    expect(sightBlocked(world(null), [], camera, head, lantern)).toBe(true);
    expect(sightBlocked(world(null), [], camera, middle, lantern)).toBe(false);
    expect(foeCovered(world(null), [], camera, head, middle, lantern)).toBe(false);
  });
  it('a lantern head covering both hides the foe; one off to the side does not', () => {
    const big = shapes({ balls: [{ x: 1.5, y: 1.4, z: 0, r: 0.45 }] });
    expect(foeCovered(world(null), [], camera, head, middle, big)).toBe(true);
    const aside = shapes({ balls: [{ x: 3, y: 1.4, z: 1.2, r: 0.3 }] });
    expect(foeCovered(world(null), [], camera, head, middle, aside)).toBe(false);
  });
  it('a trunk hides it; a tent hides it only up to its top', () => {
    const trunk = shapes({ columns: [{ x: 3, z: 0.1, r: 0.3 }] });
    expect(foeCovered(world(null), [], camera, head, middle, trunk)).toBe(true);
    const low = shapes({ columns: [{ x: 3, z: 0, r: 0.6, top: 1.2 }] });
    expect(foeCovered(world(null), [], camera, head, middle, low)).toBe(false);
    const tall = shapes({ columns: [{ x: 3, z: 0, r: 0.6, top: 2.5 }] });
    expect(foeCovered(world(null), [], camera, head, middle, tall)).toBe(true);
  });
  it('not a column the camera stands in, nor one beyond the foe', () => {
    const atCamera = shapes({ columns: [{ x: 0, z: 0, r: 0.4 }] });
    expect(foeCovered(world(null), [], camera, head, middle, atCamera)).toBe(false);
    const beyond = shapes({ columns: [{ x: 8, z: 0, r: 0.4 }] });
    expect(foeCovered(world(null), [], camera, head, middle, beyond)).toBe(false);
  });
});
