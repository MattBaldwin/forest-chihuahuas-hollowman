/**
 * The server (Node) and the client (a browser) must build the same terrain from a room's seed:
 * the physics collider, the predicted player and the rendered ground all come from it. This
 * runs worldgen inside a real Chromium page and in a Web Worker there (where single player runs
 * the sim) and checks every heightmap sample, feature and log matches Node bit for bit.
 */
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { describe, expect, it } from 'vitest';
import { loadGameContent, worldContent } from '@fch/content';
import { generateWorld, sceneryFingerprint, worldFingerprint } from '../src';
import { FIXTURE_ZONES } from './fixture-zones';

const SEEDS = ['3f9a0c1d22e4b5a6', 'hollowman', 'golden'];
const SCENERY_SEEDS = ['3f9a0c1d22e4b5a6', 'hollowman'];

describe('worldgen across engines', () => {
  it('generates identical worlds in Node, a Chromium page and a Chromium worker', async () => {
    const node = SEEDS.map((seed) =>
      worldFingerprint(generateWorld({ seed, zones: FIXTURE_ZONES })),
    );
    const content = worldContent(loadGameContent());
    const nodeScenery = SCENERY_SEEDS.map((seed) => {
      const w = generateWorld({ seed, ...content });
      return `${worldFingerprint(w)}/${sceneryFingerprint(w)}`;
    });
    const bundle = await build({
      entryPoints: [fileURLToPath(new URL('./cross-engine-entry.ts', import.meta.url))],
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
      await page.addScriptTag({ content: code });
      const inPage = await page.evaluate(
        (seeds) =>
          (globalThis as unknown as { fingerprints: (s: string[]) => string[] }).fingerprints(
            seeds,
          ),
        SEEDS,
      );
      const inWorker = await page.evaluate(
        ({ src, seeds }) =>
          new Promise<string[]>((resolve, reject) => {
            type BrowserWorker = {
              postMessage: (m: unknown) => void;
              onmessage: (e: { data: string[] }) => void;
              onerror: (e: { message: string }) => void;
            };
            const g = globalThis as unknown as { Worker: new (url: string) => BrowserWorker };
            const body = `${src}\nonmessage = (e) => postMessage(globalThis.fingerprints(e.data));`;
            const url = URL.createObjectURL(new Blob([body], { type: 'text/javascript' }));
            const worker = new g.Worker(url);
            worker.onmessage = (e) => resolve(e.data);
            worker.onerror = (e) => reject(new Error(e.message));
            worker.postMessage(seeds);
          }),
        { src: code, seeds: SEEDS },
      );
      expect(inPage).toEqual(node);
      expect(inWorker).toEqual(node);
      // Trees, rocks and sites too: the client builds its prediction colliders from them.
      const sceneryInPage = await page.evaluate(
        (seeds) =>
          (globalThis as unknown as { scenery: (s: string[]) => string[] }).scenery(seeds),
        SCENERY_SEEDS,
      );
      const sceneryInWorker = await page.evaluate(
        ({ src, seeds }) =>
          new Promise<string[]>((resolve, reject) => {
            type BrowserWorker = {
              postMessage: (m: unknown) => void;
              onmessage: (e: { data: string[] }) => void;
              onerror: (e: { message: string }) => void;
            };
            const g = globalThis as unknown as { Worker: new (url: string) => BrowserWorker };
            const body = `${src}\nonmessage = (e) => postMessage(globalThis.scenery(e.data));`;
            const url = URL.createObjectURL(new Blob([body], { type: 'text/javascript' }));
            const worker = new g.Worker(url);
            worker.onmessage = (e) => resolve(e.data);
            worker.onerror = (e) => reject(new Error(e.message));
            worker.postMessage(seeds);
          }),
        { src: code, seeds: SCENERY_SEEDS },
      );
      expect(sceneryInPage).toEqual(nodeScenery);
      expect(sceneryInWorker).toEqual(nodeScenery);
    } finally {
      await browser.close();
    }
  }, 120_000);
});
