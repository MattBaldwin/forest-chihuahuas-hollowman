import { expect, test } from '@playwright/test';
import { openPlayer } from '../support/players';

interface LampHandle {
  gaps(): { gaps: string[]; uncompiled: string[] };
}

/**
 * #259: leaves, bark, ground and props each burnt out to white in the flashlight in turn. Every lit
 * material in the running game must level lamps off (`engine/look/lamp-ceiling.ts`), or be on its
 * short list of exemptions, so a new prop that slips past fails here by name.
 */
test('no lit material in the game can burn out in a flashlight', async ({ browser }) => {
  test.setTimeout(180_000);
  const page = await openPlayer(browser, 'Lamp', '/');
  await page.evaluate(() => Object.assign(window, { __FCH_FORCE_WARMUP__: true }));
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
  await page.waitForFunction(() => '__FCH_LAMPS__' in window, null, { timeout: 60_000 });
  await page.waitForTimeout(3000);
  const { gaps, uncompiled } = await page.evaluate(() =>
    (window as unknown as { __FCH_LAMPS__: LampHandle }).__FCH_LAMPS__.gaps(),
  );
  if (uncompiled.length) console.info(`[lamps] not drawn yet: ${uncompiled.join('; ')}`);
  expect(gaps).toEqual([]);
  await page.context().close();
});
