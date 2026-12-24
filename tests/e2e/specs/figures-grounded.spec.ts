import { expect, test } from '@playwright/test';
import { MAX_PLAYERS } from '@fch/protocol';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #198: the other figures stand on the ground. A test bot cycling through walk, sprint, idle and
 * crouch once hovered a folded crouch half a metre up. Every grounded figure's lowest sole, as
 * drawn, stays within a few centimetres of the terrain under it.
 *
 * #253: a run (and a jog) has a flight phase, both feet off the ground mid-stride by design
 * (ADR 0053), the lower sole up to 19 cm up. A frame drawn in flight is skipped: the figure's
 * own gait cycle reports it (`planted` false). Every frame with a foot planted is still held to
 * the limit, so a runner who never comes down to the ground fails as before. Poses without a
 * gait cycle (idle, crouch) are planted in every frame. The mode is the one the figure was drawn
 * with, so a figure still drawn mid-fall does not count as walking.
 *
 * #261: single player has no bots unless asked, so this asks for the full crowd (`?bots=`).
 */

interface Figure {
  local: boolean;
  /** The movement mode the figure was drawn with. */
  mode: string | null;
  /** The lowest sole's height above the ground (metres). */
  clearance: number | null;
  /** Whether the figure's gait cycle has a foot planted (false in a run's flight). */
  planted: boolean | null;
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
  await page.goto(`/?bots=${MAX_PLAYERS - 1}`);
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
          if (f.mode === 'AIRBORNE' || f.planted === false) continue;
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
