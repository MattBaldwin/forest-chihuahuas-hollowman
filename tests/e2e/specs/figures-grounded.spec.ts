import { expect, test } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #198: the other figures stand on the ground. A test bot cycling through walk, sprint, idle and
 * crouch once hovered a folded crouch half a metre up. Every grounded figure's lowest sole, as
 * drawn, stays within a few centimetres of the terrain under it.
 */

interface Figure {
  local: boolean;
  mode: string | null;
  clearance: number | null;
}

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

test('single player: every grounded figure, crouching too, stands on the ground', async ({
  page,
}) => {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto('/');
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  note('in game');

  const figures = () =>
    page.evaluate(() =>
      (window as unknown as { __FCH_FIGURES__: () => Figure[] }).__FCH_FIGURES__(),
    );
  const worst: Record<string, number> = {};
  // The bots change mode every 3 s: sample until every grounded mode has been seen.
  await expect
    .poll(
      async () => {
        for (const f of await figures()) {
          if (f.local || f.mode === null || f.clearance === null || Number.isNaN(f.clearance))
            continue;
          if (f.mode === 'AIRBORNE') continue;
          worst[f.mode] = Math.max(worst[f.mode] ?? 0, Math.abs(f.clearance));
        }
        return Object.keys(worst).sort();
      },
      { timeout: 40_000, intervals: [250] },
    )
    .toEqual(expect.arrayContaining(['CROUCH', 'IDLE', 'SPRINT', 'WALK']));
  note(`worst |sole height| per mode: ${JSON.stringify(worst)}`);
  for (const [mode, gap] of Object.entries(worst)) expect(gap, mode).toBeLessThan(0.08);
});
