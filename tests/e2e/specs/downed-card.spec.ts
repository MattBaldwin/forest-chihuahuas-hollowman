import { devices, expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #296 round 9: with the player down, "You're down" covered the pack and menu buttons upright
 * (the top bar grew a second clock line and a button row under it), and sideways the downed
 * teammate's plate lay under the card, then on a dim-drawn Use and in the screen's inset. The
 * duelist downs the player (`?sparHit=100`) beside the downed sparring teen; for a second of
 * frames the card covers no other card or control, and the plate is whole and covers none.
 * Round 10: the plate is now a ring disc on the body; the same holds for it.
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
interface Named {
  id: string;
  box: Rect;
}

/** A second of frames: the card, the plate and every other drawn card and control, each frame. */
async function frames(page: Page) {
  return page.evaluate(
    () =>
      new Promise<
        {
          card: Rect | null;
          stack: Rect | null;
          rows: number;
          more: string;
          plate: Rect | null;
          ground: boolean;
          others: Named[];
        }[]
      >((done) => {
        const box = (r: DOMRect) => ({
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
        });
        const out: {
          card: Rect | null;
          stack: Rect | null;
          rows: number;
          more: string;
          plate: Rect | null;
          ground: boolean;
          others: Named[];
        }[] = [];
        const step = () => {
          const card = document.querySelector<HTMLElement>('[data-testid="downed-screen"]');
          // #296 round 10: the teammate's marker is a ring disc (its badge) on their body.
          const marker = document.querySelector<HTMLElement>(
            '[data-testid="status-markers"] [data-layout="ring"]',
          );
          const label = marker?.querySelector<HTMLElement>('[class*="badge"]') ?? null;
          // Round 12: close by, no disc but a ring on the ground (the disc is hidden then).
          const shown =
            marker &&
            getComputedStyle(marker).display !== 'none' &&
            getComputedStyle(marker).visibility !== 'hidden';
          const stack = document.querySelector<HTMLElement>('[data-testid="downed-stack"]');
          out.push({
            card: card ? box(card.getBoundingClientRect()) : null,
            stack: stack ? box(stack.getBoundingClientRect()) : null,
            rows: document.querySelectorAll('[data-testid="downed-row"]').length,
            more: document.querySelector('[data-testid="downed-row-more"]')?.textContent ?? '',
            plate: label && shown ? box(label.getBoundingClientRect()) : null,
            ground: marker?.dataset.mode === 'ground',
            others: Array.from(
              document.querySelectorAll<HTMLElement>(
                '[data-touch-button], [data-testid="touch-stick"], [data-keep-clear]',
              ),
            )
              .filter(
                (el) =>
                  el !== card &&
                  (el.dataset.touchButton === undefined ||
                    el.dataset.visible === 'true' ||
                    Number(getComputedStyle(el).opacity) > 0),
              )
              .map((el) => ({
                id: el.dataset.touchButton ?? el.dataset.testid ?? el.className,
                box: box(el.getBoundingClientRect()),
              })),
          });
          if (out.length >= 60) done(out);
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
}

const overlap = (a: Rect, b: Rect) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

for (const [name, device] of [
  ['iPhone 13 portrait', devices['iPhone 13']],
  ['iPhone 13 landscape', devices['iPhone 13 landscape']],
] as const) {
  test(`${name}: "You're down" and a downed teammate's plate keep off every card and control`, async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const { defaultBrowserType: _b, ...dev } = device;
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      await page.goto('/?kit=1&spar=1&sparHit=100');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      // Armed with the kit's stick: the duelist squares up to an armed player.
      await page.keyboard.press('KeyI');
      await expect(page.getByTestId('inventory')).toBeVisible();
      const slot = await page.evaluate(() =>
        (
          window as unknown as {
            __FCH__: {
              game: { getState(): { inventory?: { slots: ({ itemId: string } | null)[] } } };
            };
          }
        ).__FCH__.game
          .getState()
          .inventory?.slots.findIndex((x) => x?.itemId === 'item.stick'),
      );
      await page.getByTestId(`inv-${slot}`).focus();
      await page.keyboard.press('e');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('inventory')).toHaveCount(0);
      // #397: every frame from the moment the card is there, its opacity and its count.
      await page.evaluate(() => {
        const seen: { t: number; opacity: number; count: string }[] = [];
        (window as unknown as { __cardFrames: typeof seen }).__cardFrames = seen;
        // The clock starts when the card's arrival does: its animation's own start, on the same
        // clock as the frames (the document timeline). Not the first frame that sees the card: a
        // frame can come hundreds of ms after it went in under load, and since the merge of main
        // (b817e507) the player can be down before this starts watching (the card already there, its
        // animation 433 ms along at the first frame seen).
        let first = 0;
        const step = (now: number) => {
          const card = document.querySelector<HTMLElement>('[data-testid="downed-screen"]');
          if (card) {
            const arrive = card
              .getAnimations()
              .find((a) => (a as CSSAnimation).animationName?.includes('card-arrive'));
            first ||= arrive?.startTime == null ? now : Number(arrive.startTime);
            seen.push({
              t: now - first,
              opacity: Number(getComputedStyle(card).opacity),
              count:
                card.querySelector('[data-testid="downed-countdown"]')?.textContent?.trim() ?? '',
            });
          }
          if (!card || now - first < 1600) requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      await expect(page.getByTestId('downed-screen')).toBeVisible({ timeout: 150_000 });
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (window as unknown as { __cardFrames: { t: number }[] }).__cardFrames.at(-1)?.t ?? 0,
          ),
        )
        .toBeGreaterThanOrEqual(1500);
      const arrival = await page.evaluate(
        () =>
          (window as unknown as { __cardFrames: { t: number; opacity: number; count: string }[] })
            .__cardFrames,
      );
      // The fall first: the card is not seen for about its length (0.8 s)...
      for (const f of arrival.filter((f) => f.t < 650))
        expect(f.opacity, `at ${Math.round(f.t)} ms the card waits for the fall`).toBeLessThan(
          0.05,
        );
      // ...while its count runs from the start, then it is all there.
      expect(arrival[0]?.count, 'the count is there from the first frame').toMatch(/\d:\d\d/);
      expect(arrival.at(-1)!.opacity, 'whole once the fall is done').toBe(1);
      await expect(
        page.locator('[data-testid="status-markers"] [data-layout="ring"]').first(),
      ).toBeAttached({ timeout: 90_000 });
      await page.waitForTimeout(800);
      // #296 round 11 review: down, nothing can be aimed, so no crosshair and no hit mark (the
      // dot showed cut by this card, or faint through it).
      await expect(page.getByTestId('reticle')).toHaveCount(0);
      await expect(page.getByTestId('hit-mark')).toHaveCount(0);
      // #397 rule 4, the supervisor's decision: down alone (single player), no stick and no
      // Light, and the card says what happens at 0:00.
      expect(
        await page
          .getByTestId('touch-stick')
          .evaluate((e) => getComputedStyle(e).visibility)
          .catch(() => 'hidden'),
        'down alone: no stick',
      ).toBe('hidden');
      await expect(page.getByTestId('touch-flashlight')).toHaveAttribute('data-visible', 'false');
      await expect(page.getByTestId('downed-screen')).toContainText('0:00');
      const vp = page.viewportSize()!;
      let plates = 0;
      let grounds = 0;
      let covering = 0;
      for (const [i, f] of (await frames(page)).entries()) {
        expect(f.card, `frame ${i}: the card`).not.toBeNull();
        // #296 round 12, G: down themselves, one teammate row (the teen) and a tight card; the
        // stack ends above 40% of the height upright and 45% sideways.
        expect(f.rows, `frame ${i}: one teammate row`).toBe(1);
        expect(f.more, `frame ${i}: nobody else down, no "+N"`).toBe('');
        const limit = (vp.height > vp.width ? 0.4 : 0.45) * vp.height;
        expect(f.stack!.bottom, `frame ${i}: the stack ends above ${limit}`).toBeLessThan(limit);
        // #397 review: low in the picture, off the fight (at the top it cut enemies at the legs).
        expect(f.card!.top, `frame ${i}: the card low, under 60% of the height`).toBeGreaterThan(
          0.6 * vp.height,
        );
        for (const o of f.others)
          expect(
            overlap(f.card!, o.box),
            `frame ${i}: card off ${o.id} ${JSON.stringify(o.box)}`,
          ).toBe(false);
        if (f.ground) grounds++;
        if (!f.plate) continue;
        plates++;
        const where = `frame ${i}: plate ${JSON.stringify(f.plate)}`;
        expect(f.plate.left, `${where} inside the left edge`).toBeGreaterThanOrEqual(0);
        expect(f.plate.top, `${where} inside the top`).toBeGreaterThanOrEqual(0);
        expect(f.plate.right, `${where} inside the right edge`).toBeLessThanOrEqual(vp.width);
        expect(f.plate.bottom, `${where} inside the bottom`).toBeLessThanOrEqual(vp.height);
        // Round 10: the disc rises off the body (or slides along the edge) clear of the card and
        // the controls, eased over about 150 ms: a frame or two on the way, never a run of them.
        const on = [{ id: 'the card', box: f.card! }, ...f.others].find((o) =>
          overlap(f.plate!, o.box),
        );
        covering = on ? covering + 1 : 0;
        expect(covering, `${where} not left on ${on?.id} ${JSON.stringify(on?.box)}`).toBeLessThan(
          12,
        );
      }
      note(`${name}: ${plates} frames with the plate drawn, ${grounds} with the ground ring`);
      expect(plates + grounds, 'the marker was drawn').toBeGreaterThan(30);
    } finally {
      await context.close();
    }
  });
}
