import { devices, expect, test, type CDPSession, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #296 round 8 review: upright, with the downed teammate out of view below, their "DOWN" plate lay
 * across the player's own body. The sparring teen goes down beside the player (`?spar=1`); the
 * camera then turns all the way round in steps, so the teammate passes from in view to behind the
 * camera. At every step, for a second of frames, the plate is whole on screen and covers no touch
 * control or the stick. (Its keeping off the player's body is unit-tested: `plate-clear.test.ts`.)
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

/** A second of frames: the plate's drawn box and every shown control's box, each frame. */
async function frames(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ plate: Rect | null; controls: { id: string; box: Rect }[] }[]>((done) => {
        const box = (r: DOMRect) => ({
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
        });
        const out: { plate: Rect | null; controls: { id: string; box: Rect }[] }[] = [];
        const step = () => {
          const label = document.querySelector<HTMLElement>(
            '[data-testid="status-markers"] [data-layout="plate"] [class*="label"]',
          );
          const visible =
            label && getComputedStyle(label.closest('[data-layout]')!).display !== 'none';
          out.push({
            plate: label && visible ? box(label.getBoundingClientRect()) : null,
            controls: Array.from(
              document.querySelectorAll<HTMLElement>(
                // Round 9: and the cards that ask to be kept clear (the clock, the top buttons).
                '[data-touch-button], [data-testid="touch-stick"], [data-keep-clear]',
              ),
            )
              // A button drawn at all, dim or not (round 9: Use while the player is down).
              .filter(
                (el) =>
                  el.dataset.touchButton === undefined ||
                  el.dataset.visible === 'true' ||
                  Number(getComputedStyle(el).opacity) > 0,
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

async function touch(
  cdp: CDPSession,
  type: 'touchStart' | 'touchMove' | 'touchEnd',
  x: number,
  y: number,
) {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 2, radiusX: 4, radiusY: 4, force: 1 }],
  });
}

for (const [name, device] of [
  ['iPhone 13 portrait', devices['iPhone 13']],
  ['iPhone 13 landscape', devices['iPhone 13 landscape']],
] as const) {
  test(`${name}: a downed teammate's plate stays whole and off the controls as the camera turns`, async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const { defaultBrowserType: _b, ...dev } = device;
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      await page.goto('/?kit=1&spar=1');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      await expect(
        page.locator('[data-testid="status-markers"] [data-layout="plate"]').first(),
      ).toBeAttached({
        timeout: 90_000,
      });
      const vp = page.viewportSize()!;
      const cdp = await context.newCDPSession(page);
      // Open ground right of the middle, away from every control.
      const y = Math.round(vp.height * 0.42);
      const x0 = Math.round(vp.width * 0.45);
      const stroke = Math.round(vp.width * 0.25);
      let seen = 0;
      // About 0.0075 rad a point: 8 strokes turn well past half a circle.
      for (let turn = 0; turn <= 8; turn++) {
        if (turn > 0) {
          await touch(cdp, 'touchStart', x0, y);
          for (let i = 1; i <= 6; i++) await touch(cdp, 'touchMove', x0 + (stroke * i) / 6, y);
          await touch(cdp, 'touchEnd', 0, 0);
        }
        await page.waitForTimeout(250);
        for (const [i, f] of (await frames(page)).entries()) {
          if (!f.plate) continue;
          seen++;
          const where = `turn ${turn}, frame ${i}: plate ${JSON.stringify(f.plate)}`;
          expect(f.plate.left, `${where} inside the left edge`).toBeGreaterThanOrEqual(0);
          expect(f.plate.top, `${where} inside the top`).toBeGreaterThanOrEqual(0);
          expect(f.plate.right, `${where} inside the right edge`).toBeLessThanOrEqual(vp.width);
          expect(f.plate.bottom, `${where} inside the bottom`).toBeLessThanOrEqual(vp.height);
          for (const c of f.controls)
            expect(overlap(f.plate, c.box), `${where} off ${c.id} ${JSON.stringify(c.box)}`).toBe(
              false,
            );
        }
      }
      note(`${name}: ${seen} frames with the plate drawn`);
      expect(seen, 'the plate was drawn').toBeGreaterThan(60);
    } finally {
      await context.close();
    }
  });
}
