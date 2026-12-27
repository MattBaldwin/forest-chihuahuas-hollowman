import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning, hostGame, openPlayer } from '../support/players';

/**
 * #36: the inventory and equipment screen. Every change goes to the authority as an intent and
 * shows only when its event comes back; single player pauses while it is open, multiplayer
 * does not.
 */

const opened: Page[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo, { timing: true });
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
});

interface GameHandles {
  __FCH__: {
    game: {
      getState(): {
        tick: number;
        paused: boolean;
        inventory: { slots: ({ itemId: string; count: number } | null)[] } | null;
        equipment: Record<string, { itemId: string } | null> | null;
      };
    };
  };
}

/** Frames the game scene has drawn (#354). */
const framesDrawn = (page: Page) =>
  page.evaluate(() => (window as unknown as { __FCH_FRAMES__: () => number }).__FCH_FRAMES__());

/** Let the browser run `count` animation frames (paced by the page, not by the clock). */
const animationFrames = (page: Page, count: number) =>
  page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        let seen = 0;
        const next = () => (++seen >= n ? resolve() : requestAnimationFrame(next));
        requestAnimationFrame(next);
      }),
    count,
  );

const state = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as GameHandles).__FCH__.game.getState();
    return { tick: s.tick, paused: s.paused, inventory: s.inventory, equipment: s.equipment };
  });

/** The pack slot holding `itemId` (first stack), as the authority last reported it. */
async function slotOf(page: Page, itemId: string): Promise<number> {
  const s = await state(page);
  const index = s.inventory?.slots.findIndex((x) => x?.itemId === itemId) ?? -1;
  expect(index, `${itemId} in the pack`).toBeGreaterThanOrEqual(0);
  return index;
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

/** Start single player with the test kit and open the inventory (paused). */
async function openSinglePlayerInventory(page: Page): Promise<void> {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto('/?kit=1');
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect
    .poll(async () => (await state(page)).inventory?.slots.filter(Boolean).length)
    .toBeGreaterThan(10);
  note('in game with the test kit');

  await page.keyboard.press('KeyI');
  const screen = page.getByTestId('inventory');
  await expect(screen).toBeVisible();
  await expect(page.getByTestId('inventory-status')).toHaveAttribute('data-mode', 'paused');
}

test('single player: opening pauses; drag and keyboard equip through the sim', async ({ page }) => {
  await openSinglePlayerInventory(page);
  // Paused: the authority runs no ticks.
  const pausedAt = (await state(page)).tick;
  await page.waitForTimeout(400);
  expect((await state(page)).tick).toBe(pausedAt);
  // Paused, the world is drawn once and the picture kept (#354): no frames while nothing changes.
  const held = await framesDrawn(page);
  await animationFrames(page, 10);
  expect(await framesDrawn(page)).toBe(held);

  // Drag the jacket onto the body slot.
  await drag(page, `inv-${await slotOf(page, 'item.camp-jacket')}`, 'equip-BODY');
  await expect(page.getByTestId('equip-BODY')).toHaveAttribute('data-item', 'item.camp-jacket');
  note('dragged the jacket on');
  // A change in the game is drawn once into the held picture, and then it holds again.
  await expect.poll(() => framesDrawn(page)).toBeGreaterThan(held);
  const afterJacket = await framesDrawn(page);
  await animationFrames(page, 10);
  expect(await framesDrawn(page)).toBe(afterJacket);

  // A wrong slot sends nothing and says why.
  await drag(page, `inv-${await slotOf(page, 'item.wood')}`, 'equip-HEAD');
  await expect(page.getByTestId('inventory-hint')).toContainText("That can't be worn");
  await expect(page.getByTestId('equip-HEAD')).toHaveAttribute('data-filled', 'false');

  // Keyboard: focus the boots and press E.
  await page.getByTestId(`inv-${await slotOf(page, 'item.hiking-boots')}`).focus();
  await page.keyboard.press('e');
  await expect(page.getByTestId('equip-FEET')).toHaveAttribute('data-item', 'item.hiking-boots');

  // Hover the maul: its tooltip compares it with the empty main hand.
  await page.getByTestId(`inv-${await slotOf(page, 'item.splitting-maul')}`).hover();
  const tooltip = page.getByTestId('item-tooltip');
  await expect(tooltip).toContainText('Splitting Maul');
  await expect(tooltip.getByTestId('stat-comparison')).toContainText('Damage');

  // Closed, the game runs again and every frame is drawn (#354).
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('inventory')).toHaveCount(0);
  const resumed = await framesDrawn(page);
  await animationFrames(page, 3);
  expect(await framesDrawn(page)).toBeGreaterThanOrEqual(resumed + 2);
});

