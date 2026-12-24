import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { joinBots } from '../support/bots';
import { dumpDiagnostics, note, resetDiagnostics, watchPage } from '../support/diagnostics';
import { acceptContentWarning, hostGame } from '../support/players';

/**
 * #296: the chat's idle lines on a short phone held sideways (667×375). They used to run across
 * the idle stick and hide it. Now they stop short of it, and neither they nor the chat dock's
 * empty box take a touch: a thumb landing on a line starts the stick.
 */

const opened: Page[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo, { timing: true });
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
});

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

/** One real finger through the DevTools protocol. */
function finger(cdp: CDPSession) {
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', x?: number, y?: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: x === undefined || y === undefined ? [] : [{ id: 1, x, y }],
    });
  return {
    start: (x: number, y: number) => send('touchStart', x, y),
    move: (x: number, y: number) => send('touchMove', x, y),
    end: () => send('touchEnd'),
  };
}

test('idle chat lines on a short sideways phone stay off the stick and take no touch (#296)', async ({
  browser,
}) => {
  const context = await browser.newContext({
    viewport: { width: 667, height: 375 },
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
  });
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
  try {
    await expect(page.getByTestId('lobby-player')).toHaveCount(2);
    intent({ type: 'SET_READY', ready: true });
    await page.getByTestId('lobby-start').click();
    await expect(page.getByTestId('game-hud')).toBeVisible();
    await expect(page.getByTestId('touch-controls')).toBeVisible();
    note('in game on a short phone, sideways');

    // Long lines, as in the owner's frame of #292: they wrap to several rows each.
    for (const n of [1, 2, 3, 4])
      intent({
        type: 'CHAT',
        text: `line ${n}: the fire is low and the trees lean close, bring wood before dark`,
      });
    await expect(page.getByTestId('chat-line').last()).toContainText('line 4:');
    await expect(page.getByTestId('chat-input')).toHaveCount(0);

    const stick = (await page.getByTestId('touch-stick').boundingBox())!;
    const lines = await page.getByTestId('chat-line').evaluateAll((els) =>
      els.map((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      }),
    );
    note(`stick ${JSON.stringify(stick)}, lines ${JSON.stringify(lines)}`);
    expect(lines.length).toBeGreaterThan(0);
    for (const l of lines) {
      // Clear of the idle stick's ring.
      const apart =
        l.x >= stick.x + stick.width ||
        l.x + l.width <= stick.x ||
        l.y >= stick.y + stick.height ||
        l.y + l.height <= stick.y;
      expect(apart, `line ${JSON.stringify(l)} clear of the stick`).toBe(true);
      // Nothing of the chat is what a touch there lands on.
      const hit = await page.evaluate(
        ([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-testid="chat-panel"]'),
        [l.x + l.width / 2, l.y + l.height / 2] as const,
      );
      expect(hit, `a touch on line ${JSON.stringify(l)} reaches the game`).toBe(false);
    }

    // A thumb landing on the lowest line in the stick's zone (left 45%) starts the stick.
    const inZone = lines.filter((l) => l.x + 8 < 667 * 0.45).at(-1);
    expect(inZone, 'a line reaches into the stick zone').toBeDefined();
    const x = inZone!.x + 8;
    const y = inZone!.y + inZone!.height / 2;
    const f = finger(await context.newCDPSession(page));
    await f.start(x, y);
    await f.move(x, y - 25);
    await f.move(x, y - 50);
    await expect.poll(() => travel(page, 300)).toBeGreaterThan(0.2);
    await f.end();
    note('a thumb on a chat line moved the player');
  } finally {
    await bots.leave();
  }
});
