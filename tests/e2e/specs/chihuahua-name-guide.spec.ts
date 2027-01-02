import { devices, expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #397 follow-up, item 9: after recruiting, the first minutes' guide card lay over the card to
 * name the recruit, both at the top (390x844, `?kit=1&spawn=chihuahua.standard`, OFFER). The guide
 * steps aside while the name card is up, both ways up, and comes back once it goes.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo));

type Rect = { left: number; top: number; right: number; bottom: number };
const meets = (a: Rect, b: Rect) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

async function box(page: Page, id: string): Promise<Rect | null> {
  return page.evaluate((id) => {
    const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
    if (!el || getComputedStyle(el).visibility === 'hidden') return null;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0
      ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
      : null;
  }, id);
}

const { defaultBrowserType: _browser, ...phone } = devices['iPhone 13'];
for (const [name, viewport] of [
  ['upright', { width: 390, height: 844 }],
  ['sideways', { width: 844, height: 390 }],
] as const) {
  test(`${name}: the guide card steps aside while the recruit's name card is up`, async ({
    browser,
  }) => {
    const context = await browser.newContext({ ...phone, viewport });
    const page = await context.newPage();
    page.on('pageerror', (error) => {
      throw new Error(`uncaught page error: ${error.message}`);
    });
    await page.goto('/?kit=1&guide=1&spawn=chihuahua.standard');
    await acceptContentWarning(page);
    await page.getByTestId('menu-single-player').tap();
    await expect(page.getByTestId('game-hud')).toBeVisible();
    await expect(page.getByTestId('loading-screen')).toBeHidden({ timeout: 60_000 });
    const guide = page.getByTestId('guide-line');
    await expect(guide).toBeVisible({ timeout: 15_000 });

    const offer = page.getByTestId('recruit-method-0');
    await expect(offer).toBeVisible({ timeout: 15_000 });
    await offer.tap();
    const prompt = page.getByTestId('name-prompt');
    await expect(prompt).toBeVisible({ timeout: 10_000 });
    // For a second and a half: the name card up, no guide card, and no other card on it (sideways
    // the XP card the recruiting gave lay on it).
    const cardsOn = () =>
      page.evaluate(() => {
        const form = document.querySelector<HTMLElement>('[data-testid="name-prompt"]');
        if (!form) return [];
        const f = form.getBoundingClientRect();
        return Array.from(
          document.querySelectorAll<HTMLElement>('[data-keep-clear], [data-guide-clear]'),
        )
          .filter((c) => !c.contains(form) && !form.contains(c))
          .filter((c) => {
            const s = getComputedStyle(c);
            return s.visibility !== 'hidden' && Number(s.opacity) > 0.2;
          })
          .filter((c) => {
            const r = c.getBoundingClientRect();
            return (
              r.width > 0 &&
              r.left < f.right &&
              f.left < r.right &&
              r.top < f.bottom &&
              f.top < r.bottom
            );
          })
          .map((c) => c.dataset.testid ?? c.className);
      });
    for (let i = 0; i < 15; i++) {
      const naming = await box(page, 'name-prompt');
      const line = await box(page, 'guide-line');
      expect(naming, 'the name card stays up').not.toBeNull();
      expect(line, `${name}: no guide card while the name card is up`).toBeNull();
      if (naming && line) expect(meets(naming, line)).toBe(false);
      // Given its moment to go under a card that came with it.
      if (i >= 5) expect(await cardsOn(), `${name}: cards on the name card`).toEqual([]);
      // Nor over the player (pushed down sideways under the XP card, it covered their head).
      const me = await page.evaluate(() => {
        const w = window as unknown as {
          __FCH__: { game: { getState(): { localEntityId: number | null } } };
          __FCH_COMBAT__: { bodyBox(id: number, pad?: number): Rect | null };
        };
        const id = w.__FCH__.game.getState().localEntityId;
        return id === null ? null : w.__FCH_COMBAT__.bodyBox(id, 0.05);
      });
      expect(me, 'the player is drawn').not.toBeNull();
      if (naming && me)
        expect(
          meets(naming, me),
          `${name}: the name card ${JSON.stringify(naming)} over the player ${JSON.stringify(me)}`,
        ).toBe(false);
      await page.waitForTimeout(100);
    }
    note(`${name}: the name card alone at the top`);

    // "Later": the name card goes, the guide comes back.
    await page.getByTestId('name-later').tap();
    await expect(prompt).toBeHidden();
    await expect(guide).toBeVisible({ timeout: 5_000 });
    await context.close();
  });
}
