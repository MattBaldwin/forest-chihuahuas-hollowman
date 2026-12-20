import { ERROR_MESSAGES, MAX_PLAYERS, type GameErrorResponse } from '@fch/protocol';
import { expect, test, type Page } from '@playwright/test';
import { joinBots, requestSeat } from '../support/bots';
import { dumpDiagnostics, resetDiagnostics } from '../support/diagnostics';
import { hostGame, openPlayer } from '../support/players';

/** Players' browsers opened by the test, closed after it: a page left rendering slows later specs. */
const opened: Page[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo); // before closing: a failure prints what each browser was doing
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
});

test('the 11th player is turned away with ROOM_FULL', async ({ browser }) => {
  const host = await openPlayer(browser, 'Host');
  opened.push(host);
  const code = await hostGame(host);
  const bots = await joinBots(code, MAX_PLAYERS - 1);
  try {
    await expect(host.getByTestId('lobby-player')).toHaveCount(MAX_PLAYERS);

    const extra = await requestSeat(code, 'Extra');
    expect(extra.status).toBe(409);
    expect((extra.body as GameErrorResponse).error.code).toBe('ROOM_FULL');

    // A browser player following the link is sent back to the menu with the reason.
    const late = await openPlayer(browser, 'Late', `/join/${code}`);
    opened.push(late);
    await late.getByTestId('join-submit').click();
    await expect(late.getByTestId('menu-notice')).toContainText(ERROR_MESSAGES.ROOM_FULL);
  } finally {
    await bots.leave();
  }
});
