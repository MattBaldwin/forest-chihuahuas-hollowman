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

/**
 * Mark which message from the sim worker the page is handling, so each store write can be put
 * down to the message that made it. Test-only: it wraps the page's message listeners on workers.
 */
const markWorkerMessages = () => {
  const marks = { handling: null as string | null, batches: 0 };
  (window as unknown as { __workerMarks: typeof marks }).__workerMarks = marks;
  const add = Worker.prototype.addEventListener;
  Worker.prototype.addEventListener = function (
    this: Worker,
    type: string,
    listener: EventListenerOrEventListenerObject,
    options?: boolean | AddEventListenerOptions,
  ) {
    if (type !== 'message' || typeof listener !== 'function')
      return add.call(this, type, listener, options);
    return add.call(
      this,
      type,
      (event: Event) => {
        const kind = (event as MessageEvent<{ type?: string }>).data?.type ?? '?';
        if (kind === 'BATCH') marks.batches += 1;
        marks.handling = kind === 'BATCH' ? `BATCH ${marks.batches}` : kind;
        try {
          listener.call(this, event);
        } finally {
          marks.handling = null;
        }
      },
      options,
    );
  } as typeof Worker.prototype.addEventListener;
};

test('a stalled page stops the world after about a second, and the backlog is one write (#406)', async ({
  page,
}) => {
  await page.addInitScript(markWorkerMessages);
  await startSinglePlayer(page);
  const result = await page.evaluate(async () => {
    const store = (window as unknown as Handles).__FCH__.game;
    const marks = (
      window as unknown as { __workerMarks: { handling: string | null; batches: number } }
    ).__workerMarks;
    // Each store write, by the message being handled when it happened (null: none).
    const writes: (string | null)[] = [];
    // The world's tick in each batch, by the batch's number.
    const batchTicks: Record<number, number> = {};
    const off = store.subscribe(() => {
      writes.push(marks.handling);
      if (marks.handling?.startsWith('BATCH')) batchTicks[marks.batches] = store.getState().tick;
    });
    const before = store.getState().tick;
    // A page on a loaded machine can be held now and then before this too: count from here.
    const batchesBefore = marks.batches;
    // Three seconds with the main thread blocked: no frames, no timers, no messages.
    const until = performance.now() + 3000;
    while (performance.now() < until) {
      /* busy */
    }
    // What the worker posted during the stall is read first (a batch already on its way when the
    // page stalled among it, with fewer ticks). The page's next sign of life then brings the held
    // batch: the world's tick in it is where the world stood when the page came back. A page
    // still slow once back can be held again for a moment, and that later batch carries ticks
    // the world ran after it went on (#397 gate: counted to the last batch, 20 became 36 to 46).
    await new Promise((r) => setTimeout(r, 0));
    const queued = Math.max(batchesBefore, marks.batches);
    // On a loaded page it can take a while.
    const back = performance.now();
    while (marks.batches === queued && performance.now() - back < 3000)
      await new Promise((r) => setTimeout(r, 50));
    await new Promise((r) => setTimeout(r, 100));
    off();
    const perBatch: Record<string, number> = {};
    for (const w of writes) if (w?.startsWith('BATCH')) perBatch[w] = (perBatch[w] ?? 0) + 1;
    return {
      ticks: (batchTicks[queued + 1] ?? store.getState().tick) - before,
      writes: writes.length,
      perBatch,
    };
  });
  // 3 s at 20 ticks a second would be 60; the world stops after about one.
  expect(result.ticks).toBeLessThan(40);
  // What the worker sent while it held arrives as one batch, and the batch is one store write.
  // (What it sent before it began to hold, and what the busy page had not yet read when it
  // stalled, arrive as they were sent: how many depends on the machine's pace, so they are not
  // counted here; measured on a loaded machine, 4 to 13.)
  // A page that is still slow when it comes back can be held again for a moment, a second batch.
  const batches = Object.values(result.perBatch);
  expect(batches.length).toBeGreaterThanOrEqual(1);
  expect(batches.every((writes) => writes === 1)).toBe(true);
  note(
    `ticks ${result.ticks}; store writes after the stall ${result.writes}, of which the batch ${JSON.stringify(result.perBatch)}`,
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
