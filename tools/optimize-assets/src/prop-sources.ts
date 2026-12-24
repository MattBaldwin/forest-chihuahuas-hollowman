/**
 * pnpm assets:prop-sources — the source files for camp props built from Poly Haven scans.
 *
 * A camp prop is a whole scan (every mesh in it, with its own textures), scaled to its real
 * size and stood on the origin: its base at y = 0, centred in x and z, so the client places it
 * on the ground as it is. Output: `assets-src/<bundle>/models/<name>.glb`.
 *
 * Fetch the scans first (`pnpm assets:fetch`); then run `pnpm assets:optimize --only <name>`
 * (Meshopt, KTX2, the 512² prop budget) and `pnpm --filter @fch/client assets:manifest`.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { getBounds, prune } from '@gltf-transform/functions';
import { createIO } from './optimize';

export interface PropModelSource {
  /** Output: `<bundle>/models/<name>.glb` (asset ref `models/<name>`). */
  name: string;
  bundle: string;
  /** Poly Haven asset id, fetched to `.sources/polyhaven/models/<id>/<id>.gltf`. */
  scan: string;
  /** Longest edge of the result, in metres (its real size). */
  size: number;
}

/** Agent's choice: which scan each camp prop starts from, and its size. */
export const PROP_MODEL_SOURCES: readonly PropModelSource[] = [
  // The shared camp stash (#38): a lidded wooden crate with rope handles and a latch.
  { name: 'camp-stash', bundle: 'core', scan: 'wooden_crate_01', size: 1.0 },
];

const root = fileURLToPath(new URL('../../../assets-src/', import.meta.url));
const POLYHAVEN = join(root, '.sources/polyhaven');

async function buildProp(source: PropModelSource): Promise<string> {
  const io = await createIO();
  const doc = await io.read(join(POLYHAVEN, 'models', source.scan, `${source.scan}.gltf`));
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  if (!scene) throw new Error(`${source.scan}: no scene`);
  await doc.transform(prune({ keepAttributes: true }));
  // Scale to size and stand on the origin through one parent, so the scan's parts keep their
  // places relative to each other.
  const { min, max } = getBounds(scene);
  const longest = Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
  const k = source.size / longest;
  const parent = doc.createNode(source.name);
  for (const child of scene.listChildren()) {
    scene.removeChild(child);
    parent.addChild(child);
  }
  parent.setScale([k, k, k]);
  parent.setTranslation([-((min[0] + max[0]) / 2) * k, -min[1] * k, -((min[2] + max[2]) / 2) * k]);
  scene.addChild(parent);
  const out = join(root, source.bundle, 'models', `${source.name}.glb`);
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, await io.writeBinary(doc));
  return out;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  for (const source of PROP_MODEL_SOURCES) console.log(`prop     ${await buildProp(source)}`);
  console.log('Now run: pnpm assets:optimize --only <name> and the client assets:manifest');
}
