import { expect, test, type Browser, type CDPSession, type Page } from '@playwright/test';
import { joinBots } from '../support/bots';
import { dumpDiagnostics, note, resetDiagnostics, watchPage } from '../support/diagnostics';
import {
  acceptContentWarning,
  hostGame,
  launchPlayerBrowser,
  openPlayer,
} from '../support/players';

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
  // Typed a key at a time, and made of the game's keys (walk, ping, pack): typing in the
  // chat is only typing. Bo stays where he is, and no picker or pack opens.
  const where = () =>
    bo.evaluate(() => {
      const s = (
        window as unknown as {
          __FCH__: {
            game: {
              getState(): {
                localEntityId: number | null;
                entities: Record<number, { transform?: { x: number; z: number } }>;
              };
            };
          };
        }
      ).__FCH__.game.getState();
      const t = s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.transform;
      return t ? { x: t.x, z: t.z } : null;
    });
  await bo.keyboard.press('Enter');
  await expect(bo.getByTestId('chat-input')).toBeFocused();
  const before = await where();
  // Ping (G), pack (I) and the four ways to walk; no longer than the line it replaces.
  const line = 'gi wasd';
  await bo.keyboard.type(line);
  await expect(bo.getByTestId('chat-input')).toHaveValue(line);
  await expect(bo.getByTestId('ping-picker')).toHaveCount(0);
  await expect(bo.getByTestId('inventory')).toHaveCount(0);
  await bo.keyboard.press('Enter');
  await expect(bo.getByTestId('chat-input')).toHaveCount(0);
  await expect(ana.getByTestId('chat-line').last()).toContainText(line);
  const after = await where();
  expect(before).not.toBeNull();
  expect(Math.hypot(after!.x - before!.x, after!.z - before!.z), 'Bo did not move').toBeLessThan(
    0.05,
  );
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
});

/**
 * A controllable `window.visualViewport`, installed before the game loads. iOS (Safari, and
 * Chrome, which uses WebKit) doesn't shrink the layout viewport for the on-screen keyboard, only
 * the visual viewport; Chromium here can't show a keyboard, so the test sets what iOS would report.
 */
const VISUAL_VIEWPORT_MOCK = `
  (() => {
    let height = null;
    let offsetTop = 0;
    const vv = new EventTarget();
    Object.defineProperties(vv, {
      height: { get: () => height ?? window.innerHeight },
      width: { get: () => window.innerWidth },
      offsetTop: { get: () => offsetTop },
      offsetLeft: { get: () => 0 },
      pageTop: { get: () => offsetTop },
      pageLeft: { get: () => 0 },
      scale: { get: () => 1 },
    });
    Object.defineProperty(window, 'visualViewport', { configurable: true, get: () => vv });
    window.__setVisualViewport = (h, top) => {
      height = h;
      offsetTop = top;
      vv.dispatchEvent(new Event('resize'));
    };
  })();
`;

/** The open chat log's scroll: whether it overflows, and whether its newest line is in view. */
function logScroll(page: Page): Promise<{ overflows: boolean; atNewest: boolean; top: number }> {
  return page.getByTestId('chat-log').evaluate((el) => ({
    overflows: el.scrollHeight > el.clientHeight + 8,
    atNewest: el.scrollHeight - el.clientHeight - el.scrollTop <= 8,
    top: el.scrollTop,
  }));
}

/** The local player's position. */
const position = (page: Page) =>
  page.evaluate(() => {
    interface Handles {
      __FCH__: {
        game: {
          getState(): {
            localEntityId: number | null;
            entities: Record<number, { transform?: { x: number; z: number } }>;
          };
        };
      };
    }
    const s = (window as unknown as Handles).__FCH__.game.getState();
    const t = s.localEntityId === null ? undefined : s.entities[s.localEntityId]?.transform;
    return { x: t?.x ?? 0, z: t?.z ?? 0 };
  });

/** How far the player moves over `ms`. */
async function travel(page: Page, ms: number): Promise<number> {
  const a = await position(page);
  await page.waitForTimeout(ms);
  const b = await position(page);
  return Math.hypot(b.x - a.x, b.z - a.z);
}

/** Real touch points through the DevTools protocol, every finger down in each event. */
function touchScreen(cdp: CDPSession) {
  const down = new Map<number, { id: number; x: number; y: number }>();
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd') =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: [...down.values()] });
  return {
    start: (id: number, x: number, y: number) => (down.set(id, { id, x, y }), send('touchStart')),
    move: async (id: number, x: number, y: number) => {
      down.set(id, { id, x, y });
      await send('touchMove');
    },
    end: (id: number) => (down.delete(id), send('touchEnd')),
  };
}

/**
 * #238: the chat log on an iPhone held sideways. One player in the browser (a touch screen) and a
 * headless player who only chats. Two tests, each from its own start, so each stays well inside
 * the default time on a software renderer (#393: the one test took 57 of its 60 s).
 */
