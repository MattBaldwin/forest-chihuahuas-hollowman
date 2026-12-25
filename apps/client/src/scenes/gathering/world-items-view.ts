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
  /** Packs drawn (`PACK` entities, what players left where they bled out, #42). */
  packIds(): Iterable<EntityId>;
  /** Add and remove sacks for `ITEM` and packs for `PACK` entities that appeared or went away. */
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
 * A player's pack left where they bled out (#42): a canvas backpack about two thirds of a metre
 * tall, standing up and slumped a little, with its flap, front pocket, shoulder straps and a
 * bedroll strapped across the top. A walking stick strapped upright to its side carries a
 * burnt-orange bandana at about 1.15 m: it shows above ferns from a distance and catches a
 * flashlight at night. The weathered rust canvas and mustard bedroll stand out from green plants
 * and dark ground without glowing, so it reads as someone's gear rather than loot.
 */
function packGeometry() {
  const b = new MeshBuilder();
  const rng = createRng('death-pack');
  const canvas = new Color('#74391d');
  const leather = new Color('#4a2f1e');
  const bedroll = new Color('#9a7430');
  const jitter = () => rng.float(0.94, 1.05);
  // The body, standing, a little fuller at the bottom where the load sits.
  b.blob(new Vector3(0, 0.25, 0), new Vector3(0.2, 0.25, 0.13), canvas, jitter, 2);
  b.blob(
    new Vector3(0, 0.12, 0.01),
    new Vector3(0.21, 0.12, 0.14),
    shade(canvas, -0.08),
    jitter,
    1,
  );
  // The flap over the top, and the front pocket.
  b.blob(new Vector3(0, 0.47, 0.03), new Vector3(0.19, 0.06, 0.13), shade(canvas, 0.14), jitter, 1);
  b.blob(new Vector3(0, 0.2, 0.12), new Vector3(0.13, 0.1, 0.05), shade(canvas, -0.18), jitter, 1);
  // Buckle tabs down the flap and on the pocket.
  for (const [y, z] of [
    [0.42, 0.155],
    [0.27, 0.165],
  ] as const) {
    b.blob(new Vector3(0, y, z), new Vector3(0.03, 0.045, 0.012), leather, jitter, 1);
  }
  // The bedroll across the top, with a strap round each end.
  b.tube(
    [new Vector3(-0.25, 0.56, -0.01), new Vector3(0, 0.575, 0), new Vector3(0.25, 0.56, -0.01)],
    [0.075, 0.08, 0.075],
    8,
    bedroll,
  );
  for (const x of [-0.14, 0.14]) {
    b.tube(
      [new Vector3(x, 0.49, 0.06), new Vector3(x, 0.59, 0.07), new Vector3(x, 0.66, 0)],
      [0.014, 0.016, 0.014],
      4,
      leather,
    );
    // A shoulder strap down the back, curving off to the ground.
    b.tube(
      [
        new Vector3(x * 0.7, 0.48, -0.13),
        new Vector3(x * 0.8, 0.28, -0.17),
        new Vector3(x * 0.9, 0.06, -0.16),
        new Vector3(x * 1.3, 0.015, -0.3),
      ],
      [0.022, 0.022, 0.022, 0.02],
      4,
      leather,
    );
  }
  // The walking stick, strapped to the side, and the bandana knotted at its top.
  const wood = new Color('#6b4a2e');
  const bandana = new Color('#c45a24');
  b.tube(
    [
      new Vector3(0.21, 0.02, -0.04),
      new Vector3(0.225, 0.6, -0.06),
      new Vector3(0.24, 1.16, -0.08),
    ],
    [0.016, 0.015, 0.013],
    5,
    wood,
  );
  for (const y of [0.18, 0.4]) {
    b.tube(
      [
        new Vector3(0.17, y, -0.08),
        new Vector3(0.235, y + 0.005, -0.06),
        new Vector3(0.2, y, 0.02),
      ],
      [0.012, 0.012, 0.012],
      3,
      leather,
    );
  }
  b.blob(new Vector3(0.245, 1.08, -0.08), new Vector3(0.035, 0.035, 0.03), bandana, jitter, 1);
  b.tube(
    [new Vector3(0.25, 1.07, -0.08), new Vector3(0.31, 1.0, -0.06), new Vector3(0.35, 0.92, -0.07)],
    [0.03, 0.026, 0.012],
    4,
    shade(bandana, -0.08),
  );
  b.tube(
    [new Vector3(0.24, 1.07, -0.09), new Vector3(0.2, 0.99, -0.11), new Vector3(0.19, 0.9, -0.1)],
    [0.026, 0.022, 0.01],
    4,
    shade(bandana, 0.06),
  );
  return b.build();
}

/**
 * Items lying in the world (#34: gathering overflow, drops), drawn as tied sacks where the
 * authority put them, so players can find them and pick them up again; and the packs players
 * leave where they bled out (#42).
 */
export function createWorldItemsView(
  source: WorldItemSource,
  materials: FloraMaterials,
): WorldItemsView {
  const root = new Group();
  root.name = 'world-items';
  const geometry = sackGeometry();
  const packShape = packGeometry();
  const clothMat = new MeshStandardMaterial({
    name: 'world-item-cloth',
    vertexColors: true,
    map: materials.bark.map,
    normalMap: materials.bark.normalMap,
    roughness: 0.95,
  });
  const material = [clothMat, materials.cards];
  const sacks = new Map<EntityId, Mesh>();
  const packs = new Map<EntityId, Mesh>();

  const add = (id: EntityId) => {
    const e = source.mirror.get(id);
    if (e?.kind === 'PACK' && e.transform && !packs.has(id)) {
      const mesh = new Mesh(packShape, material);
      mesh.name = `pack:${id}`;
      mesh.position.set(e.transform.x, e.transform.y, e.transform.z);
      // Slumped back a little, as a pack dropped on its base falls against its straps.
      mesh.rotation.set(-0.14, e.transform.yaw, 0, 'YXZ');
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      packs.set(id, mesh);
      root.add(mesh);
      return;
    }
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
    const mesh = sacks.get(id) ?? packs.get(id);
    if (!mesh) return;
    root.remove(mesh);
    sacks.delete(id);
    packs.delete(id);
  };
  for (const id of source.mirror.ids()) add(id);

  return {
    root,
    ids: () => sacks.keys(),
    packIds: () => packs.keys(),
    sync({ added, removed }) {
      for (const id of removed) remove(id);
      for (const id of added) add(id);
    },
    dispose() {
      sacks.clear();
      packs.clear();
      root.clear();
      geometry.dispose();
      packShape.dispose();
      clothMat.dispose();
    },
  };
}
