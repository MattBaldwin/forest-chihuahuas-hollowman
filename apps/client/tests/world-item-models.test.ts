import { ItemType, LootTableType } from '@fch/content';
import {
  Box3,
  BoxGeometry,
  Color,
  DataTexture,
  DoubleSide,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import type { AssetManager } from '../src/assets/asset-manager';
import { gameContent } from '../src/content';
import type { ItemModel } from '../src/items/model';
import { ITEM_MODELS } from '../src/items/registry';
import {
  GLINT,
  GROUND_DETAIL,
  MAX_SCALE,
  MIN_SIZE,
  createWorldItemModels,
  dropScale,
  groundModel,
  layFlat,
} from '../src/scenes/gathering/world-item-models';

const blank = { map: new DataTexture(), normalMap: new DataTexture() };

/** An 8 cm item of two parts with different kinds of material, floating off the origin. */
function tinyItem(): Group {
  const g = new Group();
  const body = new Mesh(
    new SphereGeometry(0.04, 8, 6),
    new MeshPhysicalMaterial({ color: new Color(1, 0.5, 0.25), sheen: 1, roughness: 0.6 }),
  );
  const cap = new Mesh(new BoxGeometry(0.01, 0.01, 0.01), new MeshStandardMaterial());
  cap.position.set(0, 0.025, 0);
  g.add(body, cap);
  g.position.set(0.3, 0.5, -0.2);
  return g;
}

describe('items on the ground as their own models (#37)', () => {
  it('enlarges small items to a readable size, never shrinks, and caps the enlargement', () => {
    expect(dropScale(MIN_SIZE / 2)).toBeCloseTo(2);
    expect(dropScale(0.001)).toBe(MAX_SCALE);
    expect(dropScale(1)).toBe(1);
    expect(dropScale(0)).toBe(1);
  });

  it('gives every part the one kind of material the sack uses, with its colour kept', () => {
    const { template } = groundModel(tinyItem(), blank);
    const parts = template.children as Mesh[];
    expect(parts).toHaveLength(2);
    for (const part of parts) {
      const m = part.material as MeshStandardMaterial;
      expect(m.type).toBe('MeshStandardMaterial'); // not Physical: no new shader program
      expect(m.vertexColors).toBe(true);
      expect(m.map).not.toBeNull();
      expect(m.normalMap).not.toBeNull();
      expect(m.roughnessMap).toBeNull();
      expect(m.transparent).toBe(false);
      expect(part.geometry.getAttribute('color')).toBeDefined();
      expect(part.geometry.getAttribute('uv')).toBeDefined();
    }
    // The body's own orange went into its vertex colours.
    const c = parts[0]!.geometry.getAttribute('color');
    expect([c.getX(0), c.getY(0), c.getZ(0)]).toEqual([1, 0.5, 0.25]);
    expect((parts[0]!.material as MeshStandardMaterial).roughness).toBeCloseTo(0.6);
    // A faint glow of its own colour, to read at night.
    const glow = (parts[0]!.material as MeshStandardMaterial).emissive;
    expect([glow.r, glow.g, glow.b].map((v) => +v.toFixed(4))).toEqual(
      [1, 0.5, 0.25].map((v) => +(v * GLINT).toFixed(4)),
    );
  });

  it('rests the model on the ground, centred over the drop, at a readable size', () => {
    const { template } = groundModel(tinyItem(), blank);
    template.updateMatrixWorld(true);
    const box = new Box3().setFromObject(template);
    const size = box.getSize(new Vector3());
    expect(box.min.y).toBeCloseTo(0, 5);
    expect(Math.abs((box.min.x + box.max.x) / 2)).toBeLessThan(1e-6);
    expect(Math.abs((box.min.z + box.max.z) / 2)).toBeLessThan(1e-6);
    expect(Math.max(size.x, size.y, size.z)).toBeCloseTo(MIN_SIZE, 3);
  });

  it('lays a flat thing modelled upright down on the ground, seen from both sides', () => {
    expect(layFlat(new Vector3(0.26, 0.2, 0.01))).toBe('Z');
    expect(layFlat(new Vector3(0.01, 0.2, 0.26))).toBe('X');
    expect(layFlat(new Vector3(0.1, 0.1, 0.1))).toBeNull();
    expect(layFlat(new Vector3(0.3, 0.02, 0.2))).toBeNull(); // already lying down

    // A double-sided sheet facing +z (as a cloth faces the icon camera).
    const sheet = new Mesh(
      new PlaneGeometry(0.26, 0.2),
      new MeshStandardMaterial({ side: DoubleSide }),
    );
    const { template } = groundModel(sheet, blank);
    template.updateMatrixWorld(true);
    const size = new Box3().setFromObject(template).getSize(new Vector3());
    expect(size.y).toBeLessThan(0.01); // lying down
    const part = template.children[0] as Mesh;
    expect((part.material as MeshStandardMaterial).side).not.toBe(DoubleSide);
    // Its back faces are geometry now: twice the triangles, half of them facing down.
    const normals = part.geometry.getAttribute('normal');
    expect(normals.count).toBe(12);
    const ys = Array.from({ length: normals.count }, (_, i) => Math.sign(normals.getY(i)));
    expect(ys.filter((y) => y > 0)).toHaveLength(6);
    expect(ys.filter((y) => y < 0)).toHaveLength(6);
  });

  it('loads a model the first time it is asked for, then serves it', async () => {
    const bone = gameContent().get(ItemType, 'item.bone');
    expect(bone?.asset).toBeTruthy();
    const fake: ItemModel = {
      asset: bone!.asset,
      uses: [],
      build: () => Promise.resolve(tinyItem()),
    };
    const ready: string[] = [];
    const models = createWorldItemModels(
      {} as AssetManager,
      gameContent(),
      (id) => ready.push(id),
      new Map([[fake.asset, fake]]),
    );
    expect(models.get('item.bone')).toBeNull(); // starts loading
    expect(models.get('item.bone')).toBeNull(); // still loading, once
    await new Promise((r) => setTimeout(r, 0));
    expect(ready).toEqual(['item.bone']);
    expect(models.get('item.bone')?.template.children).toHaveLength(2);
    // No model for it: stays a sack, and is never "ready".
    expect(models.get('item.wood')).toBeNull();
    await new Promise((r) => setTimeout(r, 0));
    expect(ready).toEqual(['item.bone']);
    models.dispose();
  });

  it('merges the parts that share a material into one draw (#341)', () => {
    const g = new Group();
    const shared = new MeshStandardMaterial({ roughness: 0.5 });
    for (let k = 0; k < 5; k++) {
      const thread = new Mesh(new BoxGeometry(0.01, 0.01, 0.01), shared);
      thread.position.set(k * 0.02, 0, 0);
      g.add(thread);
    }
    g.add(new Mesh(new SphereGeometry(0.03, 8, 6), new MeshStandardMaterial({ roughness: 0.9 })));
    const { template, geometries } = groundModel(g, blank);
    expect(template.children).toHaveLength(2);
    // Every triangle is still there: 5 cubes of 12 and a sphere.
    const tris = geometries.map((x) => x.getAttribute('position').count / 3).sort((a, b) => a - b);
    expect(tris).toEqual(
      [60, new SphereGeometry(0.03, 8, 6).toNonIndexed().getAttribute('position').count / 3].sort(
        (a, b) => a - b,
      ),
    );
  });

  it('builds items for the ground at GROUND_DETAIL, one at a time, a frame apart (#341)', async () => {
    const content = gameContent();
    const [a, b] = ['item.bone', 'item.wood'].map((id) => content.get(ItemType, id)!.asset);
    const log: string[] = [];
    const fake = (asset: string): ItemModel => ({
      asset,
      uses: [],
      build: (kit) => {
        log.push(`build ${asset} at ${kit.detail}`);
        return Promise.resolve(tinyItem());
      },
    });
    const frames: (() => void)[] = [];
    const nextFrame = () => new Promise<void>((resolve) => frames.push(resolve));
    const settle = async () => {
      for (let k = 0; k < 10; k++) await Promise.resolve();
    };
    /** The next frame: whatever waits for it runs, as far as it goes before waiting again. */
    const frame = async () => {
      await settle();
      frames.shift()?.();
      await settle();
    };
    const ready: string[] = [];
    const models = createWorldItemModels(
      {} as AssetManager,
      content,
      (id) => ready.push(id),
      new Map([
        [a!, fake(a!)],
        [b!, fake(b!)],
      ]),
      nextFrame,
    );
    models.get('item.bone');
    models.get('item.wood');
    await frame();
    expect(log).toEqual([`build ${a} at ${GROUND_DETAIL}`]);
    await frame(); // the bone's ground copy, the frame after its build
    expect(ready).toEqual(['item.bone']);
    await frame();
    expect(log).toEqual([`build ${a} at ${GROUND_DETAIL}`, `build ${b} at ${GROUND_DETAIL}`]);
    await frame();
    expect(ready).toEqual(['item.bone', 'item.wood']);
    models.dispose();
  });

  it('has a model for every item a shipped loot table can give', () => {
    const content = gameContent();
    const assets = new Set(ITEM_MODELS.keys());
    const missing = content
      .all(LootTableType)
      .flatMap((t) => [
        ...t.entries.flatMap((e) => (e.kind === 'ITEM' ? [e.item] : [])),
        ...t.guaranteed.map((g) => g.item),
      ])
      .filter((id) => {
        const asset = content.get(ItemType, id)?.asset;
        return !asset || !assets.has(asset);
      });
    expect(missing).toEqual([]);
  });
});
