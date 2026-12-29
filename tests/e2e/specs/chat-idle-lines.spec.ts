import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { joinBots } from '../support/bots';
import { dumpDiagnostics, note, resetDiagnostics, watchPage } from '../support/diagnostics';
import { acceptContentWarning, hostGame } from '../support/players';

/**
 * #296: the chat's idle lines on a short phone held sideways (667×375). They used to run across
 * the idle stick and hide it; then, at the bottom centre, they covered the player and the aim dot
 * and the oldest bubble was cut in half (#296 review). Now they sit at the top centre over the
 * sky: the two newest, whole, clear of the aim dot, the stick, the game code and the clock. Neither
 * they nor the chat dock's empty box take a touch.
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

test('idle chat lines on a short sideways phone: a two-line feed under the game code, clear of the controls, taking no touch (#296)', async ({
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

    type Rect = { x: number; y: number; width: number; height: number };
    const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
    const apart = (a: Rect, b: Rect) =>
      a.x >= b.x + b.width ||
      a.x + a.width <= b.x ||
      a.y >= b.y + b.height ||
      a.y + a.height <= b.y;
    const stick = await box('touch-stick');
    // #296 round 5 review: on a phone the game code lives in the menu once the game has started.
    await expect(page.getByTestId('game-code')).toHaveCount(0);
    const clock = await box('phase-clock');
    const crouch = await box('touch-crouch');
    const chatButton = await box('open-chat');
    const pack = await box('open-inventory');

    // The controls are measured first: on touch an idle line lasts `TOUCH_LINE_MS` (6 s), and on
    // a slow page the steps above can take longer than that.
    // Long lines, as in the owner's frame of #292: they wrap to several rows each.
    for (const n of [1, 2, 3, 4])
      intent({
        type: 'CHAT',
        text: `line ${n}: the fire is low and the trees lean close, bring wood before dark`,
      });
    await expect(page.getByTestId('chat-line').last()).toContainText('line 4:');
    await expect(page.getByTestId('chat-input')).toHaveCount(0);
    const { lines, heights, crosshairY } = await page.evaluate(() => {
      const rect = (el: Element) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      };
      const shown = Array.from(document.querySelectorAll('[data-testid="chat-line"]')).filter(
        (el) => getComputedStyle(el).display !== 'none',
      );
      const y = parseFloat(
        getComputedStyle(document.documentElement).getPropertyValue('--crosshair-y'),
      );
      // Each line's own height with the feed's room unlimited: squeezed lines are cut mid-row.
      const log = shown[0]?.parentElement as HTMLElement | undefined;
      const squeezed = shown.map((el) => el.getBoundingClientRect().height);
      log?.style.setProperty('max-height', 'none', 'important');
      const natural = shown.map((el) => el.getBoundingClientRect().height);
      log?.style.removeProperty('max-height');
      return {
        heights: squeezed.map((h, i) => ({ h, natural: natural[i]! })),
        lines: shown.map((el) => ({ ...rect(el), log: rect(el.parentElement!) })),
        crosshairY: Number.isFinite(y) ? (y / 100) * innerHeight : innerHeight / 2,
      };
    });
    note(
      `stick ${JSON.stringify(stick)}, crosshair y ${crosshairY}, lines ${JSON.stringify(lines)}`,
    );
    // #296 round 4 review (full team, sideways): a line is drawn whole, never squeezed shorter
    // than its text (an older one that does not fit is left out instead).
    for (const { h, natural } of heights)
      expect(h, `a line drawn at full height (${natural} px)`).toBeGreaterThanOrEqual(
        natural - 0.5,
      );
    // The newest, and at most the one before it (#296 round 3: a compact feed; round 4: an older
    // line that does not fit whole is left out).
    expect(lines.length).toBeGreaterThanOrEqual(1);
    expect(lines.length).toBeLessThanOrEqual(2);
    // Left-aligned at the top left (where the code card was), one row each, in line with the
    // clock's top.
    for (const l of lines) {
      expect(Math.abs(l.x - lines[0]!.x), 'the feed lines up').toBeLessThanOrEqual(1);
      expect(l.x, 'the feed is at the left edge').toBeGreaterThanOrEqual(0);
      expect(l.x, 'the feed is at the left edge').toBeLessThanOrEqual(40);
      expect(lines[0]!.y, 'the feed starts level with the clock').toBeGreaterThanOrEqual(
        clock.y - 1,
      );
      // #296 round 4: a message wraps to two lines at most (never cut off with an ellipsis).
      expect(l.height, 'two rows at most').toBeLessThan(52);
    }
    // #336: the top row's chat and map (ping) are carved like every other button.
    for (const [id, glyph] of [
      ['open-chat', 'chat'],
      ['open-ping', 'map'],
    ] as const)
      await expect(page.locator(`[data-testid="${id}"] svg`)).toHaveAttribute(
        'data-glyph-name',
        glyph,
      );
    // Its buttons are round and in the top-right row with the pack.
    expect(Math.abs(chatButton.width - chatButton.height)).toBeLessThanOrEqual(1);
    expect(Math.abs(chatButton.y - pack.y)).toBeLessThanOrEqual(1);
    await expect(page.getByTestId('chat-line').last()).toBeVisible();
    for (const l of lines) {
      const where = JSON.stringify(l);
      // Whole: inside the screen and inside its log (nothing cuts a bubble).
      expect(l.y, `line ${where} on screen`).toBeGreaterThanOrEqual(0);
      expect(l.y, where).toBeGreaterThanOrEqual(l.log.y - 0.5);
      expect(l.y + l.height, where).toBeLessThanOrEqual(l.log.y + l.log.height + 0.5);
      // Clear of the aim dot and the player in the middle: well left of it, or well above it.
      expect(
        l.x + l.width <= 667 / 2 - 40 || l.y + l.height <= crosshairY - 40,
        `line ${where} clear of the aim dot`,
      ).toBe(true);
      for (const [name, r] of [
        ['stick', stick],
        ['crouch', crouch],
        ['clock', clock],
        ['chat button', chatButton],
      ] as const) {
        expect(apart(l, r), `line ${where} clear of the ${name}`).toBe(true);
      }
      // Nothing of the chat is what a touch there lands on.
      const hit = await page.evaluate(
        ([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-testid="chat-panel"]'),
        [l.x + l.width / 2, l.y + l.height / 2] as const,
      );
      expect(hit, `a touch on line ${where} reaches the game`).toBe(false);
    }

    // The feed's empty box takes no touch either: a thumb landing in it, in the stick's zone (left
    // 45%), starts the stick.
    const panel = await box('chat-panel');
    const x = panel.x + Math.min(40, panel.width / 2);
    expect(x, 'the dock reaches into the stick zone').toBeLessThan(667 * 0.45);
    // Its middle passes a touch through to the game. #296 round 6: the feed is two rows at most,
    // so it may now end above the stick's zone (below a quarter of the height sideways); where it
    // reaches into the zone, a thumb landing there starts the stick.
    const y = panel.y + panel.height / 2;
    const through = await page.evaluate(
      ([px, py]) => !document.elementFromPoint(px, py)?.closest('[data-testid="chat-panel"]'),
      [x, y] as const,
    );
    expect(through, 'the feed box takes no touch').toBe(true);
    if (panel.y + panel.height > 375 * 0.25 + 8) {
      const fy = Math.max(y, 375 * 0.25 + 8);
      const f = finger(await context.newCDPSession(page));
      await f.start(x, fy);
      await f.move(x, fy - 25);
      await f.move(x, fy - 50);
      await expect.poll(() => travel(page, 300)).toBeGreaterThan(0.2);
      await f.end();
      note('a thumb on the chat dock moved the player');
    } else {
      note(`the feed ends at ${Math.round(panel.y + panel.height)} px, above the stick's zone`);
    }
  } finally {
    await bots.leave();
  }
});
