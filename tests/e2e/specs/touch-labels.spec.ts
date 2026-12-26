import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #296 round 3: every touch button's label is in Barlow Condensed at 12 px, on one line, and sits
 * inside its disc with room to spare, upright and sideways, unarmed and armed (every button that
 * shows). The caption's corners are measured against the disc's inner edge.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface GameHandles {
  __FCH__: { game: { getState(): { inventory: { slots: ({ itemId: string } | null)[] } | null } } };
}

/** Room left between each shown caption's corners and its disc's inner edge, px. */
async function captionRoom(page: Page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-touch-button][data-visible="true"]'))
      .map((el) => {
        const b = el.getBoundingClientRect();
        const cap = el.querySelector('span');
        if (!cap?.textContent) return null;
        const c = cap.getBoundingClientRect();
        const style = getComputedStyle(cap);
        const cx = b.left + b.width / 2;
        const cy = b.top + b.height / 2;
        const inner = b.width / 2 - 1.5;
        // The bottom corners at the letters' baseline area, not the line box's descender room.
        const corners: [number, number][] = [
          [c.left, c.top],
          [c.right, c.top],
          [c.left, c.bottom - 2],
          [c.right, c.bottom - 2],
        ];
        return {
          id: el.dataset.touchButton!,
          label: cap.textContent,
          size: style.fontSize,
          family: style.fontFamily,
          height: c.height,
          room: Math.min(...corners.map(([x, y]) => inner - Math.hypot(x - cx, y - cy))),
        };
      })
      .filter((x) => x !== null),
  );
}

for (const [name, viewport] of [
  ['upright', { width: 390, height: 844 }],
  ['sideways', { width: 844, height: 390 }],
] as const) {
  test(`touch labels fit their discs, ${name} (#296 round 3)`, async ({ browser }) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({
      viewport,
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    try {
      await page.goto('/?kit=1&spawn=resource-node.deadfall-pile');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-interact')).toHaveAttribute('data-ready', 'true', {
        timeout: 90_000,
      });
      await page.evaluate(() => document.fonts.ready);
      const check = async (what: string) => {
        const rows = await captionRoom(page);
        note(`${name} ${what}: ${JSON.stringify(rows)}`);
        expect(rows.length).toBeGreaterThanOrEqual(4);
        for (const r of rows) {
          expect(r.size, `${r.id} at 12 px`).toBe('12px');
          expect(r.family, `${r.id} in Barlow Condensed`).toMatch(/Barlow Condensed/);
          expect(r.room, `${r.label} inside its disc`).toBeGreaterThanOrEqual(2);
          expect(r.height, `${r.label} on one line`).toBeLessThan(20);
        }
      };
      await check('unarmed');
      // Armed: every button the stick adds (Attack, Dodge) and Use moved to the ring.
      await page.keyboard.press('KeyI');
      await expect(page.getByTestId('inventory')).toBeVisible();
      const slot = await page.evaluate(() =>
        (window as unknown as GameHandles).__FCH__.game
          .getState()
          .inventory!.slots.findIndex((s) => s?.itemId === 'item.stick'),
      );
      await page.getByTestId(`inv-${slot}`).focus();
      await page.keyboard.press('e');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('touch-attack')).toHaveAttribute('data-visible', 'true');
      await check('armed');
    } finally {
      await context.close();
    }
  });
}