// "Right-click, keyboard moves and unequip" was one test near the 60 s limit on slow machines.
// It is three now, each from a fresh start, with the same checks (#300).

test('single player: right-click a stack and split it from the menu', async ({ page }) => {
  await openSinglePlayerInventory(page);
  const marsh = await slotOf(page, 'item.marshmallow');
  await page.getByTestId(`inv-${marsh}`).click({ button: 'right' });
  await page
    .getByTestId('item-menu')
    .getByRole('menuitem', { name: /Split stack/ })
    .click();
  await expect
    .poll(
      async () =>
        (await state(page)).inventory?.slots.filter((s) => s?.itemId === 'item.marshmallow').length,
    )
    .toBe(2);
  note('split from the menu');
});

test('single player: keyboard moves pick up with Enter and walk the grid', async ({ page }) => {
  await openSinglePlayerInventory(page);
  // Pick up the bone with Enter, walk to an empty slot, put it down.
  const bone = await slotOf(page, 'item.bone');
  const slots = (await state(page)).inventory!.slots;
  const empty = slots.findIndex((s, i) => s === null && i > bone);
  await page.getByTestId(`inv-${bone}`).focus();
  await page.keyboard.press('Enter');
  // Arrows move on the grid (five columns) and stop at its edges.
  const [dr, dc] = [Math.floor(empty / 5) - Math.floor(bone / 5), (empty % 5) - (bone % 5)];
  for (let i = 0; i < dr; i++) await page.keyboard.press('ArrowDown');
  for (let i = 0; i < Math.abs(dc); i++)
    await page.keyboard.press(dc > 0 ? 'ArrowRight' : 'ArrowLeft');
  await page.keyboard.press('Enter');
  await expect.poll(() => slotOf(page, 'item.bone')).toBe(empty);
});

test('single player: unequip by dragging back to the pack; closing resumes', async ({ page }) => {
  await openSinglePlayerInventory(page);
  const screen = page.getByTestId('inventory');
  const pausedAt = (await state(page)).tick;
  await drag(page, `inv-${await slotOf(page, 'item.camp-jacket')}`, 'equip-BODY');
  await expect(page.getByTestId('equip-BODY')).toHaveAttribute('data-item', 'item.camp-jacket');

  // Drag the jacket back off into an empty pack slot.
  const empty = (await state(page)).inventory!.slots.findIndex((s) => s === null);
  expect(empty, 'an empty pack slot').toBeGreaterThanOrEqual(0);
  await drag(page, 'equip-BODY', `inv-${empty}`);
  await expect(page.getByTestId('equip-BODY')).toHaveAttribute('data-filled', 'false');
  await expect.poll(() => slotOf(page, 'item.camp-jacket')).toBe(empty);

  // Escape closes, and the game runs again.
  await page.keyboard.press('Escape');
  await expect(screen).toHaveCount(0);
  await expect.poll(async () => (await state(page)).tick).toBeGreaterThan(pausedAt);
  expect((await state(page)).paused).toBe(false);
});

test('multiplayer: the inventory opens without pausing the game', async ({ browser }) => {
  const ana = await openPlayer(browser, 'Ana');
  opened.push(ana);
  await hostGame(ana);
  await ana.getByTestId('lobby-ready').click();
  await ana.getByTestId('lobby-start').click();
  await expect(ana.getByTestId('game-hud')).toBeVisible();
  note('Ana in game');

  await ana.getByTestId('open-inventory').click();
  await expect(ana.getByTestId('inventory')).toBeVisible();
  await expect(ana.getByTestId('inventory-status')).toHaveAttribute('data-mode', 'live');
  await expect(ana.getByTestId('inventory-grid')).toBeVisible();
  const openedAt = (await state(ana)).tick;
  await expect.poll(async () => (await state(ana)).tick).toBeGreaterThan(openedAt + 5);
  expect((await state(ana)).paused).toBe(false);
  await ana.getByTestId('inventory-close').click();
  await expect(ana.getByTestId('inventory')).toHaveCount(0);
});
