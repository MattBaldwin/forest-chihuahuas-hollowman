import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/**
 * Import specifier for the Rapier `.wasm` file (`'@fch/rapier-wasm-file?url'`). The package's
 * `exports` map does not expose the file, so the Vite config aliases this name to its path.
 */
export const RAPIER_WASM_ALIAS = '@fch/rapier-wasm-file';

/** Absolute path of the `.wasm` file that ships with `@dimforge/rapier3d-compat`. */
export function rapierWasmPath(from: string = import.meta.url): string {
  const entry = createRequire(from).resolve('@dimforge/rapier3d-compat');
  return join(dirname(entry), 'rapier_wasm3d_bg.wasm');
}

/**
 * `@dimforge/rapier3d-compat`'s `init()` decodes the Rapier WASM from a ~4 MB base64 string
 * inlined in `dist/rapier.mjs`, so every bundle importing the sim carries its own copy (the main
 * chunk and the sim worker both did: #161). This rewrites that one function to take the compiled
 * `WebAssembly.Module` as its argument instead, so the base64 string is dropped from every chunk.
 * The client compiles the package's own `rapier_wasm3d_bg.wasm` once (`physics/rapier-wasm.ts`)
 * and passes it through `initSim({ wasm })`. ADR 0025.
 *
 * The rewrite matches the package's minified `init` by shape. If an upgrade changes that shape
 * the build fails here, rather than shipping the base64 copy again.
 */
export const RAPIER_INIT_PATTERN =
  /function (\w+)\(\)\{return (\w+)\(this,void 0,void 0,\(function\*\(\)\{yield (\w+)\(\{module_or_path:\w+\.toByteArray\("[A-Za-z0-9+/=]+"\)\.buffer\}\)/g;

/** The rewritten `init`; exported for tests. Throws if the pattern is not found exactly once. */
export function rewriteRapierInit(code: string): string {
  const matches = code.match(RAPIER_INIT_PATTERN) ?? [];
  if (matches.length !== 1) {
    throw new Error(
      `rapier-external-wasm: expected one inlined-WASM init in @dimforge/rapier3d-compat, found ${matches.length}. ` +
        'Rapier was upgraded? Update RAPIER_INIT_PATTERN (apps/client/vite.config.ts).',
    );
  }
  return code.replace(
    RAPIER_INIT_PATTERN,
    (_all, init: string, awaiter: string, load: string) =>
      `function ${init}(m){return ${awaiter}(this,void 0,void 0,(function*(){` +
      `if(!(m instanceof WebAssembly.Module))throw new Error("Rapier: pass the compiled WASM module (initSim({ wasm }))");` +
      `yield ${load}({module_or_path:m})`,
  );
}

const RAPIER_BUNDLE = /[\\/]@dimforge[\\/]rapier3d-compat[\\/]dist[\\/]rapier\.mjs$/;

/** Build only: dev keeps the package as is (its `init` ignores the module and decodes base64). */
export function rapierExternalWasm(): Plugin {
  return {
    name: 'fch-rapier-external-wasm',
    apply: 'build',
    transform(code, id) {
      if (!RAPIER_BUNDLE.test(id.split('?')[0] ?? id)) return null;
      return { code: rewriteRapierInit(code), map: null };
    },
  };
}

/**
 * Production sourcemaps are generated (`hidden`: no `sourceMappingURL` in the files) and then
 * moved out of the deployed directory into `<outDir>-sourcemaps/`, so they are kept for
 * debugging (and CI artifacts) but never served. #161.
 */
export function keepSourcemapsOutOfDist(): Plugin {
  return {
    name: 'fch-sourcemaps-out-of-dist',
    apply: 'build',
    // After every other writeBundle hook (the 404.html copy), once all files are on disk.
    enforce: 'post',
    closeBundle() {
      const outDir = this.environment.config.build.outDir;
      const root = this.environment.config.root;
      const dist = resolve(root, outDir); // outDir may be absolute
      const target = `${dist}-sourcemaps`;
      // Always start clean, so a build without maps leaves no stale ones from an earlier build.
      rmSync(target, { recursive: true, force: true });
      if (!existsSync(dist)) return;
      const walk = (dir: string): string[] =>
        readdirSync(dir).flatMap((name) => {
          const path = join(dir, name);
          return statSync(path).isDirectory() ? walk(path) : [path];
        });
      for (const file of walk(dist)) {
        if (!file.endsWith('.map')) continue;
        const to = join(target, relative(dist, file));
        mkdirSync(dirname(to), { recursive: true });
        renameSync(file, to);
      }
    },
  };
}

/**
 * `404.html`: a copy of `index.html`. Static hosts that serve it for unknown paths (GitHub Pages,
 * the preview build, #163) then boot the app on deep links such as `/join/CODE`, and the client
 * router handles them. Asset URLs in it are absolute (they include the base path), so it works at
 * any depth.
 */
function spaFallback404(): Plugin {
  return {
    name: 'fch-spa-404',
    apply: 'build',
    writeBundle(options) {
      const dir = options.dir ?? 'dist';
      copyFileSync(join(dir, 'index.html'), join(dir, '404.html'));
    },
  };
}

/**
 * Build-time settings, from the environment (nothing per-environment is hard-coded):
 * - `FCH_BASE_PATH`: the path the client is served under, e.g. `/my-repo/` for a GitHub Pages
 *   project site. Default `/` (the Lightsail deploy serves it at the root).
 * - `FCH_SOURCEMAPS=false`: no sourcemaps (the public preview build). Default on, `hidden`
 *   and moved out of the output to `<outDir>-sourcemaps/`, so they are never deployed (#161).
 */
function basePath(raw = process.env.FCH_BASE_PATH?.trim()): string {
  if (!raw) return '/';
  return `/${raw.replace(/^\/+|\/+$/g, '')}/`.replace(/^\/\/$/, '/');
}

export default defineConfig({
  base: basePath(),
  plugins: [react(), rapierExternalWasm(), spaFallback404(), keepSourcemapsOutOfDist()],
  // The Rapier physics WASM as a file of its own (#161, `physics/rapier-wasm.ts`).
  resolve: {
    alias: [{ find: new RegExp(`^${RAPIER_WASM_ALIAS}`), replacement: rapierWasmPath() }],
  },
  // One `.env` at the repo root serves every app (client vars are prefixed `VITE_`).
  envDir: '../..',
  server: { port: 5173, strictPort: true },
  // The sim worker is an ES module worker (it code-splits and loads the physics WASM).
  worker: { format: 'es', plugins: () => [rapierExternalWasm()] },
  preview: { port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    sourcemap: process.env.FCH_SOURCEMAPS === 'false' ? false : 'hidden',
    // three.js alone is ~700 kB minified; the load budget is 20 MB before first play.
    chunkSizeWarningLimit: 1024,
  },
});
