/**
 * The look-dev scene's forest: the game's own mixed late-autumn forest (bible → Zone rings,
 * "Forest composition") around the clearing, so the demo shows what the game shows. Species
 * and their mix come from the content (the Campground Edge zone, where the camp stands); the
 * models are the game's placeholder trees (`scenes/flora/tree-geometry.ts`).
 */
import { TreeSpeciesType, ZoneType, type TreeSpeciesDef } from '@fch/content';
import { createRng } from '@fch/shared';
import { poissonDisc } from '@fch/worldgen';
import {
  type BufferGeometry,
  Group,
  type Mesh,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
  type WebGLRenderer,
} from 'three';
import { gameContent } from '../content';
import { createFloraMaterials, createGroundMaterial, GROUND_TILE } from '../scenes/flora/materials';
import { buildTreeGeometry } from '../scenes/flora/tree-geometry';

/** The zone whose species mix the look-dev forest uses. */
export const LOOKDEV_FOREST_ZONE = 'zone.campground-edge';

export interface StandInForest {
  root: Group;
  /** Full-detail trees near the clearing (they cast shadows). */
  near: InstancedMesh[];
  /** Simpler trees further out. */
  far: InstancedMesh[];
  /** How many trees of each kind, for checks. */
  kinds: Record<'CONIFER' | 'HARDWOOD' | 'SNAG', number>;
}

/**
 * Scatter a mixed stand around the clearing, avoiding the stream (`avoid`), at `ground` height.
 * Near trees (13–34 m) are full detail; far ones (to 80 m) are the mid detail level.
 */
export function createForest(
  ground: (x: number, z: number) => number,
  avoid: (x: number, z: number) => boolean,
  renderer?: WebGLRenderer,
): StandInForest {
  const content = gameContent();
  const zone = content.require(ZoneType, LOOKDEV_FOREST_ZONE);
  const species = (zone.vegetation?.trees ?? []).map((t) => ({
    def: content.require(TreeSpeciesType, t.species),
    weight: t.weight,
  }));
  const rng = createRng('lookdev-forest');
  // Denser than the zone (a stage set): the treeline must close around the camp.
  const pts = poissonDisc(rng.fork('points'), 80, 3.6, 3.6, (x, z) => {
    const r = Math.hypot(x, z);
    return r < 12.5 ? 0 : r < 36 ? 3.6 : 4.4;
  });
  const material = createFloraMaterials(renderer).woody;
  const byKey = new Map<string, { def: TreeSpeciesDef; near: boolean; spots: Matrix4[] }>();
  const kinds = { CONIFER: 0, HARDWOOD: 0, SNAG: 0 };
  const q = new Quaternion();
  const up = new Vector3(0, 1, 0);
  for (let i = 0; i < pts.x.length; i++) {
    const x = pts.x[i]!;
    const z = pts.z[i]!;
    if (avoid(x, z)) continue;
    const { def } = rng.weighted(species.map((s) => ({ value: s, weight: s.weight })));
    const t = rng.next();
    // Shorter than in the game so whole crowns fit the look-dev frame.
    const height = (def.height[0] + (def.height[1] - def.height[0]) * t) * 0.6;
    const near = Math.hypot(x, z) < 36;
    const key = `${def.id}:${near}`;
    const entry = byKey.get(key) ?? { def, near, spots: [] };
    q.setFromAxisAngle(up, rng.float(0, Math.PI * 2));
    entry.spots.push(
      new Matrix4().compose(
        new Vector3(x, ground(x, z) - 0.05, z),
        q,
        new Vector3(height, height, height),
      ),
    );
    byKey.set(key, entry);
    kinds[def.kind] += 1;
  }
  const root = new Group();
  root.name = 'stand-in-forest';
  const near: InstancedMesh[] = [];
  const far: InstancedMesh[] = [];
  const geometries = new Map<string, BufferGeometry>();
  for (const { def, near: isNear, spots } of byKey.values()) {
    const lod = isNear ? 0 : 1;
    const gk = `${def.id}:${lod}`;
    let geo = geometries.get(gk);
    if (!geo) geometries.set(gk, (geo = buildTreeGeometry(def, lod)));
    const mesh = new InstancedMesh(geo, material, spots.length);
    mesh.name = `forest:${def.id}`;
    spots.forEach((m, i) => mesh.setMatrixAt(i, m));
    mesh.computeBoundingSphere();
    mesh.castShadow = isNear;
    mesh.receiveShadow = true;
    (isNear ? near : far).push(mesh);
    root.add(mesh);
  }
  return { root, near, far, kinds };
}

/**
 * Give the look-dev ground the game's forest floor (PBR leaf litter over soil), keeping its
 * vertex-colour drifts as the tint. UVs are rescaled to metres / `GROUND_TILE`.
 */
export function dressGround(ground: Mesh, size: number, renderer?: WebGLRenderer): Mesh {
  const uv = ground.geometry.attributes.uv;
  if (uv) {
    for (let i = 0; i < uv.count; i++)
      uv.setXY(i, (uv.getX(i) * size) / GROUND_TILE, (uv.getY(i) * size) / GROUND_TILE);
    uv.needsUpdate = true;
  }
  const old = ground.material;
  ground.material = createGroundMaterial(renderer);
  for (const m of Array.isArray(old) ? old : [old]) m.dispose();
  return ground;
}
