import { expect, test, type Browser, type Page } from '@playwright/test';
import { dumpDiagnostics, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #307: the crafting screen, a tab of the inventory, in a test-kit build (crafting is on there
 * and off in every shipped preset until review).
 *
 * - Make sends the craft; once the authority starts it the screen closes and the prompt shows
 *   "Making …"; the sim takes the inputs and puts the output in the pack.
 * - A campfire recipe away from the campfire is refused, said beside Make, and nothing is used;
 *   at the campfire (`?spawn=campfire`) it is made.
 * - Without the kit, unknown recipes are hints that never name what they make.
 * - On phones, upright and sideways: the tabs, every recipe row and Make are inside the safe
 *   screen and at least 44 pt tall.
 */

interface GameHandles {
  __FCH__: {
    game: {
      getState(): { inventory: { slots: ({ itemId: string; count: number } | null)[] } | null };
    };
  };
}

const count = (page: Page, itemId: string) =>
  page.evaluate(
    (id) =>
      ((window as unknown as GameHandles).__FCH__.game.getState().inventory?.slots ?? []).reduce(
        (n, s) => n + (s?.itemId === id ? s.count : 0),
        0,
      ),
    itemId,
  );

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

async function openCrafting(page: Page, query: string, touch: boolean): Promise<void> {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto(`/${query}`);
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('open-inventory')).toBeAttached({ timeout: 60_000 });
  if (query.includes('kit=1'))
    await expect.poll(() => count(page, 'item.stick')).toBeGreaterThan(0);
  if (touch) await page.getByTestId('open-inventory').tap();
  else await page.keyboard.press('KeyI');
  await expect(page.getByTestId('inventory')).toBeVisible();
  await page.getByTestId('tab-craft').click();
  await expect(page.getByTestId('crafting')).toBeVisible();
}

test('Make crafts through the sim: the screen closes, the channel runs, the pack changes', async ({
  page,
}) => {
  await openCrafting(page, '?kit=1', false);
  const before = {
    torch: await count(page, 'item.torch'),
    stick: await count(page, 'item.stick'),
    fiber: await count(page, 'item.fiber'),
  };
  await page.getByTestId('recipe-recipe.torch').click();
  await expect(page.getByTestId('recipe-detail')).toContainText('Torch');
  await expect(page.getByTestId('need-item.fiber')).toContainText(`${before.fiber} / 2`);
  await page.getByTestId('craft-make').click();
  // The authority started it: back to the world, where it runs as a channel.
  await expect(page.getByTestId('inventory')).toHaveCount(0);
  await expect(page.getByText('Making Torch')).toBeVisible();
  await expect.poll(() => count(page, 'item.torch'), { timeout: 15_000 }).toBe(before.torch + 1);
  expect(await count(page, 'item.stick')).toBe(before.stick - 1);
  expect(await count(page, 'item.fiber')).toBe(before.fiber - 2);
});

test('a campfire recipe away from the campfire is refused beside Make, and uses nothing', async ({
  page,
}) => {
  await openCrafting(page, '?kit=1', false);
  const cloth = await count(page, 'item.cloth');
  const gloves = await count(page, 'item.work-gloves');
  await page.getByTestId('recipe-recipe.work-gloves').click();
  await expect(page.getByTestId('recipe-detail')).toContainText('At the campfire');
  await page.getByTestId('craft-make').click();
  await expect(page.getByTestId('craft-reason')).toHaveText('Make this at the campfire');
  await expect(page.getByTestId('inventory')).toBeVisible();
  expect(await count(page, 'item.cloth')).toBe(cloth);
  expect(await count(page, 'item.work-gloves')).toBe(gloves);
});

