import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';
import { lockPointer } from '../support/pointer-lock';

/**
 * #37: lootable containers, end to end in single player. The test launch
 * `?kit=1&spawn=container.<kind>` starts the player before the nearest container of that kind,
 * and `&loot=<seed>` pins the game's loot seed (#341), so the same finds spill every run.
 * Searching it (E, or tapping the prompt) spills the finds beside it as world items, the
 * container is never offered again, and the finds can be picked up.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface GameHandles {
  __FCH__: {
    game: {
      getState(): {
        inventory: { slots: ({ itemId: string; count: number } | null)[] } | null;
        entities: Record<string, { kind: string; item: { itemId: string } }>;
      };
    };
  };
}

/**
 * The pinned loot seed (`?loot=`). This seed's backpack holds a camp jacket among its finds: one
 * of the two dearest ground models (#341), so a slow build of a find can't hide behind light loot.
 * `finds-1` gave one until the maul left the loot table (#393); `finds-2` gives cloth and the
 * jacket now.
 */
const LOOT_SEED = 'finds-2';

/** Shader programs compiled so far (the Low preset's budget is 40). */
const programs = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __FCH_SHADERS__: { programs(): number } }).__FCH_SHADERS__.programs(),
  );

/** The items lying in the world, as the authority last reported. */
const groundItems = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as GameHandles).__FCH__.game.getState();
    return Object.values(s.entities).flatMap((e) => (e.kind === 'ITEM' ? [e.item.itemId] : []));
  });

/** Units in the pack, as the authority last reported. */
const packUnits = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as GameHandles).__FCH__.game.getState();
    return (s.inventory?.slots ?? []).reduce((n, x) => n + (x?.count ?? 0), 0);
  });

test('single player: search a backpack, then pick up what spilled out', async ({ page }) => {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto(`/?kit=1&spawn=container.backpack&loot=${LOOT_SEED}`);
  await acceptContentWarning(page);
  // Warm the shaders as a phone does (software rendering skips it), to check below that items
  // landing later compile nothing.
  await page.evaluate(() => Object.assign(window, { __FCH_FORCE_WARMUP__: true }));
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  const prompt = page.getByTestId('interact-prompt');
  await expect(prompt).toContainText('Search Backpack');
  note('before the backpack');
  const loaded = await programs(page);
  note(`programs after loading: ${loaded}`);

  await lockPointer(page);
  await page.keyboard.press('KeyE');
  // Searched, the pack is never offered again; a find within reach is (a searched container
  // always leaves its first find within the searcher's reach, #341).
  await expect(prompt).toContainText('Pick up', { timeout: 30_000 });
  note('searched');
  // The seed's finds include the camp jacket (see LOOT_SEED): it is built while the test goes on.
  expect(await groundItems(page)).toContain('item.camp-jacket');
  // The finds are drawn as their own item models, loaded now; they compile no shader program.
  await page.waitForTimeout(5000);
  expect(await programs(page)).toBe(loaded);
  const before = await packUnits(page);
  await page.keyboard.press('KeyE');
  await expect.poll(() => packUnits(page), { timeout: 30_000 }).toBeGreaterThan(before);
  // The searched pack is never offered again (with nothing left in view, there is no prompt at all).
  await expect(page.getByText('Search Backpack')).toHaveCount(0);
});
