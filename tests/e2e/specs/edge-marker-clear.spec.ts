import { expect, test, type Browser, type CDPSession, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #393 (the supervisor's play, upright 390 px wide): edge markers sat under the touch buttons,
 * "BACKPACK 12 m" and "CAMP FIRE 18 m" under Light, "COOLER 6 m" under Jump, unreadable. Every
 * marker on the screen's edge, its disc and its label, must be clear of every drawn touch button
 * and the stick, in both orientations. The view is turned a full circle with
 * look drags, checking after each small step, so the marker visits every edge. Then again looking
 * down at the ground, so a marker ahead leaves by the top edge: there it must be clear of the HUD's
 * cards too (the 16 states, upright: YOUR PACK's distance under the clock).
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
interface Overlap {
  heading: number;
  marker: string;
  part: string;
  button: string;
}

interface Handles {
  __FCH__: {
    game: {
      getState(): {
        localEntityId: number | null;
        entities: Record<
          number,
          { transform?: { x: number; y?: number; z: number; yaw?: number } }
        >;
        inventory: { slots: ({ itemId: string } | null)[] } | null;
      };
    };
  };
}

/** Every edge marker and drawn button now, and the player's heading. */
const read = (page: Page) =>
  page.evaluate(async () => {
    for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(() => r(null)));
    const w = window as unknown as Handles;
    const s = w.__FCH__.game.getState();
    const yaw = s.localEntityId === null ? 0 : (s.entities[s.localEntityId]?.transform?.yaw ?? 0);
    const box = (el: Element): Box => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    };
    const markers = Array.from(document.querySelectorAll<HTMLElement>('[data-edge="true"]'))
      .filter((m) => m.style.display !== 'none' && Number(m.style.opacity || '1') > 0.05)
      .map((m) => ({
        text: m.querySelector('[data-part="label"]')?.textContent ?? '',
        parts: (['badge', 'label'] as const).flatMap((part) => {
          const el = m.querySelector(`[data-part="${part}"]`);
          return el && (el as HTMLElement).offsetWidth > 0 ? [{ part, box: box(el) }] : [];
        }),
      }));
    const buttons = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-touch-button][data-visible="true"], [data-testid="touch-stick"]',
      ),
    ).map((b) => ({ id: b.dataset.touchButton ?? 'stick', box: box(b) }));
    // The HUD's cards: the clock, health, the top buttons, the guide line.
    const cards = Array.from(document.querySelectorAll<HTMLElement>('[data-keep-clear]'))
      .filter((c) => c.offsetWidth > 0)
      .map((c) => ({ id: c.dataset.testid ?? 'top-buttons', box: box(c) }));
    return { markers, buttons: [...buttons, ...cards], yaw };
  });

const overlaps = (a: Box, b: Box) =>
  a.right > b.left + 0.5 &&
  a.left < b.right - 0.5 &&
  a.bottom > b.top + 0.5 &&
  a.top < b.bottom - 0.5;

/**
 * Turn the player's view a full circle with look drags (a finger on the right of the screen), and
 * check every edge marker after each step.
 */
