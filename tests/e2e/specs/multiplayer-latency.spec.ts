import { expect, test, type Browser, type Page } from '@playwright/test';
import { dumpDiagnostics, resetDiagnostics } from '../support/diagnostics';
import { hostGame, launchPlayerBrowser, openPlayer, playersInWorld } from '../support/players';

/**
 * #159: the two-client game at 150 ms round trip, with jitter and loss on the wire below the
 * snapshot decoder (`?netsim=wire`, end-to-end builds only), so the delta and acknowledgement
 * chain (ADR 0027) is lossy and late. Each player's view of the other must converge on where
 * that player really is, before and after a reconnect.
 */
const NET = '?lag=150&jitter=20&loss=0.05&netsim=wire';

interface Position {
  x: number;
  z: number;
}

/** Where `name` is in this page's world: the local player's own view, or a remote one. */
function positionOf(page: Page, name: string): Promise<Position | null> {
  return page.evaluate((who) => {
    interface DevSession {
      mirror: {
        ids(): Iterable<number>;
        get(id: number): { player?: { displayName: string } } | undefined;
      };
      transform(id: number): { x: number; z: number } | undefined;
    }
    const session = (window as unknown as { __FCH_SESSION__?: DevSession }).__FCH_SESSION__;
    if (!session) return null;
    for (const id of session.mirror.ids()) {
      if (session.mirror.get(id)?.player?.displayName !== who) continue;
      const t = session.transform(id);
      return t ? { x: t.x, z: t.z } : null;
    }
    return null;
  }, name);
}

/** How far `name` is, on this page, from `from`. */
async function distanceFrom(page: Page, name: string, from: Position): Promise<number> {
  const p = await positionOf(page, name);
  return p ? Math.hypot(p.x - from.x, p.z - from.z) : 0;
}

/** Horizontal gap between where `mover` is on its own page and on `watcher`'s page. */
async function gap(mover: Page, watcher: Page, name: string): Promise<number> {
  const [own, seen] = await Promise.all([positionOf(mover, name), positionOf(watcher, name)]);
  if (!own || !seen) return Infinity;
  return Math.hypot(own.x - seen.x, own.z - seen.z);
}

/**
 * Walk `name` forward until its own page shows it more than a metre from where it started, then
 * let go. Holding the key for a fixed time is not enough: a page busy for seconds on a software GPU
 * (CI) handles the key-down and the key-up back to back, with no frame in between to sample it.
 * The game takes keys once the pointer is locked to its canvas: its own `pointerlockchange`
 * handler (registered first) must have run before the key goes down.
 */
async function walk(page: Page, name: string, pages: Page[]): Promise<void> {
  const from = await positionOf(page, name);
  expect(from).not.toBeNull();
  const box = await page.locator('canvas').first().boundingBox();
  if (!box) throw new Error('no game canvas');
  const locked = page.evaluate(
    () =>
      document.pointerLockElement !== null ||
      new Promise<boolean>((resolve) =>
        document.addEventListener('pointerlockchange', () => resolve(true), { once: true }),
      ),
  );
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect(await locked).toBe(true);
  await page.keyboard.down('KeyW');
  try {
    await logged(`walk ${name}`, pages, () =>
      expect.poll(() => distanceFrom(page, name, from!)).toBeGreaterThan(1),
    );
  } finally {
    await page.keyboard.up('KeyW');
  }
}

/** What a page's session holds, for the log when convergence fails (CI keeps no trace). */
function sessionState(page: Page): Promise<unknown> {
  return page.evaluate(() => {
    // Reads private fields at run time: a failure log only, so it must not need hooks in the app.
    interface Buffer {
      size: number;
      latest?: { time: number; value: { x: number; z: number } };
    }
    interface DevSession {
      mirror: {
        tick: number;
        latestTimeMs: number;
        buffers: Map<number, Buffer>;
        ids(): Iterable<number>;
        get(id: number): { player?: { displayName: string } } | undefined;
      };
      clock: { offset: number | null };
      inputs: { acked: number; unacked: { seq: number }[] };
      prediction: { current?: { x: number; z: number }; synced?: boolean } | null;
      transform(id: number): { x: number; z: number } | undefined;
      renderTime(): number | null;
      reconnecting: boolean;
    }
    const session = (window as unknown as { __FCH_SESSION__?: DevSession }).__FCH_SESSION__;
    if (!session) return null;
    const players: Record<string, unknown> = {};
    for (const id of session.mirror.ids()) {
      const name = session.mirror.get(id)?.player?.displayName;
      const buffer = session.mirror.buffers.get(id);
      if (name) {
        players[name] = {
          id,
          at: session.transform(id),
          buffered: buffer?.size,
          latest: buffer?.latest,
        };
      }
    }
    const unacked = session.inputs.unacked;
    return {
      now: performance.now(),
      tick: session.mirror.tick,
      latestTimeMs: session.mirror.latestTimeMs,
      renderTime: session.renderTime(),
      clockOffset: session.clock.offset,
      reconnecting: session.reconnecting,
      inputAck: session.inputs.acked,
      unacked: unacked.length,
      newestSeq: unacked[unacked.length - 1]?.seq,
      predicted: session.prediction?.current,
      synced: session.prediction?.synced,
      players,
    };
  });
}

