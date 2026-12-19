/**
 * Generates `src/assets/manifest.generated.json` from the files in
 * `public/assets/<bundle>/<kind>/<name>.<ext>`. The asset ref is `<kind>/<name>`
 * (matching `AssetRef` in @fch/content); the bundle is the first folder.
 * Run with `pnpm --filter @fch/client assets:manifest`; tests fail when stale.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { AssetKind, AssetManifest } from '../src/assets/manifest-types';

export type { AssetKind, AssetManifest, ManifestEntry } from '../src/assets/manifest-types';

const KINDS: Record<string, AssetKind> = {
  '.glb': 'gltf',
  '.ktx2': 'ktx2',
  '.ogg': 'audio',
  '.opus': 'audio',
  '.m4a': 'audio',
  '.json': 'json',
  '.woff2': 'font',
  '.png': 'image',
  '.jpg': 'image',
  '.webp': 'image',
};

export const CLIENT_ROOT = fileURLToPath(new URL('..', import.meta.url));
export const MANIFEST_PATH = join(CLIENT_ROOT, 'src', 'assets', 'manifest.generated.json');

function walk(dir: string): string[] {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return [];
  }
  return entries.sort().flatMap((e) => {
    const full = join(dir, e);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

export function buildManifest(publicDir = join(CLIENT_ROOT, 'public')): AssetManifest {
  const root = join(publicDir, 'assets');
  const manifest: AssetManifest = { assets: {}, bundles: {} };
  for (const file of walk(root)) {
    const rel = relative(root, file).split(sep).join('/');
    const [bundle, ...rest] = rel.split('/');
    const kind = KINDS[extname(file).toLowerCase()];
    if (!bundle || rest.length < 2 || !kind) {
      throw new Error(`Unexpected asset path "${rel}" (expected <bundle>/<kind>/<name>.<ext>)`);
    }
    const ref = rest.join('/').replace(/\.[^.]+$/, '');
    const existing = manifest.assets[ref];
    if (existing)
      throw new Error(`Asset ref "${ref}" exists in bundles "${existing.bundle}" and "${bundle}"`);
    manifest.assets[ref] = { url: `/assets/${rel}`, bundle, kind, bytes: statSync(file).size };
    (manifest.bundles[bundle] ??= []).push(ref);
  }
  return manifest;
}

export function serializeManifest(manifest: AssetManifest): string {
  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export function isManifestCurrent(): boolean {
  try {
    return readFileSync(MANIFEST_PATH, 'utf8') === serializeManifest(buildManifest());
  } catch {
    return false;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  writeFileSync(MANIFEST_PATH, serializeManifest(buildManifest()));
  console.log(`Wrote ${relative(process.cwd(), MANIFEST_PATH)}`);
}
