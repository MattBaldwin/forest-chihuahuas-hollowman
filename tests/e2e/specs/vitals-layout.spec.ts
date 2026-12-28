import { expect, test, type Browser, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #337: the vitals card's transient pieces, the "−N" a hit took and "Too tired", must never
 * land on the chat feed, the XP bar, the game code, the clock or a button, with the real iPhone
 * insets, upright and sideways. The most crowded top-left there is: a multiplayer game with two
 * long chat lines, the code just shown, an XP gain, a fresh hit and an exhausted player.
 */

interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

const opened: Page[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo, { timing: true });
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
});

async function open(browser: Browser, width: number, height: number, insets: Insets) {
  const context = await browser.newContext({
    viewport: { width, height },
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  opened.push(page);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets });
  // A plain game: on the sparring ground the duelist's own blows would replace the staged hit.
  await page.goto('/');
  await page.evaluate(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (meta) meta.content = `${meta.content}, viewport-fit=cover`;
  });
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
  await expect(page.getByTestId('vitals')).toBeAttached({ timeout: 60_000 });
  return page;
}

/** Crowds the top left: a multiplayer game, its code, two long chat lines, an XP gain, a hit, tired. */
async function crowd(page: Page) {
  await page.evaluate(() => {
    interface Store {
      getState(): Record<string, unknown>;
      setState(p: object): void;
    }
    const h = (window as unknown as { __FCH__: { game: Store; comms: Store } }).__FCH__;
    const now = performance.now();
    const long =
      'Over here by the old stump, there is a whole pile of sticks and something shiny under it';
    h.comms.setState({
      messages: [
        { messageId: 1, playerId: 'b', displayName: 'Bramble', text: long, receivedAt: now },
        { messageId: 2, playerId: 'c', displayName: 'Cedarwood', text: long, receivedAt: now },
      ],
    });
    h.game.setState({
      mode: 'MULTIPLAYER',
      gameCode: 'HKM234',
      exhausted: true,
      lastXpGain: { seq: 9, source: 'KILL', gained: 25, multiplier: 1, levelsGained: 0, level: 2 },
    });
  });
}

const BOXES = [
  'chat-line',
  'xp-bar',
  'xp-gain',
  'game-code',
  'phase-clock',
  'open-inventory',
  'menu',
  'open-chat',
  'open-ping',
  'touch-stick',
];
/** Every touch button (`touch-attack`, `touch-jump`, …), not the full-screen controls layer. */
const TOUCH_BUTTONS = '[data-testid^="touch-"]:not([data-testid="touch-controls"])';

