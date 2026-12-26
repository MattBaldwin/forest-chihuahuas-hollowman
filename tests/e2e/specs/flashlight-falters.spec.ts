import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #380: a flashlight running low falters before it dies. Test starts → Failing flashlight starts
 * a night with 75 s of light: it shines fully for its first 15 s (some of them while the game
 * loads), then the sim says it is low (on the roster, and privately to its holder) and the drawn
 * beam dims. With reduced motion the dimming is steady, so its brightness can be read exactly.
 */

interface Figure {
  local: boolean;
  beam: boolean;
  beamLevel: number;
}

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

const light = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as {
      __FCH_FIGURES__: () => Figure[];
      __FCH_SESSION__: {
        welcome?: { entityId: number };
        mirror: {
          get(id: number): { player?: { light?: { on: boolean; low?: true } } } | undefined;
        };
      };
      __FCH__: { game: { getState(): { recentEvents: { type: string; reason?: string }[] } } };
    };
    const s = w.__FCH_SESSION__;
    const id = s.welcome?.entityId;
    const sim = id === undefined ? undefined : s.mirror.get(id)?.player?.light;
    const drawn = w.__FCH_FIGURES__().find((f) => f.local);
    const told = w.__FCH__.game
      .getState()
      .recentEvents.some((e) => e.type === 'LIGHT_CHANGED' && e.reason === 'LOW');
    return {
      on: sim?.on ?? null,
      low: sim?.low === true,
      told,
      beam: drawn?.beam ?? null,
      level: drawn?.beamLevel ?? null,
    };
  });

test('a failing flashlight is told low and drawn dimming (reduced motion: steadily)', async ({
  page,
}) => {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await acceptContentWarning(page);
  await page.getByTestId('menu-test-starts').click();
  await page.getByTestId('test-start-failing-flashlight').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  note('in the failing-flashlight start');

  // Lit and not yet low: drawn at full strength.
  const first = await light(page);
  note(`first: ${JSON.stringify(first)}`);
  expect(first).toMatchObject({ on: true, beam: true });
  if (!first.low) expect(first.level).toBe(1);

  // Within 15 s of the start it turns low: on the roster, and told to its holder.
  await expect.poll(async () => (await light(page)).low, { timeout: 20_000 }).toBe(true);
  await expect.poll(async () => (await light(page)).told, { timeout: 5_000 }).toBe(true);
  const turned = await light(page);
  note(`turned low: ${JSON.stringify(turned)}`);
  expect(turned).toMatchObject({ on: true, beam: true });

  // Then it dims, steadily (reduced motion: no flicker), and keeps dimming.
  await page.waitForTimeout(6_000);
  const a = (await light(page)).level!;
  await page.waitForTimeout(3_000);
  const b = (await light(page)).level!;
  note(`dimming: ${a} then ${b}`);
  expect(a).toBeLessThan(1);
  expect(b).toBeLessThan(a);
  expect(b).toBeGreaterThanOrEqual(0.55); // the floor: its pool still plain to see (ADR 0088)
});
