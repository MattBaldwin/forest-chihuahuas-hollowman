import { requestRedraw } from '../../engine/still-frame';
import { ItemType, type ContentRegistry } from '@fch/content';
import {
  Box3,
  BufferAttribute,
  Color,
  DataTexture,
  DoubleSide,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  RGBAFormat,
  SRGBColorSpace,
  Vector2,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import type { AssetManager } from '../../assets/asset-manager';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { createItemModelKit, reduceScans } from '../../items/kit/kit';
import type { ItemModel } from '../../items/model';
import { ITEM_MODELS } from '../../items/registry';

/**
 * Items on the ground drawn as their own models (#37: "finding something has to feel good").
 *
 * The models (#194) are built for the icon studio: real size, mixed materials. On the ground:
 * - **One shader program.** Every part gets one `MeshStandardMaterial` of the same kind as the
 *   world-item sack's (a colour map, a normal map, vertex colours, scalar roughness), so all
 *   items share the program the sack already compiles: nothing new on Low (40 programs).
 *   The material's own colour is baked into the vertex colours; sheen, clearcoat and the like
 *   are dropped, and everything is opaque.
 * - **Readable.** Small items are scaled up to `MIN_SIZE` across (at most `MAX_SCALE` times) so
 *   an acorn reads on the forest floor from a phone, and every model rests on the ground.
 * - **Lazy.** A model loads (from the `items` bundle) the first time its item lies in view;
 *   until then the caller keeps showing the sack.
 */

/**
 * Each part glows faintly with its own mean colour times this, so a find reads at night outside
 * the flashlight's beam (a uniform: no new shader program). Little against daylight.
 */
export const GLINT = 0.12;

/**
 * How finely an item on the ground is built (`ItemModelKit.detail`; the icon studio builds at 1).
 * A find is a few centimetres across on a phone screen: at full detail some models cost over
 * 100k triangles and seconds of a phone's main thread at the moment they are found (#341).
 */
export const GROUND_DETAIL = 0.3;

/** The smallest a dropped item is drawn across, metres. */
export const MIN_SIZE = 0.26;
/** The most a dropped item is enlarged. */
export const MAX_SCALE = 4;

/** A ready model: a template to clone (shared geometry and materials). */
export interface DropModel {
  readonly template: Object3D;
}

export interface WorldItemModels {
  /** The model for `itemId` if loaded; starts loading it (and calls `ready`) if not. */
  get(itemId: string): DropModel | null;
  dispose(): void;
}

/** A 1×1 texture, for a part without that map (keeps the shader the same for every part). */
function pixel(rgba: readonly [number, number, number, number], srgb: boolean): DataTexture {
  const t = new DataTexture(new Uint8Array(rgba), 1, 1, RGBAFormat);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** The next animation frame (a resolved promise where there are no frames, as in tests). */
function animationFrame(): Promise<void> {
  if (typeof requestAnimationFrame !== 'function') return Promise.resolve();
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

/** How much to scale a model `size` across so it reads on the ground. */
export function dropScale(size: number): number {
  if (!(size > 0)) return 1;
  return Math.min(MAX_SCALE, Math.max(1, MIN_SIZE / size));
}

/**
 * `geometry` (in the model's space) with the material's colour baked into white-defaulted vertex
 * colours, and a UV set (zero where it had none). A double-sided part gets its back faces as
 * geometry (reversed, normals flipped): the ground material is one-sided, because double-sided
 * is another shader program.
 */
function bake(
  geometry: BufferGeometry,
  color: Color,
  hadVertexColors: boolean,
  doubleSided: boolean,
): BufferGeometry {
  const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  const existing = hadVertexColors ? g.getAttribute('color') : undefined;
  for (let i = 0; i < n; i++) {
    const r = existing ? existing.getX(i) : 1;
    const gg = existing ? existing.getY(i) : 1;
    const b = existing ? existing.getZ(i) : 1;
    colors[i * 3] = r * color.r;
    colors[i * 3 + 1] = gg * color.g;
    colors[i * 3 + 2] = b * color.b;
  }
  g.setAttribute('color', new BufferAttribute(colors, 3));
  if (!g.getAttribute('uv')) g.setAttribute('uv', new BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.getAttribute('normal')) g.computeVertexNormals();
  for (const name of Object.keys(g.attributes)) {
    if (!['position', 'normal', 'uv', 'color'].includes(name)) g.deleteAttribute(name);
  }
  return doubleSided ? withBackFaces(g) : g;
}

/** The part's own emissive, or a faint glow of its mean vertex colour if that is brighter. */
function glint(geometry: BufferGeometry, own: Color | undefined, intensity: number): Color {
  const colors = geometry.getAttribute('color');
  const mean = new Color(0, 0, 0);
  for (let i = 0; i < colors.count; i++) {
    mean.r += colors.getX(i);
    mean.g += colors.getY(i);
    mean.b += colors.getZ(i);
  }
  mean.multiplyScalar(GLINT / Math.max(1, colors.count));
  const lit = own ? own.clone().multiplyScalar(intensity) : new Color(0, 0, 0);
  const sum = (c: Color) => c.r + c.g + c.b;
  return sum(lit) > sum(mean) ? lit : mean;
}

/** A non-indexed geometry with every triangle also facing the other way. */
function withBackFaces(g: BufferGeometry): BufferGeometry {
  const n = g.getAttribute('position').count;
  for (const name of Object.keys(g.attributes)) {
    const a = g.getAttribute(name);
    const size = a.itemSize;
    const out = new Float32Array(n * 2 * size);
    for (let i = 0; i < n * size; i++) out[i] = a.array[i] as number;
    for (let t = 0; t < n; t += 3) {
      // Triangle (a, b, c) again as (a, c, b).
      for (const [k, from] of [
        [0, 0],
        [1, 2],
        [2, 1],
      ] as const) {
        for (let c = 0; c < size; c++) {
          const v = a.array[(t + from) * size + c] as number;
          out[(n + t + k) * size + c] = name === 'normal' ? -v : v;
        }
      }
    }
    g.setAttribute(name, new BufferAttribute(out, size));
  }
  return g;
}

/**
 * How to turn a model so it lies on the ground: a flat thing modelled upright (a cloth facing the
 * icon camera) is laid down, its thin side up. Null when it already rests as it should.
 */
export function layFlat(size: Vector3): 'X' | 'Z' | null {
  const thin = Math.min(size.x, size.z);
  if (thin >= size.y * FLAT) return null;
  return size.z <= size.x ? 'Z' : 'X';
}
/** Thinner across than this fraction of its height, a model is laid flat. */
const FLAT = 0.35;

/** The model's meshes, re-made for the ground (see the module comment), scaled and grounded. */
export function groundModel(
  built: Object3D,
  blank: { map: Texture; normalMap: Texture },
): { template: Group; textures: Texture[]; geometries: BufferGeometry[]; materials: Material[] } {
  built.updateMatrixWorld(true);
  const template = new Group();
  const textures: Texture[] = [];
  const geometries: BufferGeometry[] = [];
  const materials: Material[] = [];
  /** Parts with the same material, merged: one draw call each (a cloth's threads are 18 parts). */
  const groups = new Map<
    string,
    { std: Partial<MeshStandardMaterial>; name: string; parts: BufferGeometry[] }
  >();
  built.traverse((node) => {
    if (!(node instanceof Mesh) || !node.visible) return;
    const source = (Array.isArray(node.material) ? node.material[0] : node.material) as Material;
    const std = source as Partial<MeshStandardMaterial>;
    const geometry = bake(
      node.geometry as BufferGeometry,
      std.color instanceof Color ? std.color : new Color(1, 1, 1),
      std.vertexColors === true && !!node.geometry.getAttribute('color'),
      source.side === DoubleSide,
    );
    geometry.applyMatrix4(node.matrixWorld);
    const key = [
      std.map?.uuid ?? '-',
      std.normalMap?.uuid ?? '-',
      std.normalScale ? `${std.normalScale.x},${std.normalScale.y}` : '-',
      std.roughness ?? '-',
      std.metalness ?? '-',
      std.emissive ? `${std.emissive.getHexString()}*${std.emissiveIntensity ?? 1}` : '-',
    ].join('|');
    const group = groups.get(key);
    if (group) group.parts.push(geometry);
    else groups.set(key, { std, name: source.name || node.name, parts: [geometry] });
  });
  for (const { std, name, parts } of groups.values()) {
    const geometry = parts.length === 1 ? (parts[0] as BufferGeometry) : mergeGeometries(parts);
    if (parts.length > 1) for (const part of parts) part.dispose();
    const material = new MeshStandardMaterial({
      name: `world-item:${name}`,
      vertexColors: true,
      map: std.map ?? blank.map,
      normalMap: std.normalMap ?? blank.normalMap,
      normalScale: std.normalScale?.clone() ?? new Vector2(1, 1),
      roughness: std.roughness ?? 0.8,
      metalness: std.metalness ?? 0,
      emissive: glint(geometry, std.emissive, std.emissiveIntensity ?? 1),
    });
    for (const t of [std.map, std.normalMap]) if (t && !textures.includes(t)) textures.push(t);
    const mesh = new Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    template.add(mesh);
    geometries.push(geometry);
    materials.push(material);
  }
  let box = new Box3().setFromObject(template);
  const flat = layFlat(box.getSize(new Vector3()));
  if (flat) {
    // Thin along z: tip it back (+z turns up). Thin along x: onto its side (+x turns up).
    const turn = new Matrix4();
    if (flat === 'Z') turn.makeRotationX(-Math.PI / 2);
    else turn.makeRotationZ(Math.PI / 2);
    for (const g of geometries) g.applyMatrix4(turn);
    box = new Box3().setFromObject(template);
  }
  const size = box.getSize(new Vector3());
  const s = dropScale(Math.max(size.x, size.y, size.z));
  // Rest on the ground (y = 0), centred over the drop point.
  const centre = box.getCenter(new Vector3());
  for (const g of geometries) g.translate(-centre.x, -box.min.y, -centre.z);
  template.scale.setScalar(s);
  return { template, textures, geometries, materials };
}

/**
 * Loads and caches ground models by item. `ready` is called when one finishes loading, so the
 * view can swap its sacks.
 */
export function createWorldItemModels(
  assets: AssetManager,
  content: ContentRegistry,
  ready: (itemId: string) => void,
  models: ReadonlyMap<string, ItemModel> = ITEM_MODELS,
  nextFrame: () => Promise<void> = animationFrame,
): WorldItemModels {
  const blank = {
    map: pixel([255, 255, 255, 255], true),
    normalMap: pixel([128, 128, 255, 255], false),
  };
  const loaded = new Map<string, DropModel>();
  const loading = new Set<string>();
  const owned: { textures: Texture[]; geometries: BufferGeometry[]; materials: Material[] }[] = [];
  let disposed = false;

  /**
   * One model built at a time, a frame apart, and its ground copy made the frame after: a
   * backpack spilling four new items costs four short stalls, not one long one (#341).
   */
  let queue: Promise<void> = Promise.resolve();
  const load = (itemId: string, model: ItemModel): Promise<void> => {
    const run = queue.then(() => build(itemId, model));
    queue = run.catch(() => undefined);
    return run;
  };
  const build = async (itemId: string, model: ItemModel): Promise<void> => {
    await nextFrame();
    if (disposed) return;
    const built = await model.build(createItemModelKit(assets, model, GROUND_DETAIL));
    await reduceScans(built, GROUND_DETAIL);
    await nextFrame();
    if (disposed) return;
    const ground = groundModel(built, blank);
    owned.push(ground);
    loaded.set(itemId, { template: ground.template });
    ready(itemId);
    requestRedraw(); // a paused game's held picture shows it (#354)
  };

  return {
    get(itemId) {
      const done = loaded.get(itemId);
      if (done || loading.has(itemId)) return done ?? null;
      loading.add(itemId);
      const asset = content.get(ItemType, itemId)?.asset;
      const model = asset === undefined ? undefined : models.get(asset);
      if (model) {
        load(itemId, model).catch((error: unknown) => {
          // The sack stays: a drop is never invisible because its model failed.
          console.warn(`world item ${itemId}: no model (${String(error)})`);
        });
      }
      return null;
    },
    dispose() {
      disposed = true;
      for (const o of owned) {
        for (const g of o.geometries) g.dispose();
        for (const m of o.materials) m.dispose();
        for (const t of o.textures) t.dispose();
      }
      blank.map.dispose();
      blank.normalMap.dispose();
      loaded.clear();
    },
  };
}
