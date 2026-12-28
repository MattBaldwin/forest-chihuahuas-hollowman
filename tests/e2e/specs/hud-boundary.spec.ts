import { expect, test, type CDPSession, type ConsoleMessage, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #404: one broken HUD part must not take the touch controls away. Parts are broken on purpose
 * through the debug switch `__FCH__.breakHudPart(part, times)` (debug builds only), on an iPhone
 * 13-sized touch screen, with real touch points sent through the DevTools protocol.
 */

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  isMobile: true,
  deviceScaleFactor: 1,
});

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface Handles {
  __FCH__: {
    breakHudPart(part: string, times: number): void;
    game: {
      getState(): {
        localEntityId: number | null;
        entities: Record<number, { transform?: { x: number; z: number } }>;
        inventory: { slots: ({ itemId: string } | null)[] } | null;
        recentEvents: { type: string; entityId?: number }[];
      };
    };
  };
}

const breakPart = (page: Page, part: string, times: number) =>
  page.evaluate(([p, n]) => (window as unknown as Handles).__FCH__.breakHudPart(p, n), [
    part,
    times === Infinity ? Number.MAX_SAFE_INTEGER : times,
  ] as const);

const position = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Handles).__FCH__.game.getState();
    const t = s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.transform;
    return { x: t?.x ?? 0, z: t?.z ?? 0 };
  });

const attacks = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as Handles).__FCH__.game.getState();
    return s.recentEvents.filter(
      (e) => e.type === 'ATTACK_STARTED' && e.entityId === s.localEntityId,
    ).length;
  });

/** One finger at a time, as real touch events. */
async function touch(cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }],
  });
}

async function tap(cdp: CDPSession, page: Page, testId: string) {
  const box = await page.getByTestId(testId).boundingBox();
  if (!box) throw new Error(`${testId} is not on screen`);
  await touch(cdp, 'touchStart', box.x + box.width / 2, box.y + box.height / 2);
  await touch(cdp, 'touchEnd');
}

/** Push the stick up and hold it there. */
async function holdStick(cdp: CDPSession) {
  await touch(cdp, 'touchStart', 90, 700);
  for (let i = 1; i <= 6; i++) await touch(cdp, 'touchMove', 90, 700 - i * 12);
}

const moved = async (page: Page, from: { x: number; z: number }) => {
  const now = await position(page);
  return Math.hypot(now.x - from.x, now.z - from.z);
};

/** Every "[hud] … failed" line, by part. */
function watchFailures(page: Page) {
  const failures = new Map<string, number>();
  page.on('console', (m: ConsoleMessage) => {
    const hit = /^\[hud\] "([^"]+)" failed/.exec(m.text());
    if (hit) failures.set(hit[1]!, (failures.get(hit[1]!) ?? 0) + 1);
  });
  return (part: string) => failures.get(part) ?? 0;
}

async function startGame(page: Page) {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto('/?kit=1');
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('touch-controls')).toBeVisible();
}

/** Equip the maul from the kit, so the Attack button shows. */
async function arm(page: Page) {
  await page.getByTestId('open-inventory').tap();
  await expect(page.getByTestId('inventory')).toBeVisible();
  const slot = await page.evaluate(() => {
    const s = (window as unknown as Handles).__FCH__.game.getState();
    return (s.inventory?.slots ?? []).findIndex((x) => x?.itemId === 'item.splitting-maul');
  });
  await page.getByTestId(`inv-${slot}`).focus();
  await page.keyboard.press('e');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('inventory')).toHaveCount(0);
  await expect(page.getByTestId('touch-attack')).toHaveAttribute('data-visible', 'true');
}

test('a label that keeps throwing leaves the stick and Attack working, and does not loop (#404)', async ({
  page,
}) => {
  const failed = watchFailures(page);
  await startGame(page);
  const cdp = await page.context().newCDPSession(page);
  await arm(page);
  await expect(page.getByTestId('phase')).toBeVisible();

  await breakPart(page, 'phase', Infinity);
  await expect(page.getByTestId('phase')).toHaveCount(0);
  // Tried again a few times, then left off: the count stops growing.
  await expect.poll(() => failed('phase'), { timeout: 10_000 }).toBe(3);
  await page.waitForTimeout(3000);
  expect(failed('phase')).toBe(3);
  note('phase label off after 3 tries');

  // The rest is still there and works.
  await expect(page.getByTestId('touch-controls')).toBeVisible();
  await expect(page.getByTestId('open-inventory')).toBeVisible();
  const start = await position(page);
  await holdStick(cdp);
  await expect.poll(() => moved(page, start)).toBeGreaterThan(0.5);
  await touch(cdp, 'touchEnd');
  const before = await attacks(page);
  await tap(cdp, page, 'touch-attack');
  await expect.poll(() => attacks(page)).toBeGreaterThan(before);
  note('stick and Attack work with the label broken');
});

test('the stick throws once, lets go of a held walk, and comes back (#404)', async ({ page }) => {
  const failed = watchFailures(page);
  await startGame(page);
  const cdp = await page.context().newCDPSession(page);

  // Walking when the controls break: the walk stops, not stuck on.
  const start = await position(page);
  await holdStick(cdp);
  await expect.poll(() => moved(page, start)).toBeGreaterThan(0.3);
  await breakPart(page, 'touch-controls', 1);
  await expect.poll(() => failed('touch-controls')).toBe(1);
  await page.waitForTimeout(500);
  const stopped = await position(page);
  await page.waitForTimeout(800);
  expect(await moved(page, stopped)).toBeLessThan(0.05);
  await touch(cdp, 'touchEnd');
  note('held walk released');

  // Back within a couple of seconds, and the stick works again.
  await expect(page.getByTestId('touch-controls')).toBeVisible({ timeout: 4000 });
  const again = await position(page);
  await holdStick(cdp);
  await expect.poll(() => moved(page, again)).toBeGreaterThan(0.5);
  await touch(cdp, 'touchEnd');
  expect(failed('touch-controls')).toBe(1);
  note('stick back and working');
});

test('a broken inventory closes and the menu stays reachable (#404)', async ({ page }) => {
  await startGame(page);
  await page.getByTestId('open-inventory').tap();
  await expect(page.getByTestId('inventory')).toBeVisible();
  await breakPart(page, 'inventory', Infinity);
  await expect(page.getByTestId('inventory')).toHaveCount(0);
  await expect(page.getByTestId('touch-controls')).toBeVisible();
  await page.getByRole('button', { name: 'Menu', exact: true }).tap();
  // The game's menu opens over the HUD (it holds the game code and Leave, #296), where on main
  // the button leaves the game: either way the menu is reached.
  await expect(page.getByTestId('game-menu')).toBeVisible();
  note('menu reached with the inventory broken');
});
