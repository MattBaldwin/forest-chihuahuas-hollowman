import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildManifest, isManifestCurrent } from '../scripts/asset-manifest';

function publicDir(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), 'fch-assets-'));
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, 'assets', path, '..'), { recursive: true });
    writeFileSync(join(dir, 'assets', path), body);
  }
  return dir;
}

describe('asset manifest', () => {
  it('is up to date with public/assets (run `pnpm --filter @fch/client assets:manifest`)', () => {
    expect(isManifestCurrent()).toBe(true);
  });

  it('maps <bundle>/<kind>/<name>.<ext> to ref <kind>/<name>', () => {
    const m = buildManifest(
      publicDir({ 'core/models/tent.glb': 'xx', 'zone-1/audio/whisper-1.ogg': 'y' }),
    );
    expect(m.assets['models/tent']).toEqual({
      url: '/assets/core/models/tent.glb',
      bundle: 'core',
      kind: 'gltf',
      bytes: 2,
    });
    expect(m.bundles).toEqual({ core: ['models/tent'], 'zone-1': ['audio/whisper-1'] });
  });

  it('rejects duplicate refs across bundles and unexpected paths', () => {
    expect(() =>
      buildManifest(publicDir({ 'core/models/x.glb': '', 'zone-1/models/x.glb': '' })),
    ).toThrow(/exists in bundles/);
    expect(() => buildManifest(publicDir({ 'core/x.glb': '' }))).toThrow(/Unexpected asset path/);
    expect(() => buildManifest(publicDir({ 'core/models/x.exe': '' }))).toThrow(/Unexpected/);
  });

  it('is empty without an assets folder', () => {
    expect(buildManifest(mkdtempSync(join(tmpdir(), 'fch-empty-')))).toEqual({
      assets: {},
      bundles: {},
    });
  });
});
