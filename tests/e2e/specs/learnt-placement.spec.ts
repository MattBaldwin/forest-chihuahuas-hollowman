import { devices, expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #296 round 11 review: "New recipes / In Crafting" covered the pack button upright and sat on the
 * player's head sideways, touching the crosshair. It has a place of its own now: for every frame it
 * shows, it overlaps no drawn button, card, downed row, name tag, crosshair or the player, in
 * both orientations, with an item in reach and with a teammate down (named by REVIVE).
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
type FchWindow = {
  __FCH__: {
    interaction: { setState(s: { learnt: { id: number; count: number } }): void };
    tag: { player(): Rect | null };
    game: {
      getState(): { lastXpGain: { seq: number } | null };
      setState(p: object): void;
    };
  };
};

/** Shows the note, then a run of frames: where it is and every box it must keep off. */
async function learntFrames(page: Page) {
  return page.evaluate(
    () =>
      new Promise<{ mounted: boolean; note: Rect | null; others: { id: string; box: Rect }[] }[]>(
        (done) => {
          const w = window as unknown as FchWindow;
          w.__FCH__.interaction.setState({
            learnt: { id: 900_000 + (Date.now() % 1000), count: 2 },
          });
          const box = (r: DOMRect): Rect => ({
            left: r.left,
            top: r.top,
            right: r.right,
            bottom: r.bottom,
          });
          const out: {
            mounted: boolean;
            note: Rect | null;
            others: { id: string; box: Rect }[];
          }[] = [];
          const step = () => {
            const el = document.querySelector<HTMLElement>('[data-testid="recipes-learnt"]');
            const shown = el && getComputedStyle(el).visibility !== 'hidden';
            const others = Array.from(
              document.querySelectorAll<HTMLElement>(
                '[data-touch-button], [data-testid="touch-stick"], [data-keep-clear], ' +
                  '[data-testid="downed-stack"], [data-testid="interact-prompt"], ' +
                  '[data-testid="reticle"], [data-testid="open-inventory"], [data-testid="menu"], ' +
                  '[data-testid="xp-bar"], [data-testid="vitals"]',
              ),
            )
              .filter((o) => {
                const s = getComputedStyle(o);
                if (s.display === 'none' || s.visibility === 'hidden') return false;
                if (o.dataset.touchButton !== undefined)
                  return o.dataset.visible === 'true' || Number(s.opacity) > 0;
                return true;
              })
              .map((o) => ({
                id: o.dataset.touchButton ?? o.dataset.testid ?? o.className,
                box: box(o.getBoundingClientRect()),
              }))
              .filter((o) => o.box.right > o.box.left && o.box.bottom > o.box.top);
            const player = w.__FCH__.tag.player();
            if (player) others.push({ id: 'the player', box: { ...player } });
            out.push({
              mounted: !!el,
              note: el && shown ? box(el.getBoundingClientRect()) : null,
              others,
            });
            if (out.length >= 40) done(out);
            else requestAnimationFrame(step);
          };
          requestAnimationFrame(step);
        },
      ),
  );
}

const overlap = (a: Rect, b: Rect) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

for (const [name, device] of [
  ['iPhone 13 portrait', devices['iPhone 13']],
  ['iPhone 13 landscape', devices['iPhone 13 landscape']],
] as const) {
  test(`${name}: the learnt-recipes note keeps off every control, card, the tag and the player`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const { defaultBrowserType: _b, ...dev } = device;
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      // The sparring teen goes down beside the player: a downed row at the top, and its disc.
      await page.goto('/?kit=1&spar=1');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      await page.waitForTimeout(1500);
      const vp = page.viewportSize()!;
      // An award wakes the XP bar, but with a teammate down the top is the downed rows' (#296
      // round 11: sideways the bar sat under them): it stays hidden.
      // A real award: a gain of 0 never wakes it (#296 round 12, H).
      await expect(page.getByTestId('downed-row')).toBeVisible({ timeout: 60_000 });
      await page.evaluate(() => {
        const game = (window as unknown as FchWindow).__FCH__.game;
        const seq = game.getState().lastXpGain?.seq ?? 0;
        game.setState({
          lastXpGain: {
            seq: seq + 1,
            source: 'KILL',
            gained: 5,
            multiplier: 1,
            levelsGained: 0,
            level: 1,
          },
        });
      });
      await page.waitForTimeout(300);
      await expect(page.getByTestId('xp-bar')).toHaveAttribute('data-shown', 'false');
      // With the teammate named on screen (#397: the note once kept off the tag's svg, which covers
      // the whole screen, so with any name up it never showed). Since #397 rule 2 a downed teammate
      // in reach has no tag over the body, and since the blind review of 6b8eaa8b no name by
      // REVIVE either: the row at the top names them, and the note keeps off it.
      await expect(page.locator('[data-touch-button="interact"]')).toContainText(/revive/i, {
        timeout: 60_000,
      });
      const frames = await learntFrames(page);
      note(`${name}: frames ${frames.map((f) => (f.note ? 'N' : f.mounted ? 'h' : '.')).join('')}`);
      // Drawn within a few frames, and from then on, every frame until it is gone (its 2.6 s):
      // never hidden for want of a clear spot.
      const first = frames.findIndex((f) => f.note);
      expect(first, 'the note is drawn').toBeGreaterThanOrEqual(0);
      expect(first, 'the note is drawn within three frames').toBeLessThan(3);
      const last = frames.map((f) => f.mounted).lastIndexOf(true);
      for (let i = first; i <= last; i++)
        expect(frames[i]!.note, `frame ${i}: the note drawn while it is up`).not.toBeNull();
      for (const [i, f] of frames.entries()) {
        if (!f.note) continue;
        const where = `frame ${i}: note ${JSON.stringify(f.note)}`;
        expect(f.note.left, `${where} inside the left edge`).toBeGreaterThanOrEqual(0);
        expect(f.note.top, `${where} inside the top`).toBeGreaterThanOrEqual(0);
        expect(f.note.right, `${where} inside the right edge`).toBeLessThanOrEqual(vp.width);
        expect(f.note.bottom, `${where} inside the bottom`).toBeLessThanOrEqual(vp.height);
        for (const o of f.others)
          expect(overlap(f.note, o.box), `${where} off ${o.id} ${JSON.stringify(o.box)}`).toBe(
            false,
          );
      }
    } finally {
      await context.close();
    }
  });
}
