/**
 * Bakes every item's ground model at build time (#352, ADR 0079), the way the icon atlas is
 * rendered (ADR 0047), so a find costs the game a small file load instead of building a model in
 * code on the main thread (#341).
 *
 *   pnpm --filter @fch/client ground-models:bake [--only <substring>]
 *   pnpm --filter @fch/client assets:manifest
 *
 * Starts the client's Vite dev server, opens the dev-only `/ground-models` page in headless
 * Chromium (`src/items/ground/bake-page.ts`), which builds each model as the game used to, and
 * writes, per item model:
 * - `public/assets/items/models/ground/<name>.glb`: the parts, welded, Meshopt-compressed and
 *   quantised, with each part's material in its node's extras (`src/items/ground/baked.ts`);
 *   textures painted in code are baked in as KTX2 (ETC1S), the rest are named, not copied;
 * - `src/items/ground/ground-models.json`: the hash of what each was baked from (`inputs.ts`;
 *   `tests/ground-models.test.ts` fails when it is stale), its triangles and its bytes.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Document, NodeIO, type Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRTextureBasisu } from '@gltf-transform/extensions';
import { meshopt, weld } from '@gltf-transform/functions';
import { encodeToKTX2 } from 'ktx2-encoder';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import type { BakedModel, GroundBakePage } from '../../src/items/ground/bake-page';
import { groundRef, type GroundPartExtras } from '../../src/items/ground/baked';
import { groundInputHash } from './inputs';

const CLIENT = fileURLToPath(new URL('../..', import.meta.url));
const OUT = join(CLIENT, 'public/assets/items');
const RECORD = join(CLIENT, 'src/items/ground/ground-models.json');

export interface GroundModelRecord {
  hash: string;
  triangles: number;
  bytes: number;
}

const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined;

const decode = (b64: string) => new Uint8Array(Buffer.from(b64, 'base64'));
const f32 = (b64: string) => {
  const bytes = decode(b64);
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 4);
};

/** A painted texture as KTX2: ETC1S with mipmaps, as the other colour maps (`optimize.ts`). */
async function paintingToKtx2(p: BakedModel['paintings'][number]): Promise<Uint8Array> {
  const data = decode(p.rgba);
  return encodeToKTX2(new Uint8Array(0), {
    isUASTC: false,
    qualityLevel: 160,
    generateMipmap: true,
    isSetKTX2SRGBTransferFunc: p.srgb,
    imageDecoder: async () => ({ data, width: p.width, height: p.height }),
  });
}

/** One item's `.glb`. */
async function writeModel(io: NodeIO, baked: BakedModel): Promise<Uint8Array> {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene(baked.extras.asset).setExtras({ ...baked.extras });
  const textures: Texture[] = [];
  if (baked.paintings.length > 0) doc.createExtension(KHRTextureBasisu).setRequired(true);
  for (const [i, p] of baked.paintings.entries()) {
    textures.push(
      doc
        .createTexture(`painted-${i}`)
        .setImage(await paintingToKtx2(p))
        .setMimeType('image/ktx2'),
    );
  }
  for (const [i, part] of baked.parts.entries()) {
    const accessor = (type: 'VEC2' | 'VEC3', array: Float32Array) =>
      doc.createAccessor().setType(type).setArray(array).setBuffer(buffer);
    const primitive = doc
      .createPrimitive()
      .setAttribute('POSITION', accessor('VEC3', f32(part.position)))
      .setAttribute('NORMAL', accessor('VEC3', f32(part.normal)))
      .setAttribute('TEXCOORD_0', accessor('VEC2', f32(part.uv)))
      .setAttribute('COLOR_0', accessor('VEC3', f32(part.color)));
    // A painted map is carried by the part's glTF material (so it is kept and loaded); the game
    // builds its own material from the extras either way.
    const e: GroundPartExtras = part.extras;
    const paintedMap = e.map && 'painted' in e.map.source ? e.map.source.painted : undefined;
    const paintedNormal =
      e.normalMap && 'painted' in e.normalMap.source ? e.normalMap.source.painted : undefined;
    if (paintedMap !== undefined || paintedNormal !== undefined) {
      const material = doc.createMaterial(e.name);
      if (paintedMap !== undefined) material.setBaseColorTexture(textures[paintedMap] ?? null);
      if (paintedNormal !== undefined) material.setNormalTexture(textures[paintedNormal] ?? null);
      primitive.setMaterial(material);
    }
    const mesh = doc.createMesh(e.name).addPrimitive(primitive);
    scene.addChild(
      doc
        .createNode(`part-${i}`)
        .setMesh(mesh)
        .setExtras({ ...e }),
    );
  }
  await doc.transform(
    weld(),
    meshopt({
      encoder: MeshoptEncoder,
      level: 'high',
    }),
  );
  return io.writeBinary(doc);
}

await MeshoptDecoder.ready;
await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
  'meshopt.decoder': MeshoptDecoder,
  'meshopt.encoder': MeshoptEncoder,
});

const server = await createServer({
  root: CLIENT,
  configFile: join(CLIENT, 'vite.config.ts'),
  server: { port: 0, strictPort: false },
  logLevel: 'warn',
});
await server.listen();
const address = server.httpServer?.address();
const port = typeof address === 'object' && address ? address.port : 5173;
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.error(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(`console: ${m.text()}`);
  });
  await page.goto(`http://localhost:${port}/ground-models`);
  await page.waitForFunction(() => window.__groundBake !== undefined, undefined, {
    timeout: 120_000,
  });
  const models = await page.evaluate(() => (window.__groundBake as GroundBakePage).models);
  let record: { models: Record<string, GroundModelRecord> } = { models: {} };
  if (only) record = JSON.parse(await readFile(RECORD, 'utf8')) as typeof record;
  for (const asset of Object.keys(models).sort()) {
    if (only && !asset.includes(only)) continue;
    const started = Date.now();
    const baked = await page.evaluate(
      (a) => (window as unknown as { __groundBake: GroundBakePage }).__groundBake.bake(a),
      asset,
    );
    const glb = await writeModel(io, baked);
    const file = join(OUT, `${groundRef(asset)}.glb`);
    await mkdir(join(file, '..'), { recursive: true });
    await writeFile(file, glb);
    const triangles = baked.parts.reduce((n, p) => n + decode(p.position).byteLength / 36, 0);
    record.models[asset] = {
      hash: groundInputHash(models[asset] as { file: string; uses: readonly string[] }),
      triangles,
      bytes: glb.byteLength,
    };
    console.log(
      `baked ${asset}: ${triangles} triangles, ${baked.parts.length} part(s), ` +
        `${baked.paintings.length} painted, ${(glb.byteLength / 1024).toFixed(1)} KB (${Date.now() - started} ms)`,
    );
  }
  const sorted = Object.fromEntries(
    Object.entries(record.models).sort(([a], [b]) => a.localeCompare(b)),
  );
  const total = Object.values(sorted).reduce((n, m) => n + m.bytes, 0);
  await writeFile(RECORD, `${JSON.stringify({ models: sorted }, null, 2)}\n`);
  console.log(
    `${Object.keys(sorted).length} ground models, ${(total / 1024).toFixed(1)} KB in all`,
  );
} finally {
  await browser.close();
  await server.close();
}
