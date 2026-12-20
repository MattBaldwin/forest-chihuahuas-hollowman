import { expect, test, type Browser, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { hostGame, launchPlayerBrowser, openPlayer, playersInWorld } from '../support/players';

/** Players' pages and extra browsers, closed after the test: a page left rendering slows later specs. */
const opened: Page[] = [];
const browsers: Browser[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  // Before closing anything: a failure prints what each browser was doing (#175).
  await dumpDiagnostics(testInfo, { timing: true });
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
  await Promise.all(browsers.splice(0).map((b) => b.close()));
});

/**
 * Each player has a browser of their own, as two people would (#175). Pages of one browser share
 * its GPU process, and on CI that is a software rasterizer (SwiftShader): while one player's game
 * renders, every synchronous GL call the other makes (each new shader program's link status and
 * uniform locations) waits behind a whole frame of it. The second page to start then took 7 s
 * and more for its first frame (0.6 s in a browser of its own) and up to 15 s on CI, as one
 * main-thread task Playwright cannot look into, so the HUD wait ran out although the game had
 * started.
 */
test('two players: host, join by link, ready up, start and see each other in the world', async ({
  browser,
  browserName,
  playwright,
  launchOptions,
}) => {
  const ana = await openPlayer(browser, 'Ana');
  opened.push(ana);
  const code = await hostGame(ana);
  note(`Ana hosted ${code}`);

  // Bo follows the share link: the join panel opens with the code filled in.
  const boBrowser = await launchPlayerBrowser({ playwright, browserName, launchOptions });
  browsers.push(boBrowser);
  const bo = await openPlayer(boBrowser, 'Bo', `/join/${code}`);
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
