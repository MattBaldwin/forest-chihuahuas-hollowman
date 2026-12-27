import { devices, expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #296 round 6 review: "Jump and Light move when a weapon is held; Block then takes almost
 * exactly Jump's place". Jump and the light keep one centre in every state (unarmed, near an
 * item, armed near an item), upright and sideways, on the real touch HUD.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface GameHandles {
  __FCH__: { game: { getState(): { inventory: { slots: ({ itemId: string } | null)[] } | null } } };
}

const FIXED = ['jump', 'flashlight'] as const;

/** The centres of Jump and the light, px. */
async function centres(page: Page) {
  await page.waitForTimeout(400); // a swap settles
  const out: Record<string, [number, number]> = {};
  for (const id of FIXED) {
    const b = (await page.getByTestId(`touch-${id}`).boundingBox())!;
    out[id] = [b.x + b.width / 2, b.y + b.height / 2];
  }
  return out;
}

/** The first pack slot holding `itemId` (or, with `not`, holding anything else). */
async function slotOf(page: Page, itemId: string, not = false): Promise<number> {
  return page.evaluate(
    ([want, invert]) =>
      (window as unknown as GameHandles).__FCH__.game
        .getState()
        .inventory!.slots.findIndex((s) => !!s && (s.itemId === want) !== invert),
    [itemId, not] as const,
  );
}

for (const [name, device] of [
  ['iPhone 13 portrait', devices['iPhone 13']],
  ['iPhone 13 landscape', devices['iPhone 13 landscape']],
] as const) {
  test(`${name}: Jump and the light keep one place, armed or not, near an item or not`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const { defaultBrowserType: _b, ...dev } = device;
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      await page.goto('/?kit=1');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      const states: Record<string, Record<string, [number, number]>> = {};
      states.unarmed = await centres(page);

      // Near an item: drop something that is not the stick.
      await page.keyboard.press('KeyI');
      await expect(page.getByTestId('inventory')).toBeVisible();
      const other = await slotOf(page, 'item.stick', true);
      await page.getByTestId(`inv-${other}`).focus();
      await page.keyboard.press('x');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('touch-interact')).toHaveAttribute('data-ready', 'true');
      states['unarmed, near an item'] = await centres(page);

      // Armed, still near it.
      await page.keyboard.press('KeyI');
      await expect(page.getByTestId('inventory')).toBeVisible();
      const stick = await slotOf(page, 'item.stick');
      await page.getByTestId(`inv-${stick}`).focus();
      await page.keyboard.press('e');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('touch-attack')).toHaveAttribute('data-visible', 'true');
      states['armed, near an item'] = await centres(page);

      note(`${name}: ${JSON.stringify(states)}`);
      const first = states.unarmed!;
      for (const [state, at] of Object.entries(states)) {
        for (const id of FIXED) {
          expect(at[id]![0], `${id} x, ${state}`).toBeCloseTo(first[id]![0], 0);
          expect(at[id]![1], `${id} y, ${state}`).toBeCloseTo(first[id]![1], 0);
        }
      }
    } finally {
      await context.close();
    }
  });
}
