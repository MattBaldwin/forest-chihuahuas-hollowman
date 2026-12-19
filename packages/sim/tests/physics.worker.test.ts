/** Rapier must initialize inside a browser Web Worker (single player runs the sim there). */
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { describe, expect, it } from 'vitest';

describe('physics in a Web Worker', () => {
  it('initializes Rapier and lands a character on the ground', async () => {
    const bundle = await build({
      entryPoints: [fileURLToPath(new URL('./worker-entry.ts', import.meta.url))],
      bundle: true,
      format: 'iife',
      platform: 'browser',
      write: false,
      logLevel: 'silent',
    });
    const code = bundle.outputFiles[0]?.text ?? '';
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      const result = await page.evaluate(
        (src) =>
          new Promise((resolve, reject) => {
            // Runs in the page; the sim's tsconfig has no DOM types, so describe Worker inline.
            type BrowserWorker = {
              onmessage: (e: { data: unknown }) => void;
              onerror: (e: { message: string }) => void;
            };
            const g = globalThis as unknown as { Worker: new (url: string) => BrowserWorker };
            const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
            const worker = new g.Worker(url);
            worker.onmessage = (e) => resolve(e.data);
            worker.onerror = (e) => reject(new Error(e.message));
          }),
        code,
      );
      expect(result).toMatchObject({ grounded: true });
      expect((result as { y: number }).y).toBeCloseTo(0.02, 1);
      expect((result as { x: number }).x).toBeCloseTo(4, 1);
    } finally {
      await browser.close();
    }
  }, 60_000);
});
