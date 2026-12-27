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
/** `pack`: only the walk back to the pack (close-up and 8 m, #42 review). */
const packOnly = args[3] === 'pack';
/** `mate`: only what a teammate sees of someone down. */
const mateOnly = args[3] === 'mate';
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

interface Spot {
  x: number;
  z: number;
}

/** The local player and the first pack, from the debug store. */
async function where(page: Page): Promise<{ me: Spot; pack: Spot } | null> {
  return page.evaluate(() => {
    const s = (
      window as unknown as {
        __FCH__: {
          game: {
            getState(): {
              localEntityId: number | null;
              entities: Record<number, { transform?: Spot }>;
              packs: Record<number, Spot>;
            };
          };
        };
      }
    ).__FCH__.game.getState();
    const stored = s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.transform;
    const predicted = (
      window as unknown as { __FCH_SESSION__?: { prediction?: { current?: Spot } | null } }
    ).__FCH_SESSION__?.prediction?.current;
    const me = stored ?? predicted;
    const pack = Object.values(s.packs)[0];
    return me && pack ? { me: { x: me.x, z: me.z }, pack: { x: pack.x, z: pack.z } } : null;
  });
}

/**
 * Walk the local player to `offset` from the pack until within `stop` metres of that spot. The
 * stick is driven from inside the page (synthetic pointer events, re-aimed every 50 ms), because
 * touches sent from outside land seconds late under software rendering and overshoot. The follow
 * camera keeps its yaw (0: it looks along -Z), so world directions map straight onto the stick:
 * right is +X, down is +Z. Near the spot the stick eases off to a walk.
 */
async function walkToPack(page: Page, offset: Spot, stop: number): Promise<void> {
  // Arrive, let the figure settle, and check again: a late snapshot can leave it short or past.
  for (let attempt = 0; attempt < 3; attempt++) {
    await walkOnce(page, offset, stop);
    await page.waitForTimeout(2500);
    const w = await where(page);
    if (!w) break;
    const d = Math.hypot(w.pack.x + offset.x - w.me.x, w.pack.z + offset.z - w.me.z);
    console.log(`settled ${d.toFixed(2)} m from the spot`);
    if (d <= stop + 0.5) return;
  }
}

async function walkOnce(
  page: Page,
  offset: Spot,
  stop: number,
  anchor: Spot | null = null,
): Promise<void> {
  const box = await page.getByTestId('touch-stick').boundingBox();
  if (!box) throw new Error('no touch stick: the touch HUD is not showing');
  const reached = await page.evaluate(
    async ({ offset, stop, box, anchor }) => {
      type S = { x: number; z: number };
      const w = window as unknown as {
        __FCH__: {
          game: {
            getState(): {
              localEntityId: number | null;
              entities: Record<number, { transform?: S }>;
              packs: Record<number, S>;
            };
          };
        };
        __FCH_SESSION__?: { prediction?: { current?: S } | null };
      };
      const el = document.querySelector('[data-testid="touch-stick"]') as HTMLElement;
      const root = el.closest('[data-testid="touch-controls"]') as HTMLElement;
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      const r = box.width / 2;
      const fire = (type: string, x: number, y: number) =>
        root.dispatchEvent(
          new PointerEvent(type, {
            pointerId: 71,
            pointerType: 'touch',
            clientX: x,
            clientY: y,
            bubbles: true,
            isPrimary: true,
          }),
        );
      fire('pointerdown', cx, cy);
      const deadline = performance.now() + 240_000;
      let ok = false;
      let n = 0;
      while (performance.now() < deadline) {
        const s = w.__FCH__.game.getState();
        // The authority's position (the snapshot): under load the prediction runs ahead of it.
        const me = s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.transform;
        const pack = anchor ?? Object.values(s.packs)[0];
        if (!me || !pack) break;
        const dx = pack.x + offset.x - me.x;
        const dz = pack.z + offset.z - me.z;
        const d = Math.hypot(dx, dz);
        if (n++ % 20 === 0) {
          console.log(`walk ${n}: me ${me.x.toFixed(1)},${me.z.toFixed(1)} d ${d.toFixed(2)}`);
        }
        if (d <= stop) {
          ok = true;
          break;
        }
        const k = d > 8 ? 0.9 : d > 2 ? 0.4 : 0.25;
        fire('pointermove', cx + (dx / d) * r * k, cy + (dz / d) * r * k);
        await new Promise((res) => setTimeout(res, 50));
      }
      fire('pointerup', cx, cy);
      return ok;
    },
    { offset, stop, box, anchor },
  );
  if (!reached) throw new Error('did not reach the pack');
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
  page.on('console', (m) => {
    if (m.text().startsWith('walk ')) console.log(m.text());
  });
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
    if (!mateOnly) {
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
      if (!packOnly) await shoot(page, `${tag}-03-woke-at-camp`, 300);
      // Back to the pack: from about 8 m, then close beside it (it must read as a pack).
      await walkToPack(page, { x: 2.6, z: 7.6 }, 1.2);
      await shoot(page, `${tag}-05-pack-8m`, 2500);
      await walkToPack(page, { x: 0.8, z: 2.6 }, 0.6);
      await shoot(page, `${tag}-06-pack-close`, 2500);
      await context.close();
    }
    if (packOnly) continue;
    {
      const { context, page } = await open(options, 'spar=1', phase);
      await waitDowned(page, 'other', true);
      // Step 8 m back toward the camera, so the teammate stays in view and their marker shows at
      // full strength (it fades near).
      const start = await page.evaluate(() => {
        const s = (
          window as unknown as {
            __FCH__: {
              game: {
                getState(): {
                  localEntityId: number;
                  entities: Record<number, { transform: { x: number; z: number } }>;
                };
              };
            };
          }
        ).__FCH__.game.getState();
        const t = s.entities[s.localEntityId]!.transform;
        return { x: t.x, z: t.z };
      });
      await walkOnce(page, { x: 1.5, z: 8 }, 0.8, start);
      await holdDowned(page, { others: { seconds: 27 } });
      await shoot(page, `${tag}-04-teammate-down`, 2500);
      await context.close();
    }
  }
}
await browser.close();