async function sweep(page: Page, cdp: CDPSession, what: string, down = 0) {
  const found: Overlap[] = [];
  let seen = 0;
  const edges = new Set<string>();
  const sides = new Set<string>();
  let highest = Infinity;
  const size = page.viewportSize()!;
  const x0 = size.width * 0.72;
  const y0 = size.height * 0.35;
  for (let step = 0; step < 60; step++) {
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: x0, y: y0, id: 2 }],
    });
    for (let i = 1; i <= 3; i++)
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: x0 + i * 6, y: y0 + i * down, id: 2 }],
      });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    const view = await read(page);
    const heading = Math.round((view.yaw * 180) / Math.PI);
    for (const m of view.markers) {
      seen++;
      const b0 = m.parts.find((p) => p.part === 'badge')?.box;
      if (b0) {
        const cx = (b0.left + b0.right) / 2;
        const cy = (b0.top + b0.bottom) / 2;
        const edge =
          cy < size.height * 0.2
            ? 'top'
            : cy > size.height * 0.8
              ? 'bottom'
              : cx < size.width / 2
                ? 'left'
                : 'right';
        edges.add(edge);
        // Which half of the screen, and how high (#397 blind review: 24 px from the controls
        // leaves no room on the right edge sideways, so a marker to the right goes to the
        // bottom edge right of centre; upright, the cards fill the top band while the guide
        // shows, so what is ahead and above rises up a side to just under them).
        sides.add(cx < size.width / 2 ? 'left' : 'right');
        highest = Math.min(highest, cy);
      }
      for (const p of m.parts) {
        for (const b of view.buttons)
          if (overlaps(p.box, b.box))
            found.push({ heading, marker: m.text, part: p.part, button: b.id });
        // Whole on screen (the 16 states: a marker slid round the corner onto the bottom edge
        // kept its label below the disc, off the screen).
        const r = p.box;
        if (
          r.left < -0.5 ||
          r.top < -0.5 ||
          r.right > size.width + 0.5 ||
          r.bottom > size.height + 0.5
        )
          found.push({ heading, marker: m.text, part: p.part, button: 'off-screen' });
      }
    }
  }
  note(
    `${what}: ${seen} edge markers seen on ${[...edges].join(', ')}, ${found.length} overlaps ${JSON.stringify(found.slice(0, 8))}`,
  );
  return { found, seen, edges, sides, highest };
}

const RUNS = [
  ['upright', { width: 390, height: 844 }],
  ['sideways', { width: 844, height: 390 }],
] as const;

/** A game before a supply crate, backed away from it so its marker shows on the edge. */
async function open(browser: Browser, viewport: { width: number; height: number }) {
  const context = await browser.newContext({
    viewport,
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  // Before a supply crate, which the guide's search step points at.
  await page.goto('/?kit=1&guide=1&spawn=container.supply-crate');
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('touch-controls')).toBeVisible({ timeout: 90_000 });
  await expect(page.getByTestId('loading-screen')).toBeHidden({ timeout: 90_000 });
  await page.evaluate(() => document.fonts.ready);
  // Back away from the crate: past the guide's first step (walk 3 m), and far enough
  // that the crate is not at hand, so its marker shows.
  const cdp = await context.newCDPSession(page);
  const stick = await page.getByTestId('touch-stick').boundingBox();
  const sx = stick!.x + stick!.width / 2;
  const sy = stick!.y + stick!.height / 2;
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', y: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x: sx, y, id: 1 }],
    });
  await touch('touchStart', sy);
  for (let i = 1; i <= 6; i++) await touch('touchMove', sy + i * 10);
  await page.waitForTimeout(2500);
  await touch('touchEnd', sy);
  await expect(page.locator('[data-edge]').first()).toBeAttached({ timeout: 20_000 });
  return { context, page, cdp };
}

// One sweep per test, each with its own load (the two in one test took most of the limit on a
// slow machine, sideways).
for (const [what, viewport] of RUNS) {
  test(`edge markers and their labels stay clear of every touch button, ${what} (#393)`, async ({
    browser,
  }) => {
    // A sweep of 60 drags, each read after three frames: nearly 150 s on a slow machine.
    test.setTimeout(480_000);
    const { context, page, cdp } = await open(browser, viewport);
    try {
      const result = await sweep(page, cdp, what);
      expect([...result.sides].sort(), 'the marker visited both sides').toEqual(
        expect.arrayContaining(['left', 'right']),
      );
      expect(result.seen, 'markers reached the edges').toBeGreaterThan(5);
      expect(result.found, 'nothing on the edge under a button').toEqual([]);
    } finally {
      await context.close();
    }
  });

  test(`looking down, edge markers and their labels stay clear of the touch buttons and cards, ${what} (#393)`, async ({
    browser,
  }) => {
    test.setTimeout(480_000);
    const { context, page, cdp } = await open(browser, viewport);
    try {
      // The drags pitch the camera to its lowest within a few steps, and go round.
      const low = await sweep(page, cdp, `${what}, looking down`, 6);
      // Upright the crate ahead leaves upward: by the top edge, or, while the cards fill the top
      // band, high on a side just under them. Sideways the wide view keeps it on the sides.
      if (what === 'upright')
        expect(low.highest, 'a marker left upward').toBeLessThan(viewport.height * 0.3);
      expect(low.found, 'nothing on the top edge under a card').toEqual([]);
    } finally {
      await context.close();
    }
  });
}
