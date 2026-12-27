import { chromium, type BrowserContextOptions, type Page } from 'playwright';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Snot Meat's speech bubbles (#50) into docs/screenshots/snot-meat-50/:
 * `<device>-<phase>-line.jpg` ('Yoink.') and `<device>-<phase>-action.jpg` ('*slithers*').
 *
 * Creatures are off by default, so the lines are put in the client's store as if the server had
 * sent them, said 5 m ahead of the player and 1.5 m to their left, at a creature's head height. An iPhone upright
 * (390×844) and sideways (844×390) at 3, with the real touch HUD, by day and at night. Needs the
 * end-to-end preview:
 *   VITE_DEBUG_HANDLES=true pnpm --filter @fch/client exec vite build --outDir dist-e2e
 *   pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port 5373
 * then `pnpm --filter @fch/client speech:shots -- [base URL] [device filter]`. `OUT=<dir>` writes
 * somewhere else.
 */

const args = process.argv.slice(2).filter((a) => a !== '--');
const base = args[0] ?? 'http://localhost:5373';
const only = args[1];
const out =
  process.env.OUT ??
  join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/snot-meat-50');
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

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/** Hold the authority's phase in the store (the sky follows it), as the owner-view shots do. */
async function holdPhase(page: Page, phase: string): Promise<void> {
  await page.evaluate(`(() => {
    const w = window;
    const game = w.__FCH__.game;
    const hold = () => {
      const want = w.__SPEECH_SHOT_PHASE__;
      if (want && game.getState().phase !== want) game.setState({ phase: want, phaseClock: null });
    };
    if (w.__SPEECH_SHOT_PHASE__ === undefined) game.subscribe(hold);
    w.__SPEECH_SHOT_PHASE__ = ${JSON.stringify(phase)};
    w.__FCH_PHASE__ = ${JSON.stringify(phase)};
    hold();
  })()`);
}

/**
 * A line said 5 m in front of the local player and to their left, at a creature's head height, and said again every
 * 0.4 s until the next call: a full-resolution SwiftShader frame can outlast a bubble's 3.2 s.
 */
async function say(page: Page, text: string): Promise<void> {
  await page.evaluate(`(() => {
    clearInterval(window.__SPEECH_SHOT_TIMER__);
    const game = window.__FCH__.game;
    const s0 = game.getState();
    const t = s0.entities[s0.localEntityId].transform;
    // 5 m ahead and 1.5 m to the left, clear of the crosshair.
    const at = {
      x: t.x - Math.sin(t.yaw) * 5 - Math.cos(t.yaw) * 1.5,
      y: t.y + 1.25,
      z: t.z - Math.cos(t.yaw) * 5 + Math.sin(t.yaw) * 1.5,
    };
    const once = () => {
      const s = game.getState();
      game.setState({
        recentEvents: [
          ...s.recentEvents,
          { type: 'ENEMY_SPOKE', tick: 0, entityId: 999999, kind: 'STEAL', text: ${JSON.stringify(text)}, at },
        ],
      });
    };
    once();
    window.__SPEECH_SHOT_TIMER__ = setInterval(once, 400);
  })()`);
}

async function shoot(page: Page, name: string, settleMs: number): Promise<void> {
  await page.waitForTimeout(settleMs);
  await page.screenshot({
    path: join(out, `${name}.jpg`),
    type: 'jpeg',
    quality: 88,
    timeout: 300_000,
  });
  console.log(`wrote ${name}.jpg`);
}

for (const [device, options] of Object.entries(DEVICES)) {
  if (only && !device.startsWith(only)) continue;
  const context = await browser.newContext(options);
  await context.addInitScript('window.__FCH_FORCE_WARMUP__ = true;');
  const page = await context.newPage();
  // A full-resolution frame on the CPU rasterizer is slow: every action waits for one.
  page.setDefaultTimeout(300_000);
  page.on('pageerror', (e) => console.error(`${device}: ${e.message}`));
  await page.goto(`${base}/?kit=1&quality=medium&dynres=0`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('display-name').fill('Ana');
  await page.getByTestId('menu-single-player').tap();
  await page.getByTestId('speech-bubbles').waitFor({ state: 'attached', timeout: 240_000 });
  await page.waitForTimeout(8000);
  for (const phase of ['DAY', 'NIGHT']) {
    await holdPhase(page, phase);
    await page.waitForTimeout(4000);
    await say(page, 'Yoink.');
    await shoot(page, `${device}-${phase.toLowerCase()}-line`, 1500);
    await say(page, '*slithers*');
    await shoot(page, `${device}-${phase.toLowerCase()}-action`, 1500);
  }
  await context.close();
}
await browser.close();
