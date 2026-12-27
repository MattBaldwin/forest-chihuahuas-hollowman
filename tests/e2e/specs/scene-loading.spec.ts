import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';
import { pngLuminance } from '../support/png-luminance';

/**
 * #353: from the tap on Single Player until the game is up, there is always something on screen
 * saying the game is loading: the menu for the first moments, then "Into the forest…" on its own
 * ember screen, which melts out over the first game frame. Never the bare backdrop, never a blank
 * or black frame. A scene change quicker than the delay shows no loading line at all. Checked
 * on every animation frame the page runs and on every frame Chrome's screencast sends, with the
 * CPU slowed to stand in for a phone.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo));

/** Chrome's CPU slowdown, as `scripts/find-hitch.ts` uses for a phone. */
const SLOWDOWN = 4;

interface Frame {
  t: number;
  /** Milliseconds since the store turned loading on, -1 before. */
  sinceLoad: number;
  loading: boolean;
  hud: boolean;
  menu: boolean;
  line: string;
  lineOpacity: number;
  assets: boolean;
  /** The loading screen is up and opaque (shown, not melting out). */
  cover: boolean;
  leaving: boolean;
}

/** Record every animation frame, in the page, until `until` matches and `unless` doesn't. */
async function recordFrames(page: Page, until: string, unless = ''): Promise<void> {
  await page.evaluate(
    ([stop, but]) => {
      type Store = {
        getState(): { loading: boolean };
        subscribe(listener: (s: { loading: boolean }) => void): () => void;
      };
      type Dev = { __FCH__: { app: Store }; __frames: unknown[]; __loadAt?: number };
      const w = window as unknown as Dev;
      w.__frames = [];
      // When the store turned loading on: the delay's timer starts then, maybe before a frame.
      w.__loadAt = undefined;
      const unsubscribe = w.__FCH__.app.subscribe((s) => {
        if (s.loading && w.__loadAt === undefined) w.__loadAt = performance.now();
      });
      const visible = (el: Element | null) => {
        if (!(el instanceof HTMLElement)) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
      };
      const frame = () => {
        const line = document.querySelector('[data-testid="scene-loading-line"]');
        const t = performance.now();
        w.__frames.push({
          t,
          sinceLoad: w.__loadAt === undefined ? -1 : t - w.__loadAt,
          loading: w.__FCH__.app.getState().loading,
          hud: visible(document.querySelector('[data-testid="game-hud"]')),
          menu: visible(document.querySelector('[data-testid="menu-single-player"]')),
          line: visible(line) ? (line?.textContent ?? '') : '',
          lineOpacity: line ? Number(getComputedStyle(line).opacity) : 0,
          assets: visible(document.querySelector('[data-testid="loading-screen"]')),
          cover: visible(
            document.querySelector(
              '[data-testid="scene-loading"][data-shown="true"]:not([data-leaving])',
            ),
          ),
          leaving: !!document.querySelector('[data-testid="scene-loading"][data-leaving]'),
        });
        const done = document.querySelector(stop) && !(but && document.querySelector(but));
        if (done) unsubscribe();
        else requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    },
    [until, unless] as const,
  );
}

const frames = (page: Page) =>
  page.evaluate(() => (window as unknown as { __frames: Frame[] }).__frames);

/** A screencast frame: when Chrome sent it (epoch ms) and the PNG, base64. */
interface Shot {
  at: number;
  data: string;
}

test('says the game is loading on every frame from the tap until the game is up', async ({
  page,
}) => {
  await page.goto('/');
  await acceptContentWarning(page);
  await expect(page.getByTestId('menu-single-player')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  const cdp = await page.context().newCDPSession(page);
  const shots: Shot[] = [];
  cdp.on('Page.screencastFrame', (frame) => {
    shots.push({ at: (frame.metadata.timestamp ?? 0) * 1000, data: frame.data });
    void cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'png', maxWidth: 160, maxHeight: 160 });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWDOWN });
  // Until the HUD is up and the loading screen has melted away.
  await recordFrames(page, '[data-testid="game-hud"]', '[data-testid="scene-loading"]');
  const tappedAt = await page.evaluate(() => Date.now());
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('scene-loading')).toHaveCount(0);
  await page.waitForTimeout(500);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await cdp.send('Page.stopScreencast');
  const all = await frames(page);
  const from = all.findIndex((f) => f.loading);
  const hud = all.findIndex((f) => f.hud);
  const end = all.findIndex((f) => f.hud && !f.cover && !f.leaving);
  expect(from).toBeGreaterThanOrEqual(0);
  expect(hud).toBeGreaterThan(from);
  expect(end).toBeGreaterThanOrEqual(hud);
  const span = all.slice(from, end + 1);
  note(
    `${span.length} animation frames over ${Math.round(all[end]!.t - all[from]!.t)} ms from the tap until the game is up`,
  );
  // Every frame says something: the tapped menu, the loading screen, the assets' progress, or the
  // game's HUD (under the loading screen while it melts out).
  const bare = span.filter((f) => !f.menu && !f.cover && !f.assets && !f.hud);
  expect(bare, JSON.stringify(bare.slice(0, 3))).toEqual([]);
  // The loading screen never leaves before the game's HUD is there to show.
  expect(span.filter((f) => f.leaving && !f.hud)).toEqual([]);
  // A slow load (it is, at this slowdown) gets the line, plainly legible.
  const lined = span.filter((f) => f.line);
  expect(lined.length).toBeGreaterThan(0);
  expect(lined.every((f) => f.line === 'Into the forest…')).toBe(true);
  expect(Math.min(...lined.map((f) => f.lineOpacity))).toBeGreaterThanOrEqual(0.5);
  // The line never comes up before the change has taken 300 ms.
  const first = span.find((f) => f.line)!;
  expect(first.sinceLoad).toBeGreaterThanOrEqual(300);
  // What was actually painted, from the tap to the end: no blank or black frame anywhere.
  const painted = shots.filter((s) => s.at >= tappedAt);
  note(
    `DBG ${shots.length} shots, ${painted.length} painted, ${Math.round(painted.reduce((a, s) => a + s.data.length, 0) / 1024)} KiB`,
  );
  expect(painted.length).toBeGreaterThan(30);
  const light = painted.map((shot) => pngLuminance(Buffer.from(shot.data, 'base64')));
  const blank = light
    .map((l, i) => ({ ...l, at: Math.round(painted[i]!.at - tappedAt) }))
    .filter((l) => l.mean < 6 || l.spread < 3);
  note(
    `${painted.length} painted frames; darkest mean ${Math.min(...light.map((l) => l.mean)).toFixed(1)}, flattest spread ${Math.min(...light.map((l) => l.spread)).toFixed(1)}`,
  );
  expect(blank, JSON.stringify(blank.slice(0, 3))).toEqual([]);
});

test('a scene change quicker than 300 ms shows no loading line', async ({ page }) => {
  await page.goto('/');
  await acceptContentWarning(page);
  await expect(page.getByTestId('menu-single-player')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  // Character and back, three times: the builder's first load may be slow, later ones quick.
  for (let i = 0; i < 6; i++) {
    const [button, next] =
      i % 2 === 0 ? ['menu-character', 'builder-done'] : ['builder-done', 'menu-single-player'];
    await recordFrames(page, `[data-testid="${next}"]`);
    await page.getByTestId(button).click();
    await expect(page.getByTestId(next)).toBeVisible();
    const all = await frames(page);
    const from = all.findIndex((f) => f.loading);
    const to = all.length - 1 - [...all].reverse().findIndex((f) => f.loading);
    const ms = from >= 0 ? all[to]!.t - all[from]!.t : 0;
    const lined = all.some((f) => f.line);
    note(`${button} → ${next}: loading ${Math.round(ms)} ms, line ${lined}`);
    // Shown only when the change took the delay or longer.
    if (lined) expect(ms).toBeGreaterThanOrEqual(300);
  }
});
