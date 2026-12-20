/**
 * Capture the XP bar and level-up feedback (#43) into docs/screenshots/xp/, in the real game
 * (single player), at 1600×900 with deviceScaleFactor 2 and on an iPhone 13 viewport
 * (docs/design/visual-quality-bar.md). The player first walks out into the dark, away from the
 * camp's placeholder tent and chihuahua.
 *
 * There are no enemies yet, so the awards are the authority's `XP_CHANGED` / `PLAYER_LEVELED_UP`
 * events published straight into the client's game store (the same path a real award takes from
 * the transport); the HUD only displays what that store holds.
 * Start the dev server first (`pnpm dev`), then run `pnpm --filter @fch/client xp:shots`.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { SimEvent } from '@fch/protocol';
import { chromium, devices, type BrowserContextOptions, type Page } from 'playwright';

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5173';
const out = join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/xp');
await mkdir(out, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/**
 * A 3200×1800 frame on the CPU rasterizer takes seconds, longer than the HUD's own timing. Each
 * shot therefore shows the HUD as it stands 0.9 s into an award, held still: the bar's fade-in
 * finished, the award and level-up animations at 0.9 s and paused, and (see `holdQuietTimers`)
 * the 4 s fade-out timer not yet run.
 */
async function shoot(page: Page, name: string): Promise<void> {
  await page.evaluate(() => {
    for (const a of document.getAnimations()) {
      if (a instanceof CSSTransition) a.finish();
      else {
        a.currentTime = 900;
        a.pause();
      }
    }
  });
  await page.screenshot({
    path: join(out, `${name}.jpg`),
    type: 'jpeg',
    quality: 88,
    timeout: 300_000,
  });
  await page.evaluate(() => document.getAnimations().forEach((a) => a.play()));
  console.log(`wrote ${name}.jpg`);
}

/** While capturing, stretch the page's long (≥ 3 s) timers, i.e. the HUD's fade-out, ×20. */
async function holdQuietTimers(page: Page, hold: boolean): Promise<void> {
  await page.evaluate((on) => {
    const w = window as unknown as { __realSetTimeout?: typeof setTimeout };
    if (on && !w.__realSetTimeout) {
      const real = window.setTimeout.bind(window);
      w.__realSetTimeout = real;
      window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) =>
        real(fn, ms !== undefined && ms >= 3000 ? ms * 20 : ms, ...args)) as typeof setTimeout;
    } else if (!on && w.__realSetTimeout) {
      window.setTimeout = w.__realSetTimeout;
      delete w.__realSetTimeout;
    }
  }, hold);
}

/** Publish events into the running client's store (Vite serves the app's own module). */
async function publish(page: Page, events: SimEvent[]): Promise<void> {
  await page.evaluate(
    async ({ evs, url }) => {
      const store = (await import(/* @vite-ignore */ url)) as {
        publishEvents(e: unknown[]): void;
      };
      store.publishEvents(evs);
    },
    { evs: events, url: '/src/state/game-store.ts' },
  );
}

const xp = (
  tick: number,
  source: 'KILL' | 'POI_DISCOVERY' | 'SYNC',
  gained: number,
  multiplier: number,
  levelsGained: number,
  progression: { xp: number; level: number; levelXp: number; nextLevelXp: number | null },
): SimEvent => ({
  type: 'XP_CHANGED',
  tick,
  audience: 'local',
  entityId: 1,
  source,
  gained,
  multiplier,
  levelsGained,
  progression,
});

async function run(name: string, options: BrowserContextOptions, touch: boolean): Promise<void> {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await page.goto(`${base}/?quality=medium&dynres=0`);
  const tap = (id: string) => (touch ? page.getByTestId(id).tap() : page.getByTestId(id).click());
  await tap('age-confirm');
  await page.getByTestId('display-name').fill('Ana');
  await tap('menu-single-player');
  await page.getByTestId('game-hud').waitFor({ timeout: 180_000 });
  await page.waitForTimeout(4000);
  // Lock the pointer (movement needs it), turn away from the camp and walk out into the trees.
  const { width, height } = page.viewportSize()!;
  await page.mouse.click(width / 2, height / 2);
  for (let i = 1; i <= 20; i++) {
    await page.mouse.move(width / 2 + i * 20, height / 2);
    await page.waitForTimeout(30);
  }
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(5000);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(1500);
  // 520 XP at level 4, then a tier-3 kill worth 50 (daytime: no bonus): level 5.
  await publish(page, [
    xp(1, 'SYNC', 0, 1, 0, { xp: 520, level: 4, levelXp: 350, nextLevelXp: 550 }),
  ]);
  await page.waitForTimeout(500);
  await holdQuietTimers(page, true);
  await publish(page, [
    xp(2, 'KILL', 50, 1, 1, { xp: 570, level: 5, levelXp: 550, nextLevelXp: 790 }),
    { type: 'PLAYER_LEVELED_UP', tick: 2, entityId: 1, playerId: 'local', level: 5 },
  ]);
  await page.waitForTimeout(900);
  await shoot(page, `${name}-level-up`);
  // A first-time discovery a moment later: the award note alone (no level, so no card).
  await publish(page, [
    xp(3, 'POI_DISCOVERY', 30, 1, 0, { xp: 600, level: 5, levelXp: 550, nextLevelXp: 790 }),
  ]);
  await page.waitForTimeout(900);
  await shoot(page, `${name}-gain`);
  await holdQuietTimers(page, false);
  await context.close();
}

await run('desktop', { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 }, false);
await run('iphone13', { ...devices['iPhone 13'] }, true);
await browser.close();
