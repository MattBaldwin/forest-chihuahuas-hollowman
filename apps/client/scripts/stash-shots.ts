/**
 * Camp stash review captures (#38) into docs/screenshots/stash-38/:
 *
 * - the crate beside the fire with its prompt, from the default follow camera, by day and by
 *   night: `<device>-world-day.jpg`, `<device>-world-night.jpg`;
 * - the stash screen (pack and stash side by side, or stacked on a phone held upright) with a few
 *   stacks stored through the real UI: `<device>-stash.jpg`.
 *
 * Devices: desktop 1600×900 at deviceScaleFactor 2, and an iPhone upright (390×844) and sideways
 * (844×390) at 3 with the real touch HUD, as the owner plays. Single player with the test launch
 * `?kit=1&spawn=stash`, so it needs the end-to-end preview (debug handles):
 *   VITE_DEBUG_HANDLES=true pnpm --filter @fch/client exec vite build --outDir dist-e2e
 *   pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port 5373
 * then `pnpm --filter @fch/client stash:shots -- [base URL] [device filter]`. `OUT=<dir>` writes
 * somewhere else.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, type BrowserContextOptions, type Page } from 'playwright';

const args = process.argv.slice(2).filter((a) => a !== '--');
const base = args[0] ?? 'http://localhost:5373';
const only = args[1];
const out =
  process.env.OUT ??
  join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/stash-38');
await mkdir(out, { recursive: true });

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const PHONE: BrowserContextOptions = {
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent: IPHONE_UA,
};
const DEVICES: Record<string, BrowserContextOptions & { touch: boolean }> = {
  desktop: { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2, touch: false },
  portrait: { ...PHONE, viewport: { width: 390, height: 844 }, touch: true },
  landscape: { ...PHONE, viewport: { width: 844, height: 390 }, touch: true },
};
/** What goes into the stash before its capture: the kit's stacks, through the UI. */
const STORED = ['item.wood', 'item.marshmallow', 'item.flashlight-battery', 'item.rock'];

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/**
 * Hold the authority's phase in the store (the sky follows it), as the owner-view shots do. One
 * subscriber reads the wanted phase from the window, so a later call only changes it.
 */
async function holdPhase(page: Page, phase: string): Promise<void> {
  await page.evaluate((p) => {
    const w = window as unknown as {
      __FCH__: {
        game: {
          setState(s: object): void;
          getState(): { phase: string };
          subscribe(f: () => void): void;
        };
      };
      __STASH_SHOT_PHASE__?: string;
    };
    const game = w.__FCH__.game;
    const hold = () => {
      const want = w.__STASH_SHOT_PHASE__;
      if (want && game.getState().phase !== want) game.setState({ phase: want, phaseClock: null });
    };
    if (w.__STASH_SHOT_PHASE__ === undefined) game.subscribe(hold);
    w.__STASH_SHOT_PHASE__ = p;
    // The look too, without easing across (debug handle in `game-scene.ts`).
    Object.assign(window, { __FCH_PHASE__: p });
    hold();
  }, phase);
}

/** A one-finger drag down on the right half of the screen (the touch look area). */
async function lookDown(page: Page, px: number): Promise<void> {
  const { width, height } = page.viewportSize()!;
  const cdp = await page.context().newCDPSession(page);
  const x = width * 0.75;
  const y = height * 0.35;
  const at = (dy: number) => [{ x, y: y + dy, id: 7, radiusX: 8, radiusY: 8, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let i = 1; i <= 8; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: at((px * i) / 8),
    });
    await page.waitForTimeout(30);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

async function shoot(page: Page, name: string, settleMs = 2500): Promise<void> {
  await page.waitForTimeout(settleMs);
  await page.screenshot({
    path: join(out, `${name}.jpg`),
    type: 'jpeg',
    quality: 88,
    timeout: 300_000,
  });
  console.log(`wrote ${name}.jpg`);
}

/** The pack slot holding `itemId`, as the authority last reported it. */
function slotOf(page: Page, itemId: string): Promise<number> {
  return page.evaluate((id) => {
    const s = (
      window as unknown as {
        __FCH__: { game: { getState(): { inventory: { slots: ({ itemId: string } | null)[] } } } };
      }
    ).__FCH__.game.getState();
    return s.inventory.slots.findIndex((x) => x?.itemId === id);
  }, itemId);
}

for (const [device, { touch, ...options }] of Object.entries(DEVICES)) {
  if (only && !device.startsWith(only)) continue;
  const context = await browser.newContext(options);
  await context.addInitScript('window.__name = (f) => f; window.__FCH_FORCE_WARMUP__ = true;');
  const page = await context.newPage();
  // A full-resolution frame on the CPU rasterizer is slow: every action waits for one.
  page.setDefaultTimeout(300_000);
  page.on('pageerror', (e) => console.error(`${device}: ${e.message}`));
  await page.goto(`${base}/?kit=1&spawn=stash&quality=medium&dynres=0`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('display-name').fill('Ana');
  await page.getByTestId('menu-single-player').click();
  await page.getByTestId('interact-prompt').waitFor({ timeout: 240_000 });
  // On a phone, tilt the view down a little with a finger on the right half (as a player looks
  // at what they are about to open), so the crate sits above the prompt rather than under it.
  if (touch) await lookDown(page, 70);
  for (const phase of ['DAY', 'NIGHT']) {
    await holdPhase(page, phase);
    await shoot(page, `${device}-world-${phase.toLowerCase()}`, 10_000);
  }
  await holdPhase(page, 'DAY');
  // Open it as a player does: the touch Use button, or a click on the prompt.
  if (touch) await page.getByTestId('touch-interact').tap();
  else await page.getByTestId('interact-prompt').click();
  await page.getByTestId('stash-grid').waitFor();
  for (const itemId of STORED) {
    const cell = page.getByTestId(`inv-${await slotOf(page, itemId)}`);
    if (touch) await cell.tap();
    else await cell.click({ button: 'right' });
    const actions = touch ? page.getByTestId('item-sheet') : page.getByTestId('item-menu');
    await actions
      .getByRole(touch ? 'button' : 'menuitem', { name: /^Store/ })
      .first()
      .click();
    await page.waitForFunction(
      (id) =>
        (
          window as unknown as {
            __FCH__: {
              game: {
                getState(): { stash: { inventory: { slots: ({ itemId: string } | null)[] } } };
              };
            };
          }
        ).__FCH__.game
          .getState()
          .stash.inventory.slots.some((x) => x?.itemId === id),
      itemId,
    );
  }
  // Hover (desktop) or nothing selected (touch): the plain screen.
  await page.mouse.move(2, 2);
  await shoot(page, `${device}-stash`, 1500);
  await context.close();
}
await browser.close();
