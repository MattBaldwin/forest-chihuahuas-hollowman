import { devices, expect, test } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #393 review: upright, a guide card on two lines left its right third empty. It ends at its
 * widest line, centred (#421 review: no longer from the left edge).
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

test('upright, a two-line guide card hugs its words (#393)', async ({ browser }) => {
  test.setTimeout(180_000);
  const { defaultBrowserType: _b, ...dev } = devices['iPhone 13'];
  const context = await browser.newContext({ ...dev });
  const page = await context.newPage();
  try {
    await page.goto('/?guide=1');
    await acceptContentWarning(page);
    await page.getByTestId('menu-single-player').tap();
    const card = page.getByTestId('guide-line');
    await expect(card).toBeVisible({ timeout: 90_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    const seen = await card.evaluate((el) => {
      const text = el.querySelector('span:last-of-type') as HTMLElement;
      const range = document.createRange();
      range.selectNodeContents(text);
      const lines = new Map<number, [number, number]>();
      for (const q of Array.from(range.getClientRects())) {
        const k = Math.round(q.top);
        const l = lines.get(k);
        lines.set(k, l ? [Math.min(l[0], q.left), Math.max(l[1], q.right)] : [q.left, q.right]);
      }
      const r = el.getBoundingClientRect();
      const right = Math.max(...Array.from(lines.values(), ([, b]) => b));
      return {
        lines: lines.size,
        spare: r.right - right - parseFloat(getComputedStyle(el).paddingRight),
        left: r.left,
        // Centred upright (#421 review): its middle at the screen's.
        off: Math.abs((r.left + r.right) / 2 - innerWidth / 2),
        text: text.textContent,
      };
    });
    note(JSON.stringify(seen));
    expect(seen.lines, `"${seen.text}" on two lines upright`).toBe(2);
    expect(seen.spare, 'the card ends at its widest line').toBeLessThanOrEqual(4);
    expect(seen.off, 'centred').toBeLessThanOrEqual(1);
  } finally {
    await context.close();
  }
});
