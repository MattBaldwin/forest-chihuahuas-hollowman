import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #254: the touch HUD on an iPhone 13 held upright and turned sideways. In the real game, with
 * every touch button shown, the XP bar awake and a game code up (as in multiplayer), no two HUD
 * elements overlap: the XP bar, the game code, the phase and the Inventory and Menu buttons, the
 * stick and every action button. (The player's body against the controls is pinned in
 * apps/client/tests/portrait-framing.test.ts, through the same camera.)
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface GameHandles {
  __FCH__: {
    game: { setState(p: object): void; getState(): { lastXpGain: { seq: number } | null } };
    comms: { setState(p: object): void };
  };
}

interface Box {
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Every HUD element that must stay apart, with its box in CSS px. */
async function hudBoxes(page: Page): Promise<Box[]> {
  return page.evaluate(() => {
    const ids = ['xp-bar', 'game-code', 'phase', 'open-inventory', 'touch-stick'];
    const out: Box[] = [];
    const add = (name: string, el: Element | null) => {
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0)
        out.push({ name, x: r.x, y: r.y, width: r.width, height: r.height });
    };
    for (const id of ids) add(id, document.querySelector(`[data-testid="${id}"]`));
    // The Menu button: the Inventory button's sibling.
    add(
      'menu',
      document.querySelector('[data-testid="open-inventory"]')?.nextElementSibling ?? null,
    );
    for (const el of Array.from(document.querySelectorAll('[data-touch-button]')))
      add(`touch-${el.getAttribute('data-touch-button')}`, el);
    return out;
  });
}

/** The stick and the touch buttons are round: compare them as the circles in their boxes. */
const round = (b: Box) => b.name.startsWith('touch-');

