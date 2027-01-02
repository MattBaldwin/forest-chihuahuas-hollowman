import { devices, expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #397 follow-up (the supervisor's fall films): "You're down" hid the lower half of the body
 * through the whole fall, upright and sideways, and "You woke at camp" the whole get-up sideways.
 * The cards now keep off the local player's own body, measured from its bones (lying or rising).
 * The follow camera of the sparring ground keeps the body clear of the cards' own places, so the
 * check lays the body's box where a fight's camera puts it (`pinOwnBody`): under the card. The
 * card moves off it (upright lower, over the emptied controls; sideways to a side, or as one
 * line), and covers no card or control there either.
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
const overlap = (a: Rect, b: Rect) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

type Combat = {
  pinOwnBody(b: (Rect & { headUp: number | null }) | null): void;
  ownBody(): (Rect & { headUp: number | null }) | null;
};

/** The card's box, and every other drawn card and control (not hidden, not faded out). */
async function look(page: Page, card: string) {
  return page.evaluate((card) => {
    const el = document.querySelector<HTMLElement>(`[data-testid="${card}"]`);
    const box = (r: DOMRect) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    const others = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[data-keep-clear], [data-touch-button], [data-testid="touch-stick"]',
      ),
    )
      .filter((o) => o !== el && !el?.contains(o))
      .filter((o) => {
        const s = getComputedStyle(o);
        return s.visibility !== 'hidden' && Number(s.opacity) > 0.2;
      })
      .map((o) => ({ id: o.dataset.testid ?? o.className, box: box(o.getBoundingClientRect()) }))
      .filter((o) => o.box.right > o.box.left && o.box.bottom > o.box.top);
    return {
      spot: el?.dataset.offBody ?? '',
      card: el ? box(el.getBoundingClientRect()) : null,
      line: el?.dataset.line === 'true',
      others,
    };
  }, card);
}

/** Lay the body's box over the middle of the card (a fight's close camera), then let it settle. */
async function bodyUnder(page: Page, card: Rect): Promise<Rect> {
  const mid = (card.left + card.right) / 2;
  const body = {
    left: mid - 60,
    right: mid + 60,
    top: card.top - 140,
    bottom: card.top + (card.bottom - card.top) / 2,
    headUp: 0.3,
  };
  await page.evaluate(
    (b) => (window as unknown as { __FCH_COMBAT__: Combat }).__FCH_COMBAT__.pinOwnBody(b),
    body,
  );
  await page.waitForTimeout(700);
  return body;
}

async function check(page: Page, name: string, card: string): Promise<void> {
  const before = await look(page, card);
  expect(before.card, `${card} shown`).not.toBeNull();
  const body = await bodyUnder(page, before.card!);
  for (let i = 0; i < 5; i++) {
    const f = await look(page, card);
    expect(f.card, `${card} shown`).not.toBeNull();
    if (i === 0) {
      note(
        `${name}: ${card} body ${JSON.stringify(body)} spot ${f.spot} others ${JSON.stringify(f.others.map((o) => `${o.id} ${Object.values(o.box).map(Math.round).join(',')}`))}`,
      );
      note(
        `${name}: ${card} from ${JSON.stringify(before.card)} to ${JSON.stringify(f.card)}${f.line ? ' as one line' : ''}`,
      );
    }
    if (overlap(f.card!, body))
      note(
        `${name}: ${card} frame ${i} spot ${f.spot} card ${JSON.stringify(f.card)} body ${JSON.stringify(body)} others ${JSON.stringify(f.others.map((o) => `${o.id} ${Object.values(o.box).map(Math.round).join(',')}`))}`,
      );
    expect(overlap(f.card!, body), `${card} off the body ${JSON.stringify(f.card)}`).toBe(false);
    for (const o of f.others)
      expect(overlap(f.card!, o.box), `${card} off ${o.id} ${JSON.stringify(o.box)}`).toBe(false);
    await page.waitForTimeout(150);
  }
  await page.evaluate(() =>
    (window as unknown as { __FCH_COMBAT__: Combat }).__FCH_COMBAT__.pinOwnBody(null),
  );
}

