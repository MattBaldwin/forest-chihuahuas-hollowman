import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { watchAppearance } from '../support/appearance';
import { acceptContentWarning } from '../support/players';

/**
 * #219: touch controls end to end, on an iPhone 13-sized touch screen. Real touch points go in
 * through the DevTools protocol (`Input.dispatchTouchEvent`), so the browser makes the same
 * pointer events a phone does, several fingers at once. The player gathers with the Use button,
 * walks with the stick while looking with a second finger, and attacks with a tap.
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

interface PlayerView {
  transform?: { x: number; z: number; yaw: number };
  player?: { pitch: number };
}
interface GameHandles {
  __FCH__: {
    game: {
      getState(): {
        localEntityId: number | null;
        entities: Record<number, PlayerView>;
        inventory: { slots: ({ itemId: string; count: number } | null)[] } | null;
        recentEvents: { type: string; entityId?: number }[];
      };
    };
  };
}

interface Point {
  id: number;
  x: number;
  y: number;
}

/** Fingers on the screen, sent as real touch events (every active finger in each event). */
class Fingers {
  private readonly down = new Map<number, Point>();
  private readonly cdp: CDPSession;
  constructor(cdp: CDPSession) {
    this.cdp = cdp;
  }

  private points() {
    return [...this.down.values()].map((p) => ({ x: p.x, y: p.y, id: p.id }));
  }

  async start(id: number, x: number, y: number) {
    this.down.set(id, { id, x, y });
    await this.cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: this.points(),
    });
  }

  /** Move one finger to (x, y) in `steps` events. */
  async move(id: number, x: number, y: number, steps = 6) {
    const p = this.down.get(id)!;
    const x0 = p.x;
    const y0 = p.y;
    for (let i = 1; i <= steps; i++) {
      p.x = x0 + ((x - x0) * i) / steps;
      p.y = y0 + ((y - y0) * i) / steps;
      await this.cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: this.points(),
      });
    }
  }

  async end(id: number) {
    this.down.delete(id);
    await this.cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: this.points(),
    });
  }

  async tap(id: number, x: number, y: number) {
    await this.start(id, x, y);
    await this.end(id);
  }
}

async function centre(page: Page, testId: string) {
  const box = await page.getByTestId(testId).boundingBox();
  if (!box) throw new Error(`${testId} is not on screen`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const state = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as GameHandles).__FCH__.game.getState();
    const me = s.localEntityId === null ? undefined : s.entities[s.localEntityId];
    return {
      id: s.localEntityId,
      x: me?.transform?.x ?? 0,
      z: me?.transform?.z ?? 0,
      pitch: me?.player?.pitch ?? 0,
    };
  });

const gathered = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as GameHandles).__FCH__.game.getState();
    return (s.inventory?.slots ?? []).reduce(
      (n, x) => n + (x && (x.itemId === 'item.stick' || x.itemId === 'item.wood') ? x.count : 0),
      0,
    );
  });

const attacked = (page: Page) =>
  page.evaluate(() => {
    const s = (window as unknown as GameHandles).__FCH__.game.getState();
    return s.recentEvents.some(
      (e) => e.type === 'ATTACK_STARTED' && e.entityId === s.localEntityId,
    );
  });

test('touch: gather, move and look at once, and attack (#219)', async ({ page }) => {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  const fingers = new Fingers(await page.context().newCDPSession(page));
  await page.goto('/?kit=1&spawn=resource-node.deadfall-pile');
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  // A touch screen gets the touch controls, not the mouse hint.
  await expect(page.getByTestId('touch-controls')).toBeVisible();
  await expect(page.getByTestId('touch-controls')).toHaveAttribute('data-orientation', 'PORTRAIT');
  await expect(page.getByTestId('lock-hint')).toHaveCount(0);
  note('in game, touch controls up');

  // Gather: unarmed, Use holds the corner (#296 round 3), amber with its verb beside the pile;
  // a tap starts the channel.
  const use = page.getByTestId('touch-interact');
  await expect(use).toHaveAttribute('data-visible', 'true');
  await expect(use).toHaveAttribute('data-primary', 'true');
  await expect(use).toHaveAttribute('data-ready', 'true');
  await expect(use).toContainText('Gather');
  // The tag names the pile, tied to it, clear of the crosshair and below the pack and menu row.
  const prompt = await page.getByTestId('interact-prompt').boundingBox();
  const reticle = await page.getByTestId('reticle').boundingBox();
  const pack = await page.getByTestId('open-inventory').boundingBox();
  expect(prompt && reticle && pack).toBeTruthy();
  const cy = reticle!.y + reticle!.height / 2;
  expect(prompt!.y + prompt!.height <= cy - 12 || prompt!.y >= cy + 12).toBe(true);
  expect(prompt!.y).toBeGreaterThan(pack!.y + pack!.height);
  const before = await gathered(page);
  const u = await centre(page, 'touch-interact');
  // The ring can come and go while the tap itself is still being delivered (#234).
  const ringShown = await watchAppearance(page, 'interact-progress');
  // Round 12 blind review: Use itself shows the channel filling (where the name is beside Use,
  // no tag is drawn on the object, so this is the only progress a phone shows).
  const useRingShown = await watchAppearance(page, 'use-progress');
  await fingers.tap(1, u.x, u.y);
  await ringShown();
  await useRingShown();
  // The ring runs on its own clock from where the channel was when it appeared: re-renders while
  // the channel runs must not move its start (doing so counted the elapsed time twice).
  const ringStart = () =>
    page.evaluate(
      () =>
        document.querySelector<SVGElement>('[data-testid="use-progress"] circle:last-child')?.style
          .animationDelay ?? null,
    );
  const firstStart = await ringStart();
  await page.waitForTimeout(300);
  const laterStart = await ringStart();
  if (laterStart !== null) expect(laterStart).toBe(firstStart);
  await expect.poll(() => gathered(page)).toBeGreaterThan(before);
  note('gathered by touch');

  // Move and look at once: the left thumb pushes the stick up, a right finger drags down.
  const start = await state(page);
  await fingers.start(2, 90, 700);
  await fingers.move(2, 90, 630);
  await fingers.start(3, 300, 250);
  await fingers.move(3, 300, 330, 8);
  await expect
    .poll(async () => {
      const now = await state(page);
      return Math.hypot(now.x - start.x, now.z - start.z);
    })
    .toBeGreaterThan(0.5);
  // Dragging down looks down (Invert Y off): the authority's pitch for us goes negative.
  await expect.poll(async () => (await state(page)).pitch).toBeLessThan(start.pitch - 0.1);
  await fingers.end(3);
  await fingers.end(2);
  note('moved and looked');

  // Attack: unarmed and with no hostile near, the button stays hidden. Equip the maul from the
  // pack (tapping the slot, then its equip action), and it shows; a tap swings.
  const attack = page.getByTestId('touch-attack');
  await expect(attack).toHaveAttribute('data-visible', 'false');
  await page.getByTestId('open-inventory').tap();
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
  await expect(attack).toHaveAttribute('data-visible', 'true');
  // Armed, Attack takes the corner and Use moves to the ring (#296 round 3); a press in the first
  // 150 ms after the swap is ignored, so wait it out.
  await expect(attack).toHaveAttribute('data-primary', 'true');
  await expect(use).toHaveAttribute('data-primary', 'false');
  await page.waitForTimeout(250);
  const a = await centre(page, 'touch-attack');
  await fingers.tap(4, a.x, a.y);
  await expect.poll(() => attacked(page)).toBe(true);
  note('attacked by touch');
});
