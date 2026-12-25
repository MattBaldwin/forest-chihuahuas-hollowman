/**
 * Downed, revive and death captures (#42), as the owner plays: an iPhone with the real touch HUD,
 * upright and sideways, by day and by night, from the default follow camera.
 *
 * - `?spar=down&kit=1`: the player runs a few metres from camp and stops; the sparring executioner
 *   appears and downs them once, under the real rules (the alone bleed-out is held to the team's
 *   40 s so a slow capture can frame it), then stands down. Shot 1 is the real downed screen. Shot 2 is the same collapse with the screen's
 *   multiplayer wording: the local player's `downed` is held in the UI store as a teammate's
 *   would read with 32 s left (the sim's state is untouched: only the words and the number are
 *   staged). Shot 3 is waking at camp, with the pack left behind and its marker.
 * - `?spar=1`: the sparring teen goes down beside the player: shot 4 is what a teammate sees, the
 *   collapsed body and the marker with their name. The sparring ground holds the downed for review
 *   (ten minutes), so the marker's seconds are held in the UI store at 27 s, as in real play.
 *
 * Build and serve the end-to-end preview first, as for `owner-view:shots`, then
 * `pnpm --filter @fch/client exec tsx scripts/downed-shots.ts <out dir> [base URL] [device]`.
 */
import { mkdir } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContextOptions, type Page } from 'playwright';

const IOS_WEBGL = new URL('../../../tests/e2e/support/ios-webgl.ts', import.meta.url).href;
const { IOS_FLOAT_FILTERING_SCRIPT } = (await import(IOS_WEBGL)) as {
  IOS_FLOAT_FILTERING_SCRIPT: string;
};
const args = process.argv.slice(2).filter((a) => a !== '--');
const out = resolve(args[0] ?? 'downed-shots');
const base = args[1] ?? 'http://localhost:5373';
const only = args[2];
await mkdir(out, { recursive: true });

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const PHONE: BrowserContextOptions = {
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent: IPHONE_UA,
};
const DEVICES: Record<string, BrowserContextOptions> = {
  portrait: { ...PHONE, viewport: { width: 390, height: 844 } },
  landscape: { ...PHONE, viewport: { width: 844, height: 390 } },
};
const PHASES = ['DAY', 'NIGHT'] as const;
const TICK_HZ = 20;

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

interface Store {
  setState(s: object): void;
  getState(): {
    phase: string;
    tick: number;
    localEntityId: number | null;
    entities: Record<
      number,
      { player?: { downed?: { bleedOutEndsTick: number; alone: boolean } } }
    >;
  };
  subscribe(f: () => void): () => void;
}

async function holdPhase(page: Page, phase: string): Promise<void> {
  await page.evaluate((p) => {
    const game = (window as unknown as { __FCH__: { game: Store } }).__FCH__.game;
    const hold = () => {
      if (game.getState().phase !== p) game.setState({ phase: p, phaseClock: null });
    };
    game.subscribe(hold);
    hold();
  }, phase);
}

/**
 * Hold how the UI reads downed players (never the sim): `local` for the local player, `others`
 * for everyone else; each a fixed number of seconds left and whether they are alone.
 */
async function holdDowned(
  page: Page,
  hold: { local?: { seconds: number; alone: boolean }; others?: { seconds: number } } | null,
): Promise<void> {
  await page.evaluate(
    ({ hold, hz }) => {
      const w = window as unknown as { __FCH__: { game: Store }; __FCH_DOWNED_HOLD__?: () => void };
      w.__FCH_DOWNED_HOLD__?.();
      delete w.__FCH_DOWNED_HOLD__;
      if (!hold) return;
      const game = w.__FCH__.game;
      const apply = () => {
        const s = game.getState();
        let changed = false;
        const entities = { ...s.entities };
        for (const [key, e] of Object.entries(s.entities)) {
          const down = e.player?.downed;
          if (!down) continue;
          const mine = Number(key) === s.localEntityId;
          const want = mine ? hold.local : hold.others;
          if (!want) continue;
          const ends = s.tick + want.seconds * hz;
          const alone = 'alone' in want ? (want.alone as boolean) : down.alone;
          if (down.bleedOutEndsTick === ends && down.alone === alone) continue;
          entities[Number(key)] = {
            ...e,
            player: { ...e.player, downed: { bleedOutEndsTick: ends, alone } },
          };
          changed = true;
        }
        if (changed) game.setState({ entities });
      };
      w.__FCH_DOWNED_HOLD__ = game.subscribe(apply);
      apply();
    },
    { hold, hz: TICK_HZ },
  );
}

