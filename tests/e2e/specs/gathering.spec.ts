import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { watchAppearance } from '../support/appearance';
import { acceptContentWarning } from '../support/players';

/**
 * #34: resource nodes and the generic interaction channel, end to end in single player. The
 * test launch `?kit=1&spawn=<node>` starts the player in front of the nearest node of that kind;
 * pressing E (or tapping the prompt) sends an intent, the sim channels it, and the yield comes
 * back as inventory events.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface GameHandles {
  __FCH__: {
    game: {
      getState(): {
        inventory: { slots: ({ itemId: string; count: number } | null)[] } | null;
      };
    };
  };
}

/** How many of `itemId` the authority last reported in the pack. */
const countOf = (page: Page, itemId: string) =>
  page.evaluate((id) => {
    const s = (window as unknown as GameHandles).__FCH__.game.getState();
    return (s.inventory?.slots ?? []).reduce((n, x) => n + (x?.itemId === id ? x.count : 0), 0);
  }, itemId);

/**
 * The game takes keys once the pointer is locked to its canvas: click the canvas away from the
 * prompt, then wait for the game itself to say so (its "click to look around" hint goes).
 * `document.pointerLockElement` changes before the game's `pointerlockchange` handler runs, so a
 * key pressed on that alone can arrive while the game still thinks it is unlocked.
 */
async function lockPointer(page: Page): Promise<void> {
  const box = await page.locator('canvas').first().boundingBox();
  if (!box) throw new Error('no game canvas');
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.25);
  await expect(page.getByTestId('lock-hint')).toHaveCount(0);
  note('pointer locked');
}

async function startBeside(page: Page, node: string): Promise<void> {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto(`/?kit=1&spawn=${node}`);
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('interact-prompt')).toBeVisible();
  note(`in game beside ${node}`);
}

test('single player: gather a deadfall pile with the key', async ({ page }) => {
  await startBeside(page, 'resource-node.deadfall-pile');
  await expect(page.getByTestId('interact-prompt')).toContainText('Deadfall');
  const before = (await countOf(page, 'item.stick')) + (await countOf(page, 'item.wood'));

  await lockPointer(page);
  // The ring can come and go while the press itself is still being delivered (#234).
  const ringShown = await watchAppearance(page, 'interact-progress');
  await page.keyboard.press('KeyE');
  await ringShown();
  note('channelling');
  await expect
    .poll(async () => (await countOf(page, 'item.stick')) + (await countOf(page, 'item.wood')))
    .toBeGreaterThan(before);
  // The ring goes when the channel ends. (The "+N" notice is too short-lived to assert after the
  // inventory poll on a slow machine; its text is unit-tested.)
  await expect(page.getByTestId('interact-progress')).toHaveCount(0);
});

test('single player: a log needs a chopping tool; equipped, it chops', async ({ page }) => {
  await startBeside(page, 'resource-node.fallen-hardwood');
  const prompt = page.getByTestId('interact-prompt');
  await expect(prompt).toHaveAttribute('data-blocked', 'true');

  // Tapping the prompt (touch path) says why instead of sending an intent the sim would refuse.
  await prompt.click();
  await expect(page.getByTestId('interact-notice')).toContainText(/axe or maul/i);
  await expect(page.getByTestId('interact-progress')).toHaveCount(0);

  // Equip the maul from the pack (keyboard: focus it, press E), then close.
  await page.keyboard.press('KeyI');
  await expect(page.getByTestId('inventory')).toBeVisible();
  const slot = await page.evaluate(() => {
    const s = (window as unknown as GameHandles).__FCH__.game.getState();
    return (s.inventory?.slots ?? []).findIndex((x) => x?.itemId === 'item.splitting-maul');
  });
  await page.getByTestId(`inv-${slot}`).focus();
  await page.keyboard.press('e');
  await expect(page.getByTestId('equip-MAIN_HAND')).toHaveAttribute(
    'data-item',
    'item.splitting-maul',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('inventory')).toHaveCount(0);

  await expect(prompt).toHaveAttribute('data-blocked', 'false');
  const before = await countOf(page, 'item.wood');
  const ringShown = await watchAppearance(page, 'interact-progress');
  await prompt.click();
  await ringShown();
  await expect.poll(() => countOf(page, 'item.wood')).toBeGreaterThan(before);
});
