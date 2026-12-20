import { devices, expect, test } from '@playwright/test';

// #215 presentation probe (temporary, never merged).
const { defaultBrowserType: _browser, ...iPhone } = devices['iPhone 13'];
test.use({ ...iPhone, viewport: { width: 390, height: 664 } });
test.setTimeout(300_000);

for (const q of ['quality=low', 'quality=medium&dynres=0.6', 'quality=medium&dynres=0.6&nopost', 'quality=low&x=preserve']) {
  test(`present ${q}`, async ({ page }) => {
    if (q.includes('preserve'))
      await page.addInitScript(() => {
        const orig = HTMLCanvasElement.prototype.getContext;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (HTMLCanvasElement.prototype as any).getContext = function (this: HTMLCanvasElement, t: string, a?: any) {
          return orig.call(this, t, t.startsWith('webgl') ? { ...(a ?? {}), preserveDrawingBuffer: true } : a);
        };
      });
    await page.goto(`./?debug=gl&${q}`);
    await page.getByTestId('age-confirm').tap();
    await page.getByTestId('menu-single-player').tap();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 180_000 });
    await expect(page.getByTestId('gl-debug-overlay')).toContainText(/frames ([1-9]\d|\d{3,})/, { timeout: 180_000 });
    const info = await page.evaluate(() => {
      const cs = [...document.querySelectorAll('canvas')].map((c) => {
        const r = c.getBoundingClientRect();
        const st = getComputedStyle(c);
        return `${c.width}x${c.height} rect=${r.x},${r.y},${r.width}x${r.height} z=${st.zIndex} vis=${st.visibility} op=${st.opacity} disp=${st.display} pos=${st.position} bg=${st.backgroundColor}`;
      });
      const stack = document.elementsFromPoint(195, 400).map((e) => `${e.tagName}.${(e as HTMLElement).className || ''}#${e.id || ''}[${(e as HTMLElement).dataset?.testid ?? ''}] bg=${getComputedStyle(e).backgroundColor}`);
      return `canvases: ${cs.join(' | ')}\nstack@center: ${stack.join(' > ')}`;
    });
    console.log(`PRESENT [${q}]\n${info}`);
    await page.addStyleTag({ content: `[data-testid=gl-debug-overlay]{display:none !important}` });
    const jpg = await page.screenshot({ type: 'jpeg', quality: 60, scale: 'css' });
    const b64 = jpg.toString('base64');
    for (let i = 0; i * 30000 < b64.length; i++) console.log(`CAP215 ${q.replace(/[^a-z0-9]+/g, '_')} ${String(i).padStart(4, '0')} ${b64.slice(i * 30000, (i + 1) * 30000)}`);
  });
}
