import { devices, expect, test, type Locator } from '@playwright/test';
import { dumpDiagnostics, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #296 round 11 owner review: the Light button looked the same lit and unlit, and by day the beam
 * is barely visible, so the button is the only sign. It follows the drawn light, and on and off
 * differ by fill (the disc's background), not by colour alone.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo));

const look = (b: Locator) =>
  b.evaluate((el) => ({
    on: (el as HTMLElement).dataset.on ?? null,
    fill: getComputedStyle(el, '::before').backgroundImage,
  }));

test('iPhone 13 portrait: Light shows on and off by its fill, and follows a tap', async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const { defaultBrowserType: _b, ...dev } = devices['iPhone 13'];
  const context = await browser.newContext({ ...dev });
  const page = await context.newPage();
  try {
    await page.goto('/?kit=1');
    await acceptContentWarning(page);
    await page.getByTestId('menu-single-player').tap();
    const light = page.getByTestId('touch-flashlight');
    await expect(light).toBeVisible({ timeout: 90_000 });
    await expect.poll(async () => (await look(light)).on).not.toBeNull();
    const before = await look(light);
    await light.tap();
    await expect
      .poll(async () => (await look(light)).on)
      .toBe(before.on === 'true' ? 'false' : 'true');
    const after = await look(light);
    expect(after.fill, 'on and off differ by the disc fill').not.toBe(before.fill);
    // And back: the sim agrees, so the press holds rather than springing back.
    await page.waitForTimeout(1500);
    expect((await look(light)).on).toBe(after.on);
  } finally {
    await context.close();
  }
});
