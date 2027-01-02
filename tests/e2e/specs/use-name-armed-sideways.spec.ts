import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #397, the people lane on playable 7: sideways and armed, at the start by the fire, the name
 * over Feed ("Camp fire") ran under LIGHT, light on or off. It sat centred over Use by CSS alone;
 * now it is placed like every other name beside Use: beside, above, or not at all, never under
 * another button. Checked at 844 × 390 and 667 × 375, with the real name and longer ones.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface Handles {
  __FCH__: {
    game: { getState: () => { inventory?: { slots: ({ itemId: string } | null)[] } } };
    tag: { pin: (s: null, onUse: boolean) => void };
  };
}

/** The other visible buttons the name crosses, and whether it is on screen. */
const under = (page: Page) =>
  page.getByTestId('touch-use-name').evaluate((el) => {
    const r = el.getBoundingClientRect();
    const hidden = getComputedStyle(el).visibility === 'hidden';
    const crossed = Array.from(
      document.querySelectorAll<HTMLElement>('[data-touch-button][data-visible="true"]'),
    )
      .filter((b) => !b.contains(el))
      .filter((b) => {
        const o = b.getBoundingClientRect();
        return o.left < r.right && r.left < o.right && o.top < r.bottom && r.top < o.bottom;
      })
      .map((b) => b.dataset.touchButton);
    const inside = r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight;
    return { text: el.textContent, place: el.dataset.place ?? null, hidden, crossed, inside };
  });

for (const viewport of [
  { width: 844, height: 390 },
  { width: 667, height: 375 },
]) {
  test(`${viewport.width}×${viewport.height}, armed by the fire: the name over Use is under no other button`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({
      viewport,
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    try {
      // The simulated fire (on in the playable build, a switch on main), and the player by it
      // wherever the world puts it (#449 moved the start's layout).
      await page.goto('/?kit=1&campfire=on&spawn=campfire');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      await page.evaluate(() => document.fonts.ready);
      // Armed: the maul in the hand, so Attack holds the corner and Use (Feed) the ring.
      await page.getByTestId('open-inventory').tap();
      await expect(page.getByTestId('inventory')).toBeVisible();
      const slot = await page.evaluate(() =>
        ((window as unknown as Handles).__FCH__.game.getState().inventory?.slots ?? []).findIndex(
          (x) => x?.itemId === 'item.splitting-maul',
        ),
      );
      await page.getByTestId(`inv-${slot}`).focus();
      await page.keyboard.press('e');
      await expect(page.getByTestId('equip-MAIN_HAND')).toHaveAttribute(
        'data-item',
        'item.splitting-maul',
      );
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('touch-attack')).toHaveAttribute('data-primary', 'true');
      await expect(page.getByTestId('touch-interact')).toContainText(/feed/i, { timeout: 60_000 });
      // Held beside Use, as when no tag fits by the fire.
      await page.evaluate(() => (window as unknown as Handles).__FCH__.tag.pin(null, true));
      const name = page.getByTestId('touch-use-name');
      await expect(name).toBeVisible({ timeout: 10_000 });
      for (const light of [false, true]) {
        if (light) await page.getByTestId('touch-flashlight').tap();
        for (const text of [null, 'Camp fire · 12 min left', 'A smouldering camp fire, low']) {
          if (text) {
            await name.evaluate((el, t) => {
              const node = el.firstChild;
              if (node && node.nodeType === Node.TEXT_NODE) node.textContent = t;
            }, text);
          }
          await page.waitForTimeout(400);
          const at = await under(page);
          note(
            `${viewport.width}×${viewport.height}, light ${light ? 'on' : 'off'}: ${JSON.stringify(at)}`,
          );
          expect(at.place, 'placed, not left to CSS').not.toBeNull();
          if (at.hidden) continue;
          expect(at.crossed, 'under no other button').toEqual([]);
          expect(at.inside, 'on the screen').toBe(true);
          // #397 follow-up 8: above Use (slid inward, it stood by LIGHT and read as its name), a
          // tail from the name's foot points down at Use: drawn, and its middle over Use.
          if (at.place === 'above') {
            const tail = await page.evaluate(() => {
              const el = document.querySelector<HTMLElement>('[data-testid="touch-use-name"]')!;
              const use = document
                .querySelector('[data-testid="touch-interact"]')!
                .getBoundingClientRect();
              const r = el.getBoundingClientRect();
              const a = getComputedStyle(el, '::after');
              const x = r.right - parseFloat(a.right);
              return {
                drawn: a.content !== 'none' && parseFloat(a.borderTopWidth) > 0,
                x,
                useLeft: use.left,
                useRight: use.right,
                shift: el.style.getPropertyValue('--use-name-shift'),
              };
            });
            note(`tail ${JSON.stringify(tail)}`);
            expect(tail.drawn, 'the tail is drawn').toBe(true);
            expect(tail.x).toBeGreaterThanOrEqual(tail.useLeft);
            expect(tail.x).toBeLessThanOrEqual(tail.useRight);
            await page.screenshot({
              path: test
                .info()
                .outputPath(`above-${light ? 'lit' : 'dark'}-${text ? text.length : 0}.png`),
            });
          }
        }
      }
    } finally {
      await context.close();
    }
  });
}
