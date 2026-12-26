import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #353: from the tap on Single Player until the game's HUD is drawn, there is always text on
 * screen saying the game is loading: the menu for the first moments, then "Into the forest…".
 * Never the bare backdrop. A scene change quicker than that delay shows no loading line at all.
 * Checked on every frame the page paints, with the CPU slowed to stand in for a phone.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo));

/** Chrome's CPU slowdown, as `scripts/find-hitch.ts` uses for a phone. */
const SLOWDOWN = 4;

interface Frame {
  t: number;
  loading: boolean;
  hud: boolean;
  menu: boolean;
  line: string;
  lineOpacity: number;
  assets: boolean;
}

/** Record every painted frame until `until` matches, in the page. */
async function recordFrames(page: Page, until: string): Promise<void> {
  await page.evaluate((stop) => {
    type Dev = { __FCH__: { app: { getState(): { loading: boolean } } }; __frames: unknown[] };
    const w = window as unknown as Dev;
    w.__frames = [];
    const visible = (el: Element | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
    };
    const frame = () => {
      const line = document.querySelector('[data-testid="scene-loading-line"]');
      w.__frames.push({
        t: performance.now(),
        loading: w.__FCH__.app.getState().loading,
        hud: visible(document.querySelector('[data-testid="game-hud"]')),
        menu: visible(document.querySelector('[data-testid="menu-single-player"]')),
        line: visible(line) ? (line?.textContent ?? '') : '',
        lineOpacity: line ? Number(getComputedStyle(line).opacity) : 0,
        assets: visible(document.querySelector('[data-testid="loading-screen"]')),
      });
      if (!document.querySelector(stop)) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }, until);
}

const frames = (page: Page) =>
  page.evaluate(() => (window as unknown as { __frames: Frame[] }).__frames);

test('says the game is loading on every frame from the tap until the HUD', async ({ page }) => {
  await page.goto('/');
  await acceptContentWarning(page);
  await expect(page.getByTestId('menu-single-player')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWDOWN });
  await recordFrames(page, '[data-testid="game-hud"]');
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const all = await frames(page);
  const from = all.findIndex((f) => f.loading);
  const to = all.findIndex((f) => f.hud);
  expect(from).toBeGreaterThanOrEqual(0);
  expect(to).toBeGreaterThan(from);
  const span = all.slice(from, to);
  const ms = all[to]!.t - all[from]!.t;
  note(`${span.length} frames over ${Math.round(ms)} ms from the tap to the HUD`);
  // Every frame says something: the menu that was tapped, the line, or the assets' progress.
  const bare = span.filter((f) => !f.menu && !f.line && !f.assets);
  expect(bare, JSON.stringify(bare.slice(0, 3))).toEqual([]);
  // A slow load (it is, at this slowdown) gets the line, plainly legible.
  const lined = span.filter((f) => f.line);
  expect(lined.length).toBeGreaterThan(0);
  expect(lined.every((f) => f.line === 'Into the forest…')).toBe(true);
  expect(Math.min(...lined.map((f) => f.lineOpacity))).toBeGreaterThanOrEqual(0.5);
  // The line never comes up before the change has taken 300 ms.
  const first = span.find((f) => f.line)!;
  expect(first.t - all[from]!.t).toBeGreaterThanOrEqual(300);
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
