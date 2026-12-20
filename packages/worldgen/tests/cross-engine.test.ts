/**
 * The server (Node) and the client (a browser) must build the same terrain from a room's seed:
 * the physics collider, the predicted player and the rendered ground all come from it. This
 * runs worldgen inside a real browser page and in a Web Worker there (where single player runs
 * the sim) and checks every heightmap sample, feature and log matches Node bit for bit, and that
 * the page computes the same content hash the join handshake compares (#149).
 *
 * Chromium always runs (CI installs it). Firefox and WebKit run too wherever their Playwright
 * builds are installed (`pnpm exec playwright install firefox webkit`), so a developer can check
 * every engine the game supports (#149).
 */
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { chromium, firefox, webkit, type BrowserType, type Page } from 'playwright';
import { describe, expect, it } from 'vitest';
import { loadGameContent, worldContent } from '@fch/content';
import { generateWorld, sceneryFingerprint, worldContentHash, worldFingerprint } from '../src';
import { FIXTURE_ZONES } from './fixture-zones';

const SEEDS = ['3f9a0c1d22e4b5a6', 'hollowman', 'golden'];
const SCENERY_SEEDS = ['3f9a0c1d22e4b5a6', 'hollowman'];

/** Chromium, plus whichever other engines have a browser installed. */
function engines(): BrowserType[] {
  return [chromium, ...[firefox, webkit].filter((e) => existsSync(e.executablePath()))];
}

type Fn = 'fingerprints' | 'scenery';

/** Call the bundle's `fn(seeds)` in the page itself. */
function inPage(page: Page, fn: Fn, seeds: string[]): Promise<string[]> {
  return page.evaluate(
    ({ fn, seeds }) =>
      (globalThis as unknown as Record<string, (s: string[]) => string[]>)[fn]!(seeds),
    { fn, seeds },
  );
}

/** Call the bundle's `fn(seeds)` in a Web Worker started from the page. */
function inWorker(page: Page, src: string, fn: Fn, seeds: string[]): Promise<string[]> {
  return page.evaluate(
    ({ src, fn, seeds }) =>
      new Promise<string[]>((resolve, reject) => {
        type BrowserWorker = {
          postMessage: (m: unknown) => void;
          onmessage: (e: { data: string[] }) => void;
          onerror: (e: { message: string }) => void;
        };
        const g = globalThis as unknown as { Worker: new (url: string) => BrowserWorker };
        const body = `${src}\nonmessage = (e) => postMessage(globalThis.${fn}(e.data));`;
        const url = URL.createObjectURL(new Blob([body], { type: 'text/javascript' }));
        const worker = new g.Worker(url);
        worker.onmessage = (e) => resolve(e.data);
        worker.onerror = (e) => reject(new Error(e.message));
        worker.postMessage(seeds);
      }),
    { src, fn, seeds },
  );
}

describe('worldgen across engines', () => {
  it('generates identical worlds in Node and in each browser’s page and worker', async () => {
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
    for (const engine of engines()) {
      const browser = await engine.launch();
      try {
        const page = await browser.newPage();
        await page.addScriptTag({ content: code });
        const name = engine.name();
        expect(await inPage(page, 'fingerprints', SEEDS), name).toEqual(node);
        expect(await inWorker(page, code, 'fingerprints', SEEDS), name).toEqual(node);
        // Trees, rocks and sites too: the client builds its prediction colliders from them.
        expect(await inPage(page, 'scenery', SCENERY_SEEDS), name).toEqual(nodeScenery);
        expect(await inWorker(page, code, 'scenery', SCENERY_SEEDS), name).toEqual(nodeScenery);
        const hash = await page.evaluate(() =>
          (globalThis as unknown as { contentHash: () => string }).contentHash(),
        );
        expect(hash, name).toBe(worldContentHash(content));
      } finally {
        await browser.close();
      }
    }
  }, 120_000);
});
