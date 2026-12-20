/**
 * Bundle the server (and the workspace packages it imports as TypeScript
 * source) into ESM files for the production image: `dist/main.js`, and the
 * worldgen worker thread it starts, `dist/worldgen-worker.js` (#149).
 */
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

await build({
  absWorkingDir: root,
  // `src/worldgen/pool.ts` loads the worker from `./worldgen-worker.js` next to `main.js`.
  entryPoints: { main: 'src/main.ts', 'worldgen-worker': 'src/worldgen/worker.ts' },
  outdir: 'dist',
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  sourcemap: true,
  legalComments: 'linked',
  // CommonJS dependencies call require(); give the ESM bundle one.
  banner: {
    js: "import { createRequire as __fchRequire } from 'node:module'; const require = __fchRequire(import.meta.url);",
  },
  // Optional integrations Colyseus and ws load only when installed.
  external: ['@colyseus/tools', '@colyseus/auth', '@pm2/io', 'bufferutil', 'utf-8-validate'],
  logLevel: 'warning',
});
console.log('bundled dist/main.js and dist/worldgen-worker.js');
