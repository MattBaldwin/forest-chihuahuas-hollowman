import {
  expect,
  test,
  type Browser,
  type Page,
  type PlaywrightWorkerArgs,
  type PlaywrightWorkerOptions,
} from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { hostGame, launchPlayerBrowser, openPlayer } from '../support/players';

/**
 * The Hollowman in multiplayer text chat (#230), two players in browsers of their own. The e2e
 * server runs the rehearsal arc (he wakes when someone asks who he is, then each stage lasts two
 * of his lines) and the API stand-in (`HOLLOWMAN_VOICE=mock`): the real adapter and rules, no
 * network call.
 */

const opened: Page[] = [];
const browsers: Browser[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo, { timing: true });
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
  await Promise.all(browsers.splice(0).map((b) => b.close()));
});

interface Line {
  author: string;
  text: string;
  nameEffect: string | null;
  textEffect: string | null;
}

/** Every chat line the page shows, in order (the in-game chat must be open to show them all). */
function lines(page: Page): Promise<Line[]> {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-testid="chat-line"]')).map((li) => ({
      author: li.children[0]?.textContent ?? '',
      text: li.children[1]?.textContent ?? '',
      nameEffect: li.getAttribute('data-name-effect'),
      textEffect: li.getAttribute('data-text-effect'),
    })),
  );
}

type Fixtures = { browser: Browser } & Pick<
  PlaywrightWorkerArgs & PlaywrightWorkerOptions,
  'playwright' | 'browserName' | 'launchOptions'
>;

async function twoPlayersInGame(
  { browser, browserName, playwright, launchOptions }: Fixtures,
  listens: boolean,
) {
  const ana = await openPlayer(browser, 'Ana');
  opened.push(ana);
  const code = await hostGame(ana);
  const boBrowser = await launchPlayerBrowser({ playwright, browserName, launchOptions });
  browsers.push(boBrowser);
  const bo = await openPlayer(boBrowser, 'Bo', `/join/${code}`);
  opened.push(bo);
  await bo.getByTestId('join-submit').click();
  await expect(bo.getByTestId('lobby-player')).toHaveCount(2);
  // On by default. The AI disclosure is in the privacy notice, not the lobby (#244).
  for (const page of [ana, bo]) {
    await expect(page.getByTestId('setting-hollowman-listens')).toBeChecked();
  }
  if (!listens) {
    // The box follows the server's lobby state, so it changes after the round trip.
    await ana.getByTestId('setting-hollowman-listens').click();
    await expect(ana.getByTestId('setting-hollowman-listens')).not.toBeChecked();
    await expect(bo.getByTestId('setting-hollowman-listens')).not.toBeChecked();
  }
  await bo.getByTestId('lobby-ready').click();
  await ana.getByTestId('lobby-start').click();
  for (const page of [ana, bo]) await expect(page.getByTestId('game-hud')).toBeVisible();
  // Bo keeps the chat open, so his log shows every line.
  await bo.keyboard.press('Enter');
  await expect(bo.getByTestId('chat-input')).toBeFocused();
  return { ana, bo };
}

/**
 * Ana says something in game (Enter, the line, Enter), slow enough for the chat rate limit. The
 * line goes in as one input, as a paste would: typed a key at a time it took about 17 s a line
 * on a slow machine (a key a frame), and three lines left the test no time (#393).
 */
async function say(page: Page, text: string): Promise<void> {
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('chat-input')).toBeFocused();
  await page.keyboard.insertText(text);
  await expect(page.getByTestId('chat-input')).toHaveValue(text);
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('chat-input')).toHaveCount(0);
  await page.waitForTimeout(2100);
}

const PLAYERS = new Set(['Ana', 'Bo']);

test('he joins as a player, answers what they say, escalates and reveals himself', async ({
  browser,
  browserName,
  playwright,
  launchOptions,
}) => {
  test.setTimeout(150_000);
  const { ana, bo } = await twoPlayersInGame(
    { browser, browserName, playwright, launchOptions },
    true,
  );

  await say(ana, 'who are you?');
  await expect
    .poll(async () => (await lines(bo)).filter((l) => !PLAYERS.has(l.author)).length, {
      timeout: 15_000,
    })
    .toBeGreaterThan(0);
  note('he joined chat');

  const topics = ['need more wood', 'fire looks low', 'heading to the creek', 'did you hear that'];
  for (let i = 0; i < 14; i++) {
    if ((await lines(bo)).some((l) => l.author === 'THE HOLLOWMAN')) break;
    await say(ana, `${topics[i % topics.length]} ${i}`);
  }
  await expect
    .poll(async () => (await lines(bo)).some((l) => l.author === 'THE HOLLOWMAN'), {
      timeout: 20_000,
    })
    .toBe(true);
  note('he revealed himself');

  const his = (await lines(bo)).filter((l) => !PLAYERS.has(l.author));
  const disguised = his.filter((l) => l.nameEffect === null);
  // Early on: an ordinary username, and lines carrying no effects, like a player's.
  expect(disguised.length).toBeGreaterThanOrEqual(2);
  expect(disguised[0]!.author).toMatch(/^[A-Za-z_\d]+$/);
  expect(disguised.every((l) => l.textEffect === null)).toBe(true);
  // He answers what players said (the stand-in quotes the line it answers).
  expect(his.some((l) => /"(who are you\?|need more wood|fire looks low)/.test(l.text))).toBe(true);
  // Then his name flickers and his text frays, and at the end he is himself.
  expect(his.some((l) => l.nameEffect === 'FLICKER' && l.textEffect === 'GLITCH')).toBe(true);
  const revealed = his.filter((l) => l.author === 'THE HOLLOWMAN');
  expect(revealed.every((l) => l.nameEffect === 'REVEALED' && l.textEffect === 'WHISPER')).toBe(
    true,
  );
  // His first line as himself always lands the climax: they woke him, he is getting out to find
  // them (the stand-in's words lack it, so the rules put in one of the arc's entry lines).
  expect(revealed[0]!.text).toMatch(/\bwok|\bwaking\b/);
  expect(revealed[0]!.text).toMatch(/\bout\b|leaving the game/);
  expect(revealed[0]!.text).toMatch(/find you/);
  // Never the same line twice.
  expect(new Set(his.map((l) => l.text)).size).toBe(his.length);
});

test('with "The Hollowman listens" off, he never appears', async ({
  browser,
  browserName,
  playwright,
  launchOptions,
}) => {
  test.setTimeout(90_000);
  const { ana, bo } = await twoPlayersInGame(
    { browser, browserName, playwright, launchOptions },
    false,
  );
  for (const text of ['who are you?', 'hollowman?', 'is that a bot']) await say(ana, text);
  await bo.waitForTimeout(4000);
  const shown = await lines(bo);
  expect(shown.map((l) => l.text)).toEqual(['who are you?', 'hollowman?', 'is that a bot']);
  expect(shown.every((l) => PLAYERS.has(l.author))).toBe(true);
});
