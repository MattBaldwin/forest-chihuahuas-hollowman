import { expect, test, type Browser, type Page } from '@playwright/test';
import { dumpDiagnostics, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';
import { overlaps, smallText } from '../support/readable';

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
 * - #362: away from the campfire a campfire recipe is never lit: its row, the count and Make say
 *   "Needs the campfire" (a solo game starts at the fire, so `?spawn=deadfall` stands away). Make
 *   has its own footer and covers nothing, even with a long description and four ingredients;
 *   the tabs stay inside the panel's margin; Close is at least 44 pt; no text is under 15 px on
 *   a phone or 14 px on desktop. A craft shows its item in the ring; what it made is said with
 *   the item's picture, and the backpack button pulses.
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
  await expect(page.getByTestId('need-item.fiber')).toContainText(`Need 2, have ${before.fiber}`);
  await page.getByTestId('craft-make').click();
  // The authority started it: back to the world, where it runs as a channel.
  await expect(page.getByTestId('inventory')).toHaveCount(0);
  await expect(page.getByText('Making Torch')).toBeVisible();
  await expect(page.getByTestId('interact-progress')).toHaveAttribute('data-item', 'item.torch');
  await expect(page.getByTestId('channel-item')).toBeVisible();
  await expect.poll(() => count(page, 'item.torch'), { timeout: 15_000 }).toBe(before.torch + 1);
  // Made: the item's picture and name, and the backpack button pulses.
  const made = page.getByTestId('interact-notice');
  await expect(made).toHaveAttribute('data-tone', 'MADE');
  await expect(made).toContainText('Torch');
  await expect(made.locator('[data-icon], svg')).toHaveCount(1);
  await expect(page.getByTestId('pack-pulse')).toBeAttached();
  expect(await count(page, 'item.stick')).toBe(before.stick - 1);
  expect(await count(page, 'item.fiber')).toBe(before.fiber - 2);
});

test('away from the campfire a campfire recipe is never lit: it says it needs the campfire (#362)', async ({
  page,
}) => {
  await openCrafting(page, '?kit=1&spawn=deadfall', false);
  const cloth = await count(page, 'item.cloth');
  const gloves = await count(page, 'item.work-gloves');
  await expect(page.getByTestId('craft-ready')).toContainText('1 ready here, 2 at the campfire');
  const row = page.getByTestId('recipe-recipe.work-gloves');
  await expect(row).toHaveAttribute('data-status', 'ELSEWHERE');
  await expect(row).toContainText('Needs the campfire');
  await expect(page.getByTestId('craft-badge')).toHaveText(/New|1 ready/);
  await row.click();
  await expect(page.getByTestId('craft-where')).toContainText('Made at the campfire');
  const make = page.getByTestId('craft-make');
  await expect(make).toBeDisabled();
  await expect(make).toHaveText('Needs the campfire');
  await expect(make.locator('[data-mark="ELSEWHERE"]')).toHaveCount(1);
  await expect(page.getByTestId('craft-reason')).toHaveText('Go to the campfire to make this.');
  await make.click({ force: true });
  await page.waitForTimeout(500);
  await expect(page.getByTestId('inventory')).toBeVisible();
  expect(await count(page, 'item.cloth')).toBe(cloth);
  expect(await count(page, 'item.work-gloves')).toBe(gloves);
});

