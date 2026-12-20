import { devices, expect, test } from '@playwright/test';

/**
 * #191: iOS Safari reached the game HUD over a black scene. In WebKit, at an iPhone viewport,
 * single player must draw a scene that is not black. `?debug=gl` reports the canvas's average
 * colour; `quality=low` keeps the software-rendered run short (the LUT grade, the cause of #191,
 * runs on every preset).
 */
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
test.use({ ...iPhone, viewport: { width: 390, height: 664 } });

test('WebKit: the game scene is not black', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('./?debug=gl&quality=low');
  await page.getByTestId('age-confirm').tap();
  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  const overlay = page.getByTestId('gl-debug-overlay');
  await expect(overlay).toContainText(/frames ([2-9]\d|\d{3,})/);
  await expect(overlay).toContainText('post.lut=RGBA16F');
  const text = (await overlay.textContent()) ?? '';
  console.log(text);
  const luma = Number(/luma ([\d.]+)/.exec(text)?.[1] ?? NaN);
  const black = Number(/black (\d+)%/.exec(text)?.[1] ?? NaN);
  expect(luma).toBeGreaterThan(8);
  expect(black).toBeLessThan(50);
  expect(errors).toEqual([]);
});