/** Wait until the store says `test` about the local player or the others. */
async function waitDowned(page: Page, who: 'local' | 'other', down: boolean): Promise<void> {
  await page.waitForFunction(
    ({ who, down }) => {
      const s = (window as unknown as { __FCH__: { game: Store } }).__FCH__.game.getState();
      const ids = Object.keys(s.entities).map(Number);
      const pick = ids.filter((id) => (who === 'local') === (id === s.localEntityId));
      return pick.some((id) => Boolean(s.entities[id]?.player?.downed) === down);
    },
    { who, down },
    { timeout: 180_000, polling: 250 },
  );
}

/** Push the on-screen joystick with real touch events, as owner-view does; returns release. */
async function stick(page: Page, dx: number, dy: number): Promise<() => Promise<void>> {
  const box = await page.getByTestId('touch-stick').boundingBox();
  if (!box) throw new Error('no touch stick: the touch HUD is not showing');
  const cx = box.x + box.width / 2;
  const cy = box.y + box.height / 2;
  const r = box.width / 2;
  const cdp = await page.context().newCDPSession(page);
  const at = (x: number, y: number) => [{ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(cx, cy) });
  for (let i = 1; i <= 6; i++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: at(cx + (dx * r * i) / 6, cy + (dy * r * i) / 6),
    });
    await page.waitForTimeout(16);
  }
  return async () => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  };
}

async function shoot(page: Page, name: string, settleMs = 2500): Promise<void> {
  await page.waitForTimeout(settleMs);
  await page.screenshot({ path: join(out, `${name}.png`), type: 'png', timeout: 300_000 });
  console.log(`wrote ${name}.png`);
}

async function open(options: BrowserContextOptions, query: string, phase: string) {
  const context = await browser.newContext(options);
  await context.addInitScript('window.__name = (f) => f; window.__FCH_FORCE_WARMUP__ = true;');
  await context.addInitScript(IOS_FLOAT_FILTERING_SCRIPT);
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error(`${query}: ${e.message}`));
  await page.goto(`${base}/?quality=medium&dynres=0&${query}`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('display-name').fill('Ana');
  await page.getByTestId('menu-single-player').click();
  await page.getByTestId('game-hud').waitFor({ timeout: 240_000 });
  await holdPhase(page, phase);
  return { context, page };
}

for (const [device, options] of Object.entries(DEVICES)) {
  if (only && !device.startsWith(only)) continue;
  for (const phase of PHASES) {
    const tag = `${device}-${phase.toLowerCase()}`;
    {
      const { context, page } = await open(options, 'spar=down&kit=1', phase);
      await page.waitForTimeout(8000);
      // Run out of camp; the executioner comes, and its blows land.
      const release = await stick(page, 0, -1);
      await page.waitForTimeout(1000);
      await release();
      await waitDowned(page, 'local', true);
      // Hold the downed screen's number still for the frame.
      await holdDowned(page, { local: { seconds: 6, alone: true } });
      await shoot(page, `${tag}-01-downed-alone`, 1500);
      await holdDowned(page, { local: { seconds: 32, alone: false } });
      await shoot(page, `${tag}-02-downed-team`, 1000);
      await holdDowned(page, null);
      // Bleeding out wakes them at camp; the pack stays where they fell, with its marker.
      await waitDowned(page, 'local', false);
      await page.getByTestId('woke-at-camp').waitFor({ timeout: 30_000 });
      await shoot(page, `${tag}-03-woke-at-camp`, 300);
      await context.close();
    }
    {
      const { context, page } = await open(options, 'spar=1', phase);
      await waitDowned(page, 'other', true);
      await holdDowned(page, { others: { seconds: 27 } });
      await shoot(page, `${tag}-04-teammate-down`, 2500);
      await context.close();
    }
  }
}
await browser.close();
