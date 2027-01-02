import { writeFileSync } from 'node:fs';
import { devices, expect, test } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #397 follow-up 2 (the supervisor): with the foe hidden behind the player, the target diamond
 * sat over the player's own head (frames 10 and 20 sideways) and read as marking them. On the
 * sparring ground the camera is turned round the player in small looks; in every frame the
 * diamond shows with the foe behind the player, it keeps off the player's own body (the box of
 * their bones on screen) and the column over their head. Both ways up, and the sweep must pass
 * the foe behind the player at least once.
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
interface Shape {
  head: { x: number; y: number; r: number };
  body: Box;
}
interface Frame {
  mark: Box | null;
  me: Box | null;
  foe: Box | null;
  shape: Shape | null;
}
/** How high over the player's head the diamond keeps out, px (`OVER_HEAD` in the client). */
const OVER_HEAD = 60;

for (const [way, device] of [
  ['upright', 'iPhone 13'],
  ['sideways', 'iPhone 13 landscape'],
] as const)
  test(`${way}: the diamond never sits on the player, the foe behind them (#397 follow-up 2)`, async ({
    browser,
  }, testInfo) => {
    test.setTimeout(240_000);
    const { defaultBrowserType: _b, ...dev } = devices[device];
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      await page.goto('/?kit=1&spar=1');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      note(`${way}: in the game`);
      await expect(page.getByTestId('touch-block')).toHaveAttribute('data-visible', 'true', {
        timeout: 60_000,
      });
      note(`${way}: the foe is up`);
      // Sample every frame while the look is dragged round.
      await page.evaluate(() => {
        const w = window as unknown as {
          __FCH__: { game: { getState(): { localEntityId: number | null } } };
          __FCH_COMBAT__: {
            bodyBox(id: number, pad?: number): Box | null;
            playerShape(): unknown;
          };
          __marks: Frame[];
          __foe: number | null;
        };
        interface Box {
          left: number;
          top: number;
          right: number;
          bottom: number;
        }
        interface Frame {
          mark: Box | null;
          me: Box | null;
          foe: Box | null;
          shape: unknown;
        }
        w.__marks = [];
        const step = () => {
          const id = w.__FCH__.game.getState().localEntityId;
          const el = document.querySelector<HTMLElement>('[data-testid="foe-mark"]');
          const r = el?.getBoundingClientRect();
          const foeId = w.__foe;
          w.__marks.push({
            mark:
              r && el?.dataset.shown === 'true'
                ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
                : null,
            me: id === null ? null : w.__FCH_COMBAT__.bodyBox(id, 0.02),
            foe: foeId === null ? null : w.__FCH_COMBAT__.bodyBox(foeId, 0),
            shape: w.__FCH_COMBAT__.playerShape(),
          });
          requestAnimationFrame(step);
        };
        w.__foe = null;
        requestAnimationFrame(step);
      });
      // The foe: the nearest other fighter.
      await page.evaluate(() => {
        const w = window as unknown as {
          __FCH__: {
            game: {
              getState(): {
                localEntityId: number | null;
                entities: Record<
                  number,
                  {
                    id: number;
                    transform?: { x: number; z: number };
                    player?: unknown;
                    enemy?: unknown;
                  }
                >;
              };
            };
          };
          __foe: number | null;
          __FCH_COMBAT__: { bodyBox(id: number, pad?: number): unknown };
        };
        const s = w.__FCH__.game.getState();
        const me = s.localEntityId === null ? undefined : s.entities[s.localEntityId];
        let best: number | null = null;
        let near = Infinity;
        for (const [key, e] of Object.entries(s.entities)) {
          const id = Number(key);
          if (!e.transform || id === s.localEntityId || !me?.transform) continue;
          const d = Math.hypot(e.transform.x - me.transform.x, e.transform.z - me.transform.z);
          if (d < near && w.__FCH_COMBAT__.bodyBox(id, 0)) {
            near = d;
            best = id;
          }
        }
        w.__foe = best;
      });
      const cdp = await context.newCDPSession(page);
      const size = page.viewportSize()!;
      const x0 = size.width * 0.72;
      const y0 = size.height * 0.35;
      // Seventy small looks, or as many as fit in 100 s: on a heavy build (the playable) frames
      // come slower and the full sweep outran the test's time.
      const sweepEnd = Date.now() + 100_000;
      let looks = 0;
      for (let i = 0; i < 70 && Date.now() < sweepEnd; i++, looks++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x: x0, y: y0, id: 2 }],
        });
        for (let k = 1; k <= 3; k++)
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: x0 + k * 6, y: y0, id: 2 }],
          });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await page.waitForTimeout(60);
      }
      const frames = await page.evaluate(() => (window as unknown as { __marks: Frame[] }).__marks);
      writeFileSync(testInfo.outputPath('frames.json'), JSON.stringify(frames));
      const meets = (a: Box, b: Box) =>
        a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      let behind = 0;
      let shown = 0;
      const bad: string[] = [];
      for (const [i, f] of frames.entries()) {
        // The foe behind the player: farther off (its feet higher on the screen) and its middle
        // within the player's width.
        if (f.me && f.foe) {
          const cx = (f.foe.left + f.foe.right) / 2;
          if (f.foe.bottom < f.me.bottom - 2 && cx > f.me.left && cx < f.me.right) behind++;
        }
        if (!f.mark || !f.shape) continue;
        shown++;
        // On the player, or over their head: their drawn outline and the column up to OVER_HEAD
        // over it (the old lift stood 14 px over the head and read as the player's own mark).
        const { head, body } = f.shape;
        const column = {
          left: Math.min(body.left, head.x - head.r),
          right: Math.max(body.right, head.x + head.r),
          top: head.y - head.r - OVER_HEAD,
          bottom: body.bottom,
        };
        if (meets(f.mark, column)) bad.push(`frame ${i}: ${JSON.stringify(f)}`);
      }
      note(
        `${way}: ${looks} looks, ${frames.length} frames, the foe behind the player in ${behind}, the diamond in ${shown}, ${bad.length} on or over the player`,
      );
      for (const k of [0, 150, 300, 450, 600, 750])
        if (frames[k]) note(`${way}: frame ${k}: ${JSON.stringify(frames[k])}`);
      expect(behind, 'the sweep passes the foe behind the player').toBeGreaterThan(0);
      expect(bad.slice(0, 3), 'the diamond on or over the player').toEqual([]);
    } finally {
      await context.close();
    }
  });
