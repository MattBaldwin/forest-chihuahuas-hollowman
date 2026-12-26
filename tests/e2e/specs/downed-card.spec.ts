import { devices, expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #296 round 9: with the player down, "You're down" covered the pack and menu buttons upright
 * (the top bar grew a second clock line and a button row under it), and sideways the downed
 * teammate's plate lay under the card, then on a dim-drawn Use and in the screen's inset. The
 * duelist downs the player (`?sparHit=100`) beside the downed sparring teen; for a second of
 * frames the card covers no other card or control, and the plate is whole and covers none.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
interface Named {
  id: string;
  box: Rect;
}

/** A second of frames: the card, the plate and every other drawn card and control, each frame. */
async function frames(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ card: Rect | null; plate: Rect | null; others: Named[] }[]>((done) => {
        const box = (r: DOMRect) => ({
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
        });
        const out: { card: Rect | null; plate: Rect | null; others: Named[] }[] = [];
        const step = () => {
          const card = document.querySelector<HTMLElement>('[data-testid="downed-screen"]');
          const label = document.querySelector<HTMLElement>(
            '[data-testid="status-markers"] [data-layout="plate"]',
          );
          const shown =
            label && getComputedStyle(label.closest('[data-layout]')!).display !== 'none';
          out.push({
            card: card ? box(card.getBoundingClientRect()) : null,
            plate: label && shown ? box(label.getBoundingClientRect()) : null,
            others: Array.from(
              document.querySelectorAll<HTMLElement>(
                '[data-touch-button], [data-testid="touch-stick"], [data-keep-clear]',
              ),
            )
              .filter(
                (el) =>
                  el !== card &&
                  (el.dataset.touchButton === undefined ||
                    el.dataset.visible === 'true' ||
                    Number(getComputedStyle(el).opacity) > 0),
              )
              .map((el) => ({
                id: el.dataset.touchButton ?? el.dataset.testid ?? el.className,
                box: box(el.getBoundingClientRect()),
              })),
          });
          if (out.length >= 60) done(out);
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
}

const overlap = (a: Rect, b: Rect) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

for (const [name, device] of [
  ['iPhone 13 portrait', devices['iPhone 13']],
  ['iPhone 13 landscape', devices['iPhone 13 landscape']],
] as const) {
  test(`${name}: "You're down" and a downed teammate's plate keep off every card and control`, async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const { defaultBrowserType: _b, ...dev } = device;
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      await page.goto('/?kit=1&spar=1&sparHit=100');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      // Armed with the kit's stick: the duelist squares up to an armed player.
      await page.keyboard.press('KeyI');
      await expect(page.getByTestId('inventory')).toBeVisible();
      const slot = await page.evaluate(() =>
        (
          window as unknown as {
            __FCH__: {
              game: { getState(): { inventory?: { slots: ({ itemId: string } | null)[] } } };
            };
          }
        ).__FCH__.game
          .getState()
          .inventory?.slots.findIndex((x) => x?.itemId === 'item.stick'),
      );
      await page.getByTestId(`inv-${slot}`).focus();
      await page.keyboard.press('e');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('inventory')).toHaveCount(0);
      await expect(page.getByTestId('downed-screen')).toBeVisible({ timeout: 150_000 });
      await expect(
        page.locator('[data-testid="status-markers"] [data-layout="plate"]').first(),
      ).toBeAttached({ timeout: 90_000 });
      await page.waitForTimeout(800);
      const vp = page.viewportSize()!;
      let plates = 0;
      for (const [i, f] of (await frames(page)).entries()) {
        expect(f.card, `frame ${i}: the card`).not.toBeNull();
        for (const o of f.others)
          expect(
            overlap(f.card!, o.box),
            `frame ${i}: card off ${o.id} ${JSON.stringify(o.box)}`,
          ).toBe(false);
        if (!f.plate) continue;
        plates++;
        const where = `frame ${i}: plate ${JSON.stringify(f.plate)}`;
        expect(f.plate.left, `${where} inside the left edge`).toBeGreaterThanOrEqual(0);
        expect(f.plate.top, `${where} inside the top`).toBeGreaterThanOrEqual(0);
        expect(f.plate.right, `${where} inside the right edge`).toBeLessThanOrEqual(vp.width);
        expect(f.plate.bottom, `${where} inside the bottom`).toBeLessThanOrEqual(vp.height);
        expect(overlap(f.plate, f.card!), `${where} off the card`).toBe(false);
        for (const o of f.others)
          expect(overlap(f.plate, o.box), `${where} off ${o.id} ${JSON.stringify(o.box)}`).toBe(
            false,
          );
      }
      note(`${name}: ${plates} frames with the plate drawn`);
      expect(plates, 'the plate was drawn').toBeGreaterThan(30);
    } finally {
      await context.close();
    }
  });
}
