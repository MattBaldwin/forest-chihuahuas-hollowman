import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';
import { pngLuminance } from '../support/png-luminance';

/**
 * #353: from the tap on Single Player until the game is up, there is always something on screen
 * saying the game is loading: the menu for the first moments, then "Into the forest…" on its own
 * screen, a still of the forest fetched while the menu was up, which melts out over the first game
 * frame. Never the bare backdrop, never a blank or black frame. Its marks light only as the
 * game's real load steps are done, and turning the phone while it loads changes the picture
 * without waiting for it. A scene change quicker than the delay shows no loading line at all. Checked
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
  /** Its melt has started: once the game's frames run freely. */
  melting: boolean;
  /** The melt's animations as set (delay and duration, ms), on the frames it runs. */
  melt: string;
  /** The picture's orientation, and whether it is showing (fetched and decoded). */
  orientation: string;
  picture: boolean;
  /** How many of the step marks are lit, and how many there are. */
  lit: number;
  marks: number;
  /** How visible the menu's Single Player button and the line really are, fades included. */
  menuSeen: number;
  lineSeen: number;
  /**
   * How much of the tapped screen's backdrop shows through the loading screen's night, and how
   * visible the picture is: a frame with both is a blend of two pictures.
   */
  backdropSeen: number;
  pictureSeen: number;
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
      const seen = (el: Element | null) => {
        let o = el ? 1 : 0;
        for (let e = el; e; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
        return o;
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
          melting: !!document.querySelector('[data-testid="scene-loading"][data-melting]'),
          melt: (() => {
            const cover = document.querySelector('[data-testid="scene-loading"][data-melting]');
            if (!cover) return '';
            const words = document.querySelector(
              '[data-testid="scene-loading-line"]',
            )?.parentElement;
            const timing = (el: Element | null | undefined) =>
              (el?.getAnimations() ?? [])
                .map((a) => a.effect?.getTiming())
                .map((t) => `${Math.round(Number(t?.delay))}+${Math.round(Number(t?.duration))}`)
                .join(',');
            return `words ${timing(words)} all ${timing(cover)}`;
          })(),
          orientation:
            document
              .querySelector('[data-testid="scene-loading-picture"]')
              ?.getAttribute('data-orientation') ?? '',
          picture: !!document.querySelector(
            '[data-testid="scene-loading-picture"][data-ready="true"]',
          ),
          menuSeen: seen(document.querySelector('[data-testid="menu-single-player"]')),
          backdropSeen: (() => {
            // The menu's own root, beside the loading screen: its backdrop.
            const button = document.querySelector('[data-testid="menu-single-player"]');
            const cover = document.querySelector('[data-testid="scene-loading"]');
            if (!button || !cover?.parentElement) return 0;
            const held = Array.from(cover.parentElement.children).find((c) => c.contains(button));
            if (!held) return 0;
            const night = document.querySelector('[data-testid="scene-loading-night"]');
            return seen(held) * (1 - seen(night));
          })(),
          pictureSeen: seen(
            document.querySelector('[data-testid="scene-loading-picture"][data-ready="true"]'),
          ),
          lineSeen: seen(line),
          lit: document.querySelectorAll('[data-testid="scene-loading-steps"] [data-done="true"]')
            .length,
          marks: document.querySelectorAll('[data-testid="scene-loading-steps"] [data-step]')
            .length,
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
  // The menu fetches the loading screen's picture for the way the screen is held.
  await expect.poll(() => pictureFetched(page)).toBe(true);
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
  // The menu's words have gone before the loading screen's come: never both at once.
  const crossed = span.filter((f) => f.menuSeen > 0.05 && f.lineSeen > 0.05);
  expect(crossed, JSON.stringify(crossed.slice(0, 2))).toEqual([]);
  // Nor do two pictures: the menu's backdrop is under the opaque night before the picture comes.
  const blended = span.filter((f) => f.backdropSeen > 0.02 && f.pictureSeen > 0.02);
  expect(blended, JSON.stringify(blended.slice(0, 2))).toEqual([]);
  // (Melting out, the words go first; the frames before then hold them fully up.)
  const steady = lined.filter((f) => !f.leaving);
  expect(Math.min(...steady.map((f) => f.lineOpacity))).toBeGreaterThanOrEqual(0.5);
  // Fetched while the menu was up, the picture is there from the first frame the screen shows.
  expect(span.filter((f) => f.line && !f.picture)).toEqual([]);
  // The marks only ever light, one step at a time, and all of them have lit once the game is up:
  // three since #388 (worldgen, scenery, loaded; the assets mark was never painted before loaded).
  const lit = span.filter((f) => f.line).map((f) => f.lit);
  expect(lit.every((n, i) => i === 0 || n >= lit[i - 1]!)).toBe(true);
  const leaving = span.find((f) => f.leaving)!;
  expect(leaving.marks).toBe(3);
  expect(leaving.lit).toBe(leaving.marks);
  // Going, the lit marks are held, words and all, for 120 ms, so the last thing seen is not two of
  // three; then the words and marks go first (200 ms), and then the picture dissolves straight into
  // the game over 850 ms (#388 review: text first, a 700-1000 ms dissolve, no night between them),
  // the cover's own last 34 ms taking whatever is left. A dip of bare night would be a blank frame,
  // below. The melt starts only once the game's frames run again, not on the handover frame: a
  // melt over the game's first long frame would run out unseen. (At this slowdown, with software
  // rendering, the game then paints a few frames a second, too few to sample the melt itself;
  // `scripts/scene-loading-shots.ts` shoots it at the normal pace.)
  const melting = span.filter((f) => f.melting);
  expect(melting.length).toBeGreaterThan(0);
  expect(span.findIndex((f) => f.melting)).toBeGreaterThan(span.findIndex((f) => f.leaving));
  expect(melting[0]!.lit).toBe(melting[0]!.marks);
  expect(melting[0]!.lineSeen).toBeGreaterThanOrEqual(0.95);
  note(`melt ${melting[0]!.melt}`);
  // words: from 120, over 200; all (the cover): once the mist has passed, from 120 + 1250 = 1370,
  // over 34 (#388 round 3).
  expect(melting[0]!.melt).toBe('words 120+200 all 1370+34');
  note(`marks lit: ${[...new Set(lit)].join(' → ')}`);
  // The line never comes up before the change has taken 300 ms.
  const first = span.find((f) => f.line)!;
  expect(first.sinceLoad).toBeGreaterThanOrEqual(300);
  // What was actually painted, from the tap to the end: no blank or black frame anywhere.
  const painted = shots.filter((s) => s.at >= tappedAt);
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

test('turning the phone while the game loads changes the picture and waits for nothing', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await acceptContentWarning(page);
  await expect(page.getByTestId('menu-single-player')).toBeVisible();
  await expect.poll(() => pictureFetched(page)).toBe(true);
  await recordFrames(page, '[data-testid="game-hud"]', '[data-testid="scene-loading"]');
  await page.getByTestId('menu-single-player').click();
  const picture = page.getByTestId('scene-loading-picture');
  await expect(picture).toHaveAttribute('data-orientation', 'portrait');
  await expect(picture).toHaveAttribute('data-ready', 'true');
  await page.setViewportSize({ width: 844, height: 390 });
  await expect(picture).toHaveAttribute('data-orientation', 'landscape');
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('scene-loading')).toHaveCount(0);
  const all = await frames(page);
  const from = all.findIndex((f) => f.loading);
  const end = all.findIndex((f) => f.hud && !f.cover && !f.leaving);
  const span = all.slice(from, end + 1);
  // Turned, the screen still covers every frame; the sideways picture shows if it has come, and
  // the plain night until then.
  expect(span.filter((f) => !f.menu && !f.cover && !f.assets && !f.hud)).toEqual([]);
  expect(span.some((f) => f.orientation === 'landscape')).toBe(true);
  note(
    `sideways frames: ${span.filter((f) => f.orientation === 'landscape').length}, with the picture: ${span.filter((f) => f.orientation === 'landscape' && f.picture).length}`,
  );
});

/** Whether the page has fetched the loading screen's picture for the way it is held. */
const pictureFetched = (page: Page) =>
  page.evaluate(() => {
    const way = matchMedia('(orientation: portrait)').matches ? 'portrait' : 'landscape';
    return performance
      .getEntriesByType('resource')
      .some((r) => r.name.includes(`forest-${way}`) && r.name.endsWith('.webp'));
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
