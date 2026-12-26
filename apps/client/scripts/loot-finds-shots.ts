/**
 * Captures of a searched backpack's finds on the ground (#341, #352: items on the ground are baked at
 * `GROUND_DETAIL`), on an iPhone in portrait, by day and by night. Serve a debug-handles build:
 *
 *   VITE_DEBUG_HANDLES=true pnpm --filter @fch/client exec vite build --outDir dist-e2e
 *   pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port 5373
 *
 * then `pnpm --filter @fch/client loot:shots -- <out dir> [loot seed] [prefix] [base URL]`.
 * The seed (`?loot=`) fixes which finds spill; it prints them.
 */
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, devices } from 'playwright';

const args = process.argv.slice(2).filter((a) => a !== '--');
const out = resolve(args[0] ?? 'loot-finds-shots');
const seed = args[1] ?? 'finds-1';
const prefix = args[2] ?? 'after';
const base = args[3] ?? 'http://localhost:5373';
await mkdir(out, { recursive: true });

interface Handles {
  __FCH__: {
    game: {
      getState(): {
        localEntityId: number;
        entities: Record<
          string,
          { kind: string; item?: { itemId: string }; transform?: { x: number; z: number } }
        >;
      };
    };
  };
}

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
try {
  for (const phase of ['day', 'night']) {
    const context = await browser.newContext({ ...devices['iPhone 13'] });
    const page = await context.newPage();
    page.setDefaultTimeout(120_000);
    await page.goto(
      `${base}/?kit=1&spawn=container.backpack&loot=${seed}&phase=${phase}&quality=medium`,
    );
    await page.getByTestId('age-confirm').click();
    await page.getByTestId('menu-single-player').click();
    await page.getByTestId('game-hud').waitFor();
    const prompt = page.getByTestId('interact-prompt');
    await prompt.filter({ hasText: 'Search Backpack' }).waitFor();
    await prompt.tap();
    await prompt.filter({ hasText: 'Pick up' }).waitFor();
    // Every find's baked model loaded (#352) and the view settled.
    await page.waitForTimeout(12_000);
    const finds = await page.evaluate(() => {
      const s = (window as unknown as Handles).__FCH__.game.getState();
      return Object.values(s.entities)
        .filter((e) => e.kind === 'ITEM')
        .map((e) => e.item?.itemId);
    });
    console.log(`${phase}: ${finds.join(', ')}`);
    await page.screenshot({
      path: join(out, `${prefix}-portrait-${phase}-finds.jpg`),
      quality: 88,
    });
    await context.close();
  }
} finally {
  await browser.close();
}
