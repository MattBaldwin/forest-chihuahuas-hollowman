import { devices, expect, test, type CDPSession, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #397 follow-up 1 (the supervisor, 12-left): the guide names the near crate in view, else says
 * where its target lies. Before a spawned supply crate, backed off it: the line names the crate in
 * the picture. The camera turned away from it: within a moment the words say which way it lies,
 * or name a crate now in the picture, and the marker always names what the words name. On the
 * edge its disc shows the Search glyph (follow-up 3).
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

/** Turned to the right, the crate leaves the picture by its left edge: to the left, or behind. */
const WHERE = /(to your left|behind you)/;

async function line(page: Page): Promise<string> {
  return (
    (await page
      .getByTestId('guide-line')
      .textContent()
      .catch(() => null)) ?? ''
  );
}

/** One small look to the right: a drag on the right half of the screen. */
async function turn(page: Page, cdp: CDPSession): Promise<void> {
  const size = page.viewportSize()!;
  const x0 = size.width * 0.72;
  const y0 = size.height * 0.35;
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: x0, y: y0, id: 2 }],
  });
  for (let i = 1; i <= 3; i++)
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x0 + i * 10, y: y0, id: 2 }],
    });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

for (const [way, device] of [
  ['upright', 'iPhone 13'],
  ['sideways', 'iPhone 13 landscape'],
] as const)
  test(`${way}: the guide names the crate in view, else says where it lies (#397 follow-up 1)`, async ({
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
      const cdp = await context.newCDPSession(page);
      // Back away from the crate, still facing it: past the walk step, out of reach.
      const box = await page.getByTestId('touch-stick').boundingBox();
      const sx = box!.x + box!.width / 2;
      const sy = box!.y + box!.height / 2;
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: sx, y: sy, id: 1 }],
      });
      for (let i = 1; i <= 6; i++)
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: sx, y: sy + i * 10, id: 1 }],
        });
      await page.waitForTimeout(2500);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect.poll(() => line(page), { timeout: 20_000 }).toMatch(/search it/);
      await page.waitForTimeout(1000);
      const first = await line(page);
      note(`${way}: facing the crate: "${first}"`);
      expect(first, 'the crate in the picture is the one named').toMatch(
        /Go to the supply crate to search it/,
      );
      // Turn away in small looks until the words change (a half turn is at most ~40 looks).
      let now = first;
      const seen: string[] = [first];
      for (let i = 0; i < 60 && now === first; i++) {
        await turn(page, cdp);
        await page.waitForTimeout(120);
        now = await line(page);
        if (now !== seen[seen.length - 1]) seen.push(now);
      }
      // Give the words their moment, then read them.
      await page.waitForTimeout(900);
      now = await line(page);
      note(`${way}: words seen turning: ${JSON.stringify([...seen, now])}`);
      // #397 follow-up 3: on the edge the gold disc shows what Use will do there (Search), its
      // arrow built as every other's; never an empty circle with a shaft through it.
      const edge = page.locator('[data-ping-type="status.guide"][data-edge="true"]');
      await expect(edge).toHaveCount(1, { timeout: 5_000 });
      const disc = await edge.evaluate((el) => {
        const shown = Array.from(el.querySelectorAll<SVGElement>('svg')).filter((svg) => {
          const r = svg.getBoundingClientRect();
          return r.width > 0 && r.height > 0;
        });
        return shown.map((svg) => svg.dataset.glyphName ?? 'pin');
      });
      note(`${way}: the edge disc shows ${JSON.stringify(disc)}`);
      expect(disc, 'the edge disc shows the Search glyph alone').toEqual(['search']);
      const named = /Go to the (.+?) to search it/.exec(now)?.[1] ?? '';
      expect(
        WHERE.test(now) || (named !== '' && named !== 'supply crate'),
        `after turning away: "${now}" says where, or names another crate`,
      ).toBe(true);
    } finally {
      await context.close();
    }
  });
