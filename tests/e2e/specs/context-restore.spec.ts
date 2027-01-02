import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, resetDiagnostics } from '../support/diagnostics';
import { openPlayer } from '../support/players';

const opened: Page[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo); // before closing: a failure prints what each browser was doing
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
});

/** Mean brightness (0–255) of the lower part of the view, mostly the forest floor. */
async function floorBrightness(page: Page): Promise<number> {
  const canvas = page.locator('canvas').first();
  const box = (await canvas.boundingBox())!;
  const png = await page.screenshot({
    clip: { x: box.x, y: box.y + box.height * 0.7, width: box.width, height: box.height * 0.3 },
  });
  return page.evaluate(async (base64) => {
    const blob = await (await fetch(`data:image/png;base64,${base64}`)).blob();
    const bitmap = await createImageBitmap(blob);
    const c = new OffscreenCanvas(bitmap.width, bitmap.height);
    const ctx = c.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0);
    const { data } = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += (data[i]! + data[i + 1]! + data[i + 2]!) / 3;
    return sum / (data.length / 4);
  }, png.toString('base64'));
}

interface Billboard {
  coverage: number;
  luma: number;
}

/** How much of each far-tree billboard is drawn, read back from the GPU (`__FCH_IMPOSTORS__`). */
function billboards(page: Page): Promise<Billboard[]> {
  return page.evaluate(() =>
    (window as unknown as { __FCH_IMPOSTORS__: () => Billboard[] }).__FCH_IMPOSTORS__(),
  );
}

/**
 * Every far-tree billboard shows a tree: part of it kept by the alpha test, and lit. One lost
 * with the context reads as empty (nothing kept) or as a black card (everything kept, unlit).
 */
async function expectBillboardsDrawn(page: Page, label: string): Promise<void> {
  // The bark and card pixels come back from the texture worker first, then the bake runs.
  await expect
    .poll(async () => {
      const all = await billboards(page);
      return (
        all.length > 0 && all.every((b) => b.coverage > 0.01 && b.coverage < 0.9 && b.luma > 0.5)
      );
    })
    .toBe(true);
  const all = await billboards(page);
  console.info(
    `[context] ${label}: billboards ${all.map((b) => `${(b.coverage * 100).toFixed(0)}%/${b.luma.toFixed(0)}`).join(' ')}`,
  );
}

/** Wait for `n` rendered frames. */
const frames = (page: Page, n: number) =>
  page.evaluate(
    (count) =>
      new Promise<void>((resolve) => {
        let left = count;
        const tick = () => (--left <= 0 ? resolve() : requestAnimationFrame(tick));
        requestAnimationFrame(tick);
      }),
    n,
  );

/**
 * #161: the procedural textures (forest floor, bark, stone, foliage cards) free their pixels
 * after the first upload. When the browser loses and restores the WebGL context, three.js uploads
 * every texture again, so the game must give them their pixels back, or the forest floor and the
 * trees draw black.
 */
test('the forest keeps its textures and far trees after the WebGL context is lost in play', async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const page = await openPlayer(browser, 'Restore');
  opened.push(page);
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
  // Hold the lights still (#28): the campfire that lights the floor in view, whose flicker alone
  // swings it by a third, pinned to one moment (the same after the restore), and any scripted
  // players' flashlights off (none since #261 unless asked), whose beams would sweep the strip. The local
  // flashlight off too (off by day from the start since #397; F if it is on), and let its hold
  // pose ease out.
  await page.evaluate(() => Object.assign(window, { __FCH_STEADY_LIGHTS__: true }));
  const lit = await page.evaluate(() => {
    const s = (
      window as unknown as {
        __FCH_SESSION__: {
          welcome?: { entityId: number };
          mirror: { get(id: number): { player?: { light?: { on: boolean } } } | undefined };
        };
      }
    ).__FCH_SESSION__;
    const id = s.welcome?.entityId;
    return id !== undefined && s.mirror.get(id)?.player?.light?.on === true;
  });
  if (lit) await page.keyboard.press('KeyF');
  await page.waitForTimeout(1500);
  await frames(page, 5);
  const before = await floorBrightness(page);
  await expectBillboardsDrawn(page, 'before the loss');

  await page.evaluate(() => {
    const gl = document.querySelector('canvas')!.getContext('webgl2')!;
    const lose = gl.getExtension('WEBGL_lose_context')!;
    Object.assign(window, { __FCH_LOSE__: lose });
    lose.loseContext();
  });
  await page.waitForTimeout(500);
  await page.evaluate(() =>
    (window as unknown as { __FCH_LOSE__: WEBGL_lose_context }).__FCH_LOSE__.restoreContext(),
  );
  // The texture worker answers, the textures upload again, frames resume.
  await page.waitForTimeout(3000);
  await frames(page, 5);
  const after = await floorBrightness(page);
  // The far trees' billboards are render targets, which the restore empties: baked again (#177).
  await expectBillboardsDrawn(page, 'after the restore');

  console.info(`[context] floor brightness ${before.toFixed(1)} before, ${after.toFixed(1)} after`);
  expect(before).toBeGreaterThan(3); // the view is not black to begin with
  expect(after).toBeGreaterThan(before * 0.75);
});

