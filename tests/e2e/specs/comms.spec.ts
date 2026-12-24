import { expect, test, type Browser, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { hostGame, launchPlayerBrowser, openPlayer } from '../support/players';

const opened: Page[] = [];
const browsers: Browser[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo, { timing: true });
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
  await Promise.all(browsers.splice(0).map((b) => b.close()));
});

/** The ping markers this page shows (pooled elements in use), with their text. */
function shownPings(page: Page): Promise<{ type: string; text: string }[]> {
  return page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid="ping-markers"] > [data-ping-type]'),
    )
      .filter((m) => m.style.display !== 'none')
      .map((m) => ({ type: m.dataset.pingType ?? '', text: m.textContent ?? '' })),
  );
}

/** The open chat log's scroll: whether it overflows, and whether its newest line is in view. */
function logScroll(page: Page): Promise<{ overflows: boolean; atNewest: boolean; top: number }> {
  return page.getByTestId('chat-log').evaluate((el) => ({
    overflows: el.scrollHeight > el.clientHeight + 8,
    atNewest: el.scrollHeight - el.clientHeight - el.scrollTop <= 8,
    top: el.scrollTop,
  }));
}

/** Send a chat line from in game: Enter opens the input, Enter sends and closes it. */
async function sayInGame(page: Page, text: string): Promise<void> {
  await page.keyboard.press('Enter');
  // Filled at once: typing a long line key by key on two software-rendered games is slow.
  await page.getByTestId('chat-input').fill(text);
  await page.getByTestId('chat-input').press('Enter');
  await expect(page.getByTestId('chat-input')).toHaveCount(0);
}

/**
 * Chat and pings (#87) between two players, each in a browser of their own (ADR 0028): chat in
 * the lobby and in game, and a ping one places showing for the other with its distance.
 */
test('two players chat in the lobby and in game, and see each other’s pings', async ({
  browser,
  browserName,
  playwright,
  launchOptions,
}) => {
  // Two games rendering in software, then the chat log's scroll (#238) on top of chat and pings:
  // about 50 s on the 4-core machine, so a budget of its own rather than the default 60 s.
  test.setTimeout(120_000);
  const ana = await openPlayer(browser, 'Ana');
  opened.push(ana);
  const code = await hostGame(ana);
  const boBrowser = await launchPlayerBrowser({ playwright, browserName, launchOptions });
  browsers.push(boBrowser);
  const bo = await openPlayer(boBrowser, 'Bo', `/join/${code}`);
  opened.push(bo);
  await bo.getByTestId('join-submit').click();
  await expect(bo.getByTestId('lobby-player')).toHaveCount(2);

  // Lobby chat: markup arrives as plain text.
  await ana.getByTestId('chat-input').fill('meet at the <b>fire</b>');
  await ana.getByTestId('chat-input').press('Enter');
  const boLobbyLine = bo.getByTestId('chat-line').last();
  await expect(boLobbyLine).toContainText('Ana');
  await expect(boLobbyLine).toContainText('meet at the <b>fire</b>');
  note('lobby chat arrived');

  await bo.getByTestId('lobby-ready').click();
  await ana.getByTestId('lobby-start').click();
  for (const page of [ana, bo]) await expect(page.getByTestId('game-hud')).toBeVisible();

  // In game: Enter opens the chat, Enter sends, and the line shows in the other's HUD.
  await bo.keyboard.press('Enter');
  await expect(bo.getByTestId('chat-input')).toBeFocused();
  await bo.keyboard.type('on my way');
  await bo.keyboard.press('Enter');
  await expect(bo.getByTestId('chat-input')).toHaveCount(0);
  await expect(ana.getByTestId('chat-line').last()).toContainText('on my way');
  note('game chat arrived');

  // Ana pings danger at her crosshair: G, then 1. Both see it, with its distance from them.
  await ana.keyboard.press('KeyG');
  await expect(ana.getByTestId('ping-picker')).toBeVisible();
  await ana.keyboard.press('Digit1');
  await expect(ana.getByTestId('ping-picker')).toHaveCount(0);
  for (const page of [ana, bo]) {
    await expect
      .poll(() => shownPings(page))
      .toEqual([{ type: 'ping-type.danger', text: expect.stringMatching(/Danger\d+ mAna/) }]);
  }
  note('ping shown to both');

  // However fast Ana pings, Bo never sees more than her cap of live pings (the server replaces
  // her oldest; its rate limit refuses some, depending on timing).
  for (const digit of ['Digit2', 'Digit3', 'Digit2']) {
    await ana.keyboard.press('KeyG');
    await ana.keyboard.press(digit);
  }
  await expect.poll(async () => (await shownPings(bo)).length).toBeGreaterThan(0);
  expect((await shownPings(bo)).length).toBeLessThanOrEqual(3);

  // #238: opening the log always shows the newest line, here on an iPhone held sideways. Ana
  // sends long lines (within her burst) so Bo's log overflows; it opens at the newest.
  await bo.setViewportSize({ width: 844, height: 390 });
  const long = (n: number) =>
    `line ${n}: the fire is low and the trees lean close, bring wood before dark and stay together`;
  for (const n of [1, 2, 3]) await sayInGame(ana, long(n));
  await expect(bo.getByTestId('chat-line').last()).toContainText('line 3:');
  await bo.keyboard.press('Enter');
  await expect(bo.getByTestId('chat-input')).toBeFocused();
  expect(await logScroll(bo)).toMatchObject({ overflows: true, atNewest: true });
  // The phone keyboard comes up and the view shrinks: the newest line stays in view.
  await bo.setViewportSize({ width: 844, height: 250 });
  await expect.poll(async () => (await logScroll(bo)).atNewest).toBe(true);
  note('chat log opens at the newest line');

  // Bo scrolls up to read; a new line does not yank them down; a "new messages" button appears
  // and takes them to it.
  await bo.getByTestId('chat-log').evaluate((el) => {
    el.scrollTop = 0;
  });
  await expect(bo.getByTestId('chat-new-messages')).toHaveCount(0);
  await sayInGame(ana, long(4));
  await expect(bo.getByTestId('chat-line').last()).toContainText('line 4:');
  await expect(bo.getByTestId('chat-new-messages')).toBeVisible();
  expect((await logScroll(bo)).top).toBe(0);
  await bo.getByTestId('chat-new-messages').click();
  await expect(bo.getByTestId('chat-new-messages')).toHaveCount(0);
  expect((await logScroll(bo)).atNewest).toBe(true);
  // The input kept focus (on a phone, the keyboard stays up).
  await expect(bo.getByTestId('chat-input')).toBeFocused();
});
