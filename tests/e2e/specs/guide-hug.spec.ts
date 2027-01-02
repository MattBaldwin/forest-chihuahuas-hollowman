import { devices, expect, test } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #393 review: upright, a guide card on two lines left its right third empty. It ends at its
 * widest line, and its words start where they did. #397 blind review: one rule both ways up: at
 * the HUD's left margin, as wide as its words, under the top cards, covering none of them.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

for (const [way, device] of [
  ['upright', 'iPhone 13'],
  ['sideways', 'iPhone 13 landscape'],
] as const)
  test(`${way}, the guide card at the left hugs its words, under the cards (#393, #397)`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const { defaultBrowserType: _b, ...dev } = devices[device];
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      await page.goto('/?guide=1');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      const card = page.getByTestId('guide-line');
      await expect(card).toBeVisible({ timeout: 90_000 });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(500);
      const seen = await card.evaluate((el) => {
        const text = el.querySelector('span:last-of-type') as HTMLElement;
        const range = document.createRange();
        range.selectNodeContents(text);
        const lines = new Map<number, [number, number]>();
        for (const q of Array.from(range.getClientRects())) {
          const k = Math.round(q.top);
          const l = lines.get(k);
          lines.set(k, l ? [Math.min(l[0], q.left), Math.max(l[1], q.right)] : [q.left, q.right]);
        }
        const r = el.getBoundingClientRect();
        const right = Math.max(...Array.from(lines.values(), ([, b]) => b));
        const covered = Array.from(
          document.querySelectorAll<HTMLElement>('[data-keep-clear], [data-touch-button]'),
        )
          .filter((o) => o !== el && !el.contains(o) && Number(getComputedStyle(o).opacity) > 0)
          .map((o) => o.getBoundingClientRect())
          .filter(
            (o) =>
              o.width > 0 &&
              o.left < r.right &&
              o.right > r.left &&
              o.top < r.bottom &&
              o.bottom > r.top,
          )
          .map((o) => `${Math.round(o.left)},${Math.round(o.top)}`);
        return {
          top: r.top,
          covered,
          lines: lines.size,
          spare: r.right - right - parseFloat(getComputedStyle(el).paddingRight),
          left: r.left,
          textLeft: text.getBoundingClientRect().left,
          text: text.textContent,
        };
      });
      note(JSON.stringify(seen));
      if (way === 'upright') expect(seen.lines, `"${seen.text}" on two lines upright`).toBe(2);
      expect(seen.spare, 'the card ends at its widest line').toBeLessThanOrEqual(4);
      expect(seen.left, "at the HUD's left margin").toBeLessThan(30);
      expect(seen.covered, 'over no card or button').toEqual([]);
      // Sideways at the top while nothing is above it (#397: the faded health card held it down).
      // The health card shows as the game starts and fades; the card rises once it has gone,
      // which a busy machine can take longer than the half second above to show.
      if (way === 'sideways')
        await expect
          .poll(() => card.evaluate((el) => el.getBoundingClientRect().top), {
            message: 'at the top, sideways',
            timeout: 10_000,
          })
          .toBeLessThan(40);
      // One line ends at its words too (#397 blind review, rule 6: 36 image px of side space on
      // the left, 72-76 on the right). The card is refitted on a resize, as on new words.
      const one = await card.evaluate(async (el) => {
        const text = el.querySelector('span:last-of-type') as HTMLElement;
        text.textContent = 'Gather 3 wood from deadfall';
        dispatchEvent(new Event('resize'));
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const range = document.createRange();
        range.selectNodeContents(text);
        const rects = Array.from(range.getClientRects()).filter((q) => q.width > 0);
        const r = el.getBoundingClientRect();
        const mark = el.querySelector('span') as HTMLElement;
        return {
          lines: new Set(rects.map((q) => Math.round(q.top))).size,
          spare:
            r.right -
            Math.max(...rects.map((q) => q.right)) -
            parseFloat(getComputedStyle(el).paddingRight),
          leftRoom: mark.getBoundingClientRect().left - r.left,
          rightRoom: r.right - Math.max(...rects.map((q) => q.right)),
        };
      });
      note(JSON.stringify(one));
      expect(one.lines, 'a short line stays one line').toBe(1);
      expect(one.spare, 'the one-line card ends at its words').toBeLessThanOrEqual(4);
      expect(Math.abs(one.rightRoom - one.leftRoom), 'even side space').toBeLessThanOrEqual(4);
    } finally {
      await context.close();
    }
  });