/** The game scene's load marks (`apps/client/src/engine/perf/load-marks.ts`), in order. */
const LOAD_MARKS = [
  'load-start',
  'connected',
  'sim-ready',
  'worldgen',
  'scenery',
  'assets',
  'loaded',
  'first-frame',
] as const;

/**
 * Lose the WebGL context the moment the game load reaches `fch:game:<mark>` (synchronously, inside
 * the `performance.mark` call, so the load's next statement already runs on a lost context), and
 * restore it `restoreAfterMs` later (never, when null). Only the first time the mark is reached.
 */
function loseContextAtMark(page: Page, mark: string, restoreAfterMs: number | null) {
  return page.evaluate(
    ({ name, after }) => {
      const gl = document.querySelector('canvas')!.getContext('webgl2')!;
      const lose = gl.getExtension('WEBGL_lose_context')!;
      Object.assign(window, { __FCH_LOSE__: lose });
      const mark = performance.mark.bind(performance);
      let done = false;
      performance.mark = ((markName: string, options?: PerformanceMarkOptions) => {
        const entry = mark(markName, options);
        if (!done && markName === name) {
          done = true;
          lose.loseContext();
          if (after !== null) setTimeout(() => lose.restoreContext(), after);
        }
        return entry;
      }) as typeof performance.mark;
    },
    { name: `fch:game:${mark}`, after: restoreAfterMs },
  );
}

/**
 * #177: phones lose the WebGL context while the game loads (the tab goes to the background, GPU
 * memory runs short). The load must wait for the context to come back at any point and still
 * reach the HUD, instead of throwing while it builds the post stack and leaving the player
 * stuck.
 */
for (const mark of LOAD_MARKS) {
  test(`the game reaches the HUD when the WebGL context is lost at fch:game:${mark}`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const page = await openPlayer(browser, `Lost-${mark}`);
    opened.push(page);
    await loseContextAtMark(page, mark, 1500);
    await page.getByTestId('menu-single-player').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('menu-notice')).toHaveCount(0);
    // The context comes back (a loss at the last marks lands after the HUD), and frames draw
    // with the forest's textures (#161).
    await expect
      .poll(() =>
        page.evaluate(() =>
          document.querySelector('canvas')!.getContext('webgl2')!.isContextLost(),
        ),
      )
      .toBe(false);
    await page.waitForTimeout(3000);
    await frames(page, 5);
    expect(await floorBrightness(page)).toBeGreaterThan(3);
    await expectBillboardsDrawn(page, `lost at ${mark}`);
  });
}

test('a context that does not come back ends the load in the error message, and Play retries', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const page = await openPlayer(browser, 'Unrestored');
  opened.push(page);
  await page.evaluate(() => Object.assign(window, { __FCH_CONTEXT_TIMEOUT_MS__: 2000 }));
  await loseContextAtMark(page, 'worldgen', null);
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('menu-notice')).toContainText('graphics device', {
    timeout: 60_000,
  });
  await expect(page.getByTestId('game-hud')).toHaveCount(0);

  // The browser gives the context back; the player presses Play again.
  await page.evaluate(() =>
    (window as unknown as { __FCH_LOSE__: WEBGL_lose_context }).__FCH_LOSE__.restoreContext(),
  );
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
});
