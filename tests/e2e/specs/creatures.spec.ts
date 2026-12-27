import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #46: creature spawning is off in the shipped game until the creatures have their models. Test
 * starts → Creatures turns it on for one game, from the menu alone (an iOS artifact preview can't
 * pass a query string): out in the forest, the Hollowed come.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo));

interface GameHandles {
  __FCH__: {
    game: {
      getState(): { entities: Record<number, { kind: string }> };
    };
  };
}

/** Creatures the client knows of. */
const creatures = (page: Page) =>
  page.evaluate(
    () =>
      Object.values((window as unknown as GameHandles).__FCH__.game.getState().entities).filter(
        (e) => e.kind === 'ENEMY',
      ).length,
  );

test('Test starts → Creatures brings the Hollowed into the game', async ({ page }) => {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto('/');
  await acceptContentWarning(page);
  await page.getByTestId('menu-test-starts').click();
  const creaturesSwitch = page.getByTestId('test-start-creatures');
  await expect(creaturesSwitch).not.toBeChecked();
  await creaturesSwitch.check();
  // Midway: out in Drowned Hollow on day 8, far from camp, past a new game's quiet start.
  await page.getByTestId('test-start-midway').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  note('in the midway test start, creatures on');
  await expect.poll(() => creatures(page)).toBeGreaterThan(0);
});
