import { defineConfig } from 'vite';

export default defineConfig({
  server: { port: 5173, strictPort: true },
  preview: { port: 4173, strictPort: true },
  build: {
    target: 'es2022',
    sourcemap: true,
    // three.js alone is ~700 kB minified; the load budget is 20 MB before first play.
    chunkSizeWarningLimit: 1024,
  },
});
