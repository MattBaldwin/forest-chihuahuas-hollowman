import { copyFileSync, cpSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

/** Copy the Draco and Basis decoders from three.js into public/decoders (git-ignored). */
function threeDecoders(): Plugin {
  const copy = () => {
    const from = (p: string) =>
      fileURLToPath(new URL(`node_modules/three/examples/jsm/libs/${p}`, import.meta.url));
    const to = (p: string) => fileURLToPath(new URL(`public/decoders/${p}`, import.meta.url));
    mkdirSync(to(''), { recursive: true });
    cpSync(from('draco/gltf'), to('draco'), { recursive: true });
    cpSync(from('basis'), to('basis'), { recursive: true });
  };
  return { name: 'fch-three-decoders', buildStart: copy, configureServer: copy };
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
 * - `FCH_SOURCEMAPS=false`: no sourcemaps (the public preview build). Default on.
 */
function basePath(raw = process.env.FCH_BASE_PATH?.trim()): string {
  if (!raw) return '/';
  return `/${raw.replace(/^\/+|\/+$/g, '')}/`.replace(/^\/\/$/, '/');
}

export default defineConfig({
  base: basePath(),
  plugins: [react(), threeDecoders(), spaFallback404()],
  // One `.env` at the repo root serves every app (client vars are prefixed `VITE_`).
  envDir: '../..',
  server: { port: 5173, strictPort: true },
  // The sim worker is an ES module worker (it code-splits and loads the physics WASM).
  worker: { format: 'es' },
  preview: { port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    sourcemap: process.env.FCH_SOURCEMAPS !== 'false',
    // three.js alone is ~700 kB minified; the load budget is 20 MB before first play.
    chunkSizeWarningLimit: 1024,
  },
});
