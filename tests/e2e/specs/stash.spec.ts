import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #38: the shared camp stash. The test launch `?kit=1&spawn=stash` starts single player beside
 * the stash with the test kit. Opening it is an interaction; every deposit and withdrawal is an
 * intent the authority applies, and the screen shows only what comes back. (Two players sharing
 * one stash through the server is covered in `apps/server/tests/game-room.test.ts`.)
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

type Slots = ({ itemId: string; count: number } | null)[];
interface GameHandles {
  __FCH__: {
    game: {
      getState(): {
        tick: number;
        paused: boolean;
        inventory: { slots: Slots } | null;
        stash: { inventory: { slots: Slots } } | null;
      };
    };
  };
}

const state = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as GameHandles).__FCH__.game.getState();
    return {
      tick: s.tick,
      paused: s.paused,
      pack: s.inventory?.slots ?? [],
      stash: s.stash?.inventory.slots ?? [],
    };
  });

const count = (slots: Slots, itemId: string) =>
  slots.reduce((n, s) => n + (s?.itemId === itemId ? s.count : 0), 0);
const slotOf = (slots: Slots, itemId: string) => slots.findIndex((s) => s?.itemId === itemId);

/** Start single player beside the stash with the test kit, and wait for the stash prompt. */
async function atTheStash(page: Page, tap = false): Promise<void> {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto('/?kit=1&spawn=stash');
  await acceptContentWarning(page);
  const start = page.getByTestId('menu-single-player');
  await (tap ? start.tap() : start.click());
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect
    .poll(async () => (await state(page)).pack.filter(Boolean).length)
    .toBeGreaterThan(10);
  // On its tag, or (touch) on Use when no spot close to it is clear (#296 rounds 4 and 6).
  await expect(
    page.getByTestId('interact-prompt').or(page.getByTestId('touch-use-name')).first(),
  ).toContainText('Camp stash');
  note('beside the stash with the test kit');
}

/** Drag with the mouse in small steps (pointer events, as a player's hand would). */
async function drag(page: Page, from: string, to: string): Promise<void> {
  const a = (await page.getByTestId(from).boundingBox())!;
  const b = (await page.getByTestId(to).boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 6, { steps: 3 });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
  await page.mouse.up();
}

test('single player: open the stash, store by drag, take back by key; closing resumes', async ({
  page,
}) => {
  await atTheStash(page);
  await page.getByTestId('interact-prompt').click();
  const screen = page.getByTestId('inventory');
  await expect(page.getByTestId('stash-grid')).toBeVisible();
  await expect(page.getByTestId('paper-doll')).toHaveCount(0);
  await expect(page.getByTestId('inventory-status')).toHaveAttribute('data-mode', 'paused');
  note('stash open, paused');

  // Drag the wood into the stash's third slot.
  let s = await state(page);
  const wood = count(s.pack, 'item.wood');
  expect(wood).toBeGreaterThan(1);
  await drag(page, `inv-${slotOf(s.pack, 'item.wood')}`, 'stash-2');
  await expect(page.getByTestId('stash-2')).toHaveAttribute('data-item', 'item.wood');
  s = await state(page);
  expect(count(s.stash, 'item.wood')).toBe(wood);
  expect(count(s.pack, 'item.wood')).toBe(0);
  note('stored the wood by drag');

  // Keyboard: focus it in the stash and take one back with ⇧T, then the rest with T.
  await page.getByTestId('stash-2').focus();
  await page.keyboard.press('Shift+T');
  await expect.poll(async () => count((await state(page)).pack, 'item.wood')).toBe(1);
  await page.keyboard.press('t');
  await expect.poll(async () => count((await state(page)).pack, 'item.wood')).toBe(wood);
  await expect(page.getByTestId('stash-2')).toHaveAttribute('data-filled', 'false');
  note('took it back by key');

  // Escape closes, and the game runs again.
  const pausedAt = (await state(page)).tick;
  await page.keyboard.press('Escape');
  await expect(screen).toHaveCount(0);
  await expect.poll(async () => (await state(page)).tick).toBeGreaterThan(pausedAt);
  // The plain inventory (I) has no stash in it.
  await page.keyboard.press('KeyI');
  await expect(page.getByTestId('paper-doll')).toBeVisible();
  await expect(page.getByTestId('stash-grid')).toHaveCount(0);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('touch: tap Use to open, tap an item, Store; tap it in the stash, Take', async ({
    page,
  }) => {
    await atTheStash(page, true);
    const use = page.getByTestId('touch-interact');
    await expect(use).toHaveAttribute('data-visible', 'true');
    await use.tap();
    await expect(page.getByTestId('stash-grid')).toBeVisible();
    note('stash open by touch');

    // Every stash cell is a comfortable target for a finger.
    const cell = (await page.getByTestId('stash-0').boundingBox())!;
    expect(Math.min(cell.width, cell.height)).toBeGreaterThanOrEqual(44);

    let s = await state(page);
    const stones = count(s.pack, 'item.stone');
    await page.getByTestId(`inv-${slotOf(s.pack, 'item.stone')}`).tap();
    const sheet = page.getByTestId('item-sheet');
    await sheet.getByRole('button', { name: /^Store all/ }).tap();
    await expect.poll(async () => count((await state(page)).stash, 'item.stone')).toBe(stones);
    note('stored by tap');

    s = await state(page);
    await page.getByTestId(`stash-${slotOf(s.stash, 'item.stone')}`).tap();
    await page
      .getByTestId('item-sheet')
      .getByRole('button', { name: /^Take all/ })
      .tap();
    await expect.poll(async () => count((await state(page)).pack, 'item.stone')).toBe(stones);
    await expect.poll(async () => count((await state(page)).stash, 'item.stone')).toBe(0);
    note('took it back by tap');
  });
});
