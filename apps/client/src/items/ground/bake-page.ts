import type { CanvasTexture, Color, Mesh, MeshStandardMaterial } from 'three';
import {
  DataTexture,
  RGBAFormat,
  SRGBColorSpace,
  WebGLRenderer,
  type BufferGeometry,
  type Texture,
} from 'three';
import type { GLTF } from '../../assets/three-loaders';
import { createThreeAssetManager } from '../../assets/three-loaders';
import manifest from '../../assets/manifest.generated.json';
import { GROUND_DETAIL, groundModel } from '../../scenes/gathering/ground-model';
import { createItemModelKit, reduceScans } from '../kit/kit';
import { ITEM_MODEL_FILES, ITEM_MODELS } from '../registry';
import {
  GROUND_BAKE_VERSION,
  type GroundModelExtras,
  type GroundPartExtras,
  type GroundTexture,
  type GroundTextureSource,
} from './baked';

/**
 * The page the ground-model bake drives (#352, `scripts/ground-models/bake.ts`), dev only:
 * `/ground-models`. It builds each item model as the game used to on the spot (#341: at
 * `GROUND_DETAIL`, scans reduced, `groundModel`), with the real assets, and hands back each
 * part's geometry and material, where its textures come from, and the pixels of any texture
 * painted in code. The script writes the `.glb` files from that.
 */

/** A texture painted in code, read back for the bake. */
export interface BakedPainting {
  width: number;
  height: number;
  /** RGBA bytes, base64, rows bottom-up (a KTX2 texture isn't flipped; a canvas one is). */
  rgba: string;
  srgb: boolean;
}

export interface BakedPart {
  extras: GroundPartExtras;
  /** Float32 attributes, base64: position, normal, uv (2), color (3). Not indexed. */
  position: string;
  normal: string;
  uv: string;
  color: string;
}

export interface BakedModel {
  extras: GroundModelExtras;
  parts: BakedPart[];
  paintings: BakedPainting[];
}

export interface GroundBakePage {
  /** Item model asset refs, with each model's file (relative to `items/models/`) and uses. */
  models: Record<string, { file: string; uses: readonly string[] }>;
  bake(asset: string): Promise<BakedModel>;
}

declare global {
  interface Window {
    __groundBake?: GroundBakePage;
  }
}

/** The largest a painted texture is baked: the prop texture budget (a find is small on screen). */
const PAINTED_MAX = 512;

const base64 = (bytes: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
};

const floats = (g: BufferGeometry, name: string): string => {
  const a = g.getAttribute(name);
  const out = new Float32Array(a.count * a.itemSize);
  for (let i = 0; i < a.count; i++)
    for (let c = 0; c < a.itemSize; c++) out[i * a.itemSize + c] = a.getComponent(i, c);
  // A NaN would be quantised to an arbitrary value in the file: refuse it here instead.
  const bad = out.findIndex((v) => !Number.isFinite(v));
  if (bad >= 0)
    throw new Error(
      `a non-finite ${name} value (${out[bad]}) at vertex ${Math.floor(bad / a.itemSize)}`,
    );
  return base64(new Uint8Array(out.buffer));
};

