import { devices, expect, test, type Page } from '@playwright/test';

/**
 * #242: water you can hear and see. The game starts in a shallow ford near the camp (the test
 * launch `?kit=1&spawn=water.ford`), at an iPhone's size with touch, on the GPU lighting path.
 * The stream sounds from the water (positional voices, capped, no creek bed), the footsteps are
 * wading, and sprinting rings the surface and throws a splash. The game holds itself on the frame
 * of the first splash (`__FCH_HOLD_ON__`): a frame on the software GPU can outlast a stride.
 */
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13 landscape'];
test.use({
  ...iPhone,
  launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
});

interface AudioDebug {
  running: boolean;
  beds: Record<string, number>;
  waterVoices: number;
  nearestWater: number | null;
  wading: number[];
}
interface WaterDebug {
  rings: number;
  splashes: number;
  droplets: number;
  ripples: number;
}

const audioDebug = (page: Page) =>
  page.evaluate(() => (window as { __FCH_AUDIO__?: () => AudioDebug | null }).__FCH_AUDIO__?.());
const waterDebug = (page: Page) =>
  page.evaluate(() => (window as { __FCH_WATER__?: () => WaterDebug | null }).__FCH_WATER__?.());

test('the stream sounds from the water, and wading rings and splashes it', async ({ page }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript('window.__FCH_FORCE_WARMUP__ = true;');
  await page.goto('/?kit=1&spawn=water.ford&quality=medium');
  await page.getByTestId('age-confirm').tap();
  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 180_000 });
  await expect(page.getByTestId('loading-screen')).toBeHidden();

  // In the ford: no creek bed, but water voices from the nearest stretches, at most three, and
  // the local player's feet are wet.
  await expect.poll(async () => (await audioDebug(page))?.waterVoices ?? 0).toBeGreaterThan(0);
  await expect.poll(async () => (await audioDebug(page))?.wading.length ?? 0).toBe(1);
  const ford = (await audioDebug(page))!;
  expect(ford.waterVoices).toBeLessThanOrEqual(3);
  expect(ford.nearestWater).toBeLessThan(10);
  expect(Object.keys(ford.beds)).not.toContain('sound.creek');

  // Sprint: running steps in water ring and splash. (The game takes keys while the pointer is
  // locked: stand in for the lock a desktop click would take.)
  await page.evaluate(() => {
    const canvas = document.querySelector('canvas');
    Object.defineProperty(document, 'pointerLockElement', {
      configurable: true,
      get: () => canvas,
    });
    document.dispatchEvent(new Event('pointerlockchange'));
    Object.assign(window, { __FCH_HOLD_ON__: { water: 'splashes', above: 0 } });
  });
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  await expect
    .poll(() => page.evaluate(() => (window as { __FCH_HOLD__?: boolean }).__FCH_HOLD__ === true), {
      timeout: 30_000,
    })
    .toBe(true);
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  const water = (await waterDebug(page))!;
  expect(water.splashes).toBeGreaterThan(0);
  expect(water.rings).toBeGreaterThan(0);
  expect(water.ripples).toBeGreaterThan(0);
  expect(water.droplets).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
