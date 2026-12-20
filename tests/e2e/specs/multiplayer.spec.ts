import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { hostGame, openPlayer, playersInWorld } from '../support/players';

/** Players' browsers opened by the test, closed after it: a page left rendering slows later specs. */
const opened: Page[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  // Before closing anything: a failure prints what each browser was doing (#175).
  await dumpDiagnostics(testInfo);
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
});

test('two players: host, join by link, ready up, start and see each other in the world', async ({
  browser,
}) => {
  const ana = await openPlayer(browser, 'Ana');
  opened.push(ana);
  const code = await hostGame(ana);
  note(`Ana hosted ${code}`);

  // Bo follows the share link: the join panel opens with the code filled in.
  const bo = await openPlayer(browser, 'Bo', `/join/${code}`);
  opened.push(bo);
  await expect(bo.getByTestId('join-code-input')).toHaveValue(code);
  await bo.getByTestId('join-submit').click();
  note('Bo joined');

  for (const page of [ana, bo]) {
    await expect(page.getByTestId('lobby-code')).toHaveText(code);
    await expect(page.getByTestId('lobby-player')).toHaveCount(2);
  }
  await expect(bo.getByTestId('lobby-start')).toHaveCount(0); // only the host starts

  await bo.getByTestId('lobby-ready').click();
  await expect(ana.getByTestId('lobby-start')).toBeEnabled();
  await ana.getByTestId('lobby-start').click();
  note('Ana pressed Start');

  for (const [name, page] of [
    ['Ana', ana],
    ['Bo', bo],
  ] as const) {
    await expect(page.getByTestId('game-hud'), `${name}'s HUD`).toBeVisible();
    note(`${name}: HUD visible`);
    await expect.poll(() => playersInWorld(page)).toEqual(['Ana', 'Bo']);
    note(`${name}: sees both players`);
  }
});
