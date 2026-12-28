import { expect, test, type Page } from '@playwright/test';
import { note } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * The in-game HUD does not render again with every snapshot (#412: each render re-drew every
 * carved card; the health and stamina card renders on its own). Counted through the debug handle.
 */
interface Handles {
  __FCH__: {
    hudRenders: () => number;
    game: {
      setState: (s: object) => void;
      getState: () => {
        entities: Record<string, { player?: { stamina?: number } }>;
        localEntityId: string;
      };
    };
  };
}

const renders = (page: Page) =>
  page.evaluate(() => (window as unknown as Handles).__FCH__.hudRenders());

test('the HUD renders only when what it shows changes, not with each snapshot (#412)', async ({
  page,
}) => {
  test.setTimeout(180_000);
  await page.goto('/?kit=1');
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('loading-screen')).toBeHidden({ timeout: 90_000 });
  await page.waitForTimeout(2000);

  // Standing still: snapshots keep coming (20 a second), nothing on the HUD changes.
  const idle0 = await renders(page);
  await page.waitForTimeout(4000);
  const idle = (await renders(page)) - idle0;

  // Stamina changing with each snapshot, as while it comes back: 40 new values, written into the
  // game's own store the way a snapshot writes them, one a frame.
  // The sim held first (#410's background pause), so no snapshot writes full stamina back
  // between these.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.waitForTimeout(500);
  const written = await page.evaluate(async () => {
    const game = (window as unknown as Handles).__FCH__.game;
    const id = game.getState().localEntityId;
    let n = 0;
    // The card shows from the first lowered value on; then each new value only moves its bar.
    const first = game.getState();
    const meFirst = first.entities[id];
    if (meFirst?.player)
      game.setState({
        entities: {
          ...first.entities,
          [id]: { ...meFirst, player: { ...meFirst.player, stamina: 30 } },
        },
      });
    await new Promise((r) => setTimeout(r, 300));
    (window as unknown as { __regen0: number }).__regen0 = (
      window as unknown as Handles
    ).__FCH__.hudRenders();
    for (let i = 0; i < 40; i++) {
      const s = game.getState();
      const me = s.entities[id];
      if (!me?.player) break;
      game.setState({
        entities: { ...s.entities, [id]: { ...me, player: { ...me.player, stamina: 40 + i } } },
      });
      n += 1;
      await new Promise((r) => requestAnimationFrame(() => r(null)));
    }
    return n;
  });
  const regen =
    (await renders(page)) -
    (await page.evaluate(() => (window as unknown as { __regen0: number }).__regen0));
  note(`idle 4 s: ${idle} renders; ${written} stamina values: ${regen} renders`);

  expect(written, 'stamina written each frame').toBe(40);
  expect(idle, 'idle: next to no renders').toBeLessThanOrEqual(4);
  expect(regen, 'stamina coming back: next to no renders').toBeLessThanOrEqual(2);
});
