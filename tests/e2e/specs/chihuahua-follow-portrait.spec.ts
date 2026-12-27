import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #64 owner item 9: a FOLLOW trial at night, on an upright iPhone. The sim decides whether the
 * chihuahua is still seen (#45: within 12 m in the dark, in a 60° cone wider than this screen),
 * and it waits for a player who falls more than 7 m behind. Here a player does what a thumb would
 * (real touch: one finger on the stick, one dragging to look) and keeps up: the trial runs on,
 * and the pointer to the chihuahua never leaves the screen.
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

interface Body {
  kind: string;
  transform?: { x: number; z: number; yaw: number };
}
interface GameHandles {
  __FCH__: {
    game: { getState(): { localEntityId: number | null; entities: Record<number, Body> } };
  };
}

/** Radians of turn per CSS px of look drag (`TOUCH_LOOK_RADIANS_PER_PT`, sensitivity 1). */
const RADIANS_PER_PT = 0.0075;

/** Where the chihuahua is from the player: its angle off their look (right +) and distance. */
const bearing = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as GameHandles).__FCH__.game.getState();
    const me = s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.transform;
    const dog = Object.values(s.entities).find((e) => e.kind === 'CHIHUAHUA')?.transform;
    if (!me || !dog) return null;
    const dx = dog.x - me.x;
    const dz = dog.z - me.z;
    const right = dx * Math.cos(me.yaw) - dz * Math.sin(me.yaw);
    const forward = -dx * Math.sin(me.yaw) - dz * Math.cos(me.yaw);
    return { angle: Math.atan2(right, forward), distance: Math.hypot(dx, dz) };
  });

/** Send every finger now on the screen (CDP wants all of them in each event). */
async function touch(
  cdp: CDPSession,
  type: 'touchStart' | 'touchMove' | 'touchEnd',
  fingers: Map<number, { x: number; y: number }>,
) {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: [...fingers].map(([id, p]) => ({ id, x: p.x, y: p.y })),
  });
}

test('FOLLOW at night on an upright phone: a player who keeps up keeps it', async ({ page }) => {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto('/?kit=1&spawn=chihuahua.puddle&phase=night');
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  await expect(page.getByTestId('phase')).toHaveAttribute('data-phase', 'NIGHT');

  const follow = page.getByTestId('recruit-method-0');
  await expect(follow).toHaveText(/^TRIAL: FOLLOW IT/, { timeout: 15_000 });
  await follow.tap();
  await expect(page.getByTestId('trial-bar')).toBeVisible();
  note('FOLLOW started at night, portrait');

  const stick = await page.getByTestId('touch-stick').boundingBox();
  if (!stick) throw new Error('no touch stick');
  const cdp = await page.context().newCDPSession(page);
  const fingers = new Map<number, { x: number; y: number }>();
  const lookHome = { x: 300, y: 380 };
  // The look finger goes down on open ground, right of the stick.
  fingers.set(2, { ...lookHome });
  await touch(cdp, 'touchStart', fingers);
  const stickCentre = { x: stick.x + stick.width / 2, y: stick.y + stick.height / 2 };
  let walking = false;

  const viewport = page.viewportSize()!;
  const until = Date.now() + 15_000;
  let lowest = Infinity;
  while (Date.now() < until) {
    const b = await bearing(page);
    expect(b, 'the chihuahua is still there').not.toBeNull();
    lowest = Math.min(lowest, b!.distance);
    // Look toward it, as a thumb would: a short drag, no further than the screen allows.
    const look = fingers.get(2)!;
    const dx = Math.max(-80, Math.min(80, b!.angle / RADIANS_PER_PT));
    if (look.x + dx < 210 || look.x + dx > viewport.width - 10) {
      // Out of room: lift the look finger and put it down again in the middle.
      fingers.delete(2);
      await touch(cdp, fingers.size ? 'touchMove' : 'touchEnd', fingers);
      fingers.set(2, { ...lookHome });
      await touch(cdp, 'touchStart', fingers);
    } else {
      look.x += dx;
      await touch(cdp, 'touchMove', fingers);
    }
    // Walk after it while it is ahead and not right beside us.
    const ahead = Math.abs(b!.angle) < 0.6 && b!.distance > 3;
    if (ahead && !walking) {
      fingers.set(1, { ...stickCentre });
      await touch(cdp, 'touchStart', fingers);
      fingers.set(1, { x: stickCentre.x, y: stickCentre.y - stick.height * 0.4 });
      await touch(cdp, 'touchMove', fingers);
      walking = true;
    } else if (!ahead && walking) {
      fingers.delete(1);
      await touch(cdp, fingers.size ? 'touchMove' : 'touchEnd', fingers);
      walking = false;
    }
    // The pointer to it is always on the screen.
    const pointer = await page.getByTestId('trial-pointer-label').boundingBox();
    expect(pointer, 'trial pointer').not.toBeNull();
    expect(pointer!.x).toBeGreaterThanOrEqual(0);
    expect(pointer!.y).toBeGreaterThanOrEqual(0);
    expect(pointer!.x + pointer!.width).toBeLessThanOrEqual(viewport.width);
    expect(pointer!.y + pointer!.height).toBeLessThanOrEqual(viewport.height);
    await page.waitForTimeout(120);
  }
  fingers.clear();
  await touch(cdp, 'touchEnd', fingers);

  // Still going, and it has counted the stretches walked with it.
  await expect(page.getByTestId('trial-bar')).toBeVisible();
  const width = await page
    .getByTestId('trial-bar')
    .locator('div div')
    .evaluate((el) => parseFloat((el as HTMLElement).style.width));
  expect(width).toBeGreaterThan(0);
  note(`after 15 s: progress ${width}%, nearest ${lowest.toFixed(1)} m`);
  await page.screenshot({ path: test.info().outputPath('follow-portrait-night.png') });
});
