import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DataTexture, Texture, type BufferGeometry } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AssetManager } from '../src/assets/asset-manager';
import manifest from '../src/assets/manifest.generated.json';
import { createItemModelKit, reduceScans } from '../src/items/kit/kit';
import { ITEM_MODELS } from '../src/items/registry';
import { GROUND_DETAIL, groundModel } from '../src/scenes/gathering/world-item-models';

/**
 * #341: every item's ground model stays light, so a new or changed item cannot bring back the
 * freeze when it is found (1.10M triangles after one search; up to 10 s of a phone's main thread).
 * Each model is built as the game builds it for the ground: at `GROUND_DETAIL`, its scans reduced.
 */
export const GROUND_TRIANGLE_LIMIT = 16_000;

const CLIENT = fileURLToPath(new URL('..', import.meta.url));
const assets = manifest.assets as Record<string, { url: string }>;

/** A GLB's JSON chunk without its textures (KTX2 needs a GPU transcoder; geometry is what counts). */
function withoutTextures(glb: Buffer): ArrayBuffer {
  const jsonLength = glb.readUInt32LE(12);
  const json = JSON.parse(glb.subarray(20, 20 + jsonLength).toString('utf8')) as Record<
    string,
    unknown
  > & {
    materials?: Record<string, unknown>[];
    extensionsRequired?: string[];
    extensionsUsed?: string[];
  };
  delete json.textures;
  delete json.images;
  delete json.samplers;
  const strip = (l?: string[]) => l?.filter((e) => e !== 'KHR_texture_basisu');
  json.extensionsRequired = strip(json.extensionsRequired);
  json.extensionsUsed = strip(json.extensionsUsed);
  for (const m of json.materials ?? []) {
    const pbr = (m.pbrMetallicRoughness ?? {}) as Record<string, unknown>;
    delete pbr.baseColorTexture;
    delete pbr.metallicRoughnessTexture;
    delete m.normalTexture;
    delete m.occlusionTexture;
    delete m.emissiveTexture;
  }
  let text = JSON.stringify(json);
  while (text.length % 4) text += ' ';
  const head = Buffer.alloc(20);
  const rest = glb.subarray(20 + jsonLength);
  head.writeUInt32LE(0x46546c67, 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(20 + text.length + rest.length, 8);
  head.writeUInt32LE(text.length, 12);
  head.writeUInt32LE(0x4e4f534a, 16);
  const out = Buffer.concat([head, Buffer.from(text, 'utf8'), rest]);
  return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength);
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);

/** The asset manager as item models use it: scans from disk, any texture as a blank. */
const nodeAssets = {
  async acquire(ref: string) {
    const entry = assets[ref];
    if (entry?.url.endsWith('.glb')) {
      const glb = readFileSync(join(CLIENT, 'public', entry.url));
      return loader.parseAsync(withoutTextures(glb), '');
    }
    return new Texture();
  },
} as unknown as AssetManager;

/** A 2D canvas that draws nothing (painted textures; their size is all that matters here). */
const noop = (): unknown =>
  new Proxy(() => undefined, {
    get: (_t, key) => (key === 'measureText' ? () => ({ width: 0 }) : noop()),
    apply: () => noop(),
    set: () => true,
  });

describe('item models on the ground (#341)', () => {
  beforeAll(async () => {
    await MeshoptDecoder.ready;
    vi.stubGlobal('document', {
      createElement: () => ({ width: 0, height: 0, getContext: () => noop() }),
    });
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  it.each([...ITEM_MODELS.values()].map((m) => [m.asset.split('/').pop(), m] as const))(
    '%s stays under the ground triangle limit',
    async (_name, model) => {
      const built = await model.build(createItemModelKit(nodeAssets, model, GROUND_DETAIL));
      await reduceScans(built, GROUND_DETAIL);
      const blank = { map: new DataTexture(), normalMap: new DataTexture() };
      const { geometries } = groundModel(built, blank);
      const triangles = geometries.reduce(
        (n, g: BufferGeometry) => n + g.getAttribute('position').count / 3,
        0,
      );
      expect(triangles).toBeGreaterThan(0);
      expect(triangles).toBeLessThanOrEqual(GROUND_TRIANGLE_LIMIT);
    },
  );
});
