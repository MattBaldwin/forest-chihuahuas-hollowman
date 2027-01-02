import { devices, expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #296 round 6 review: "a long item name is cut, and its count with it". Whatever item is in
 * reach, its name is shown whole: on its tag on the object, or beside Use when no tag fits there
 * (wrapping onto a second line, never cut), and the name beside Use never touches the stick's
 * ring. The test drops the kit item with the longest name and looks at whichever shows.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

/** Drop the pack's item with the longest label; returns that label. */
async function dropLongest(page: Page): Promise<string> {
  await page.getByTestId('open-inventory').tap();
  await expect(page.getByTestId('inventory')).toBeVisible();
  const cells = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="inv-"]'))
      .filter((el) => /^inv-\d+$/.test(el.dataset.testid ?? ''))
      .map((el) => ({
        id: el.dataset.testid!,
        label: (el.getAttribute('aria-label') ?? el.title ?? el.textContent ?? '').trim(),
      }))
      .filter((c) => c.label),
  );
  const longest = cells.reduce((a, b) => (b.label.length > a.label.length ? b : a));
  await page.getByTestId(longest.id).focus();
  await page.keyboard.press('x');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('inventory')).toHaveCount(0);
  return longest.label;
}

/** Whether an element's text is drawn whole: no word past the box's edge, no ellipsis. */
async function whole(page: Page, testId: string) {
  return page.getByTestId(testId).evaluate((el) => {
    const label = el.querySelector('[class*="label"]') ?? el;
    const style = getComputedStyle(label);
    const r0 = label.getBoundingClientRect();
    // How far the words reach past the box's inner edge, across and down: each line's rectangle
    // (a Range round the text) against the box inside its border. Not scrollWidth/Height, which
    // count the tail that points down from the name above Use (#397 follow-up 8) as overflow.
    const inner = (() => {
      const s = getComputedStyle(label);
      return {
        left: r0.left + parseFloat(s.borderLeftWidth),
        right: r0.right - parseFloat(s.borderRightWidth),
        top: r0.top + parseFloat(s.borderTopWidth),
        bottom: r0.bottom - parseFloat(s.borderBottomWidth),
      };
    })();
    const wordRects = (() => {
      const range = document.createRange();
      range.selectNodeContents(label);
      return Array.from(range.getClientRects());
    })();
    const clippedX = Math.max(
      0,
      ...wordRects.map((q) => Math.max(inner.left - q.left, q.right - inner.right)),
    );
    const clippedY = Math.max(
      0,
      ...wordRects.map((q) => Math.max(inner.top - q.top, q.bottom - inner.bottom)),
    );
    return {
      text: el.textContent ?? '',
      clippedX,
      clippedY,
      ellipsis: style.textOverflow === 'ellipsis' && style.overflow !== 'visible',
    };
  });
}

for (const [name, device] of [
  ['iPhone 13 portrait', devices['iPhone 13']],
  ['iPhone 13 landscape', devices['iPhone 13 landscape']],
] as const) {
  test(`${name}: the longest item name in reach is shown whole, clear of the stick`, async ({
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
      await page.evaluate(() => document.fonts.ready);
      const label = await dropLongest(page);
      const tag = page.getByTestId('interact-prompt');
      const beside = page.getByTestId('touch-use-name');
      await expect(tag.or(beside).first()).toBeVisible({ timeout: 10_000 });
      await page.waitForTimeout(600); // the tag settles and the name fades in
      const id = (await beside.isVisible()) ? 'touch-use-name' : 'interact-prompt';
      const shown = await whole(page, id);
      note(`${name}: dropped "${label}", shown on ${id}: ${JSON.stringify(shown)}`);
      expect(shown.text, 'no ellipsis character').not.toContain('…');
      expect(shown.ellipsis, 'no CSS ellipsis').toBe(false);
      expect(shown.clippedX, 'nothing cut across').toBeLessThanOrEqual(1);
      expect(shown.clippedY, 'nothing cut down').toBeLessThanOrEqual(1);
      if (name.includes('portrait')) {
        // #296 round 7: upright, the long name stays on its tag by the ring (two short lines,
        // about 80 pt), never on Use between the thumbs; a press on it reaches what lies under it.
        expect(id, 'on its tag, not beside Use').toBe('interact-prompt');
        const box = (await tag.boundingBox())!;
        const stick = (await page.getByTestId('touch-stick').boundingBox())!;
        expect(box.width, 'about 80 pt wide').toBeLessThanOrEqual(120);
        expect(box.y + box.height, 'above the thumbs').toBeLessThanOrEqual(stick.y);
        expect(await tag.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
      }
      // Held beside Use (as when no tag fits by its object), whichever the scene chose: whole,
      // off the stick's ring, and under no other button.
      await page.evaluate(() =>
        (
          window as unknown as { __FCH__: { tag: { pin: (s: null, onUse: boolean) => void } } }
        ).__FCH__.tag.pin(null, true),
      );
      await expect(beside).toBeVisible({ timeout: 5_000 });
      await page.waitForTimeout(300);
      const held = await whole(page, 'touch-use-name');
      note(`${name}: held beside Use: ${JSON.stringify(held)}`);
      expect(held.clippedX, 'beside Use, nothing cut across').toBeLessThanOrEqual(1);
      expect(held.clippedY, 'beside Use, nothing cut down').toBeLessThanOrEqual(1);
      {
        // The ring is a circle round the idle stick; the name's nearest point keeps off it.
        const ring = (await page.getByTestId('touch-stick').boundingBox())!;
        const box = (await beside.boundingBox())!;
        const cx = ring.x + ring.width / 2;
        const cy = ring.y + ring.height / 2;
        const nx = Math.max(box.x, Math.min(cx, box.x + box.width));
        const ny = Math.max(box.y, Math.min(cy, box.y + box.height));
        const clear = Math.hypot(nx - cx, ny - cy) - ring.width / 2;
        note(`${name}: name beside Use is ${clear.toFixed(1)} px off the stick's ring`);
        expect(clear, 'off the stick ring').toBeGreaterThanOrEqual(8);
        // Never under another button (sideways it sat under Jump: the playable build's walk).
        const under = await beside.evaluate((el) => {
          const r = el.getBoundingClientRect();
          return Array.from(
            document.querySelectorAll<HTMLElement>('[data-touch-button][data-visible="true"]'),
          )
            .filter((b) => b.dataset.touchButton !== 'interact')
            .filter((b) => {
              const o = b.getBoundingClientRect();
              return o.left < r.right && r.left < o.right && o.top < r.bottom && r.top < o.bottom;
            })
            .map((b) => b.dataset.touchButton);
        });
        expect(under, 'under no other button').toEqual([]);
      }
    } finally {
      await context.close();
    }
  });
}
