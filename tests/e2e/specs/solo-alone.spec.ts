import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #261: single player is the local player alone. The scripted test bots once always came along,
 * strangers in the player's own clothes wandering the forest with flashlights. Now they come only
 * when a test or capture asks (`?bots=N`, honoured in test builds), so the same count of drawn
 * figures shows that both ways.
 */

interface Figure {
  local: boolean;
}

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo));

/** Start single player at `path`, and give any bots time to join and be drawn. */
async function figuresAt(page: Page, path: string): Promise<Figure[]> {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto(path);
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  note(`in game at ${path}`);
  // Bots join with the local player, in the first snapshot; a few seconds is many snapshots.
  await page.waitForTimeout(3000);
  return page.evaluate(() =>
    (window as unknown as { __FCH_FIGURES__: () => Figure[] }).__FCH_FIGURES__(),
  );
}

test('single player has exactly one player figure: the local player', async ({ page }) => {
  const figures = await figuresAt(page, '/');
  expect(figures).toHaveLength(1);
  expect(figures[0]?.local).toBe(true);
});

test('a test asks for scripted bots with ?bots=N', async ({ page }) => {
  const figures = await figuresAt(page, '/?bots=2');
  expect(figures).toHaveLength(3);
  expect(figures.filter((f) => f.local)).toHaveLength(1);
});
