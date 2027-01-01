import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Mesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { beforeAll, describe, expect, it } from 'vitest';
import { groundInputHash } from '../scripts/ground-models/inputs';
import manifest from '../src/assets/manifest.generated.json';
import {
  GROUND_BAKE_VERSION,
  groundRef,
  type GroundModelExtras,
  type GroundPartExtras,
  type GroundTexture,
} from '../src/items/ground/baked';
import record from '../src/items/ground/ground-models.json';
import { ITEM_MODEL_FILES, ITEM_MODELS } from '../src/items/registry';

/**
 * Every item's ground model is baked at build time (#352, `pnpm --filter @fch/client
 * ground-models:bake`), current, and light.
 *
 * - **Current.** Each record's hash is of everything the model was baked from (`inputs.ts`): a
 *   changed model, kit, ground recipe or scan fails here until it is baked again.
 * - **Light** (#341): at most `GROUND_TRIANGLE_LIMIT` triangles each, so a new or changed item
 *   can't bring back the freeze when it is found (1.10M triangles after one search; up to 10 s of
 *   a phone's main thread).
 */
export const GROUND_TRIANGLE_LIMIT = 16_000;

const CLIENT = fileURLToPath(new URL('..', import.meta.url));
const assets = manifest.assets as Record<string, { url: string; bundle: string; bytes: number }>;
const models = (
  record as { models: Record<string, { hash: string; triangles: number; bytes: number }> }
).models;

interface GlbJson {
  scenes: { extras?: GroundModelExtras }[];
  nodes: { mesh?: number; extras?: GroundPartExtras }[];
  meshes: { primitives: { attributes: Record<string, number>; indices?: number }[] }[];
  accessors: { count: number }[];
  extensionsUsed?: string[];
}

/** A GLB's JSON chunk. */
function glbJson(glb: Buffer): GlbJson {
  const length = glb.readUInt32LE(12);
  return JSON.parse(glb.subarray(20, 20 + length).toString('utf8')) as GlbJson;
}

const file = (asset: string) => {
  const entry = assets[groundRef(asset)];
  return entry ? join(CLIENT, 'public', entry.url) : '';
};

const named = [...ITEM_MODELS.values()].map((m) => [m.asset.split('/').pop(), m] as const);

describe('item models baked for the ground (#352)', () => {
  beforeAll(async () => {
    await MeshoptDecoder.ready;
  });

  it.each(named)('%s is baked from what it is now', (_name, model) => {
    const baked = models[model.asset];
    expect(
      baked,
      `${model.asset} is not baked: run pnpm --filter @fch/client ground-models:bake`,
    ).toBeDefined();
    const hash = groundInputHash({ file: ITEM_MODEL_FILES.get(model.asset)!, uses: model.uses });
    expect(
      baked!.hash,
      `${model.asset}'s bake is stale: run pnpm --filter @fch/client ground-models:bake`,
    ).toBe(hash);
  });

  it('bakes nothing that is no longer an item model', () => {
    expect(Object.keys(models).filter((a) => !ITEM_MODELS.has(a))).toEqual([]);
  });

  it.each(named)(
    '%s: one file in the items bundle, under the triangle limit, as recorded',
    (_name, model) => {
      const ref = groundRef(model.asset);
      expect(assets[ref]?.bundle).toBe('items');
      const path = file(model.asset);
      expect(existsSync(path)).toBe(true);
      const glb = readFileSync(path);
      expect(glb.byteLength).toBe(models[model.asset]!.bytes);
      const json = glbJson(glb);
      expect(json.extensionsUsed).toContain('EXT_meshopt_compression');
      const triangles = json.meshes
        .flatMap((m) => m.primitives)
        .reduce(
          (n, p) => n + json.accessors[p.indices ?? (p.attributes.POSITION as number)]!.count / 3,
          0,
        );
      expect(triangles).toBeGreaterThan(0);
      expect(triangles).toBeLessThanOrEqual(GROUND_TRIANGLE_LIMIT);
    },
  );

  it.each(named)(
    '%s names only textures its model loads, and loads as the game reads it',
    async (_name, model) => {
      const glb = readFileSync(file(model.asset));
      const json = glbJson(glb);
      expect(json.scenes[0]!.extras).toEqual({
        version: GROUND_BAKE_VERSION,
        asset: model.asset,
        scale: expect.any(Number),
      });
      const sources = json.nodes
        .flatMap((n) => [n.extras?.map, n.extras?.normalMap])
        .filter((t): t is GroundTexture => !!t)
        .map((t) => t.source);
      for (const s of sources) {
        if ('ref' in s) expect(model.uses).toContain(s.ref);
        if ('scan' in s) expect(model.uses).toContain(s.scan);
      }
      // Parsed as the game does (Meshopt, quantised), less its baked KTX2 images, which need a GPU.
      if (json.extensionsUsed?.includes('KHR_texture_basisu')) return;
      const gltf = await new GLTFLoader()
        .setMeshoptDecoder(MeshoptDecoder)
        .parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.byteLength), '');
      const parts = gltf.scene.children.filter((o) => (o as Mesh).isMesh) as Mesh[];
      expect(parts.length).toBe(json.nodes.length);
      for (const part of parts) {
        expect((part.userData as GroundPartExtras).uv).toBeDefined();
        for (const name of ['position', 'normal', 'uv', 'color'])
          expect(part.geometry.getAttribute(name), name).toBeDefined();
        expect(part.geometry.getAttribute('color').itemSize).toBe(3);
      }
    },
  );

  it('comes to a stated download in all', () => {
    const all = Object.values(models);
    const total = all.reduce((n, m) => n + m.bytes, 0);
    // ADR 0079: 662 KB raw for the first 16, each loaded only when its item first drops in view.
    // The allowance is per model (50 KB on average, 800 KB for those 16), so a new item brings
    // its own share and no more (#485: the five higher tiers came to 911 KB for 21).
    expect(total).toBeLessThan(50 * 1024 * all.length);
  });
});