/** Push the stick up from inside the page for 1.4 s (touches from outside land late). */
async function walkOut(page: Page): Promise<void> {
  const box = await page.getByTestId('touch-stick').boundingBox();
  if (!box) throw new Error('no touch stick');
  await page.evaluate(
    (box) =>
      new Promise<void>((done) => {
        const root = document.querySelector('[data-testid="touch-controls"]') as HTMLElement;
        const x = box.x + box.width / 2;
        const y = box.y + box.height / 2;
        const fire = (type: string, at: number) =>
          root.dispatchEvent(
            new PointerEvent(type, {
              pointerId: 71,
              pointerType: 'touch',
              clientX: x,
              clientY: at,
              bubbles: true,
              isPrimary: true,
            }),
          );
        fire('pointerdown', y);
        fire('pointermove', y - box.height * 0.45);
        setTimeout(() => {
          fire('pointerup', y);
          done();
        }, 1400);
      }),
    box,
  );
}

for (const [name, device] of [
  ['iPhone 13 portrait', devices['iPhone 13']],
  ['iPhone 13 landscape', devices['iPhone 13 landscape']],
] as const) {
  test(`${name}: the down and wake cards never cover the player's own body`, async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const { defaultBrowserType: _b, ...dev } = device;
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      // `?spar=down`: once the player has walked 3 m out of camp and stopped, the executioner
      // downs them, once; they bleed out (40 s) and wake at camp.
      await page.goto('/?kit=1&spar=down');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      // Every frame from the walk on: the card's box and opacity, the body's box and head.
      await page.evaluate(() => {
        const w = window as unknown as {
          __FCH_COMBAT__: Combat;
          __fall: {
            t: number;
            opacity: number;
            card: Rect | null;
            body: Rect | null;
            headUp: number | null;
          }[];
        };
        w.__fall = [];
        const t0 = performance.now();
        const step = () => {
          const el = document.querySelector<HTMLElement>('[data-testid="downed-screen"]');
          if (el) {
            const r = el.getBoundingClientRect();
            const b = w.__FCH_COMBAT__.ownBody();
            w.__fall.push({
              t: performance.now() - t0,
              opacity: Number(getComputedStyle(el).opacity),
              card: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
              body: b && { left: b.left, top: b.top, right: b.right, bottom: b.bottom },
              headUp: b?.headUp ?? null,
            });
          }
          if (
            w.__fall.length < 400 &&
            !(el && el.dataset.lying === 'true' && w.__fall.length > 200)
          )
            requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      });
      await walkOut(page);
      await expect(page.getByTestId('downed-screen')).toHaveAttribute('data-lying', 'true', {
        timeout: 150_000,
      });
      await expect(page.getByTestId('downed-screen')).toHaveCSS('opacity', '1');
      await page.waitForTimeout(1500);
      const fall = await page.evaluate(
        () =>
          (
            window as unknown as {
              __fall: {
                t: number;
                opacity: number;
                card: Rect | null;
                body: Rect | null;
                headUp: number | null;
              }[];
            }
          ).__fall,
      );
      // The fall: while the head is up, the card is not seen (it came with the blow and hid it).
      const falling = fall.filter((f) => f.headUp !== null && f.headUp > 0.6);
      expect(falling.length, 'the fall was watched').toBeGreaterThan(0);
      for (const f of falling)
        expect(
          f.opacity,
          `at ${Math.round(f.t)} ms, head ${f.headUp?.toFixed(2)} m up: the card waits`,
        ).toBeLessThan(0.05);
      // Once it is seen, it never covers the body (the real one, as the camera frames it here).
      const seen = fall.filter((f) => f.opacity > 0.05 && f.card && f.body);
      for (const f of seen)
        expect(
          overlap(f.card!, f.body!),
          `at ${Math.round(f.t)} ms: card ${JSON.stringify(f.card)} off body ${JSON.stringify(f.body)}`,
        ).toBe(false);
      note(
        `${name}: ${falling.length} frames falling, card unseen; ${seen.length} seen, off the body`,
      );
      await check(page, name, 'downed-screen');
      await expect(page.getByTestId('woke-at-camp')).toBeVisible({ timeout: 120_000 });
      await check(page, name, 'woke-at-camp');
    } finally {
      await context.close();
    }
  });
}
