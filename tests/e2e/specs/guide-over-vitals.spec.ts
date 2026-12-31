import { expect, test } from '@playwright/test';
import { note } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #397, the people lane on playable 7 (sideways, running): the guide card lay over the health
 * card as soon as that showed, the stamina bar alone showing under it. Here, both ways up on a
 * small and a large phone, single player: the guide card up, then health hit and stamina in use
 * (the sim held, so neither fills back). Within a second the guide card stands clear of the
 * health and stamina card, and stays so.
 */

for (const [name, viewport] of [
  ['sideways, large', { width: 844, height: 390 }],
  ['sideways, small', { width: 667, height: 375 }],
  ['upright, large', { width: 390, height: 844 }],
  ['upright, small', { width: 375, height: 667 }],
] as const) {
  test(`${name}: the guide card clears the health and stamina card (#397)`, async ({ browser }) => {
    test.setTimeout(180_000);
    const context = await browser.newContext({
      viewport,
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    try {
      await page.goto('/?guide=1');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('guide-line')).toBeVisible({ timeout: 90_000 });
      // Hold the sim (the page reports itself hidden: #410's pause), so the state set here stays.
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', {
          configurable: true,
          get: () => 'hidden',
        });
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      await page.waitForTimeout(1_000);
      await page.evaluate(() => {
        interface Store {
          getState(): {
            localEntityId: number | null;
            entities: Record<string, { player?: object; combat?: object }>;
          };
          setState(p: object): void;
        }
        const g = (window as unknown as { __FCH__: { game: Store } }).__FCH__.game;
        const st = g.getState();
        const id = String(st.localEntityId);
        const e = st.entities[id]!;
        g.setState({
          lastHit: {
            amount: 23,
            health: null,
            blocked: false,
            source: null,
            seq: 100,
            at: performance.now(),
          },
          entities: {
            ...st.entities,
            [id]: {
              ...e,
              player: { ...e.player, stamina: 20 },
              combat: e.combat && { ...e.combat, health: 77 },
            },
          },
        });
      });
      const vitals = page.locator('[data-keep-clear][data-shown]');
      await expect(vitals).toHaveAttribute('data-shown', 'true');
      await expect(page.getByTestId('stamina-mark')).toBeAttached();
      const overlap = () =>
        page.evaluate(() => {
          const g = document.querySelector('[data-testid="guide-line"]')!.getBoundingClientRect();
          const v = document
            .querySelector('[data-keep-clear][data-shown]')!
            .getBoundingClientRect();
          return g.left < v.right && g.right > v.left && g.top < v.bottom && g.bottom > v.top;
        });
      await expect.poll(overlap, { timeout: 1_000, intervals: [100] }).toBe(false);
      for (let i = 0; i < 6; i++) {
        await page.waitForTimeout(250);
        expect(await overlap(), `${name}: still clear after ${(i + 1) * 250} ms`).toBe(false);
      }
      note(`${name}: the guide card stands clear of the health and stamina card`);
    } finally {
      await context.close();
    }
  });
}
