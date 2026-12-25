import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #306: Test starts, from the menu, put the player into a game further along: the sim built it
 * from the scenario's described state (day, level, gear, pack, stash) in the worker.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo));

type Slots = ({ itemId: string; count: number } | null)[];
interface GameHandles {
  __FCH__: {
    game: {
      getState(): {
        phaseClock: { day: number } | null;
        progression: { level: number } | null;
        equipment: Record<string, { itemId: string } | null> | null;
        inventory: { slots: Slots } | null;
        stash: { inventory: { slots: Slots } } | null;
      };
    };
  };
}

const started = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as GameHandles).__FCH__.game.getState();
    return {
      day: s.phaseClock?.day ?? 0,
      level: s.progression?.level ?? 0,
      worn: Object.values(s.equipment ?? {}).filter(Boolean).length,
      pack: (s.inventory?.slots ?? []).filter(Boolean).length,
      stash: (s.stash?.inventory.slots ?? []).filter(Boolean).length,
    };
  });

test('Test starts under Single Player starts the midway game', async ({ page }) => {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto('/');
  await acceptContentWarning(page);
  await page.getByTestId('menu-test-starts').click();
  await expect(page.getByTestId('test-starts-panel')).toBeVisible();
  await page.getByTestId('test-start-midway').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  note('in the midway test start');
  await expect.poll(() => started(page)).toMatchObject({ day: 8, level: 10, worn: 5 });
  const s = await started(page);
  expect(s.pack).toBeGreaterThan(0);
  expect(s.stash).toBeGreaterThan(0);
});

test('From scratch is a new game', async ({ page }) => {
  await page.goto('/');
  await acceptContentWarning(page);
  await page.getByTestId('menu-test-starts').click();
  await page.getByTestId('test-start-scratch').click();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  await expect.poll(() => started(page)).toMatchObject({ day: 1, level: 1, worn: 0, pack: 0 });
});
