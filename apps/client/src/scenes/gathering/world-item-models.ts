import { requestRedraw } from '../../engine/still-frame';
import { ItemType, type ContentRegistry } from '@fch/content';
import {
  Color,
  DataTexture,
  Group,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  RGBAFormat,
  RepeatWrapping,
  SRGBColorSpace,
  Vector2,
  type BufferGeometry,
  type Material,
  type Object3D,
  type Texture,
} from 'three';
import type { AssetManager } from '../../assets/asset-manager';
import type { GLTF } from '../../assets/three-loaders';
import {
  GROUND_BAKE_VERSION,
  groundRef,
  onStoredUvs,
  type GroundModelExtras,
  type GroundPartExtras,
  type GroundTexture,
} from '../../items/ground/baked';

export {
  GLINT,
  GROUND_DETAIL,
  MAX_SCALE,
  MIN_SIZE,
  dropScale,
  groundModel,
  layFlat,
} from './ground-model';

/**
 * Items on the ground drawn as their own models (#37: "finding something has to feel good").
 *
 * Each item model (#194) is re-made for the ground (`ground-model.ts`: one shader program, the
 * sack's; readable size; resting on the ground) and **baked at build time** (#352,
 * `scripts/ground-models/bake.ts`): the game loads a small Meshopt `.glb` per item from the
 * `items` bundle and puts its materials back together from the file's extras
 * (`items/ground/baked.ts`), with the shared surface maps and scans. No model is built in code
 * on the main thread when a find appears (#341).
 *
 * **Lazy.** A model loads the first time its item lies in view; until then, and if it fails to
 * load, the caller keeps showing the sack.
 */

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

/** Anisotropy of the item surface maps (as the kit's and the painted ones are made). */
const ANISOTROPY = 8;

/**
 * Loads and caches ground models by item. `ready` is called when one finishes loading, so the
 * view can swap its sacks.
 */
export function createWorldItemModels(
  assets: AssetManager,
  content: ContentRegistry,
  ready: (itemId: string) => void,
): WorldItemModels {
  const blank = {
    map: pixel([255, 255, 255, 255], true),
    normalMap: pixel([128, 128, 255, 255], false),
  };
  const loaded = new Map<string, DropModel>();
  const loading = new Set<string>();
  /** Every asset reference taken, released on dispose (the baked files and what they name). */
  const held: string[] = [];
  const owned: { textures: Texture[]; materials: Material[] } = { textures: [], materials: [] };
  let disposed = false;
  /** Thrown into a load the game left before it finished (not a fault: nothing is logged). */
  const LEFT = new Error('left before the model loaded');

  const take = async <T>(ref: string): Promise<T> => {
    const value = await assets.acquire<T>(ref);
    // Left while the file was on its way: given back at once, and the load goes no further.
    if (disposed) {
      assets.release(ref);
      throw LEFT;
    }
    held.push(ref);
    return value;
  };

  /** The part's texture as it lay on the model, on the file's stored UVs. */
  const texture = async (
    spec: GroundTexture,
    part: GroundPartExtras,
    painted: Texture | null | undefined,
  ): Promise<Texture> => {
    const source = spec.source;
    let shared: Texture | null | undefined;
    if ('ref' in source) shared = await take<Texture>(source.ref);
    else if ('scan' in source) {
      const scan = await take<GLTF>(source.scan);
      shared = (await scan.parser.getDependency('texture', source.texture)) as Texture;
      if (disposed) throw LEFT;
    } else shared = painted;
    if (!shared) throw new Error('a texture the bake named is missing');
    const t = shared.clone();
    if (!('scan' in source)) {
      t.wrapS = RepeatWrapping;
      t.wrapT = RepeatWrapping;
      t.anisotropy = ANISOTROPY;
    }
    const laid = onStoredUvs(spec, part.uv);
    t.repeat.set(laid.repeat[0], laid.repeat[1]);
    t.offset.set(laid.offset[0], laid.offset[1]);
    t.center.set(spec.center[0], spec.center[1]);
    t.rotation = 0;
    t.colorSpace = spec.srgb ? SRGBColorSpace : NoColorSpace;
    t.needsUpdate = true;
    owned.textures.push(t);
    return t;
  };

  const load = async (itemId: string, asset: string): Promise<void> => {
    const gltf = await take<GLTF>(groundRef(asset));
    const extras = gltf.scene.userData as Partial<GroundModelExtras>;
    if (extras.version !== GROUND_BAKE_VERSION)
      throw new Error(`baked as version ${String(extras.version)}, not ${GROUND_BAKE_VERSION}`);
    const template = new Group();
    for (const node of gltf.scene.children) {
      const source = node as Mesh<BufferGeometry, MeshStandardMaterial>;
      if (!source.isMesh) continue;
      const part = source.userData as GroundPartExtras;
      const map = part.map ? await texture(part.map, part, source.material.map) : blank.map;
      const normalMap = part.normalMap
        ? await texture(part.normalMap, part, source.material.normalMap)
        : blank.normalMap;
      const material = new MeshStandardMaterial({
        name: `world-item:${part.name}`,
        vertexColors: true,
        map,
        normalMap,
        normalScale: new Vector2(part.normalScale[0], part.normalScale[1]),
        roughness: part.roughness,
        metalness: part.metalness,
        emissive: new Color(part.emissive[0], part.emissive[1], part.emissive[2]),
      });
      owned.materials.push(material);
      // The geometry is the file's (the asset manager owns it); its node holds the quantised
      // positions' scale and offset.
      const mesh = new Mesh(source.geometry, material);
      mesh.position.copy(source.position);
      mesh.quaternion.copy(source.quaternion);
      mesh.scale.copy(source.scale);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      template.add(mesh);
    }
    template.scale.setScalar(extras.scale ?? 1);
    if (disposed) return;
    loaded.set(itemId, { template });
    ready(itemId);
    requestRedraw(); // a paused game's held picture shows it (#354)
  };

  return {
    get(itemId) {
      const done = loaded.get(itemId);
      if (done || loading.has(itemId)) return done ?? null;
      loading.add(itemId);
      const asset = content.get(ItemType, itemId)?.asset;
      if (asset !== undefined) {
        load(itemId, asset).catch((error: unknown) => {
          if (error === LEFT) return;
          // The sack stays: a drop is never invisible because its model failed.
          console.warn(`world item ${itemId}: no model (${String(error)})`);
        });
      }
      return null;
    },
    dispose() {
      disposed = true;
      for (const m of owned.materials) m.dispose();
      for (const t of owned.textures) t.dispose();
      for (const ref of held.splice(0)) assets.release(ref);
      blank.map.dispose();
      blank.normalMap.dispose();
      loaded.clear();
    },
  };
}
