// Checks a production build of the client for the load-time regressions #161 removed.
// Runs after `vite build` (the client's `build` script), so CI's build job enforces it.
//
//   node scripts/check-bundle.mjs [outDir]   (default: dist)
//
// - Rapier ships as one separately fetched `.wasm` (ADR 0025): exactly one
//   `assets/rapier_wasm3d_bg-<hash>.wasm`, and no JS file carries a base64 copy of it.
// - No other large WebAssembly inlined as base64 in a JS file (small ones are allowed: three.js's
//   zstd decoder for KTX2 is about 40 KB).
// - No Draco decoder (no model uses Draco; `pnpm assets:check` rejects one that does).
// - No sourcemaps in the deployed files (they go to `<outDir>-sourcemaps/`).
// - No test kit (#306): the menu's Test starts is left out unless the build has the test kit
//   (`VITE_TEST_KIT=on`, the Pages preview; `VITE_DEBUG_HANDLES=true`, the end-to-end build).
/* global console */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', process.argv[2] ?? 'dist');
/** Largest base64 WebAssembly allowed inline in a JS file, in characters. */
const MAX_INLINE_WASM = 64 * 1024;

const walk = (dir) =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
const files = walk(outDir).map((path) => relative(outDir, path).split('\\').join('/'));
const problems = [];

const rapierFiles = files.filter((f) => /^assets\/rapier_wasm3d_bg-[\w-]+\.wasm$/.test(f));
if (rapierFiles.length !== 1)
  problems.push(`expected one assets/rapier_wasm3d_bg-<hash>.wasm, found ${rapierFiles.length}`);

// 48 bytes of Rapier's WASM past the header every module shares, as base64. The offset is a
// multiple of 3, so these characters appear verbatim in any base64 copy of the whole file.
const require = createRequire(import.meta.url);
const rapierWasm = readFileSync(
  join(dirname(require.resolve('@dimforge/rapier3d-compat')), 'rapier_wasm3d_bg.wasm'),
);
const rapierSignature = rapierWasm.subarray(12, 12 + 48).toString('base64');

for (const file of files.filter((f) => /\.m?js$/.test(f))) {
  const code = readFileSync(join(outDir, file), 'utf8');
  if (code.includes(rapierSignature)) problems.push(`${file}: contains Rapier's WASM as base64`);
  for (const match of code.matchAll(/AGFzbQ[A-Za-z0-9+/=]*/g)) {
    if (match[0].length > MAX_INLINE_WASM)
      problems.push(
        `${file}: inlines ${Math.round(match[0].length / 1024)} KB of base64 WebAssembly (max ${MAX_INLINE_WASM / 1024} KB)`,
      );
  }
}
// Markers only the Test starts menu and panel carry (`MainMenu.tsx`, `TestStarts.tsx`).
const TEST_KIT_MARKERS = ['menu-test-starts', 'test-starts-panel'];
const testKit = process.env.VITE_TEST_KIT === 'on' || process.env.VITE_DEBUG_HANDLES === 'true';
if (!testKit) {
  for (const file of files.filter((f) => /\.m?js$/.test(f))) {
    const code = readFileSync(join(outDir, file), 'utf8');
    for (const marker of TEST_KIT_MARKERS.filter((m) => code.includes(m)))
      problems.push(`${file}: contains the test kit's "${marker}" in a build without the test kit`);
  }
}
for (const file of files) {
  if (/draco/i.test(file)) problems.push(`${file}: Draco decoder shipped (no model uses Draco)`);
  if (file.endsWith('.map')) problems.push(`${file}: sourcemap in the deployed files`);
}

if (problems.length > 0) {
  console.error(`check-bundle: ${relative(process.cwd(), outDir) || '.'}`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(
  `check-bundle: ok (${rapierFiles[0]}, ${Math.round(rapierWasm.length / 1024)} KB, fetched once; no inlined copies)`,
);
