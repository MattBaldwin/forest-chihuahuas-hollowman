import { expect, test, type Browser, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * Playable 14 (#393): the endgame start brings four crew, and their names sit in the top-right
 * column under the pack and Menu. Four names made that column 210 px wide, and the day card,
 * which spans the column when chat is off, grew with it over the health card and hid the health
 * number. The names must never widen the column; they run out to the left on one row. The level
 * card ("Level 20 / Max level") must keep clear of them too. Checked upright and sideways, with
 * the real iPhone insets and four long names.
 */

interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const LONG = ['Marshmallow', 'Thunderpaws', 'Whisperfoot', 'Gravewatcher'];

const opened: Page[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo, { timing: true });
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
});

async function open(browser: Browser, width: number, height: number, insets: Insets) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  opened.push(page);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
  // Main has no crew yet (the endgame start brings four on the playable line): one chihuahua is
  // recruited and named, and its chip copied to four in the real names row. The layout is what is
  // checked, and the chips' words are set below (longNames), so four copies stand for four crew.
  await page.goto('/?kit=1&spawn=chihuahua.standard');
  await page.evaluate(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (meta) meta.content = `${meta.content}, viewport-fit=cover`;
  });
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('loading-screen')).toBeHidden({ timeout: 90_000 });
  await page.getByTestId('recruit-method-0').tap({ timeout: 30_000 });
  await expect(page.getByTestId('party-member')).toHaveCount(1, { timeout: 15_000 });
  await page.getByTestId('name-input').fill('Biscuit');
  await page.getByTestId('name-submit').tap();
  await expect(page.getByTestId('name-prompt')).toBeHidden({ timeout: 15_000 });
  await page.evaluate(() => {
    const chip = document.querySelector<HTMLElement>('[data-testid="party-member"]')!;
    for (let k = 0; k < 3; k++) chip.parentElement!.appendChild(chip.cloneNode(true));
  });
  await expect(page.getByTestId('party-member')).toHaveCount(4);
  await expect(page.getByTestId('health-value')).toBeAttached({ timeout: 60_000 });
  return page;
}

/** Four long names in the chips (their text only: the layout is what is checked). */
async function longNames(page: Page) {
  await page.evaluate((names) => {
    document
      .querySelectorAll<HTMLElement>('[data-testid="party-member"]')
      .forEach((chip, k) => (chip.textContent = names[k % names.length] ?? 'Marshmallow'));
  }, LONG);
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
}

async function boxes(page: Page) {
  return page.evaluate(() => {
    const box = (el: Element | null): Box | null => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    };
    const one = (id: string) => box(document.querySelector(`[data-testid="${id}"]`));
    return {
      clock: one('phase-clock'),
      vitals: one('vitals'),
      health: one('health-value'),
      xp: one('xp-bar'),
      pack: one('open-inventory'),
      menu: one('menu'),
      chips: Array.from(document.querySelectorAll('[data-testid="party-member"]'), box),
      width: window.innerWidth,
    };
  });
}

const overlaps = (a: Box, b: Box) =>
  a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

for (const [way, width, height, insets] of [
  ['upright', 390, 844, { top: 47, bottom: 34, left: 0, right: 0 }],
  ['sideways', 844, 390, { top: 0, bottom: 21, left: 47, right: 47 }],
] as const) {
  test(`${way}: four crew never widen the clock card onto the health card or reach the level card`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const page = await open(browser, width, height, insets);
    await longNames(page);
    const b = await boxes(page);
    note(`${way} boxes: ${JSON.stringify(b)}`);
    const { clock, vitals, health, xp, pack, menu, chips } = b;
    expect(clock && vitals && health && pack && menu).toBeTruthy();
    if (!clock || !vitals || !health || !pack || !menu) return;
    // The day card is as wide as with no names at all (its own words or the pack and Menu,
    // whichever is wider), shares Menu's right edge, and keeps off the health card.
    const alone = await page.evaluate(() => {
      const row = document.querySelector<HTMLElement>('[data-testid="party-list"]');
      if (row) row.style.display = 'none';
      const r = document.querySelector('[data-testid="phase-clock"]')?.getBoundingClientRect();
      if (row) row.style.display = '';
      return r ? r.right - r.left : -1;
    });
    expect(Math.abs(clock.right - clock.left - alone)).toBeLessThanOrEqual(1);
    expect(clock.left).toBeLessThanOrEqual(pack.left + 1);
    expect(Math.abs(clock.right - menu.right)).toBeLessThanOrEqual(1);
    expect(overlaps(clock, vitals)).toBe(false);
    expect(overlaps(clock, health)).toBe(false);
    // The names: one row, each whole on screen, none on the health card or the level card.
    expect(chips).toHaveLength(4);
    const tops = new Set(chips.map((c) => Math.round(c?.top ?? -1)));
    expect(tops.size).toBe(1);
    for (const chip of chips) {
      expect(chip).toBeTruthy();
      if (!chip) continue;
      expect(chip.left).toBeGreaterThanOrEqual(0);
      expect(chip.right).toBeLessThanOrEqual(b.width);
      expect(overlaps(chip, vitals)).toBe(false);
      // A clear gap from the level card, not only no overlap.
      if (xp)
        expect(overlaps(chip, { ...xp, bottom: xp.bottom + 6, right: xp.right + 6 })).toBe(false);
    }
    await page.screenshot({ path: test.info().outputPath(`endgame-clock-${way}.png`) });
  });
}
