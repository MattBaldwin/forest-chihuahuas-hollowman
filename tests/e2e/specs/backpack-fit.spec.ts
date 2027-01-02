import { expect, test, type Browser, type Page } from '@playwright/test';
import { note } from '../support/diagnostics';
import { overlaps, smallText, type Box } from '../support/readable';
import { acceptContentWarning } from '../support/players';

/**
 * #360: the backpack on a phone. Held sideways (844 × 390) a phone got the desktop layout, and the
 * pack's fifth column ran past the panel and off the screen.
 *
 * Upright and sideways, at the sizes of common phones and inside their safe areas, with the test
 * kit in the pack:
 * - every slot (pack and equipment) lies inside the panel and the safe screen once it is scrolled
 *   to, and the panel never scrolls sideways;
 * - every slot is at least 44 pt;
 * - the title and Close stay in view (and uncovered) wherever the panel is scrolled.
 * - #362: the stats are inside the panel and the safe screen and never cut; a stack's count
 *   never sits on its picture; upright, every item's name is shown whole (two lines at most);
 *   no text is smaller than 15 px.
 *
 * The page runs under the notch as it does once the touch controls are up (`viewport-fit=cover`),
 * with the insets set through the DevTools protocol (as `menu-fit.spec.ts` does).
 */

interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const NONE: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
const SIZES: { name: string; width: number; height: number; insets: Insets }[] = [
  { name: 'sideways 667 × 375 (no notch)', width: 667, height: 375, insets: NONE },
  {
    name: 'sideways 844 × 390',
    width: 844,
    height: 390,
    insets: { top: 0, right: 47, bottom: 21, left: 47 },
  },
  {
    name: 'sideways 932 × 430',
    width: 932,
    height: 430,
    insets: { top: 0, right: 59, bottom: 21, left: 59 },
  },
  {
    name: 'upright 390 × 844',
    width: 390,
    height: 844,
    insets: { top: 47, right: 0, bottom: 34, left: 0 },
  },
  { name: 'upright 375 × 667 (no notch)', width: 375, height: 667, insets: NONE },
];

/** The smallest comfortable touch target, pt. */
const MIN_TARGET = 44;
/** Rounding slack, px. */
const EPS = 0.5;

async function openPack(
  browser: Browser,
  width: number,
  height: number,
  insets: Insets,
): Promise<Page> {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
  await page.goto('/?kit=1');
  await page.evaluate(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (meta) meta.content = `${meta.content}, viewport-fit=cover`;
  });
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('open-inventory')).toBeVisible({ timeout: 60_000 });
  await page.getByTestId('open-inventory').tap();
  await expect(page.getByTestId('inventory-grid')).toBeVisible();
  // The test kit is in the pack: most slots hold something.
  await expect
    .poll(() => page.locator('[data-testid^="inv-"][data-filled="true"]').count())
    .toBeGreaterThan(10);
  return page;
}

const inside = (a: Rect, b: Rect) =>
  a.x >= b.x - EPS &&
  a.y >= b.y - EPS &&
  a.x + a.w <= b.x + b.w + EPS &&
  a.y + a.h <= b.y + b.h + EPS;

