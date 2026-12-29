import { expect, test, type Browser, type Page } from '@playwright/test';
import { acceptContentWarning } from '../support/players';

/**
 * The playable build's starts (#393, owner order #308): Scratch, Midway and Endgame from the
 * menu, without the test kit's switches. The end-to-end build has the kit, so it shows the
 * playable build's menu with `?menu=playable`, as the published build shows it with no option.
 *
 * Both ways up on phones, closed and open: none over another, each start a thumb's height, and
 * every control inside the safe area (sideways with no scrolling, as menu-fit asks; upright the
 * menu is one column and scrolls, as the test kit's menu does). Endgame starts the game it says: day 28.
 */

interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
interface Box {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
}
const NONE: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
const NOTCH_LANDSCAPE: Insets = { top: 0, right: 47, bottom: 21, left: 47 };
const NOTCH_PORTRAIT: Insets = { top: 47, right: 0, bottom: 34, left: 0 };

const SIZES: [string, number, number, Insets][] = [
  ['iPhone 13 sideways, Chrome toolbar showing', 844, 342, NOTCH_LANDSCAPE],
  ['iPhone SE sideways, Chrome toolbar showing', 667, 323, NONE],
  ['iPhone 13 upright', 390, 664, NOTCH_PORTRAIT],
  ['iPhone SE upright', 375, 553, NONE],
];

async function openMenu(browser: Browser, width: number, height: number, insets: Insets) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
  await page.goto('/?menu=playable');
  await page.evaluate(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (meta) meta.content = `${meta.content}, viewport-fit=cover`;
  });
  await acceptContentWarning(page);
  await expect(page.getByTestId('main-menu')).toBeVisible();
  return page;
}

/** The menu's controls, title and tagline, in page coordinates (as menu-fit measures them). */
function boxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const root = document.querySelector('[data-testid="main-menu"]')!;
    const picked = [
      ...Array.from(root.querySelectorAll<HTMLElement>('button, input, select, h1')),
      ...Array.from(root.querySelectorAll<HTMLElement>(':scope > p')),
    ].filter((e) => e.getClientRects().length > 0);
    const outer = picked.filter((e) => !picked.some((o) => o !== e && o.contains(e)));
    return outer.map((e) => {
      const r = e.getBoundingClientRect();
      return {
        name: e.dataset.testid ?? `${e.tagName.toLowerCase()} "${(e.textContent ?? '').trim()}"`,
        x: r.x + scrollX,
        y: r.y + scrollY,
        w: r.width,
        h: r.height,
      };
    });
  });
}

function overlaps(list: Box[]): string[] {
  const found: string[] = [];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]!;
      const b = list[j]!;
      if (
        a.x < b.x + b.w - 0.5 &&
        b.x < a.x + a.w - 0.5 &&
        a.y < b.y + b.h - 0.5 &&
        b.y < a.y + a.h - 0.5
      )
        found.push(`${a.name} overlaps ${b.name}`);
    }
  return found;
}

for (const [label, width, height, insets] of SIZES) {
  test(`the playable starts sit in the menu: ${label} (${width}×${height})`, async ({
    browser,
  }) => {
    const page = await openMenu(browser, width, height, insets);
    // The playable build's entry, not the test kit's.
    await expect(page.getByTestId('menu-test-starts')).toHaveCount(0);
    const closed = await boxes(page);
    expect(closed.map((b) => b.name)).toContain('menu-starts');
    const sideways = width > height;
    const outside = closed
      .filter(
        (b) =>
          b.x < insets.left - 0.5 ||
          b.x + b.w > width - insets.right + 0.5 ||
          // Sideways the menu fits with no scrolling (menu-fit, #228); upright it is one
          // column and scrolls, as the test kit's menu does.
          (sideways && (b.y < insets.top - 0.5 || b.y + b.h > height - insets.bottom + 0.5)),
      )
      .map((b) => b.name);
    expect(outside, 'controls outside the safe area').toEqual([]);
    expect(overlaps(closed)).toEqual([]);
    // Upright, the last control can be scrolled to and seen whole.
    await page.getByTestId('menu-settings').scrollIntoViewIfNeeded();
    await expect(page.getByTestId('menu-settings')).toBeInViewport({ ratio: 1 });

    await page.getByTestId('menu-starts').scrollIntoViewIfNeeded();
    await page.getByTestId('menu-starts').click();
    const panel = page.getByTestId('starts-panel');
    await expect(panel).toBeVisible();
    await expect(panel.getByRole('button')).toHaveCount(3);
    await expect(panel).not.toContainText(/Creatures|Chihuahuas|Failing/);
    const open = await boxes(page);
    expect(open.map((b) => b.name)).toEqual(
      expect.arrayContaining(['start-scratch', 'start-midway', 'start-endgame']),
    );
    expect(overlaps(open)).toEqual([]);
    expect(
      open.filter((b) => b.name.startsWith('start-') && b.h < 44).map((b) => b.name),
      'shorter than 44 px',
    ).toEqual([]);
    expect(
      open.filter((b) => b.x < insets.left - 0.5 || b.x + b.w > width - insets.right + 0.5),
      'wider than the safe area',
    ).toEqual([]);
    await page.screenshot({
      path: test.info().outputPath(`playable-starts-${width}x${height}.png`),
      fullPage: true,
    });
    await page.context().close();
  });
}

test('Endgame from the playable menu starts the game it says: day 28, at camp', async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.goto('/?menu=playable');
  await acceptContentWarning(page);
  await page.getByTestId('menu-starts').click();
  await expect(page.getByTestId('start-endgame')).toContainText('Starts at camp');
  await page.getByTestId('start-endgame').click();
  await expect(page.getByTestId('phase-clock')).toContainText('Day 28', { timeout: 90_000 });
});
