import type { ContentRegistry } from '@fch/content';
import type { EntityId, EntityState } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { Color, Group, Mesh, MeshStandardMaterial, Vector3, type Object3D } from 'three';
import type { AssetManager } from '../../assets/asset-manager';
import type { FloraMaterials } from '../flora/materials';
import { MeshBuilder, shade } from '../flora/mesh-builder';
import { createWorldItemModels, type WorldItemModels } from './world-item-models';

/** What the view reads: the session's mirror of authoritative entities. */
export interface WorldItemSource {
  readonly mirror: { get(id: EntityId): EntityState | undefined; ids(): Iterable<EntityId> };
}

export interface WorldItemsView {
  readonly root: Group;
  /** A sack to show the shader warm-up, so the first item that lands compiles nothing. */
  warmUpObject(): Object3D;
  /** Entity ids drawn (items lying in the world). */
  ids(): Iterable<EntityId>;
  /** Add and remove the drawings of `ITEM` entities that appeared or went away. */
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

/** Where items' own models come from (#37). Without it, every item is a sack. */
export interface WorldItemModelSource {
  assets: AssetManager;
  content: ContentRegistry;
}

/**
 * Items lying in the world (#34: gathering overflow, drops), drawn where the authority put them
 * so players can find them and pick them up again: as the item's own model (#37), or as a tied
 * sack while that loads or for an item without one.
 */
export function createWorldItemsView(
  source: WorldItemSource,
  materials: FloraMaterials,
  modelSource?: WorldItemModelSource,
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
  // The sack has no leaf cards: one material, so its empty card group compiles no program of its
  // own (a non-instanced variant of the flora cards nothing else uses).
  const material = clothMat;
  /** What is drawn for each item entity, and whether it is still the stand-in sack. */
  const drawn = new Map<EntityId, { object: Object3D; itemId: string; sack: boolean }>();
  const models: WorldItemModels | null = modelSource
    ? createWorldItemModels(modelSource.assets, modelSource.content, (itemId) => {
        // Its model loaded: swap the sacks standing in for it.
        for (const [id, d] of [...drawn]) if (d.sack && d.itemId === itemId) redraw(id);
      })
    : null;

  const draw = (id: EntityId, e: EntityState): void => {
    if (!e.transform || !e.item) return;
    const model = models?.get(e.item.itemId) ?? null;
    let object: Object3D;
    if (model) {
      object = model.template.clone(true);
    } else {
      const mesh = new Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      object = mesh;
    }
    object.name = `world-item:${id}`;
    object.position.set(e.transform.x, e.transform.y, e.transform.z);
    object.rotation.y = e.transform.yaw;
    drawn.set(id, { object, itemId: e.item.itemId, sack: model === null });
    root.add(object);
  };
  const add = (id: EntityId) => {
    const e = source.mirror.get(id);
    if (e?.kind !== 'ITEM' || drawn.has(id)) return;
    draw(id, e);
  };
  const remove = (id: EntityId) => {
    const d = drawn.get(id);
    if (!d) return;
    root.remove(d.object);
    drawn.delete(id);
  };
  function redraw(id: EntityId): void {
    remove(id);
    add(id);
  }
  for (const id of source.mirror.ids()) add(id);

  return {
    root,
    ids: () => drawn.keys(),
    warmUpObject: () => new Mesh(geometry, material),
    sync({ added, removed }) {
      for (const id of removed) remove(id);
      for (const id of added) add(id);
    },
    dispose() {
      drawn.clear();
      root.clear();
      models?.dispose();
      geometry.dispose();
      clothMat.dispose();
    },
  };
}