for (const size of SIZES) {
  test(`the backpack fits a phone ${size.name} (#360)`, async ({ browser }) => {
    const page = await openPack(browser, size.width, size.height, size.insets);
    const { insets } = size;
    const safe: Rect = {
      x: insets.left,
      y: insets.top,
      w: size.width - insets.left - insets.right,
      h: size.height - insets.top - insets.bottom,
    };
    const panel = page.locator('[data-testid="inventory"] [role="dialog"]');

    // No sideways scroll inside the panel or the page.
    const overflow = await panel.evaluate((p) => {
      // What can scroll: the page, the backdrop, the panel and any scroll box in it (an item's
      // name is clipped with an ellipsis by design, which is not a scroll).
      const sideways = (e: Element) => e.scrollWidth - e.clientWidth;
      const scrolls = (e: Element) => /(auto|scroll)/.test(getComputedStyle(e).overflowX);
      const boxes = [p, p.parentElement!, ...Array.from(p.querySelectorAll('*')).filter(scrolls)];
      return {
        panel: Math.max(...boxes.map(sideways)),
        page: sideways(document.scrollingElement!),
      };
    });
    expect(overflow.panel, 'nothing in the panel scrolls sideways').toBeLessThanOrEqual(1);
    expect(overflow.page, 'the page does not scroll sideways').toBeLessThanOrEqual(1);

    // #397 (the supervisor, 390 x 844): the panel ran 18 px past the foot of the screen and cut
    // its own help line. The panel, its footer and the help line end inside the safe area; only
    // the board scrolls.
    const ends = await panel.evaluate((p) => {
      // A part not drawn (the footer, sideways) has no box to check.
      const box = (e: Element | null) => {
        if (!e) return null;
        const r = e.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return null;
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      };
      const help = p.querySelector('footer p');
      return {
        panel: box(p),
        footer: box(p.querySelector('footer')),
        help: help && getComputedStyle(help).display !== 'none' ? box(help) : null,
        backdrop: p.parentElement!.scrollHeight - p.parentElement!.clientHeight,
      };
    });
    for (const [part, r] of Object.entries(ends))
      if (r !== null && typeof r === 'object')
        expect(inside(r, safe), `the ${part} ends inside the safe area: ${JSON.stringify(r)}`).toBe(
          true,
        );
    expect(ends.backdrop, 'the backdrop does not scroll').toBeLessThanOrEqual(1);

    const ids = await page.evaluate(() =>
      Array.from(document.querySelectorAll<HTMLElement>('[data-testid]'))
        .map((e) => e.dataset.testid!)
        .filter((id) => /^inv-\d+$/.test(id) || /^equip-[A-Z_]+$/.test(id)),
    );
    expect(ids.filter((id) => id.startsWith('inv-')).length).toBeGreaterThanOrEqual(20);
    expect(ids.filter((id) => id.startsWith('equip-')).length).toBeGreaterThanOrEqual(6);

    const problems: string[] = [];
    for (const id of ids) {
      const found = await page.getByTestId(id).evaluate((cell) => {
        cell.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const rect = (e: Element) => {
          const r = e.getBoundingClientRect();
          return { x: r.x, y: r.y, w: r.width, h: r.height };
        };
        const dialog = cell.closest('[role="dialog"]')!;
        // What is shown of the panel: the panel itself, cut by any scrolling box round the cell.
        let view = rect(dialog);
        for (let e = cell.parentElement; e && e !== dialog.parentElement; e = e.parentElement) {
          const s = getComputedStyle(e);
          if (
            /(auto|scroll|hidden)/.test(s.overflowY) ||
            /(auto|scroll|hidden)/.test(s.overflowX)
          ) {
            const r = rect(e);
            const x = Math.max(view.x, r.x);
            const y = Math.max(view.y, r.y);
            view = {
              x,
              y,
              w: Math.min(view.x + view.w, r.x + r.w) - x,
              h: Math.min(view.y + view.h, r.y + r.h) - y,
            };
          }
        }
        // The title and Close, after the scroll: in view and not covered.
        const shown = (e: Element | null) => {
          if (!e) return null;
          const r = e.getBoundingClientRect();
          const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return { ...rect(e), on: !!hit && (hit === e || e.contains(hit)) };
        };
        return {
          cell: rect(cell),
          view,
          title: shown(dialog.querySelector('#inventory-title')),
          close: shown(dialog.querySelector('[data-testid="inventory-close"]')),
        };
      });
      const { cell, view, title, close } = found;
      if (!inside(cell, view)) problems.push(`${id} outside the panel ${JSON.stringify(found)}`);
      if (!inside(cell, safe))
        problems.push(`${id} outside the safe screen ${JSON.stringify(cell)}`);
      if (Math.min(cell.w, cell.h) < MIN_TARGET - EPS)
        problems.push(`${id} smaller than ${MIN_TARGET} pt (${cell.w} × ${cell.h})`);
      for (const [what, box] of [
        ['title', title],
        ['Close', close],
      ] as const) {
        if (!box || !inside(box, safe) || !box.on)
          problems.push(`${what} out of view after scrolling to ${id} ${JSON.stringify(box)}`);
      }
    }
    // The stats (#362): inside, and no row cut.
    const stats = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-testid="inventory-stats"] [data-testid^="stat-"]',
        ),
      ).map((e) => e.dataset.testid!),
    );
    expect(stats.length).toBeGreaterThanOrEqual(4);
    for (const id of stats) {
      const row = await page.getByTestId(id).evaluate((e) => {
        e.scrollIntoView({ block: 'nearest' });
        const r = e.getBoundingClientRect();
        const cut = Array.from(e.children).some((c) => c.scrollWidth > c.clientWidth + 1);
        return { x: r.x, y: r.y, w: r.width, h: r.height, cut };
      });
      if (!inside(row, safe)) problems.push(`${id} outside the safe screen ${JSON.stringify(row)}`);
      if (row.cut) problems.push(`${id} is cut`);
    }

    // Each filled pack cell (#362): the count clear of the picture; upright, the name whole.
    const upright = size.height > size.width;
    const cells = await page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLElement>('[data-testid^="inv-"][data-filled="true"]'),
      ).map((cell) => {
        const box = (e: Element | null): Box | null => {
          if (!e) return null;
          const r = e.getBoundingClientRect();
          return { x: r.x, y: r.y, w: r.width, h: r.height };
        };
        const name = cell.querySelector<HTMLElement>('[data-part="name"]');
        return {
          id: cell.dataset.testid!,
          icon: box(cell.querySelector('[data-icon], svg')),
          count: box(cell.querySelector('[data-part="count"]')),
          nameCut: name
            ? name.scrollHeight > name.clientHeight + 1 || name.scrollWidth > name.clientWidth + 1
            : false,
        };
      }),
    );
    for (const c of cells) {
      if (c.icon && c.count && overlaps(c.icon, c.count)) {
        problems.push(`${c.id}: the count is on the picture ${JSON.stringify(c)}`);
      }
      if (upright && c.nameCut) problems.push(`${c.id}: its name is cut`);
    }
    problems.push(...(await smallText(page, '[data-testid="inventory"]', 15)));

    note(`${ids.length} slots measured`);
    expect(problems).toEqual([]);
    await page.context().close();
  });
}
