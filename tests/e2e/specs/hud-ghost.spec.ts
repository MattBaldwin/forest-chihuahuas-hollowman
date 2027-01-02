import { devices, expect, test } from '@playwright/test';
import { dumpDiagnostics, resetDiagnostics } from '../support/diagnostics';
import { expectNoFilterShadows, expectNoGhost } from '../support/hud-ghost';
import { acceptContentWarning } from '../support/players';

/**
 * The owner's iPhone (229333eb, upright): a pale square with a shadow stayed on the sky where the
 * vitals card had faded, and a square halo stood round the shown card's carved edge. Chromium
 * never drew either (WebKit's filter layers did), so here the causes are checked as well as the
 * pixels: no carved shape or prompt tag uses a CSS filter, and a faded card is hidden, not only
 * transparent. `webkit/hud-ghost.spec.ts` runs the same pixel check in real WebKit.
 */
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
test.use({ ...iPhone, viewport: { width: 390, height: 844 } });

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo));

test('nothing of a faded HUD card stays on the sky, and no carved shadow is a filter', async ({
  page,
}) => {
  test.setTimeout(150_000);
  await page.goto('/?quality=low');
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('touch-controls')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('loading-screen')).toBeHidden({ timeout: 90_000 });
  await expect(page.getByTestId('vitals')).toBeAttached({ timeout: 60_000 });
  await expectNoFilterShadows(page);
  await expectNoGhost(page);
});