async function phoneChat(browser: Browser) {
  const context = await browser.newContext({
    viewport: { width: 844, height: 390 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
  });
  await context.addInitScript(VISUAL_VIEWPORT_MOCK);
  const page = await context.newPage();
  opened.push(page);
  await watchPage(page, 'Ana');
  await page.goto('/');
  await acceptContentWarning(page);
  await page.getByTestId('display-name').fill('Ana');
  const code = await hostGame(page);
  const bots = await joinBots(code, 1);
  const bo = bots.rooms[0]!;
  let requestId = 1;
  const intent = (body: Record<string, unknown>) =>
    bo.send('INTENT', { type: 'INTENT', requestId: requestId++, intent: body });
  const ready = async () => {
    await expect(page.getByTestId('lobby-player')).toHaveCount(2);
    intent({ type: 'SET_READY', ready: true });
    await page.getByTestId('lobby-start').click();
    await expect(page.getByTestId('game-hud')).toBeVisible();
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    note('in game on a phone');
    // Bo sends long lines (within the chat burst) so the open log overflows.
    for (const n of [1, 2, 3]) intent({ type: 'CHAT', text: long(n) });
    await expect(page.getByTestId('chat-line').last()).toContainText('line 3:');
  };
  return { context, page, bots, intent, ready };
}

const long = (n: number) =>
  `line ${n}: the fire is low and the trees lean close, bring wood before dark, stay together on the path and watch the ferns by the well`;

test('chat on a phone: opens at the newest line, above the keyboard, controls hidden', async ({
  browser,
}) => {
  const { context, page, bots, ready } = await phoneChat(browser);
  try {
    await ready();

    // Ana walks with the stick, and the chat opens while her thumb is still on it (by the
    // keyboard here: Chromium makes no click from a second finger's tap while one is held). The
    // stick and buttons hide, and she stops: the held stick is let go, not stuck.
    const fingers = touchScreen(await context.newCDPSession(page));
    await fingers.start(1, 110, 290);
    await fingers.move(1, 110, 260);
    await fingers.move(1, 110, 230);
    await expect.poll(() => travel(page, 300)).toBeGreaterThan(0.2);
    const closed = await page.getByTestId('chat-panel').boundingBox();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('chat-input')).toBeVisible();
    await expect(page.getByTestId('touch-controls')).toHaveCount(0);
    // Idle, the feed is at the top left (#296 round 3); open, the log and input take the bottom
    // right, inside the screen.
    const width = page.viewportSize()!.width;
    expect(closed!.x).toBeLessThan(width / 2);
    const open = await page.getByTestId('chat-panel').boundingBox();
    expect(open!.x + open!.width).toBeLessThanOrEqual(width);
    expect(open!.x + open!.width).toBeGreaterThan(width / 2);
    await expect.poll(() => travel(page, 300)).toBeLessThan(0.02);
    await fingers.end(1);
    note('chat open, controls hidden, player stopped');

    // The log opens at its newest line.
    expect(await logScroll(page)).toMatchObject({ overflows: true, atNewest: true });

    // The keyboard comes up the iOS way: only the visual viewport shrinks (to the top 170 px).
    // The input sits above it, and the log still shows its newest line.
    await page.evaluate(() =>
      (
        window as unknown as { __setVisualViewport(h: number, t: number): void }
      ).__setVisualViewport(170, 0),
    );
    await expect
      .poll(async () => {
        const box = await page.getByTestId('chat-input').boundingBox();
        return box ? box.y + box.height : Infinity;
      })
      .toBeLessThanOrEqual(170);
    await expect.poll(async () => (await logScroll(page)).atNewest).toBe(true);
    note('input above the keyboard');
  } finally {
    await bots.leave();
  }
});

test('chat on a phone: a new line waits behind a button while reading back, and closing brings the controls back', async ({
  browser,
}) => {
  const { page, bots, intent, ready } = await phoneChat(browser);
  try {
    await ready();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('chat-input')).toBeVisible();
    await expect(page.getByTestId('touch-controls')).toHaveCount(0);
    expect(await logScroll(page)).toMatchObject({ overflows: true, atNewest: true });
    // With the keyboard up, as in the game (see the test above).
    await page.evaluate(() =>
      (
        window as unknown as { __setVisualViewport(h: number, t: number): void }
      ).__setVisualViewport(170, 0),
    );
    await expect.poll(async () => (await logScroll(page)).atNewest).toBe(true);
    note('chat open, keyboard up');

    // Ana scrolls up to read; a new line doesn't yank her down, a "new messages" button appears
    // and takes her to it, keeping the input focused (the keyboard stays up).
    await page.getByTestId('chat-log').evaluate((el) => {
      el.scrollTop = 0;
    });
    await expect(page.getByTestId('chat-new-messages')).toHaveCount(0);
    intent({ type: 'CHAT', text: long(4) });
    await expect(page.getByTestId('chat-line').last()).toContainText('line 4:');
    await expect(page.getByTestId('chat-new-messages')).toBeVisible();
    expect((await logScroll(page)).top).toBe(0);
    await page.getByTestId('chat-input').focus();
    await page.getByTestId('chat-new-messages').tap();
    await expect(page.getByTestId('chat-new-messages')).toHaveCount(0);
    expect((await logScroll(page)).atNewest).toBe(true);
    await expect(page.getByTestId('chat-input')).toBeFocused();

    // Closing the chat brings the controls back.
    await page.getByTestId('chat-input').press('Escape');
    await expect(page.getByTestId('chat-input')).toHaveCount(0);
    await expect(page.getByTestId('touch-controls')).toBeVisible();
  } finally {
    await bots.leave();
  }
});