test('at the campfire a campfire recipe is lit and made', async ({ page }) => {
  await openCrafting(page, '?kit=1&spawn=campfire', false);
  await expect(page.getByTestId('craft-ready')).toContainText('3 of 3 ready');
  await expect(page.getByTestId('recipe-recipe.work-gloves')).toHaveAttribute(
    'data-status',
    'READY',
  );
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
      if (box.height < 44 - 0.5) problems.push(`${id} is ${box.height} px tall`);
      const hit = await el.evaluate((e) => {
        const r = e.getBoundingClientRect();
        const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        return !!at && (at === e || e.contains(at));
      });
      if (!hit) problems.push(`${id} is covered`);
    }
    // The tabs stay inside the panel's margin (#362: they ran 8 pt past it upright).
    const margin = await page.evaluate(() => {
      const panel = document.querySelector('[data-testid="inventory"] [role="dialog"]')!;
      const tabs = document.querySelector('[role="tablist"]')!.getBoundingClientRect();
      const p = panel.getBoundingClientRect();
      const pad = parseFloat(getComputedStyle(panel).paddingRight);
      const clipped = Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]'))
        .filter((t) => t.scrollWidth > t.clientWidth + 1)
        .map((t) => t.dataset.testid);
      return { over: tabs.right - (p.right - pad), under: p.left + pad - tabs.left, clipped };
    });
    if (margin.clipped.length) problems.push(`tabs cut: ${margin.clipped.join(', ')}`);
    if (margin.over > 0.5 || margin.under > 0.5) {
      problems.push(`the tabs leave the panel's margin ${JSON.stringify(margin)}`);
    }
    problems.push(...(await smallText(page, '[data-testid="inventory"]', 15)));
    expect(problems).toEqual([]);
    // One thumb: Make answers a tap.
    await page.getByTestId('recipe-recipe.torch').tap();
    await page.getByTestId('craft-make').tap();
    await expect(page.getByTestId('inventory')).toHaveCount(0);
    await page.context().close();
  });
}

/**
 * #362: Make never covers anything. With the longest a recipe may be (a two-line description and
 * four ingredients, made here by lengthening the torch's), scrolled to the end, the last line sits
 * whole above Make's footer and is the topmost thing where it is drawn.
 */
for (const p of [
  ...PHONES,
  { name: 'desktop 1440 × 900', width: 1440, height: 900, insets: null },
]) {
  test(`${p.name}: a long recipe scrolls above Make, never under it (#362)`, async ({
    browser,
  }) => {
    const page = p.insets
      ? await phone(browser, { ...p, insets: p.insets })
      : await browser.newPage({ viewport: { width: p.width, height: p.height } });
    await openCrafting(page, '?kit=1&spawn=deadfall', !!p.insets);
    await page.getByTestId('recipe-recipe.torch').click();
    await page.evaluate(() => {
      const d = document.querySelector('[data-testid="recipe-description"]')!;
      d.textContent = `${d.textContent} Bound tight with three turns of fiber, it burns longer than a bare stick and gutters less in the wind.`;
      const needs = document.querySelector('[data-testid="need-item.fiber"]')!;
      for (const id of ['item.cloth', 'item.bone']) {
        const copy = needs.cloneNode(true) as HTMLElement;
        copy.dataset.testid = `need-${id}`;
        needs.parentElement!.appendChild(copy);
      }
    });
    const found = await page.evaluate(() => {
      const rect = (e: Element) => {
        const r = e.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      };
      const where = document.querySelector('[data-testid="craft-where"]')!;
      where.scrollIntoView({ block: 'end' });
      // Each scroll box round it, scrolled to its end too.
      for (let e = where.parentElement; e; e = e.parentElement) e.scrollTop = e.scrollHeight;
      const footer = document.querySelector('[data-testid="craft-footer"]')!;
      const w = rect(where);
      const hit = document.elementFromPoint(w.x + w.w / 2, w.y + w.h / 2);
      const needs = document.querySelectorAll('[data-testid^="need-"]').length;
      const desc = document.querySelector('[data-testid="recipe-description"]')!;
      const lines = Math.round(
        desc.getBoundingClientRect().height / parseFloat(getComputedStyle(desc).lineHeight),
      );
      return {
        where: w,
        footer: rect(footer),
        on: !!hit && (hit === where || where.contains(hit)),
        needs,
        lines,
      };
    });
    expect(found.needs).toBe(4);
    expect(found.lines).toBeGreaterThanOrEqual(2);
    expect(overlaps(found.where, found.footer), JSON.stringify(found)).toBe(false);
    expect(found.where.y + found.where.h).toBeLessThanOrEqual(found.footer.y + 0.5);
    expect(found.on, 'the last line is not covered').toBe(true);
    if (!p.insets) {
      expect(await smallText(page, '[data-testid="inventory"]', 14)).toEqual([]);
    }
    await page.context().close();
  });
}