/** Log every page's session, then rethrow: CI keeps no trace of a first failed attempt. */
async function logged<T>(label: string, pages: Page[], check: () => Promise<T>): Promise<T> {
  try {
    return await check();
  } catch (error) {
    const states = await Promise.all(pages.map((p) => sessionState(p).catch(String)));
    console.log(`[${label}] ${JSON.stringify(states)}`);
    throw error;
  }
}

/** Wait for `mover`'s position on `watcher`'s page to match its own; log both pages if not. */
function converges(mover: Page, watcher: Page, name: string, pages: Page[]): Promise<void> {
  return logged(`convergence ${name}`, pages, () =>
    expect.poll(() => gap(mover, watcher, name), { timeout: 10_000 }).toBeLessThan(0.25),
  );
}

function reconnecting(page: Page): Promise<boolean | null> {
  return page.evaluate(
    () =>
      (window as unknown as { __FCH_SESSION__?: { reconnecting: boolean } }).__FCH_SESSION__
        ?.reconnecting ?? null,
  );
}

/** Players' pages and extra browsers, closed after the test (a page left rendering slows others). */
const pages: Page[] = [];
const browsers: Browser[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo, { timing: true });
  await Promise.all(pages.splice(0).map((page) => page.context().close()));
  await Promise.all(browsers.splice(0).map((b) => b.close()));
});

test('two players at 150 ms with a lossy wire: movement converges, also after a reconnect', async ({
  browser,
  browserName,
  playwright,
  launchOptions,
}) => {
  test.setTimeout(120_000); // two rendering pages on a software GPU, plus a reconnect
  const ana = await openPlayer(browser, 'Ana', `/${NET}`);
  pages.push(ana);
  const code = await hostGame(ana);
  // A browser of Bo's own, so the two games do not share one GPU process (ADR 0028).
  const boBrowser = await launchPlayerBrowser({ playwright, browserName, launchOptions });
  browsers.push(boBrowser);
  const bo = await openPlayer(boBrowser, 'Bo', `/join/${code}${NET}`);
  pages.push(bo);
  await bo.getByTestId('join-submit').click();
  await expect(bo.getByTestId('lobby-player')).toHaveCount(2);
  await bo.getByTestId('lobby-ready').click();
  await expect(ana.getByTestId('lobby-start')).toBeEnabled();
  await ana.getByTestId('lobby-start').click();
  for (const page of [ana, bo]) {
    await expect(page.getByTestId('game-hud')).toBeVisible();
    await expect.poll(() => playersInWorld(page)).toEqual(['Ana', 'Bo']);
  }

  // Bo walks; Ana's view of Bo catches up with where Bo is.
  await walk(bo, 'Bo', pages);
  await converges(bo, ana, 'Bo', pages);
  // And Bo sees Ana where Ana is.
  await converges(ana, bo, 'Ana', pages);

  // Bo's connection drops and comes back: a new keyframe and roster, then the same game.
  await bo.context().setOffline(true);
  await expect.poll(() => reconnecting(bo)).toBe(true);
  await bo.waitForTimeout(1500);
  await bo.context().setOffline(false);
  await expect.poll(() => reconnecting(bo), { timeout: 20_000 }).toBe(false);
  await expect.poll(() => playersInWorld(bo)).toEqual(['Ana', 'Bo']);

  await walk(bo, 'Bo', pages);
  await converges(bo, ana, 'Bo', pages);
  await converges(ana, bo, 'Ana', pages);
});
