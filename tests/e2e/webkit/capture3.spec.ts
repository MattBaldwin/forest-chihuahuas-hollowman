import { devices, expect, test } from '@playwright/test';

// #215 review captures (temporary, never merged): iPhone 13 portrait, native DPR 3, real WebKit,
// default preset (Medium, dynamic resolution unpinned). preserveDrawingBuffer is forced on
// (test-only) so the headless screenshot shows the drawn frame.
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
test.use({ ...iPhone, viewport: { width: 390, height: 664 } });
test.setTimeout(400_000);

for (const [name, q] of [
  ['day', ''],
  ['night', '&phase=night'],
] as const) {
  test(`capture ${name}`, async ({ page }) => {
    await page.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (HTMLCanvasElement.prototype as any).getContext = function (this: HTMLCanvasElement, t: string, a?: any) {
        return orig.call(this, t, t.startsWith('webgl') ? { ...(a ?? {}), preserveDrawingBuffer: true } : a);
      };
    });
    await page.goto(`./?debug=gl${q}`);
    await page.getByTestId('age-confirm').tap();
    await page.getByTestId('menu-single-player').tap();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 300_000 });
    const ov = page.getByTestId('gl-debug-overlay');
    await expect(ov).toContainText(/frames ([2-9]\d|\d{3,})/, { timeout: 300_000 });
    console.log(`OVERLAY ${name}\n${await ov.textContent()}`);
    for (const [kind, show] of [
      ['clean', false],
      ['overlay', true],
    ] as const) {
      await page.addStyleTag({ content: `[data-testid=gl-debug-overlay]{display:${show ? 'block' : 'none'} !important}` });
      const jpg = await page.screenshot({ type: 'jpeg', quality: 90 });
      const b64 = jpg.toString('base64');
      for (let i = 0; i * 30000 < b64.length; i++)
        console.log(`CAP215 ${name}-${kind} ${String(i).padStart(4, '0')} ${b64.slice(i * 30000, (i + 1) * 30000)}`);
    }
  });
}
