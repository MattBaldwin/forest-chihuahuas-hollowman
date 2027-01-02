import { devices, expect, test, type CDPSession, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #397 follow-up (the supervisor, playing upright on Low): as the search step's words changed
 * from "Go to the backpack to search it" to "Search the backpack: press Search", the last word
 * hung out past the card's right edge for a picture or more. The card is sized with its words in
 * the same frame: in no frame does a line of the guide's text end past the card.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface Sample {
  readonly text: string;
  readonly over: number;
  readonly width: string;
}

/** From now on, each frame: the guide's words and how far its longest line ends past the card. */
async function watchFit(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as { __fit: Sample[] };
    w.__fit = [];
    const frame = () => {
      const el = document.querySelector<HTMLElement>('[data-testid="guide-line"]');
      const text = el?.querySelector<HTMLElement>('span:last-of-type');
      if (el && text) {
        const range = document.createRange();
        range.selectNodeContents(text);
        const rects = Array.from(range.getClientRects()).filter((q) => q.width > 0);
        if (rects.length > 0) {
          const card = el.getBoundingClientRect();
          w.__fit.push({
            text: text.textContent ?? '',
            over: Math.max(...rects.map((q) => q.right)) - card.right,
            width: el.style.width,
          });
        }
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

async function stick(page: Page, cdp: CDPSession, dy: number, ms: number): Promise<void> {
  const box = await page.getByTestId('touch-stick').boundingBox();
  const sx = box!.x + box!.width / 2;
  const sy = box!.y + box!.height / 2;
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: sx, y, id: 1 }],
    });
  await touch('touchStart', sy);
  for (let i = 1; i <= 6; i++) await touch('touchMove', sy + (i * dy) / 6);
  await page.waitForTimeout(ms);
  await touch('touchEnd', sy);
}

for (const [way, device] of [
  ['upright', 'iPhone 13'],
  ['sideways', 'iPhone 13 landscape'],
] as const)
  test(`${way}: the guide's words never leave its card as they change (#397 follow-up)`, async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const { defaultBrowserType: _b, ...dev } = devices[device];
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      await page.goto('/?kit=1&guide=1&spawn=container.supply-crate');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-controls')).toBeVisible({ timeout: 90_000 });
      await expect(page.getByTestId('loading-screen')).toBeHidden({ timeout: 90_000 });
      await page.evaluate(() => document.fonts.ready);
      await watchFit(page);
      const cdp = await context.newCDPSession(page);
      // Away from the crate and back, twice: the search step's words go from "Go to the … to
      // search it" (out of reach) to "Search the …: press Search" (at hand) and back.
      for (let i = 0; i < 2; i++) {
        await stick(page, cdp, 60, 2500);
        await page.waitForTimeout(400);
        await stick(page, cdp, -60, 2300);
        await page.waitForTimeout(600);
      }
      const seen = await page.evaluate(() => (window as unknown as { __fit: Sample[] }).__fit);
      const texts = [...new Set(seen.map((s) => s.text))];
      const out = seen.filter((s) => s.over > 0.5);
      note(`${way}: ${seen.length} frames, words: ${JSON.stringify(texts)}`);
      note(`${way}: out of the card: ${JSON.stringify(out.slice(0, 6))} (${out.length} frames)`);
      expect(
        texts.some((t) => /to search it/.test(t)) && texts.some((t) => /press Search/.test(t)),
        'the words changed both ways',
      ).toBe(true);
      expect(out, 'frames where a line of the guide ends past its card').toEqual([]);
      // The iPhone case forced: the card left narrow for lines that do not re-wrap (WebKit kept
      // balanced lines laid out for the old width). Within two frames it holds its words again.
      const forced = await page.getByTestId('guide-line').evaluate(async (el) => {
        const text = el.querySelector<HTMLElement>('span:last-of-type')!;
        text.style.whiteSpace = 'nowrap';
        el.style.width = '150px';
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
        const range = document.createRange();
        range.selectNodeContents(text);
        const rects = Array.from(range.getClientRects()).filter((q) => q.width > 0);
        const over = Math.max(...rects.map((q) => q.right)) - el.getBoundingClientRect().right;
        text.style.whiteSpace = '';
        return { over, width: el.style.width, text: text.textContent };
      });
      note(`${way}: forced narrow card: ${JSON.stringify(forced)}`);
      expect(forced.over, 'words left outside a card narrowed for other lines').toBeLessThanOrEqual(
        0.5,
      );
    } finally {
      await context.close();
    }
  });
