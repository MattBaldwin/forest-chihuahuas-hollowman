import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #406: single player stops while the page is away. Hidden, the world holds still, and coming
 * back it waits a breath before it moves. A main thread that stalls while visible stops the world
 * after about a second, and what the worker sent meanwhile reaches the store as one write.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface Handles {
  __FCH__: {
    game: {
      getState(): { tick: number; paused: boolean };
      subscribe(listener: () => void): () => void;
    };
  };
}

const game = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Handles).__FCH__.game.getState();
    return { tick: s.tick, paused: s.paused };
  });

/** Make the page hidden or visible, as switching away from the tab or app does. */
const setVisibility = (page: Page, state: 'hidden' | 'visible') =>
  page.evaluate((v) => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => v });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => v === 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  }, state);

async function startSinglePlayer(page: Page) {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto('/');
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  await expect.poll(async () => (await game(page)).tick).toBeGreaterThan(5);
}

test('hidden, single player holds still; back, it waits a breath and goes on (#406)', async ({
  page,
}) => {
  await startSinglePlayer(page);
  await setVisibility(page, 'hidden');
  await expect.poll(async () => (await game(page)).paused).toBe(true);
  const hiddenAt = (await game(page)).tick;
  await page.waitForTimeout(3000);
  expect((await game(page)).tick - hiddenAt).toBeLessThanOrEqual(1);
  note('held still while hidden');

  await setVisibility(page, 'visible');
  // The breath: still for a moment...
  await page.waitForTimeout(400);
  expect((await game(page)).paused).toBe(true);
  expect((await game(page)).tick - hiddenAt).toBeLessThanOrEqual(1);
  // ...then the world goes on.
  await expect.poll(async () => (await game(page)).paused, { timeout: 3000 }).toBe(false);
  await expect.poll(async () => (await game(page)).tick).toBeGreaterThan(hiddenAt + 5);
  note('going on after the breath');
});

test('a stalled page stops the world after about a second, and the backlog is one write (#406)', async ({
  page,
}) => {
  await startSinglePlayer(page);
  const result = await page.evaluate(async () => {
    const store = (window as unknown as Handles).__FCH__.game;
    const writes: number[] = [];
    // The page's pace first: the worker waits twice its slowest recent gap (at least 100 ms, at
    // most 500) before it holds, so a slow page is not held frame by frame.
    const frames: number[] = [];
    await new Promise<void>((done) => {
      let prev: number | null = null;
      const f = (t: number) => {
        if (prev !== null) frames.push(t - prev);
        prev = t;
        if (frames.length < 12) requestAnimationFrame(f);
        else done();
      };
      requestAnimationFrame(f);
    });
    const off = store.subscribe(() => writes.push(performance.now()));
    const before = store.getState().tick;
    // Three seconds with the main thread blocked: no frames, no timers, no messages.
    const until = performance.now() + 3000;
    while (performance.now() < until) {
      /* busy */
    }
    const end = performance.now();
    await new Promise((r) => setTimeout(r, 400));
    off();
    return {
      ticks: store.getState().tick - before,
      // Store writes in the first 30 ms after the first one: the held backlog arrives as one,
      // with at most the couple of snapshots sent before the worker began to hold.
      burst: writes.filter((t) => t - (writes[0] ?? end) < 30).length,
      after: writes.map((t) => Math.round(t - end)),
      holdAfter: Math.min(500, Math.max(100, 2 * Math.max(50, ...frames.slice(-8)))),
    };
  });
  // 3 s at 20 ticks a second would be 60; the world stops after about one.
  expect(result.ticks).toBeLessThan(40);
  // The snapshots sent before the worker began to hold (one each 50 ms), then the one batch.
  expect(result.burst).toBeLessThanOrEqual(Math.ceil(result.holdAfter / 50) + 1);
  note(
    `ticks ${result.ticks}; held after ~${Math.round(result.holdAfter)} ms; writes right after: ${result.burst}; at ${JSON.stringify(result.after)}`,
  );
});

test('the open menu holds single player still; closing it lets the world go on (#406)', async ({
  page,
}) => {
  await startSinglePlayer(page);
  await page.getByTestId('menu').click();
  await expect(page.getByTestId('game-menu')).toBeVisible();
  await expect.poll(async () => (await game(page)).paused).toBe(true);
  const openAt = (await game(page)).tick;
  await page.waitForTimeout(1500);
  expect((await game(page)).tick - openAt).toBeLessThanOrEqual(1);
  note('held still with the menu open');

  // Away and back with the menu still open: coming back does not lift the menu's pause.
  await setVisibility(page, 'hidden');
  await setVisibility(page, 'visible');
  await page.waitForTimeout(1500);
  expect((await game(page)).paused).toBe(true);
  expect((await game(page)).tick - openAt).toBeLessThanOrEqual(1);
  note('still held after the page came back');

  await page.keyboard.press('Escape');
  await expect(page.getByTestId('game-menu')).toBeHidden();
  await expect.poll(async () => (await game(page)).paused, { timeout: 3000 }).toBe(false);
  await expect.poll(async () => (await game(page)).tick).toBeGreaterThan(openAt + 5);
  note('going on once the menu is closed');
});
