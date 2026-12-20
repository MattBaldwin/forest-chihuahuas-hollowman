import { devices, expect, test } from '@playwright/test';

// #215 captures (temporary, never merged): iPhone portrait in real WebKit, printed to the log.
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
test.use({ ...iPhone, viewport: { width: 390, height: 664 } });
test.setTimeout(240_000);

for (const [name, q] of [
  ['day', ''],
  ['night', '&phase=night'],
] as const) {
  test(`capture ${name}`, async ({ page }) => {
    await page.goto(`./?debug=gl${q}`);
    await page.getByTestId('age-confirm').tap();
    await page.getByTestId('menu-single-player').tap();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 180_000 });
    await expect(page.getByTestId('loading-screen')).toBeHidden({ timeout: 180_000 });
    await expect(page.getByTestId('gl-debug-overlay')).toContainText(/frames ([1-9]\d|\d{3,})/, {
      timeout: 180_000,
    });
    await expect
      .poll(async () => Number(/luma ([\d.]+)/.exec((await page.getByTestId('gl-debug-overlay').textContent()) ?? '')?.[1] ?? 0), { timeout: 120_000 })
      .toBeGreaterThan(12);
    for (const [kind, overlay] of [
      ['clean', false],
      ['overlay', true],
    ] as const) {
      await page.addStyleTag({
        content: `[data-testid=gl-debug-overlay]{display:${overlay ? 'block' : 'none'} !important}`,
      });
      const jpg = await page.screenshot({ type: 'jpeg', quality: 88 });
      const b64 = jpg.toString('base64');
      const size = 30000;
      for (let i = 0; i * size < b64.length; i++)
        console.log(`CAP215 ${name}-${kind} ${String(i).padStart(4, '0')} ${b64.slice(i * size, (i + 1) * size)}`);
      console.log(`CAP215END ${name}-${kind} ${b64.length}`);
    }
  });
}
