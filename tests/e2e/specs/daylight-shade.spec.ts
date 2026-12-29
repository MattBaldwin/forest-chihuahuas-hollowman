import { expect, test } from '@playwright/test';
import { openPlayer } from '../support/players';

interface ShadeHandle {
  dark(reach?: number, below?: number): { name: string; light: number; away: number }[];
}

/**
 * Stones of the single-player world, seen from their shaded side (away from the sun): with the new
 * look (#393), two bedded by the camp (`look-trial.ts`), its sun from (-0.5, -0.72) by day.
 */
const BOULDERS = [
  { x: -1.7, y: 0, z: -7.4 },
  { x: 5.9, y: 0, z: -9.6 },
];
const AWAY_FROM_SUN = { x: 0.57, z: 0.82 };

/**
 * #259: the shaded side of every boulder was solid black by day. Nothing near the player may be
 * (`engine/look/shade-walk.ts`), dark thickets aside.
 */
test('nothing in the forest is a black shape by day', async ({ browser }) => {
  test.setTimeout(240_000);
  const page = await openPlayer(browser, 'Shade', '/');
  await page.evaluate(() =>
    Object.assign(window, { __FCH_FORCE_WARMUP__: true, __FCH_PHASE__: 'DAY' }),
  );
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
  await page.waitForFunction(() => '__FCH_SHADE__' in window, null, { timeout: 60_000 });
  for (const b of BOULDERS) {
    for (const away of [4, 12]) {
      await page.evaluate((view) => Object.assign(window, { __FCH_CAPTURE_CAMERA__: view }), {
        from: [b.x + AWAY_FROM_SUN.x * away, b.y + 1.6, b.z + AWAY_FROM_SUN.z * away],
        at: [b.x, b.y + 0.9, b.z],
        fov: 50,
      });
      await page.waitForTimeout(5000);
      const { all, dark } = await page.evaluate(() => {
        const walk = (window as unknown as { __FCH_SHADE__: ShadeHandle }).__FCH_SHADE__;
        return { all: walk.dark(16, Infinity), dark: walk.dark(16) };
      });
      // It really is looking at a stone (the new look's, `trial-stones`).
      expect(all.map((o) => o.name).join()).toContain('trial-stones');
      expect(dark).toEqual([]);
    }
  }
  await page.context().close();
});
