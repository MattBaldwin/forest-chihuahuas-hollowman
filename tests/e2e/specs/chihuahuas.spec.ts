import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #64: wild chihuahua encounters are off in the shipped game until chihuahuas have their models
 * and screens. Test starts → Chihuahua encounters turns them on for one game, from the menu alone
 * (an iOS artifact preview can't pass a query string): the first one turns up near camp, drawn as
 * the look-dev stand-in.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo));

interface GameHandles {
  __FCH__: {
    game: {
      getState(): { entities: Record<number, { kind: string }> };
    };
  };
}

/** Wild chihuahuas the client knows of. */
const chihuahuas = (page: Page) =>
  page.evaluate(
    () =>
      Object.values((window as unknown as GameHandles).__FCH__.game.getState().entities).filter(
        (e) => e.kind === 'CHIHUAHUA',
      ).length,
  );

test('Test starts → Chihuahua encounters brings a wild chihuahua into the game', async ({
  page,
}) => {
  page.on('pageerror', (error) => {
    throw new Error(`uncaught page error: ${error.message}`);
  });
  await page.goto('/');
  await acceptContentWarning(page);
  await page.getByTestId('menu-test-starts').click();
  const chihuahuasSwitch = page.getByTestId('test-start-chihuahuas');
  await expect(chihuahuasSwitch).not.toBeChecked();
  await chihuahuasSwitch.check();
  // Scratch: day 1 at camp. A test start is already under way, so the first one comes at once.
  await page.getByTestId('test-start-scratch').click();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('loading-screen')).toBeHidden();
  note('in the scratch test start, chihuahua encounters on');
  await expect.poll(() => chihuahuas(page), { timeout: 15_000 }).toBe(1);
});
