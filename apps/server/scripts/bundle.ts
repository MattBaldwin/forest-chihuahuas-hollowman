/**
 * Bundle the server (and the workspace packages it imports as TypeScript
 * source) into a single ESM file, `dist/main.js`, for the production image.
 */
import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));

await build({
  absWorkingDir: root,
  entryPoints: ['src/main.ts'],
  outfile: 'dist/main.js',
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
console.log('bundled dist/main.js');
