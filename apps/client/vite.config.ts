import { cpSync, mkdirSync } from 'node:fs';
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

export default defineConfig({
  plugins: [react(), threeDecoders()],
  // One `.env` at the repo root serves every app (client vars are prefixed `VITE_`).
  envDir: '../..',
  server: { port: 5173, strictPort: true },
  // The sim worker is an ES module worker (it code-splits and loads the physics WASM).
  worker: { format: 'es' },
  preview: { port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    sourcemap: true,
    // three.js alone is ~700 kB minified; the load budget is 20 MB before first play.
    chunkSizeWarningLimit: 1024,
  },
});