function pixel(rgba: readonly [number, number, number, number], srgb: boolean): DataTexture {
  const t = new DataTexture(new Uint8Array(rgba), 1, 1, RGBAFormat);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/** A painted canvas, at most `PAINTED_MAX` across, flipped to bottom-up rows. */
function readPainting(t: CanvasTexture): BakedPainting {
  const src = t.image as HTMLCanvasElement;
  const scale = Math.min(1, PAINTED_MAX / Math.max(src.width, src.height));
  const width = Math.max(1, Math.round(src.width * scale));
  const height = Math.max(1, Math.round(src.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.imageSmoothingQuality = 'high';
  ctx.translate(0, height);
  ctx.scale(1, -1);
  ctx.drawImage(src, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  return {
    width,
    height,
    rgba: base64(new Uint8Array(data.buffer, data.byteOffset, data.byteLength)),
    srgb: t.colorSpace === SRGBColorSpace,
  };
}

export async function startGroundBakePage(root: HTMLElement): Promise<void> {
  const renderer = new WebGLRenderer();
  renderer.setSize(64, 64);
  root.appendChild(renderer.domElement);
  const assets = createThreeAssetManager(renderer);
  const kinds = manifest.assets as Record<string, { kind: string }>;
  const blank = {
    map: pixel([255, 255, 255, 255], true),
    normalMap: pixel([128, 128, 255, 255], false),
  };

  const bake = async (asset: string): Promise<BakedModel> => {
    const model = ITEM_MODELS.get(asset);
    if (!model) throw new Error(`No item model for ${asset}`);
    // Where each texture the model can use comes from, by its image (a kit's clone shares it).
    const sources = new Map<string, GroundTextureSource>();
    for (const ref of model.uses) {
      const kind = kinds[ref]?.kind;
      if (kind === 'ktx2') {
        sources.set((await assets.acquire<Texture>(ref)).source.uuid, { ref });
      } else if (kind === 'gltf') {
        const gltf = await assets.acquire<GLTF>(ref);
        for (const [object, at] of gltf.parser.associations) {
          const t = object as Texture;
          if (t.isTexture && at.textures !== undefined)
            sources.set(t.source.uuid, { scan: ref, texture: at.textures });
        }
      }
    }
    const built = await model.build(createItemModelKit(assets, model, GROUND_DETAIL));
    await reduceScans(built, GROUND_DETAIL);
    const ground = groundModel(built, blank);

    const paintings: BakedPainting[] = [];
    const painted = new Map<string, number>();
    const describe = (t: Texture | null): GroundTexture | null => {
      if (!t || t === blank.map || t === blank.normalMap) return null;
      let source = sources.get(t.source.uuid);
      if (!source && (t as CanvasTexture).isCanvasTexture) {
        let index = painted.get(t.source.uuid);
        if (index === undefined) {
          index = paintings.push(readPainting(t as CanvasTexture)) - 1;
          painted.set(t.source.uuid, index);
        }
        source = { painted: index };
      }
      if (!source)
        throw new Error(`${asset}: a texture from no listed asset (${t.name || t.uuid})`);
      // Its UVs are stored normalised (`GroundPartExtras.uv`): only exact unrotated.
      if (t.rotation !== 0) throw new Error(`${asset}: a rotated texture (${t.name || t.uuid})`);
      return {
        source,
        repeat: [t.repeat.x, t.repeat.y],
        offset: [t.offset.x, t.offset.y],
        rotation: t.rotation,
        center: [t.center.x, t.center.y],
        srgb: t.colorSpace === SRGBColorSpace,
      };
    };

    const parts: BakedPart[] = [];
    for (const node of ground.template.children) {
      const mesh = node as Mesh<BufferGeometry, MeshStandardMaterial>;
      const m = mesh.material;
      const g = mesh.geometry;
      const emissive = m.emissive.clone().multiplyScalar(m.emissiveIntensity) as Color;
      // UVs into [0, 1], so they quantise: the real UV is min + size × stored.
      const uv = g.getAttribute('uv');
      const min: [number, number] = [Infinity, Infinity];
      const max: [number, number] = [-Infinity, -Infinity];
      for (let i = 0; i < uv.count; i++) {
        for (const c of [0, 1] as const) {
          min[c] = Math.min(min[c], uv.getComponent(i, c));
          max[c] = Math.max(max[c], uv.getComponent(i, c));
        }
      }
      const size: [number, number] = [0, 1].map((c) => {
        const d = (max[c] as number) - (min[c] as number);
        return d > 1e-9 ? d : 1;
      }) as [number, number];
      for (let i = 0; i < uv.count; i++) {
        for (const c of [0, 1] as const)
          uv.setComponent(i, c, (uv.getComponent(i, c) - min[c]) / size[c]);
      }
      parts.push({
        extras: {
          name: m.name.replace(/^world-item:/, ''),
          map: describe(m.map),
          normalMap: describe(m.normalMap),
          normalScale: [m.normalScale.x, m.normalScale.y],
          roughness: m.roughness,
          metalness: m.metalness,
          emissive: [emissive.r, emissive.g, emissive.b],
          uv: { min, size },
        },
        position: floats(g, 'position'),
        normal: floats(g, 'normal'),
        uv: floats(g, 'uv'),
        color: floats(g, 'color'),
      });
    }
    for (const g of ground.geometries) g.dispose();
    for (const m of ground.materials) m.dispose();
    for (const t of ground.textures) t.dispose();
    for (const ref of model.uses) assets.release(ref);
    return {
      extras: { version: GROUND_BAKE_VERSION, asset, scale: ground.template.scale.x },
      parts,
      paintings,
    };
  };

  window.__groundBake = {
    models: Object.fromEntries(
      [...ITEM_MODELS].map(([asset, m]) => [
        asset,
        { file: ITEM_MODEL_FILES.get(asset) as string, uses: m.uses },
      ]),
    ),
    bake,
  };
}