for (const [orientation, width, height, insets] of [
  ['upright', 390, 844, { top: 47, bottom: 34, left: 0, right: 0 }],
  ['sideways', 844, 390, { top: 0, bottom: 21, left: 47, right: 47 }],
] as const) {
  test(`"−N" and "Too tired" clear the chat, XP, code, clock and buttons ${orientation} (#337)`, async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    const page = await open(browser, width, height, insets);
    await crowd(page);
    await expect(page.getByTestId('too-tired')).toBeVisible();
    // The newest line (sideways on this phone only one long line fits whole; an older one is left
    // out whole, #296 round 4).
    await expect(page.getByTestId('chat-line').last()).toBeVisible();
    // The "−N" lives 1.6 s: a fresh hit is staged now, and everything is measured the moment it
    // is drawn (a loaded software renderer can take seconds a frame).
    const found = await page.evaluate(
      async ([ids, TOUCH]) => {
        const game = (window as unknown as { __FCH__: { game: { setState(p: object): void } } })
          .__FCH__.game;
        await new Promise<void>((resolve) => {
          const ready = () => document.querySelector('[data-testid="health-lost"]') !== null;
          const seen = new MutationObserver(() => {
            if (!ready()) return;
            seen.disconnect();
            resolve();
          });
          seen.observe(document.body, { childList: true, subtree: true });
          const hit = { amount: 23, health: null, blocked: false, source: null };
          game.setState({ lastHit: { ...hit, seq: 100, at: performance.now() } });
        });
        // Round 12 checkpoint: the end column is wide from the frame "−N" first draws in (it
        // used to ease wider, drawing the badge over the bar's end), so nothing runs on it now.
        const pill = document.querySelector('[data-testid="health-lost"]')!;
        const endCol = pill.parentElement!;
        const widening = endCol
          .getAnimations()
          .filter((a) => a instanceof CSSTransition && a.transitionProperty === 'width').length;
        const pillAtOnce = pill.getBoundingClientRect();
        const endAtOnce = endCol.getBoundingClientRect();
        const atOnce = {
          widening,
          inside: pillAtOnce.left >= endAtOnce.left - 0.5,
        };
        // #337 review: never over the red left, from the first frame; measured there, then where
        // it rests (its rise done).
        for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
        const at = (f: number) => {
          for (const a of pill.getAnimations()) {
            a.pause();
            a.currentTime = f * Number(a.effect?.getTiming().duration ?? 0);
          }
        };
        at(0);
        const r0 = pill.getBoundingClientRect();
        const first = { x: r0.x, y: r0.y, w: r0.width, h: r0.height };
        at(0.4);
        const box = (el: Element) => {
          const r = el.getBoundingClientRect();
          return {
            x: r.x,
            y: r.y,
            w: r.width,
            h: r.height,
          };
        };
        const visible = (el: Element) => {
          const s = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return (
            s.visibility !== 'hidden' && Number(s.opacity) > 0.05 && r.width > 0 && r.height > 0
          );
        };
        const mine = ['health-lost', 'too-tired'].map((id) => ({
          id,
          ...box(document.querySelector(`[data-testid="${id}"]`)!),
        }));
        const others = ids.flatMap((id) =>
          Array.from(document.querySelectorAll(`[data-testid="${id}"]`))
            .filter(visible)
            .map((el, i) => ({ id: `${id}#${i}`, ...box(el) })),
        );
        const buttons = Array.from(document.querySelectorAll(TOUCH))
          .filter(visible)
          .map((el) => ({ id: el.getAttribute('data-testid')!, ...box(el) }));
        const bar = box(document.querySelector('[data-testid="health-bar"]')!);
        const red = box(document.querySelector('[data-testid="health-bar"] > div')!);
        const card = box(document.querySelector('[data-testid="vitals"]')!);
        const stamina = document.querySelector('[data-testid="stamina"] [role="meter"]');
        const staminaBar = stamina ? box(stamina) : null;
        const staminaMark = document.querySelector('[data-testid="stamina-mark"]');
        const valueEl = document.querySelector('[data-testid="health-value"]')!;
        const value = box(valueEl);
        const valueOpacity = Number(getComputedStyle(valueEl).opacity);
        const healthRow = box(
          document.querySelector('[data-testid="health-value"]')!.closest('[class*="healthRow"]')!,
        );
        const staminaRow = document.querySelector('[data-testid="stamina"]');
        const lastRow = staminaRow ? box(staminaRow) : healthRow;
        return {
          atOnce,
          value,
          valueOpacity,
          healthRow,
          lastRow,
          mine,
          others: [...others, ...buttons],
          bar,
          red,
          first,
          card,
          staminaBar,
          staminaMark: staminaMark ? box(staminaMark) : null,
        };
      },
      [BOXES, TOUCH_BUTTONS] as const,
    );
    note(JSON.stringify(found));
    const hit = (
      a: { x: number; y: number; w: number; h: number },
      b: { x: number; y: number; w: number; h: number },
    ) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
    const clashes: string[] = [];
    for (const m of found.mine) {
      // Inside the safe area, with the HUD's gap.
      expect(m.x, `${m.id} left`).toBeGreaterThanOrEqual(insets.left);
      expect(m.y, `${m.id} top`).toBeGreaterThanOrEqual(insets.top);
      expect(m.x + m.w, `${m.id} right`).toBeLessThanOrEqual(width - insets.right);
      for (const o of found.others) if (hit(m, o)) clashes.push(`${m.id} × ${o.id}`);
    }
    expect(clashes).toEqual([]);
    // #296 round 8 review: "−N" in line, on the health row after the bar: never over the bar
    // (first frame or resting), inside the card. Round 12 review: beside the number, which
    // always shows at full strength (never swapped or faded).
    expect(found.valueOpacity, 'the number shows while "−N" does').toBe(1);
    expect(found.atOnce.widening, 'the end column widens at once, not by a transition').toBe(0);
    expect(found.atOnce.inside, '"−N" inside its column from its first frame').toBe(true);
    const lost = found.mine.find((m) => m.id === 'health-lost')!;
    for (const [what, r] of [
      ['first frame', found.first],
      ['resting', lost],
    ] as const) {
      expect(
        Math.abs(r.y + r.h / 2 - (found.bar.y + found.bar.h / 2)),
        `"−N" on the health row (${what})`,
      ).toBeLessThanOrEqual(2);
      expect(
        r.x - (found.bar.x + found.bar.w),
        `"−N" after the bar (${what})`,
      ).toBeGreaterThanOrEqual(2);
      // Beside the number once it rests (its first frame pops in from 0.6 size), never on it.
      if (what === 'resting') {
        expect(r.x + r.w, `"−N" ends before the number`).toBeLessThanOrEqual(found.value.x);
        expect(found.value.x - (r.x + r.w), `"−N" just beside the number`).toBeLessThanOrEqual(6);
      }
      expect(hit(r, found.bar), `"−N" never over the bar (${what})`).toBe(false);
      expect(r.x + r.w, `"−N" inside the card (${what})`).toBeLessThanOrEqual(
        found.card.x + found.card.w,
      );
    }
    // The rows centred in the card: as much room above the first as below the last.
    const above = found.healthRow.y - found.card.y;
    const below = found.card.y + found.card.h - (found.lastRow.y + found.lastRow.h);
    note(`room above the rows ${above.toFixed(1)}, below ${below.toFixed(1)}`);
    expect(Math.abs(above - below), 'rows centred in the card').toBeLessThanOrEqual(2);
    // Stamina: its own mark, and a bar that starts where health's does.
    expect(found.staminaMark, 'stamina has a mark').not.toBeNull();
    expect(found.staminaBar!.x).toBeCloseTo(found.bar.x, 0);
    // #296 round 8: and ends where health's does: one length.
    expect(found.staminaBar!.x + found.staminaBar!.w).toBeCloseTo(found.bar.x + found.bar.w, 0);

    // #296 round 7: "Too tired" ("Tired" since round 10) inside the card, on the stamina row,
    // after the track (never over it); "−N" with one outline (a ring inside its fill, no border).
    const tired = found.mine.find((m) => m.id === 'too-tired')!;
    const bar = found.staminaBar!;
    expect(tired.y, '"Too tired" inside the card').toBeGreaterThanOrEqual(found.card.y);
    expect(tired.y + tired.h, '"Too tired" inside the card').toBeLessThanOrEqual(
      found.card.y + found.card.h,
    );
    expect(tired.x + tired.w, '"Too tired" inside the card').toBeLessThanOrEqual(
      found.card.x + found.card.w,
    );
    expect(
      Math.abs(tired.y + tired.h / 2 - (bar.y + bar.h / 2)),
      '"Too tired" on the stamina row',
    ).toBeLessThanOrEqual(3);
    expect(tired.x - (bar.x + bar.w), '"Too tired" after the track').toBeGreaterThanOrEqual(4);
    // Its one ring is its carved shape's edge (#296 round 6).
    const pill = await page.getByTestId('health-lost').evaluate((el) => {
      const path = el.querySelector('.carved-edge path:not(.carved-shadow)');
      return {
        border: parseFloat(getComputedStyle(el).borderTopWidth),
        ring: path ? parseFloat(getComputedStyle(path).strokeWidth) : 0,
      };
    });
    expect(pill.border, '"−N" has no border').toBe(0);
    expect(pill.ring, '"−N" has one ring').toBeGreaterThan(1);
    // The chat feed really was there to collide with.
    expect(found.others.some((o) => o.id.startsWith('chat-line'))).toBe(true);

    // #296 round 10 review: the bar runs most of the card (it filled 40%): at rest, once "−N"
    // has gone and the end column narrowed back.
    await expect(page.getByTestId('health-lost')).toHaveCount(0, { timeout: 10_000 });
    // Round 12 checkpoint review: a small hit at near-full health ("−1" at 92), where the fill
    // reaches the bar's end. Every frame "−N" is drawn, it starts after the bar's right end.
    const frames = await page.evaluate(
      () =>
        new Promise<{ gap: number; bar: number }[]>((resolve) => {
          const game = (window as unknown as { __FCH__: { game: { setState(p: object): void } } })
            .__FCH__.game;
          const gaps: { gap: number; bar: number }[] = [];
          const t0 = performance.now();
          game.setState({
            lastHit: {
              amount: 1,
              health: null,
              blocked: false,
              source: null,
              seq: 101,
              at: performance.now(),
            },
          });
          const step = () => {
            const pill = document.querySelector('[data-testid="health-lost"]');
            if (pill) {
              const bar = document.querySelector('[data-testid="health-bar"]')!;
              const b = bar.getBoundingClientRect();
              gaps.push({ gap: pill.getBoundingClientRect().left - b.right, bar: b.width });
            }
            if (performance.now() - t0 < 2400) requestAnimationFrame(step);
            else resolve(gaps);
          };
          requestAnimationFrame(step);
        }),
    );
    note(
      `small hit: ${frames.length} frames, nearest ${Math.min(...frames.map((f) => f.gap)).toFixed(1)} px`,
    );
    expect(frames.length, 'the small hit drew "−1"').toBeGreaterThan(0);
    for (const f of frames) {
      expect(f.gap, '"−1" after the bar\'s end on every frame').toBeGreaterThanOrEqual(2);
    }
    const rest = await page.evaluate(() => {
      for (const a of document.getAnimations()) if (a instanceof CSSTransition) a.finish();
      const w = (id: string) =>
        document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().width;
      return { bar: w('health-bar'), card: w('vitals') };
    });
    // Round 12 blind review: one track length, "−N" shown or not (the room for it is kept
    // always), so the same health is never drawn at two lengths and the bar never grows back.
    for (const f of frames) {
      expect(f.bar, 'the bar as long while "−1" shows as at rest').toBeCloseTo(rest.bar, 1);
    }
    note(`health bar ${rest.bar.toFixed(1)} of ${rest.card.toFixed(1)} px`);
    expect(
      rest.bar / rest.card,
      'the health bar is over a third of the card',
    ).toBeGreaterThanOrEqual(0.36);

    // #296 round 12 review: rested again, the stamina row folds away and the card shrinks with
    // it: no empty lower half (the room under the health row as above it).
    await page.evaluate(() => {
      const h = (
        window as unknown as {
          __FCH__: {
            game: {
              getState(): {
                localEntityId: number;
                stats?: { STAMINA_MAX?: number };
                entities: Record<number, { player?: object }>;
              };
              setState(p: object): void;
            };
          };
        }
      ).__FCH__.game;
      const s = h.getState();
      const id = s.localEntityId;
      const me = s.entities[id]!;
      const max = s.stats?.STAMINA_MAX ?? 100;
      h.setState({
        exhausted: false,
        entities: { ...s.entities, [id]: { ...me, player: { ...me.player, stamina: max } } },
      });
    });
    await expect(page.locator('[data-testid="vitals"] [data-open="false"]').first()).toBeAttached();
    await page.waitForTimeout(400);
    const folded = await page.evaluate(() => {
      const r = (q: string) => document.querySelector(q)!.getBoundingClientRect();
      const card = r('[data-testid="vitals"]');
      const top = document
        .querySelector('[data-testid="health-value"]')!
        .closest('[class*="healthRow"]')!
        .getBoundingClientRect();
      return { above: top.top - card.top, below: card.bottom - top.bottom };
    });
    note(`folded: room above ${folded.above.toFixed(1)}, below ${folded.below.toFixed(1)}`);
    expect(Math.abs(folded.above - folded.below), 'no empty lower half').toBeLessThanOrEqual(2);
  });
}
