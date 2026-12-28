import { ItemType, LootTableType } from '@fch/content';
import {
  Box3,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  Group,
  Mesh,
  MeshPhysicalMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  RepeatWrapping,
  SRGBColorSpace,
  SphereGeometry,
  Texture,
  Vector2,
  Vector3,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import type { AssetManager } from '../src/assets/asset-manager';
import { gameContent } from '../src/content';
import { GROUND_BAKE_VERSION, onStoredUvs, type GroundPartExtras } from '../src/items/ground/baked';
import { ITEM_MODELS } from '../src/items/registry';
import {
  GLINT,
  MAX_SCALE,
  MIN_SIZE,
  createWorldItemModels,
  dropScale,
  groundModel,
  layFlat,
} from '../src/scenes/gathering/world-item-models';

const blank = { map: new DataTexture(), normalMap: new DataTexture() };

const settle = () => new Promise((r) => setTimeout(r, 0));

const SURFACE = new Texture();
const BONE_GEOMETRY = new BufferGeometry();

/**
 * An asset manager holding one baked ground model (the bone's: a textured part and a plain one)
 * and the surface map it names, counting references.
 */
function fakeAssets(version = GROUND_BAKE_VERSION) {
  const counts: Record<string, number> = {};
  const part = (geometry: BufferGeometry, extras: GroundPartExtras) => {
    const mesh = new Mesh(geometry, new MeshStandardMaterial());
    mesh.userData = extras;
    return mesh;
  };
  const textured = part(BONE_GEOMETRY, {
    name: 'bone',
    map: {
      source: { ref: 'textures/props/item-bone-diff' },
      repeat: [2, 1],
      offset: [0, 0],
      rotation: 0,
      center: [0, 0],
      srgb: true,
    },
    normalMap: null,
    normalScale: [1, -1],
    roughness: 0.7,
    metalness: 0,
    emissive: [0.01, 0.02, 0.03],
    uv: { min: [0.5, 0], size: [2, 2] },
  });
  textured.position.set(0.1, 0.2, 0.3);
  textured.scale.setScalar(0.5);
  const plain = part(new BufferGeometry(), {
    name: 'knob',
    map: null,
    normalMap: null,
    normalScale: [1, 1],
    roughness: 0.8,
    metalness: 0,
    emissive: [0, 0, 0],
    uv: { min: [0, 0], size: [1, 1] },
  });
  const scene = new Group().add(textured, plain);
  scene.userData = { version, asset: 'models/items/bone', scale: 2.5 };
  const values: Record<string, unknown> = {
    'models/ground/bone': { scene },
    'textures/props/item-bone-diff': SURFACE,
  };
  return Object.assign(
    {
      acquire(ref: string) {
        const value = values[ref];
        if (value === undefined) return Promise.reject(new Error(`no asset ${ref}`));
        counts[ref] = (counts[ref] ?? 0) + 1;
        return Promise.resolve(value);
      },
      release(ref: string) {
        counts[ref] = (counts[ref] ?? 0) - 1;
        if (counts[ref] === 0) delete counts[ref];
      },
    } as unknown as AssetManager,
    { held: () => ({ ...counts }) },
  );
}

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

  it('loads a baked model the first time it is asked for, puts its material back, then serves it', async () => {
    const assets = fakeAssets();
    const ready: string[] = [];
    const models = createWorldItemModels(assets, gameContent(), (id) => ready.push(id));
    expect(models.get('item.bone')).toBeNull(); // starts loading
    expect(models.get('item.bone')).toBeNull(); // still loading, once
    await settle();
    expect(ready).toEqual(['item.bone']);
    const template = models.get('item.bone')!.template;
    expect(template.scale.x).toBe(2.5);
    expect(template.children).toHaveLength(2);
    const [textured, plain] = template.children as Mesh<BufferGeometry, MeshStandardMaterial>[];
    // The file's geometry and its node's (quantisation) transform, with the sack's kind of material.
    expect(textured!.geometry).toBe(BONE_GEOMETRY);
    expect(textured!.position.toArray()).toEqual([0.1, 0.2, 0.3]);
    expect(textured!.scale.toArray()).toEqual([0.5, 0.5, 0.5]);
    expect(textured!.castShadow && textured!.receiveShadow).toBe(true);
    const m = textured!.material;
    expect(m).toBeInstanceOf(MeshStandardMaterial);
    expect(m.vertexColors).toBe(true);
    expect(m.roughness).toBe(0.7);
    expect(m.normalScale.toArray()).toEqual([1, -1]);
    expect(m.emissive.toArray()).toEqual([0.01, 0.02, 0.03]);
    // The shared surface map, cloned and laid on the stored UVs (`onStoredUvs`).
    expect(m.map!.source).toBe(SURFACE.source);
    expect(m.map).not.toBe(SURFACE);
    expect(m.map!.repeat.toArray()).toEqual([4, 2]);
    expect(m.map!.offset.toArray()).toEqual([1, 0]);
    expect(m.map!.wrapS).toBe(RepeatWrapping);
    expect(m.map!.colorSpace).toBe(SRGBColorSpace);
    // A part without maps gets the blank ones, so it is still the one shader program.
    const p = plain!.material;
    expect(p.map).toBeInstanceOf(DataTexture);
    expect(p.normalMap).toBeInstanceOf(DataTexture);
    expect(p.normalMap).toBe(m.normalMap); // the one blank, shared
    // An item with no baked file stays a sack, and is never "ready".
    expect(models.get('item.wood')).toBeNull();
    await settle();
    expect(ready).toEqual(['item.bone']);
    // Every reference it took is given back.
    models.dispose();
    expect(assets.held()).toEqual({});
  });

  it('gives back everything a load took when the game is left before it finishes', async () => {
    for (const leaveAfter of ['models/ground/bone', 'textures/props/item-bone-diff']) {
      const inner = fakeAssets();
      // Each file arrives only when let through: the game is left while one is on its way.
      const waiting: (() => void)[] = [];
      const assets = Object.assign(Object.create(inner) as typeof inner, {
        acquire: (ref: string) =>
          new Promise((resolve, reject) =>
            waiting.push(() => inner.acquire(ref).then(resolve, reject)),
          ),
      });
      const made: Texture[] = [];
      const disposed = new Set<Texture>();
      const clone = vi.spyOn(Texture.prototype, 'clone').mockImplementation(function (
        this: Texture,
      ) {
        const t = new Texture();
        t.source = this.source;
        made.push(t);
        t.addEventListener('dispose', () => disposed.add(t));
        return t;
      });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const ready: string[] = [];
      const models = createWorldItemModels(assets, gameContent(), (id) => ready.push(id));
      expect(models.get('item.bone')).toBeNull();
      for (;;) {
        await settle();
        const next = waiting.shift();
        if (!next) break;
        const ref = Object.keys(inner.held()).length
          ? 'textures/props/item-bone-diff'
          : 'models/ground/bone';
        if (ref === leaveAfter) models.dispose();
        next();
      }
      await settle();
      clone.mockRestore();
      // No reference kept, nothing made left undisposed, never "ready", and no warning: it isn't a fault.
      expect(inner.held(), leaveAfter).toEqual({});
      expect(
        made.filter((t) => !disposed.has(t)),
        leaveAfter,
      ).toEqual([]);
      expect(ready, leaveAfter).toEqual([]);
      expect(warn, leaveAfter).not.toHaveBeenCalled();
      warn.mockRestore();
    }
  });

  it('refuses a file baked in another format: the sack stays', async () => {
    const assets = fakeAssets(GROUND_BAKE_VERSION + 1);
    const ready: string[] = [];
    const models = createWorldItemModels(assets, gameContent(), (id) => ready.push(id));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(models.get('item.bone')).toBeNull();
    await settle();
    expect(ready).toEqual([]);
    expect(models.get('item.bone')).toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
    models.dispose();
  });

  it('lays a texture on the stored UVs exactly as it lay on the real ones (#352)', () => {
    const uv = { min: [-1.5, 0.25] as [number, number], size: [3, 0.5] as [number, number] };
    const t = {
      repeat: [2, 3] as [number, number],
      offset: [0.1, -0.2] as [number, number],
      center: [0.5, 0.25] as [number, number],
    };
    const real = new Texture();
    real.repeat.set(...t.repeat);
    real.offset.set(...t.offset);
    real.center.set(...t.center);
    real.updateMatrix();
    const laid = onStoredUvs(t, uv);
    const stored = new Texture();
    stored.repeat.set(...laid.repeat);
    stored.offset.set(...laid.offset);
    stored.center.set(...t.center);
    stored.updateMatrix();
    for (const [u, v] of [
      [0, 0],
      [1, 1],
      [0.3, 0.8],
      [0.9, 0.1],
    ] as const) {
      const a = new Vector2(uv.min[0] + uv.size[0] * u, uv.min[1] + uv.size[1] * v).applyMatrix3(
        real.matrix,
      );
      const b = new Vector2(u, v).applyMatrix3(stored.matrix);
      expect(b.x).toBeCloseTo(a.x, 10);
      expect(b.y).toBeCloseTo(a.y, 10);
    }
  });

  it("counts a NaN in a model's own colours as 0, so the part keeps its glint (#352)", () => {
    const geometry = new BoxGeometry(0.05, 0.05, 0.05);
    const n = geometry.getAttribute('position').count;
    const own = new Float32Array(n * 3).fill(0.5);
    own[2] = Number.NaN;
    geometry.setAttribute('color', new BufferAttribute(own, 3));
    const g = new Group().add(
      new Mesh(geometry, new MeshStandardMaterial({ vertexColors: true, color: 0x808080 })),
    );
    const { geometries, materials } = groundModel(g, blank);
    const colors = Array.from(geometries[0]!.getAttribute('color').array as Float32Array);
    expect(colors.every(Number.isFinite)).toBe(true);
    expect(colors[2]).toBe(0);
    const m = materials[0] as MeshStandardMaterial;
    expect(m.emissive.toArray().every(Number.isFinite)).toBe(true);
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
