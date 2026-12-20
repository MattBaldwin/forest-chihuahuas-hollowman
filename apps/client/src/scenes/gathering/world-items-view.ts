import type { EntityId, EntityState } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { Color, Group, Mesh, MeshStandardMaterial, Vector3 } from 'three';
import type { FloraMaterials } from '../flora/materials';
import { MeshBuilder, shade } from '../flora/mesh-builder';

/** What the view reads: the session's mirror of authoritative entities. */
export interface WorldItemSource {
  readonly mirror: { get(id: EntityId): EntityState | undefined; ids(): Iterable<EntityId> };
}

export interface WorldItemsView {
  readonly root: Group;
  /** Entity ids drawn (items lying in the world). */
  ids(): Iterable<EntityId>;
  /** Add and remove sacks for `ITEM` entities that appeared or went away. */
  sync(changes: { added: Iterable<EntityId>; removed: Iterable<EntityId> }): void;
  dispose(): void;
}

/** A dropped bundle: a tied cloth sack about 35 cm across. */
function sackGeometry() {
  const b = new MeshBuilder();
  const rng = createRng('world-item-sack');
  const cloth = new Color('#5f5240');
  b.blob(
    new Vector3(0, 0.11, 0),
    new Vector3(0.17, 0.12, 0.15),
    cloth,
    () => rng.float(0.88, 1.1),
    2,
  );
  b.blob(
    new Vector3(0.02, 0.25, 0),
    new Vector3(0.05, 0.05, 0.05),
    shade(cloth, -0.4),
    () => rng.float(0.9, 1.1),
    1,
  );
  b.tube(
    [new Vector3(0.02, 0.27, 0), new Vector3(0.06, 0.34, 0.02), new Vector3(0.03, 0.38, -0.02)],
    [0.03, 0.02, 0.008],
    5,
    shade(cloth, 0.2),
  );
  return b.build();
}

/**
 * Items lying in the world (#34: gathering overflow, drops), drawn as tied sacks where the
 * authority put them, so players can find them and pick them up again.
 */
export function createWorldItemsView(
  source: WorldItemSource,
  materials: FloraMaterials,
): WorldItemsView {
  const root = new Group();
  root.name = 'world-items';
  const geometry = sackGeometry();
  const clothMat = new MeshStandardMaterial({
    name: 'world-item-cloth',
    vertexColors: true,
    map: materials.bark.map,
    normalMap: materials.bark.normalMap,
    roughness: 0.95,
  });
  const material = [clothMat, materials.cards];
  const sacks = new Map<EntityId, Mesh>();

  const add = (id: EntityId) => {
    const e = source.mirror.get(id);
    if (e?.kind !== 'ITEM' || !e.transform || sacks.has(id)) return;
    const mesh = new Mesh(geometry, material);
    mesh.name = `world-item:${id}`;
    mesh.position.set(e.transform.x, e.transform.y, e.transform.z);
    mesh.rotation.y = e.transform.yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    sacks.set(id, mesh);
    root.add(mesh);
  };
  const remove = (id: EntityId) => {
    const mesh = sacks.get(id);
    if (!mesh) return;
    root.remove(mesh);
    sacks.delete(id);
  };
  for (const id of source.mirror.ids()) add(id);

  return {
    root,
    ids: () => sacks.keys(),
    sync({ added, removed }) {
      for (const id of removed) remove(id);
      for (const id of added) add(id);
    },
    dispose() {
      sacks.clear();
      root.clear();
      geometry.dispose();
      clothMat.dispose();
    },
  };
}
