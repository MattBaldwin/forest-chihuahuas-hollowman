/**
 * Runs the RNG inside a real Chromium page and checks it produces exactly the
 * same sequences as Node. This guards the "same seed on server and browser"
 * guarantee that multiplayer and single player both rely on.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { createRng } from '../src/rng';

const SEEDS: (string | number)[] = ['hollowman', 'camp', 42, 0, -7.5, 'ünïcødé 🐕'];

function sample(rngFactory: typeof createRng) {
  return SEEDS.map((seed) => {
    const rng = rngFactory(seed);
    const fork = rng.fork('enemies');
    return {
      next: Array.from({ length: 64 }, () => rng.next()),
      int: Array.from({ length: 32 }, () => rng.int(-1000, 1000)),
      shuffle: rng.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]),
      fork: Array.from({ length: 16 }, () => fork.next()),
      state: rng.getState(),
    };
  });
}

describe('RNG across engines', () => {
  it('produces identical sequences in Node and Chromium', async () => {
    const source = readFileSync(fileURLToPath(new URL('../src/rng.ts', import.meta.url)), 'utf8');
    const js = ts.transpileModule(source, {
      compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
    }).outputText;

    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      // Load the transpiled module as a real <script type="module"> so no test-runner
      // transforms touch the code under test.
      await page.addScriptTag({
        type: 'module',
        content: `${js}\nglobalThis.__createRng = createRng;`,
      });
      await page.waitForFunction(() => '__createRng' in globalThis);
      const fromBrowser = await page.evaluate((seeds) => {
        const make = (globalThis as unknown as { __createRng: typeof createRng }).__createRng;
        return seeds.map((seed) => {
          const rng = make(seed);
          const fork = rng.fork('enemies');
          return {
            next: Array.from({ length: 64 }, () => rng.next()),
            int: Array.from({ length: 32 }, () => rng.int(-1000, 1000)),
            shuffle: rng.shuffle([1, 2, 3, 4, 5, 6, 7, 8, 9]),
            fork: Array.from({ length: 16 }, () => fork.next()),
            state: rng.getState(),
          };
        });
      }, SEEDS);
      expect(fromBrowser).toEqual(sample(createRng));
    } finally {
      await browser.close();
    }
  }, 60_000);
});
