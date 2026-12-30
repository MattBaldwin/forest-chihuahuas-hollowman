import { expect, test } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';
import { lockPointer } from '../support/pointer-lock';

/**
 * #30: the developer console. In a test build the console key (`) opens it over the game with
 * the debug overlay; a command goes to the authority (here the single-player worker) and the
 * console prints its answer. `phase set NIGHT` turns the game to night, as the HUD then shows.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

test('the console runs a command on the authority and the overlay shows the game', async ({
  page,
}) => {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto('/');
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden({ timeout: 60_000 });
  await expect(page.getByTestId('phase')).toHaveAttribute('data-phase', 'DAY');
  // Playing, with the pointer locked: the console key still opens it, and lets the pointer go.
  await lockPointer(page);
  await expect(page.getByTestId('dev-console')).toHaveCount(0);
  await page.keyboard.press('Backquote');
  await expect(page.getByTestId('dev-console')).toBeVisible();
  await expect(page.getByTestId('lock-hint')).toBeVisible();
  note('console open');

  const overlay = page.getByTestId('debug-overlay');
  await expect(overlay).toContainText(/pos -?\d+\.\d -?\d+\.\d -?\d+\.\d/);
  await expect(overlay).toContainText(/zone zone\.[a-z0-9-]+/);
  await expect(overlay).toContainText(/DAY · tick \d+/);
  await expect(overlay).toContainText(/entities \d+ \(.*player 1/);
  await expect(overlay).toContainText(/net ↓ \d+\.\d ↑ \d+\.\d KB\/s/);

  const input = page.getByTestId('dev-console-input');
  await expect(input).toBeFocused();
  await input.fill('phase set NIGHT');
  await input.press('Enter');
  const log = page.getByTestId('dev-console-log');
  await expect(log).toContainText('> phase set NIGHT');
  await expect(log).toContainText('phase NIGHT');
  await expect(page.getByTestId('phase')).toHaveAttribute('data-phase', 'NIGHT');
  await expect(overlay).toContainText(/NIGHT · tick \d+/);
  note('phase set by the console');

  await input.fill('fly');
  await input.press('Enter');
  await expect(log.locator('[data-kind="ERROR"]')).toContainText('unknown command "fly"');

  await page.keyboard.press('Backquote');
  await expect(page.getByTestId('dev-console')).toHaveCount(0);
});
