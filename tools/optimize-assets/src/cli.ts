/**
 * pnpm assets:optimize [--skip-textures] [--only <substring>]
 * Reads <repo>/assets-src, writes <repo>/apps/client/public/assets.
 */
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { optimizeAll } from './optimize';

const repo = fileURLToPath(new URL('../../..', import.meta.url));
const args = process.argv.slice(2);
const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : undefined;

const results = await optimizeAll(
  join(repo, 'assets-src'),
  join(repo, 'apps/client/public/assets'),
  {
    skipTextures: args.includes('--skip-textures'),
    ...(only ? { filter: (p: string) => p.includes(only) } : {}),
  },
);
const kb = (n: number) => `${(n / 1024).toFixed(1)} KB`;
for (const r of results) {
  console.log(`${r.source} → ${r.output}  ${kb(r.inBytes)} → ${kb(r.outBytes)}`);
}
console.log(`Optimized ${results.length} file(s). Remember to list new files in ASSETS.md.`);
