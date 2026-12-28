import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, resetDiagnostics } from '../support/diagnostics';
import { openPlayer } from '../support/players';
import { lockPointer } from '../support/pointer-lock';

/**
 * #353: in single player with the look trial and nobody else in the game (no bots, no sparring
 * ground), the warm-up leaves the other players' bodies out. A first fight still cuts an enemy,
 * and its cap, blood and severed piece must not link a program in play. The count after loading
 * and after the fight is printed against the Low preset's budget (40 programs).
 */

// Small: nothing here reads pixels, and on a software renderer each frame costs time in
// proportion to them (as in combat-presentation).
test.use({ viewport: { width: 640, height: 360 } });

const opened: Page[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo);
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
});

interface Stats {
  sprays: number;
  pieces: number;
}
type Handles = {
  __FCH_SHADERS__: { programs(): number; warmUp: { programs: number } | null };
  __FCH_COMBAT__: { stats(): Stats | null };
};

const programs = (page: Page) =>
  page.evaluate(() => (window as unknown as Handles).__FCH_SHADERS__.programs());
const stats = (page: Page) =>
  page.evaluate(() => (window as unknown as Handles).__FCH_COMBAT__.stats());

test('a first fight alone in the look trial cuts an enemy and links no program (#353)', async ({
  browser,
}) => {
  test.setTimeout(180_000);
  const page = await openPlayer(
    browser,
    'Alone',
    '/?quality=low&look=trial&kit=1&spawn=enemy.practice-hollowed',
  );
  opened.push(page);
  // CI renders on SwiftShader, where the game skips the warm-up; this test checks the warm-up.
  await page.evaluate(() => Object.assign(window, { __FCH_FORCE_WARMUP__: true }));
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
  await page.waitForFunction(() => '__FCH_COMBAT__' in window, null, { timeout: 60_000 });
  // The first frames after loading.
  await page.evaluate(
    () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  );
  const start = await programs(page);
  console.info(`[programs] alone, Low, look trial: ${start} after loading`);

  // Heavy blows (R) at the enemy ahead until one cuts a part off: a lethal blow of at least 15 %
  // of its health severs (the flesh profile), and a heavy fist is over that.
  await lockPointer(page, { x: 0.5, y: 0.5 });
  const deadline = Date.now() + 90_000;
  while (((await stats(page))?.pieces ?? 0) === 0 && Date.now() < deadline) {
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(700);
  }
  expect((await stats(page))?.sprays, 'blood from a hit').toBeGreaterThan(0);
  expect((await stats(page))?.pieces, 'a part cut off').toBeGreaterThan(0);
  // A few frames for the piece and the cap to be drawn.
  await page.waitForTimeout(1000);
  const after = await programs(page);
  console.info(`[programs] alone, Low, look trial: ${after} after the first fight`);
  expect(after).toBe(start);
});
