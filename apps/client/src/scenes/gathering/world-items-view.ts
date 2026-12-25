import type { ContentRegistry } from '@fch/content';
import { SERVER_TICK_HZ, type EntityId, type EntityState } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { Color, Group, Mesh, MeshStandardMaterial, Vector3, type Object3D } from 'three';
import type { AssetManager } from '../../assets/asset-manager';
import type { FloraMaterials } from '../flora/materials';
import { MeshBuilder, shade } from '../flora/mesh-builder';
import { createWorldItemModels, type WorldItemModels } from './world-item-models';

/** What the view reads: the session's mirror of authoritative entities. */
export interface WorldItemSource {
  readonly mirror: {
    get(id: EntityId): EntityState | undefined;
    ids(): Iterable<EntityId>;
    /** The latest authoritative tick seen (for items about to rot away). */
    readonly tick?: number;
  };
}

/** For the last this many seconds before it rots away, a drop blinks (#37). */
export const ROT_WARNING_SECONDS = 20;

/**
 * Whether a drop with `left` seconds before it rots is drawn at clock time `now` (seconds): always
 * until the last {@link ROT_WARNING_SECONDS}, then blinking, slowly at first and quickly at the
 * end (a 1.2 s beat down to 0.3 s), shown for 70% of each beat.
 */
export function rotBlinkVisible(left: number, now: number): boolean {
  if (left > ROT_WARNING_SECONDS) return true;
  const t = Math.max(0, left) / ROT_WARNING_SECONDS; // 1 at the start of the warning, 0 at the end
  const beat = 0.3 + 0.9 * t;
  return (now % beat) / beat < 0.7;
}

export interface WorldItemsView {
  readonly root: Group;
  /** A sack to show the shader warm-up, so the first item that lands compiles nothing. */
  warmUpObject(): Object3D;
  /** Entity ids drawn (items lying in the world). */
  ids(): Iterable<EntityId>;
  /** Add and remove the drawings of `ITEM` entities that appeared or went away. */
  sync(changes: { added: Iterable<EntityId>; removed: Iterable<EntityId> }): void;
  /** Blink drops about to rot away; `now` is a clock in seconds. */
  update(now: number): void;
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
  const drawn = new Map<
    EntityId,
    { object: Object3D; itemId: string; sack: boolean; rotsAtTick?: number }
  >();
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
    drawn.set(id, {
      object,
      itemId: e.item.itemId,
      sack: model === null,
      ...(e.item.rotsAtTick === undefined ? {} : { rotsAtTick: e.item.rotsAtTick }),
    });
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
    update(now) {
      const tick = source.mirror.tick;
      if (tick === undefined || tick < 0) return;
      for (const d of drawn.values()) {
        if (d.rotsAtTick === undefined) continue;
        d.object.visible = rotBlinkVisible((d.rotsAtTick - tick) / SERVER_TICK_HZ, now);
      }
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
