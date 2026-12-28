import { devices, expect, test } from '@playwright/test';
import { expectNoGhost } from '../support/hud-ghost';

/**
 * The owner's iPhone (229333eb, upright, WebKit): a pale square with a soft shadow stayed on the
 * sky where the vitals card had faded, and a square halo stood round the shown card. Chromium
 * never drew it, so this is the check in real WebKit: over a flat sky, a hidden card paints
 * nothing, a shown one nothing beyond its shadow, and nothing stays once it fades.
 */
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
test.use({ ...iPhone, viewport: { width: 390, height: 664 } });

test('nothing of a faded vitals card stays on the sky in WebKit', async ({ page }) => {
  test.setTimeout(150_000);
  await page.goto('./?quality=low');
  await page.getByTestId('age-confirm').tap();
  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('loading-screen')).toBeHidden({ timeout: 90_000 });
  await expect(page.getByTestId('vitals')).toBeAttached({ timeout: 60_000 });
  await expectNoGhost(page);
});
