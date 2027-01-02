import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { openPlayer } from '../support/players';

/**
 * #337: health, the amount a hit took and where it came from, from a real hit. On the sparring
 * ground (`?spar=1`, test builds only) the duelist stands ahead and to the player's right and
 * swings at them every few seconds of game time; the HUD shows each blow as it lands.
 */

// Small, as combat-presentation.spec.ts: nothing here reads pixels.
test.use({ viewport: { width: 640, height: 360 } });

const opened: Page[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo);
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
});

interface Seen {
  side: string | null;
  angle: number;
  lost: string | null;
  health: number;
  max: number;
  /** Points along the ring and the slash, and every HUD card, as drawn when the mark came (#397). */
  mark: number[][];
  ring: Record<string, string | undefined>;
  cards: number[][];
}

test('a real hit shows on the health bar, with its amount and its direction (#337)', async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const page = await openPlayer(browser, 'Spar', '/?spar=1');
  opened.push(page);
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
  const vitals = page.getByTestId('vitals');
  await expect(vitals).toBeAttached({ timeout: 60_000 });

  // The hit mark lives under two seconds, and a loaded software renderer can take seconds a
  // frame: the page records the first one as it is drawn rather than the test polling for it.
  await page.evaluate(() => {
    const w = window as unknown as { __seenHit?: Seen };
    const look = () => {
      const mark = document.querySelector<HTMLElement>('[data-testid="hit-mark"]');
      if (!mark || w.__seenHit) return;
      const bar = document.querySelector<HTMLElement>('[data-testid="health-bar"]')!;
      w.__seenHit = {
        side: mark.dataset.side ?? null,
        angle: Number(mark.dataset.angle),
        lost: document.querySelector('[data-testid="health-lost"]')?.textContent ?? null,
        health: Number(bar.getAttribute('aria-valuenow')),
        max: Number(bar.getAttribute('aria-valuemax')),
        ring: { centre: mark.dataset.centre, above: mark.dataset.above, angle: mark.dataset.angle },
        // Points along the ring and the slash as drawn (the svg fills the screen from its corner).
        mark: ['hit-ring', 'hit-slash'].flatMap((id) => {
          const path = document.querySelector<SVGPathElement>(`[data-testid="${id}"]`)!;
          const length = path.getTotalLength();
          return Array.from({ length: 61 }, (_, i) => {
            const p = path.getPointAtLength((length * i) / 60);
            return [p.x, p.y];
          });
        }),
        cards: Array.from(document.querySelectorAll('[data-keep-clear]'), (el) => {
          const b = el.getBoundingClientRect();
          return [b.left, b.top, b.right, b.bottom];
        }).filter(([l, t, r, b]) => r! > l! && b! > t!),
      };
    };
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true });
  });
  await page.waitForFunction(() => '__seenHit' in window, null, { timeout: 120_000 });
  const seen = await page.evaluate(() => (window as unknown as { __seenHit: Seen }).__seenHit);
  note(`first hit: ${JSON.stringify(seen)}`);

  // The duelist stands ahead and to the right (45 degrees off): the mark points there.
  expect(['FRONT', 'RIGHT']).toContain(seen.side);
  expect(seen.angle).toBeGreaterThan(10);
  expect(seen.angle).toBeLessThan(80);
  // #397 review of the fight films: the mark is clear of every panel (it seemed hidden behind them).
  expect(seen.cards.length).toBeGreaterThan(0);
  note(`ring: ${JSON.stringify(seen.ring)} cards ${JSON.stringify(seen.cards)}`);
  for (const [x, y] of seen.mark)
    for (const [cl, ct, cr, cb] of seen.cards)
      expect(
        x! > cl! - 2 && x! < cr! + 2 && y! > ct! - 2 && y! < cb! + 2,
        `mark at ${[x, y]} on card ${[cl, ct, cr, cb]}`,
      ).toBe(false);
  // The amount it took is shown, and the bar fell by it.
  expect(seen.lost).toMatch(/^−\d+$/);
  // (the duelist may already have landed one before the page started watching).
  expect(seen.health).toBeLessThan(seen.max);
  // Hurt, the card shows (it fades only at full health, out of a fight).
  await expect(vitals).toHaveAttribute('data-shown', 'true');
  // The number matches the bar, read in the same frame (health comes back between two reads).
  const pair = await page.evaluate(() => {
    const q = (id: string) => document.querySelector(`[data-testid="${id}"]`);
    return {
      shown: Number(q('health-value')?.textContent),
      bar: Number(q('health-bar')?.getAttribute('aria-valuenow')),
    };
  });
  expect(pair.shown).toBe(pair.bar);
});
