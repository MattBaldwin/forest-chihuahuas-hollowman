import { expect, test, type Browser, type Page } from '@playwright/test';
import { acceptContentWarning } from '../support/players';

/**
 * #228: the main menu on a phone. Held sideways (342 CSS px tall on an iPhone 13 with Chrome's
 * toolbar showing) the tagline once covered Single Player and Host Game was off the screen.
 *
 * - Landscape sizes, inside the safe-area insets of a notched phone: every control is inside the
 *   safe area and none overlaps another, with no scrolling.
 * - At any size from 320 px wide up, and with a panel open, the tagline never covers a control.
 *
 * The page runs under the notch as it does once the game's touch controls are up
 * (`viewport-fit=cover`), with the insets set through the DevTools protocol.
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
/** An iPhone with a notch held sideways: the notch on one side, the home indicator below. */
const NOTCH_LANDSCAPE: Insets = { top: 0, right: 47, bottom: 21, left: 47 };
const NOTCH_PORTRAIT: Insets = { top: 47, right: 0, bottom: 34, left: 0 };

async function openMenu(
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
  await page.goto('/');
  await page.evaluate(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (meta) meta.content = `${meta.content}, viewport-fit=cover`;
  });
  await acceptContentWarning(page);
  await expect(page.getByTestId('main-menu')).toBeVisible();
  return page;
}

/**
 * The menu's controls (buttons and fields not inside another control), its title and its tagline,
 * as laid out now (the page coordinates of the viewport).
 */
function boxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const root = document.querySelector('[data-testid="main-menu"]')!;
    const picked = [
      ...Array.from(root.querySelectorAll<HTMLElement>('button, input, select, h1')),
      ...Array.from(root.querySelectorAll<HTMLElement>(':scope > p')),
    ].filter((e) => e.getClientRects().length > 0);
    // A control inside another picked element (a link inside a notice) is part of it.
    const outer = picked.filter((e) => !picked.some((o) => o !== e && o.contains(e)));
    return outer.map((e) => {
      const r = e.getBoundingClientRect();
      return {
        name: e.dataset.testid ?? `${e.tagName.toLowerCase()} "${(e.textContent ?? '').trim()}"`,
        x: r.x,
        y: r.y,
        w: r.width,
        h: r.height,
      };
    });
  });
}

function overlaps(list: Box[]): string[] {
  const found: string[] = [];
  for (let i = 0; i < list.length; i++) {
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
  }
  return found;
}

const LANDSCAPE: [string, number, number, Insets][] = [
  ['iPhone 13 sideways', 844, 390, NOTCH_LANDSCAPE],
  ['iPhone 13 sideways, Chrome toolbar showing', 844, 342, NOTCH_LANDSCAPE],
  ['iPhone SE sideways', 667, 375, NONE],
  ['iPhone SE sideways, Chrome toolbar showing', 667, 323, NONE],
];

for (const [label, width, height, insets] of LANDSCAPE) {
  test(`menu fits a phone held sideways: ${label} (${width}×${height})`, async ({ browser }) => {
    const page = await openMenu(browser, width, height, insets);
    const list = await boxes(page);
    expect(list.length).toBeGreaterThanOrEqual(8);
    const outside = list
      .filter(
        (b) =>
          b.x < insets.left - 0.5 ||
          b.y < insets.top - 0.5 ||
          b.x + b.w > width - insets.right + 0.5 ||
          b.y + b.h > height - insets.bottom + 0.5,
      )
      .map((b) => b.name);
    expect(outside, 'controls outside the safe area').toEqual([]);
    expect(overlaps(list)).toEqual([]);
    await page.context().close();
  });
}

const ANY: [number, number, Insets][] = [
  [320, 568, NONE],
  [568, 320, NONE],
  [360, 640, NONE],
  [390, 844, NOTCH_PORTRAIT],
  [390, 664, NOTCH_PORTRAIT],
  [768, 1024, NONE],
  [1440, 900, NONE],
];

for (const [width, height, insets] of ANY) {
  test(`the tagline never covers a control at ${width}×${height}, also with a panel open`, async ({
    browser,
  }) => {
    const page = await openMenu(browser, width, height, insets);
    const tagline = (list: Box[]) => list.filter((b) => b.name.includes('STAY IN THE LIGHT'));
    const check = async () => {
      // Page coordinates, so what is scrolled out of view is compared as well.
      const scroll = await page.getByTestId('main-menu').evaluate((e) => e.scrollTop);
      const list = (await boxes(page)).map((b) => ({ ...b, y: b.y + scroll }));
      expect(tagline(list)).toHaveLength(1);
      expect(overlaps(list).filter((o) => o.includes('STAY IN THE LIGHT'))).toEqual([]);
    };
    await check();
    await page.getByTestId('menu-settings').click();
    await check();
    // Every control can be reached: the last one scrolls into the viewport.
    const last = page.getByTestId('menu-settings');
    await last.scrollIntoViewIfNeeded();
    const box = await last.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.y + box!.height).toBeLessThanOrEqual(height + 0.5);
    await page.context().close();
  });
}

/**
 * #421: the speed tests sit behind one button beside Settings, and their panel lies over the menu.
 * On the smallest phones it fits without scrolling: every button inside the safe area, none over
 * another, each at least 44 px tall (a thumb), and Back (or Escape) closes it, back on the button.
 */
const PANEL_SIZES: [string, number, number, Insets][] = [
  ['iPhone SE sideways, Chrome toolbar showing', 667, 323, NONE],
  ['iPhone 13 sideways, Chrome toolbar showing', 844, 342, NOTCH_LANDSCAPE],
  ['iPhone 13 upright, short', 390, 664, NOTCH_PORTRAIT],
];

for (const [label, width, height, insets] of PANEL_SIZES) {
  test(`the speed tests panel fits: ${label} (${width}×${height})`, async ({ browser }) => {
    const page = await openMenu(browser, width, height, insets);
    await page.getByTestId('menu-speed-tests').click();
    const panel = page.getByTestId('speed-tests-panel');
    await expect(panel).toBeVisible();
    const list = await panel.evaluate((root) =>
      Array.from(root.querySelectorAll<HTMLElement>('button')).map((e) => {
        const r = e.getBoundingClientRect();
        return { name: e.dataset.testid ?? '', x: r.x, y: r.y, w: r.width, h: r.height };
      }),
    );
    expect(list.map((b) => b.name)).toEqual(
      expect.arrayContaining([
        'menu-speed-test',
        'menu-speed-test-5',
        'menu-clock-test',
        'speed-tests-back',
      ]),
    );
    const outside = list.filter(
      (b) =>
        b.x < insets.left - 0.5 ||
        b.y < insets.top - 0.5 ||
        b.x + b.w > width - insets.right + 0.5 ||
        b.y + b.h > height - insets.bottom + 0.5,
    );
    expect(
      outside.map((b) => b.name),
      'panel buttons outside the safe area',
    ).toEqual([]);
    expect(overlaps(list)).toEqual([]);
    expect(
      list.filter((b) => b.h < 44).map((b) => b.name),
      'shorter than 44 px',
    ).toEqual([]);

    await page.getByTestId('speed-tests-back').click();
    await expect(panel).toBeHidden();
    await expect(page.getByTestId('menu-speed-tests')).toBeFocused();
    await page.getByTestId('menu-speed-tests').click();
    await expect(panel).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await page.context().close();
  });
}
