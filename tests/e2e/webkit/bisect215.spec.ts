import { devices, test } from '@playwright/test';

// #215 bisect experiment (temporary, never merged): one run per variant, log the overlay.
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
test.use({ ...iPhone, viewport: { width: 390, height: 664 } });
test.setTimeout(240_000);

const VARIANTS = [
  'quality=low',
  'quality=medium',
  'quality=medium&nopost',
  'quality=medium&nolut',
  'quality=medium&noshadows',
  'quality=medium&nofog',
  'quality=high',
];

for (const v of VARIANTS) {
  test(`variant ${v}`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`);
    });
    await page.goto(`./?debug=gl&${v}`);
    await page.getByTestId('age-confirm').tap();
    await page.getByTestId('menu-single-player').tap();
    await page.getByTestId('game-hud').waitFor({ timeout: 180_000 });
    await page.getByTestId('loading-screen').waitFor({ state: 'hidden', timeout: 180_000 });
    const overlay = page.getByTestId('gl-debug-overlay');
    await page.waitForFunction(
      () => /frames ([2-9]\d|\d{3,})/.test(document.querySelector('[data-testid=gl-debug-overlay]')?.textContent ?? ''),
      null,
      { timeout: 180_000 },
    );
    await page.waitForTimeout(3000);
    const text = (await overlay.textContent()) ?? '';
    const luma = /luma ([\d.]+)/.exec(text)?.[1];
    console.log(`RESULT [${v}] luma=${luma}\n${text}\nerrors: ${errors.slice(0, 8).join(' | ')}`);
    await page.screenshot({ path: `test-results-webkit/bisect-${v.replace(/[^a-z0-9]+/gi, '_')}.png` });
  });
}
