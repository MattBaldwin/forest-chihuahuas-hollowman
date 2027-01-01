import type { ContentRegistry } from '@fch/content';
import { SERVER_TICK_HZ, type EntityId, type EntityState } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { type Heightmap, sampleTerrainMesh } from '@fch/worldgen';
import {
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type Object3D,
} from 'three';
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
  /** Packs drawn (`PACK` entities, what players left where they bled out, #42). */
  packIds(): Iterable<EntityId>;
  /** Add and remove the drawings of `ITEM` entities, and packs for `PACK` entities, that appeared or went away. */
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

/** The ground what was dropped lies on. */
export interface LiesOn {
  /** How much higher it is drawn there than the simulation has it (m). */
  lift(x: number, z: number): number;
  /** Its height as drawn (m), where that is finer than the simulation's: what lies there lies along it. */
  drawnAt?: ((x: number, z: number) => number) | undefined;
}
/**
 * The ground drawn at `drawnAt` over a world of `heightmap`: the simulation drops things on its
 * triangles (a ray down), which lie centimetres off `heightAt` in the middle of a 4 m cell.
 */
export const drawnOver = (
  heightmap: Heightmap,
  drawnAt: (x: number, z: number) => number,
): LiesOn => ({
  lift: (x, z) => drawnAt(x, z) - sampleTerrainMesh(heightmap, x, z),
  drawnAt,
});
/** Half of how long a find is, about (m). */
const REACH = 0.14;
const UP = new Vector3(0, 1, 0);

/** Lays `object` at (`x`, `z`) along the ground: level, one end of a torch was in the bank. */
export function layOn(object: Object3D, x: number, y: number, z: number, yaw: number, on: LiesOn) {
  object.position.set(x, y + on.lift(x, z), z);
  object.rotation.set(0, yaw, 0);
  const at = on.drawnAt;
  // On top of something, it is that which it lies on.
  if (!at || object.position.y > at(x, z) + 0.05) return;
  const [w, e] = [at(x - REACH, z), at(x + REACH, z)];
  const [n, s] = [at(x, z - REACH), at(x, z + REACH)];
  const up = new Vector3(w - e, 2 * REACH, n - s).normalize();
  object.quaternion.premultiply(new Quaternion().setFromUnitVectors(UP, up));
  // In a hollow or over an edge: not below the ground under its ends, either.
  object.position.y += Math.max(0, (w + e) / 2 - at(x, z), (n + s) / 2 - at(x, z));
}

/**
 * Items lying in the world (#34: gathering overflow, drops), drawn where the authority put them
 * so players can find them and pick them up again: as the item's own model (#37), or as a tied
 * sack while that loads or for an item without one; and the packs players leave where they bled
 * out (#42).
 */
export function createWorldItemsView(
  source: WorldItemSource,
  materials: FloraMaterials,
  modelSource?: WorldItemModelSource,
  on: LiesOn = { lift: () => 0 },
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
  const packs = new Map<EntityId, Mesh>();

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
    const { x, y, z } = e.transform;
    layOn(object, x, y, z, e.transform.yaw, on);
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
    if (e?.kind === 'PACK' && e.transform && !packs.has(id)) {
      const mesh = new Mesh(packShape, material);
      mesh.name = `pack:${id}`;
      const { x, y, z } = e.transform;
      mesh.position.set(x, y + on.lift(x, z), z);
      // Slumped back a little, as a pack dropped on its base falls against its straps.
      mesh.rotation.set(-0.14, e.transform.yaw, 0, 'YXZ');
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      packs.set(id, mesh);
      root.add(mesh);
      return;
    }
    if (e?.kind !== 'ITEM' || drawn.has(id)) return;
    draw(id, e);
  };
  const remove = (id: EntityId) => {
    const pack = packs.get(id);
    if (pack) {
      root.remove(pack);
      packs.delete(id);
      return;
    }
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
    packIds: () => packs.keys(),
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
      packs.clear();
      root.clear();
      models?.dispose();
      geometry.dispose();
      packShape.dispose();
      clothMat.dispose();
    },
  };
}
