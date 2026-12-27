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
