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

/** Holds the stick pushed `dx`, `dy` px from its middle for `ms` (dy > 0 back, < 0 forward). */
async function stick(page: Page, cdp: CDPSession, dy: number, ms: number, dx = 0): Promise<void> {
  const box = await page.getByTestId('touch-stick').boundingBox();
  const sx = box!.x + box!.width / 2;
  const sy = box!.y + box!.height / 2;
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', k: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: sx + k * dx, y: sy + k * dy, id: 1 }],
    });
  await touch('touchStart', 0);
  for (let i = 1; i <= 6; i++) await touch('touchMove', i / 6);
  await page.waitForTimeout(ms);
  await touch('touchEnd', 0);
}

/** The guide's words now. */
const guideWords = (page: Page) =>
  page
    .getByTestId('guide-line')
    .evaluate((el) => el.querySelector('span:last-of-type')?.textContent ?? '')
    .catch(() => '');

/**
 * Where the guide's pin on the crate stands across the screen, -0.5 (left edge) to 0.5 (right),
 * or null with no pin in the picture (the edge disc or none).
 */
const pinAt = (page: Page) =>
  page.evaluate(() => {
    const marks = Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid="status-markers"] > *'),
    );
    for (const m of marks) {
      if (m.dataset.form === 'side' || !/supply crate/i.test(m.textContent ?? '')) continue;
      const r = m.getBoundingClientRect();
      if (r.width === 0 || getComputedStyle(m).visibility === 'hidden') continue;
      return (r.left + r.width / 2) / window.innerWidth - 0.5;
    }
    return null;
  });

/**
 * Walks in short steps until the guide's words match `want`, at most `most` steps. Going to the
 * crate it steers by its pin while the pin is in the picture (toward the side it stands on),
 * else by the guide's own where-words (behind you: back; to your left or right: sideways). A fixed walk back came up short: after the walk away the camera swings
 * round behind the player's heading, so "forward" led further off (the supervisor's gate,
 * upright; here too, "Go to the supply crate behind you").
 */
async function walkUntil(
  page: Page,
  cdp: CDPSession,
  want: RegExp,
  way: string,
  steer: boolean,
  most = 16,
): Promise<boolean> {
  for (let i = 0; i < most; i++) {
    const words = await guideWords(page);
    if (want.test(words)) return true;
    const pin = steer ? await pinAt(page) : null;
    if (!steer) await stick(page, cdp, 60, 350);
    else if (pin !== null && pin < -0.15) await stick(page, cdp, -40, 350, -40);
    else if (pin !== null && pin > 0.15) await stick(page, cdp, -40, 350, 40);
    else if (pin !== null) await stick(page, cdp, -60, 350);
    else if (/behind you/.test(words)) await stick(page, cdp, 60, 350);
    else if (/to your left/.test(words)) await stick(page, cdp, 0, 350, -60);
    else if (/to your right/.test(words)) await stick(page, cdp, 0, 350, 60);
    else await stick(page, cdp, -60, 350);
    await page.waitForTimeout(250);
  }
  const ok = want.test(await guideWords(page));
  if (!ok) note(`${way}: never ${want}; the guide says "${await guideWords(page)}"`);
  return ok;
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
      // search it" (out of reach) to "Search the …: press Search" (at hand) and back. Each leg
      // walks until the words say so (at most about 8 s), then a little further.
      for (let i = 0; i < 2; i++) {
        await walkUntil(page, cdp, /to search it/, way, false);
        await stick(page, cdp, 60, 500);
        await page.waitForTimeout(400);
        await walkUntil(page, cdp, /press Search/, way, true);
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
