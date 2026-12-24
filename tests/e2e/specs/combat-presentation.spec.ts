import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { openPlayer } from '../support/players';

/**
 * #40: combat presentation on the sparring ground (`?spar=1`, test builds only). Blocking the
 * duelist throws sparks; hitting the target draws blood and its killing blow severs a part (its
 * gore profile allows it); the sparring teen, downed by the executioner, fades and is never
 * dismembered (the teen gore policy). None of it compiles a shader after the warm-up.
 */

interface CombatHandle {
  stats(): {
    blood: number;
    sprays: number;
    sparks: number;
    decals: number;
    pieces: number;
  } | null;
  treating(id: number): string;
  opacity(id: number): number | null;
}
interface Fighter {
  id: number;
  kind: string;
  local: boolean;
  teen: boolean;
  healthMax: number;
  action: string;
}

const opened: Page[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo);
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
});

const stats = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __FCH_COMBAT__: CombatHandle }).__FCH_COMBAT__.stats(),
  );
const programs = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __FCH_SHADERS__: { programs(): number } }).__FCH_SHADERS__.programs(),
  );
const fighters = (page: Page): Promise<Fighter[]> =>
  page.evaluate(() => {
    const s = (window as unknown as { __FCH_SESSION__: SessionHandle }).__FCH_SESSION__;
    const local = s.welcome.entityId;
    return Object.entries(s.mirror.toRecord()).map(([id, e]) => ({
      id: Number(id),
      kind: e.kind,
      local: Number(id) === local,
      teen: e.player?.appearance?.ageBand === 'TEEN',
      healthMax: e.combat?.healthMax ?? 0,
      action: e.combat?.action ?? 'NONE',
    }));
  });
interface SessionHandle {
  welcome: { entityId: number };
  mirror: {
    toRecord(): Record<
      string,
      {
        kind: string;
        player?: { appearance?: { ageBand?: string } };
        combat?: { healthMax: number; action: string };
      }
    >;
  };
}

test('sparks on a block, blood and a severed part on the target, a fading teen; no compiles', async ({
  browser,
}) => {
  test.setTimeout(150_000);
  const page = await openPlayer(browser, 'Spar', '/?spar=1');
  opened.push(page);
  // CI renders on SwiftShader, where the game skips the warm-up; this test checks it covers
  // every combat effect.
  await page.evaluate(() => Object.assign(window, { __FCH_FORCE_WARMUP__: true }));
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
  await page.waitForFunction(() => '__FCH_COMBAT__' in window, null, { timeout: 60_000 });
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  const start = await programs(page);
  note(`programs after loading: ${start}`);
  await page.locator('canvas').first().click();

  // Block the duelist's next blow: sparks, no blood.
  await page.keyboard.down('KeyQ');
  await expect
    .poll(async () => (await stats(page))?.sparks ?? 0, { timeout: 20_000 })
    .toBeGreaterThan(0);
  await page.keyboard.up('KeyQ');

  // Beat the target (just ahead) down with heavy blows.
  const target = (await fighters(page)).find((f) => f.kind === 'ENEMY' && f.healthMax <= 20)!;
  expect(target).toBeDefined();
  // Sprays shown (droplets live under 0.35 s, so the live count is easy to miss between polls).
  let bled = 0;
  await expect
    .poll(
      async () => {
        await page.keyboard.down('KeyR');
        await page.waitForTimeout(60);
        await page.keyboard.up('KeyR');
        await page.waitForTimeout(300);
        bled = Math.max(bled, (await stats(page))?.sprays ?? 0);
        return (await fighters(page)).find((f) => f.id === target.id)?.action;
      },
      { timeout: 30_000, intervals: [700] },
    )
    .toBe('DEFEATED');
  expect(bled, 'blood sprays from a hit').toBeGreaterThan(0);
  await expect.poll(async () => (await stats(page))?.pieces ?? 0).toBeGreaterThan(0);
  const handle = (id: number) =>
    page.evaluate((id) => {
      const c = (window as unknown as { __FCH_COMBAT__: CombatHandle }).__FCH_COMBAT__;
      return { treating: c.treating(id), opacity: c.opacity(id) };
    }, id);
  // A creature's graphic death: shown in full, never faded.
  await expect.poll(async () => (await handle(target.id)).treating).toBe('COLLAPSE');
  expect((await handle(target.id)).opacity).toBe(1);

  // The sparring teen goes down: a fade, no gore.
  const teen = (await fighters(page)).find((f) => f.teen && !f.local)!;
  expect(teen).toBeDefined();
  await expect
    .poll(async () => (await fighters(page)).find((f) => f.id === teen.id)?.action, {
      timeout: 40_000,
    })
    .toBe('DEFEATED');
  await expect.poll(async () => (await handle(teen.id)).treating).toBe('FADE');
  await expect.poll(async () => (await handle(teen.id)).opacity ?? 1).toBeLessThan(0.5);
  // Only the target lost a part: the teen's body was never cut.
  expect((await stats(page))?.pieces).toBe(1);

  note(`programs after the fight: ${await programs(page)}`);
  expect(await programs(page)).toBe(start);
});