function overlaps(a: Box, b: Box): boolean {
  if (round(a) && round(b)) {
    const d = Math.hypot(
      a.x + a.width / 2 - b.x - b.width / 2,
      a.y + a.height / 2 - b.y - b.height / 2,
    );
    return d < (a.width + b.width) / 2;
  }
  if (round(a) || round(b)) {
    const [c, r] = round(a) ? [a, b] : [b, a];
    const cx = c.x + c.width / 2;
    const cy = c.y + c.height / 2;
    const dx = Math.max(r.x - cx, 0, cx - r.x - r.width);
    const dy = Math.max(r.y - cy, 0, cy - r.y - r.height);
    return Math.hypot(dx, dy) < c.width / 2;
  }
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

for (const [orientation, viewport] of [
  ['PORTRAIT', { width: 390, height: 844 }],
  ['LANDSCAPE', { width: 844, height: 390 }],
] as const) {
  test.describe(`iPhone 13 ${orientation.toLowerCase()}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });

    test(`touch HUD: nothing overlaps (${viewport.width}×${viewport.height}, #254)`, async ({
      page,
    }) => {
      page.on('pageerror', (error) => {
        throw new Error(`uncaught page error: ${error.message}`);
      });
      await page.goto('/');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('game-hud')).toBeVisible();
      const touch = page.getByTestId('touch-controls');
      await expect(touch).toBeVisible();
      await expect(touch).toHaveAttribute('data-orientation', orientation);
      await expect(page.getByTestId('xp-bar')).toBeAttached();
      note('in game, touch controls up');

      // The most crowded HUD: a game code (as a multiplayer game shows), the XP bar awake and
      // every touch button shown, as with a weapon, a threat and something to use all at once.
      await page.evaluate(() => {
        // The XP bar shows when XP changes (#296 round 3): a fresh award wakes it. A real one:
        // a gain of 0 is no change and no longer wakes it (#296 round 12, H: never "+0 XP").
        const game = (window as unknown as GameHandles).__FCH__.game;
        const seq = game.getState().lastXpGain?.seq ?? 0;
        game.setState({
          gameCode: 'HKM234',
          lastXpGain: {
            seq: seq + 1,
            source: 'KILL',
            gained: 5,
            multiplier: 1,
            levelsGained: 0,
            level: 1,
          },
        });
      });
      await page.addStyleTag({
        content: '[data-touch-button] { opacity: 1 !important; transform: none !important; }',
      });
      // #296 round 5 review: on a phone the code lives in the menu once the game has started,
      // never in the corner (it was there for the first 10 s).
      await expect(page.getByTestId('game-code')).toHaveCount(0);
      await expect(page.getByTestId('xp-bar')).toHaveAttribute('data-shown', 'true');
      await expect(page.getByTestId('xp-bar')).toHaveAttribute('data-touch', 'true');

      const boxes = await hudBoxes(page);
      const names = boxes.map((b) => b.name);
      for (const want of ['xp-bar', 'phase', 'open-inventory', 'menu', 'touch-stick'])
        expect(names).toContain(want);
      expect(names.filter((n) => n.startsWith('touch-') && n !== 'touch-stick')).toHaveLength(7);
      for (const b of boxes) {
        expect(b.x, `${b.name} on screen`).toBeGreaterThanOrEqual(0);
        expect(b.y, `${b.name} on screen`).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width, `${b.name} on screen`).toBeLessThanOrEqual(viewport.width);
        expect(b.y + b.height, `${b.name} on screen`).toBeLessThanOrEqual(viewport.height);
      }
      const clashes: string[] = [];
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++)
          if (overlaps(boxes[i]!, boxes[j]!)) clashes.push(`${boxes[i]!.name} × ${boxes[j]!.name}`);
      expect(clashes).toEqual([]);
      // The bottom of the screen is the controls': the XP bar sits in the upper part.
      const xp = boxes.find((b) => b.name === 'xp-bar')!;
      expect(xp.y + xp.height).toBeLessThan(viewport.height * 0.35);
      // The reticle sits where the camera looks (#273): in the middle sideways; upright, just
      // under the horizon, about 42% of the way down, above the player's head.
      // Its place, drawn or not (#397: on touch with empty hands and nothing to use it is hidden).
      const reticle = await page.getByTestId('reticle').evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x, y: r.y, width: r.width, height: r.height };
      });
      expect(reticle).not.toBeNull();
      const at = (reticle!.y + reticle!.height / 2) / viewport.height;
      if (orientation === 'PORTRAIT') {
        expect(at).toBeGreaterThan(0.38);
        expect(at).toBeLessThan(0.46);
      } else {
        expect(at).toBeCloseTo(0.5, 2);
      }
    });

    test('the menu holds the game code, and leaving asks first (#296 round 4)', async ({
      page,
    }) => {
      page.on('pageerror', (error) => {
        throw new Error(`uncaught page error: ${error.message}`);
      });
      await page.goto('/');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('game-hud')).toBeVisible();
      // A multiplayer game with two long chat lines in the feed under the top-right row.
      await page.evaluate(() => {
        const h = (window as unknown as GameHandles).__FCH__;
        const now = performance.now();
        const text = 'anyone seen the lantern? the dark is coming in fast tonight';
        h.comms.setState({
          messages: [
            { messageId: 1, playerId: 'b', displayName: 'Bot 4', text, receivedAt: now },
            { messageId: 2, playerId: 'c', displayName: 'Bot 7', text, receivedAt: now },
          ],
        });
        h.game.setState({ mode: 'MULTIPLAYER', gameCode: 'HKM234' });
      });
      await expect(page.getByTestId('chat-line').last()).toBeVisible(); // the newest (two rows at most, #296 round 6)
      await page.getByTestId('menu').tap();
      await expect(page.getByTestId('game-menu')).toBeVisible();
      await expect(page.getByTestId('menu-code')).toContainText('HKM234');
      // #296 round 5 review: an opaque panel over the dimmed game; the chat, the action buttons
      // and the stick are out of the way while it is open; Back to game is the one filled
      // choice, and every label is centred.
      for (const id of ['touch-stick', 'touch-attack', 'touch-interact', 'chat-line']) {
        await expect(page.getByTestId(id), `${id} hidden under the open menu`).toHaveCount(0);
      }
      // #296 round 7: the whole HUD goes while a panel is open, the clock, backpack and Menu too.
      for (const id of ['phase-clock', 'open-inventory', 'menu']) {
        await expect(page.getByTestId(id), `${id} hidden under the open menu`).toBeHidden();
      }
      const look = await page.evaluate(() => {
        const q = (id: string) => document.querySelector(`[data-testid="${id}"]`)!;
        const bg = (id: string) => getComputedStyle(q(id)).backgroundColor;
        const alpha = (c: string) => (c.startsWith('rgba') ? parseFloat(c.split(',')[3]!) : 1);
        // A carved button (#336 round 7) draws its fill in its carved shape, not its background.
        const fill = (id: string) => {
          const path = q(id).querySelector(':scope > .carved-edge path:not(.carved-shadow)');
          return path ? getComputedStyle(path).fill : bg(id);
        };
        const centred = (id: string) => {
          const b = q(id).getBoundingClientRect();
          const r = document.createRange();
          r.selectNodeContents(q(id));
          const t = r.getBoundingClientRect();
          return Math.abs(t.left + t.width / 2 - (b.left + b.width / 2));
        };
        return {
          // The sheet is drawn by its carved shape (#296 round 6): that is the panel.
          panel: alpha(
            getComputedStyle(
              document.querySelector(
                '[data-testid="menu-scrim"] > .carved-edge path:not(.carved-shadow)',
              )!,
            ).fill,
          ),
          scrim: alpha(bg('menu-scrim')),
          back: alpha(fill('menu-back')),
          leave: alpha(fill('leave-game')),
          offBack: centred('menu-back'),
          offLeave: centred('leave-game'),
        };
      });
      expect(look.panel, 'the panel is opaque').toBe(1);
      expect(look.scrim, 'the game is dimmed').toBeGreaterThan(0.4);
      expect(look.back, 'Back to game is filled').toBe(1);
      expect(look.leave, 'Leave game is quieter (no fill)').toBe(0);
      expect(look.offBack, 'Back to game centred').toBeLessThanOrEqual(2);
      expect(look.offLeave, 'Leave game centred').toBeLessThanOrEqual(2);
      // #296 round 4 review (full team, upright): the sheet is drawn over the chat feed, not
      // under it. Every control and the code in it is the topmost thing where it is drawn.
      // The feed takes no touch (pointer-events none), so hit-testing would look through it:
      // let it be hit while checking what is drawn on top.
      await page.addStyleTag({
        content:
          '[data-testid="chat-line"], [data-testid="chat-log"] { pointer-events: auto !important; }',
      });
      for (const id of ['menu-code', 'leave-game']) {
        const covered = await page.getByTestId(id).evaluate((el) => {
          const r = el.getBoundingClientRect();
          const spots = [0.1, 0.5, 0.9].flatMap((fx) =>
            [0.3, 0.7].map((fy) => [r.left + r.width * fx, r.top + r.height * fy] as const),
          );
          return spots
            .map(([x, y]) => document.elementFromPoint(x, y))
            .filter((hit) => !hit || !el.closest('[data-testid="game-menu"]')!.contains(hit))
            .map((hit) => hit?.getAttribute('data-testid') ?? hit?.className ?? 'nothing');
        });
        expect(covered, `${id} is not drawn under anything`).toEqual([]);
      }
      // #296 round 6 review: the game's name at the top, the code large with a way to share it,
      // and every choice inside the panel, in view without scrolling.
      await expect(page.getByTestId('menu-title')).toContainText('Hollowman');
      const codeSize = await page
        .getByTestId('menu-code')
        .locator('span')
        .nth(1)
        .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(codeSize, 'the code is large').toBeGreaterThanOrEqual(28);
      const share = (await page.getByTestId('menu-share').boundingBox())!;
      expect(share.height, 'Share is a full-size target').toBeGreaterThanOrEqual(44);
      for (const id of [
        'menu-title',
        'menu-code',
        'menu-back',
        'menu-open-settings',
        'leave-game',
      ]) {
        await expect(page.getByTestId(id), `${id} in view`).toBeInViewport({ ratio: 1 });
      }
      // Settings opens the preferences over the game, without leaving it; Done comes back.
      await page.getByTestId('menu-open-settings').tap();
      await expect(page.getByTestId('settings-panel')).toBeVisible();
      await expect(page.getByTestId('settings-run-benchmark')).toHaveCount(0);
      // #296 round 7: a heading, and Done in view without scrolling (in the header sideways, above
      // the settings upright), so the settings get the room; the list scrolls inside its frame.
      await expect(page.getByTestId('menu-settings-heading')).toHaveText('Settings');
      await expect(page.getByTestId('menu-settings-done')).toBeInViewport({ ratio: 1 });
      const list = (await page.getByTestId('menu-settings-view').boundingBox())!;
      const vp = page.viewportSize()!;
      expect(list.y + list.height, 'the settings end inside the screen').toBeLessThanOrEqual(
        vp.height,
      );
      // #296 round 8: at least four whole rows show at once, and sideways the list runs to the
      // panel's bottom edge (no strip of padding under it).
      const shown = await page.getByTestId('menu-settings-view').evaluate((view) => {
        const box = view.getBoundingClientRect();
        const controls = Array.from(
          view.querySelectorAll('input[type="checkbox"], input[type="range"], [role="radiogroup"]'),
        );
        const whole = controls.filter((c) => {
          const r = c.getBoundingClientRect();
          return r.height > 0 && r.top >= box.top - 0.5 && r.bottom <= box.bottom + 0.5;
        }).length;
        const sheet = view.closest('[data-view]')!.getBoundingClientRect();
        return { whole, gap: sheet.bottom - box.bottom };
      });
      expect(shown.whole, 'whole rows in view').toBeGreaterThanOrEqual(4);
      if (vp.width > vp.height) {
        expect(shown.gap, 'the list reaches the bottom edge').toBeLessThanOrEqual(2);
        // #296 round 10: each section's title is level with its first row's words, and the
        // "more below" mark lies on no value (it sat across an "80%"), wherever the list is.
        const view = page.getByTestId('menu-settings-view');
        for (const at of [0, 0.5, 1]) {
          await view.evaluate((v, f) => {
            v.scrollTop = (v.scrollHeight - v.clientHeight) * f;
            v.dispatchEvent(new Event('scroll'));
          }, at);
          await page.waitForTimeout(250);
          const look = await view.evaluate((v) => {
            const box = (e: Element) => e.getBoundingClientRect();
            const mark = document.querySelector('[data-testid="menu-settings-more"]')!;
            const m = box(mark);
            const markShown = Number(getComputedStyle(mark).opacity) > 0;
            const onValue = Array.from(v.querySelectorAll('output')).some((o) => {
              const r = box(o);
              return r.left < m.right && r.right > m.left && r.top < m.bottom && r.bottom > m.top;
            });
            const levels = Array.from(v.querySelectorAll('section')).map((s) => {
              const t = box(s.querySelector('h3')!);
              const first = s.querySelector('span, label, button')!;
              return {
                title: s.querySelector('h3')!.textContent,
                dy: t.bottom - box(first).bottom,
              };
            });
            // #296 round 11 review: the bottom fade starts below the last whole row, so no whole
            // row (a FULL pill, an 80%) is dimmed by it.
            const vb = box(v);
            const wrap = v.parentElement!;
            const more = wrap.dataset.more === 'true';
            const fadeStart =
              vb.bottom - parseFloat(getComputedStyle(wrap).getPropertyValue('--fade-bottom'));
            const dimmed = Array.from(v.querySelectorAll('[data-settings-row]'))
              .map((r) => box(r))
              .filter((r) => r.top >= vb.top - 0.5 && r.bottom <= vb.bottom + 0.5)
              .filter((r) => more && r.bottom > fadeStart + 0.5).length;
            // #296 round 12, H: more below shows as a row cut by the edge (its share in view), and
            // the mark is centred under the list.
            const cut = Array.from(v.querySelectorAll('[data-settings-row]'))
              .map((r) => box(r))
              .filter((r) => r.height > 0 && r.top < vb.bottom - 0.5 && r.bottom > vb.bottom + 0.5)
              .map((r) => (vb.bottom - r.top) / r.height);
            const markOff = (m.left + m.right) / 2 - (vb.left + vb.right) / 2;
            return { markShown, onValue, levels, dimmed, more, cut, markOff };
          });
          if (look.markShown) expect(look.onValue, `at ${at}: the mark is on a value`).toBe(false);
          expect(look.dimmed, `at ${at}: whole rows under the bottom fade`).toBe(0);
          if (look.markShown) expect(Math.abs(look.markOff), 'the mark centred').toBeLessThan(2);
          if (at === 0) {
            expect(look.more, 'more below at the top').toBe(true);
            // (Sideways a switch and a slider can share a line: two cut together.)
            expect(look.cut.length, 'a row cut by the edge').toBeGreaterThanOrEqual(1);
            expect(Math.max(...look.cut), 'the cut row shows').toBeGreaterThanOrEqual(0.25);
            const graphics = look.levels.find((l) => /graphics/i.test(l.title ?? ''))!;
            expect(Math.abs(graphics.dy), 'GRAPHICS level with Quality').toBeLessThanOrEqual(3);
          }
        }
        await view.evaluate((v) => (v.scrollTop = 0));
      }
      await page.getByTestId('menu-settings-done').tap();
      await expect(page.getByTestId('menu-back')).toBeVisible();
      await expect(page.getByTestId('game-hud')).toBeVisible();

      // One tap from a fight: Leave game asks, and Stay goes back.
      await page.getByTestId('leave-game').tap();
      await expect(page.getByTestId('leave-confirm-text')).toHaveText('Leave this game?');
      await page.getByTestId('leave-stay').tap();
      await expect(page.getByTestId('leave-game')).toBeVisible();
      await expect(page.getByTestId('game-hud')).toBeVisible();
      // Back to game closes it, and the controls come back.
      await page.getByTestId('menu-back').tap();
      await expect(page.getByTestId('game-menu')).toHaveCount(0);
      await expect(page.getByTestId('touch-stick')).toBeVisible();
      await page.getByTestId('menu').tap();
      // Leave, then Leave again, goes to the main menu.
      await page.getByTestId('leave-game').tap();
      await page.getByTestId('leave-confirm').tap();
      await expect(page.getByTestId('game-hud')).toHaveCount(0);
      await expect(page.getByTestId('menu-single-player')).toBeVisible();
    });
  });
}