test('at the campfire a campfire recipe is made', async ({ page }) => {
  await openCrafting(page, '?kit=1&spawn=campfire', false);
  const gloves = await count(page, 'item.work-gloves');
  await page.getByTestId('recipe-recipe.work-gloves').click();
  await page.getByTestId('craft-make').click();
  await expect(page.getByTestId('inventory')).toHaveCount(0);
  await expect(page.getByText('Making Work Gloves')).toBeVisible();
  await expect.poll(() => count(page, 'item.work-gloves'), { timeout: 20_000 }).toBe(gloves + 1);
});

test('without materials: what is missing, and hints that never name a recipe', async ({ page }) => {
  await openCrafting(page, '', false);
  await expect(page.getByTestId('recipe-recipe.torch')).toHaveAttribute('data-status', 'MISSING');
  await expect(page.getByTestId('recipe-recipe.torch')).toContainText(
    'Missing 1 Stick and 2 Fiber',
  );
  await expect(page.getByTestId('craft-make')).toBeDisabled();
  const hints = page.getByTestId('recipe-hint');
  await expect(hints).toHaveCount(1);
  await expect(hints.first()).toContainText('Cloth and Fiber');
  await expect(page.getByTestId('crafting')).not.toContainText('Gloves');
  await expect(page.getByTestId('crafting')).not.toContainText('Jacket');
});

const PHONES = [
  {
    name: 'upright 390 × 844',
    width: 390,
    height: 844,
    insets: { top: 47, right: 0, bottom: 34, left: 0 },
  },
  {
    name: 'sideways 844 × 390',
    width: 844,
    height: 390,
    insets: { top: 0, right: 47, bottom: 21, left: 47 },
  },
  {
    name: 'sideways 667 × 375',
    width: 667,
    height: 375,
    insets: { top: 0, right: 0, bottom: 0, left: 0 },
  },
];

async function phone(browser: Browser, p: (typeof PHONES)[number]): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width: p.width, height: p.height },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: p.insets });
  page.on('load', () =>
    page
      .evaluate(() => {
        const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
        if (meta && !meta.content.includes('viewport-fit')) meta.content += ', viewport-fit=cover';
      })
      .catch(() => undefined),
  );
  return page;
}

for (const p of PHONES) {
  test(`on a phone ${p.name}, everything on the tab is in reach (#307)`, async ({ browser }) => {
    const page = await phone(browser, p);
    await openCrafting(page, '?kit=1', true);
    const safe = {
      x: p.insets.left,
      y: p.insets.top,
      w: p.width - p.insets.left - p.insets.right,
      h: p.height - p.insets.top - p.insets.bottom,
    };
    const ids = [
      'tab-pack',
      'tab-craft',
      'inventory-close',
      'craft-make',
      ...(await page
        .locator('[role="option"][data-testid^="recipe-"]')
        .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.testid!))),
    ];
    expect(ids.length).toBeGreaterThan(5);
    const problems: string[] = [];
    for (const id of ids) {
      const el = page.getByTestId(id);
      await el.evaluate((e) => e.scrollIntoView({ block: 'nearest' }));
      const box = (await el.boundingBox())!;
      const inside =
        box.x >= safe.x - 0.5 &&
        box.y >= safe.y - 0.5 &&
        box.x + box.width <= safe.x + safe.w + 0.5 &&
        box.y + box.height <= safe.y + safe.h + 0.5;
      if (!inside) problems.push(`${id} outside the safe screen ${JSON.stringify(box)}`);
      // Close keeps the inventory's own size; the crafting controls are thumb-sized.
      if (id !== 'inventory-close' && box.height < 44 - 0.5) {
        problems.push(`${id} is ${box.height} px tall`);
      }
      const hit = await el.evaluate((e) => {
        const r = e.getBoundingClientRect();
        const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !!at && (at === e || e.contains(at));
      });
      if (!hit) problems.push(`${id} is covered`);
    }
    expect(problems).toEqual([]);
    // One thumb: Make answers a tap.
    await page.getByTestId('recipe-recipe.torch').tap();
    await page.getByTestId('craft-make').tap();
    await expect(page.getByTestId('inventory')).toHaveCount(0);
    await page.context().close();
  });
}
