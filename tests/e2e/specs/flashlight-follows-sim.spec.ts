import { expect, test } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';
import { lockPointer } from '../support/pointer-lock';

/**
 * #375: the flashlight on screen is the flashlight in the rules. It starts on in both, and each
 * press of Light (F) switches both; the drawn beam (`beam`) never disagrees with the sim's own
 * state of the light once the press has gone round.
 */

interface Figure {
  local: boolean;
  beam: boolean;
}

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

test('single player: the drawn beam and the sim’s light agree, from the start and on each press', async ({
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

  const both = () =>
    page.evaluate(() => {
      const w = window as unknown as {
        __FCH_FIGURES__: () => Figure[];
        __FCH_SESSION__: {
          welcome?: { entityId: number };
          mirror: { get(id: number): { player?: { light?: { on: boolean } } } | undefined };
        };
      };
      const s = w.__FCH_SESSION__;
      const id = s.welcome?.entityId;
      const sim = id === undefined ? null : (s.mirror.get(id)?.player?.light?.on ?? null);
      const drawn = w.__FCH_FIGURES__().find((f) => f.local)?.beam ?? null;
      return `${drawn}/${sim}`;
    });

  // Off from the start of a day (#397 blind review), in the picture and in the rules.
  await expect.poll(both, { timeout: 15_000 }).toBe('false/false');
  // Keys reach the game once it has the pointer, as when playing.
  await lockPointer(page);
  // Each press switches both (the sim refuses a switch within 0.3 s of the last).
  for (const want of ['true/true', 'false/false', 'true/true']) {
    await page.keyboard.press('KeyF');
    await expect.poll(both, { timeout: 5_000 }).toBe(want);
    note(`pressed Light: ${want}`);
    await page.waitForTimeout(500);
  }
  // Two quick presses, the second inside the sim's switch cooldown: whatever the sim made of
  // them, the picture settles on the same, never a count of the presses of its own.
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(60);
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(1_500);
  const settled = await both();
  note(`two quick presses: ${settled}`);
  expect(['true/true', 'false/false']).toContain(settled);
});
