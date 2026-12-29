import { expect, test } from '@playwright/test';
import { note } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #397, the supervisor on 30a100d5: in a multiplayer game held upright the guide card lay on the
 * XP card. There the top row holds chat, map, pack and Menu, so the XP card sits lower, at the
 * left margin under that row: where the guide card went. The guide card steps down under every
 * card in its column, measured from the cards themselves (`useUnderCards`), so with the crowded
 * HUD (XP awake, a chat line, a hit on the health card, the guide card) no two cards overlap,
 * either way up. portrait-hud.spec.ts passed with the fault: it had no guide card.
 */

const CARDS = [
  'guide-line',
  'xp-bar',
  'vitals',
  'phase-clock',
  'chat-line',
  'game-code',
  'party-list',
  'open-inventory',
  'menu',
  'open-chat',
] as const;

for (const [way, viewport] of [
  ['upright', { width: 390, height: 844 }],
  ['sideways', { width: 844, height: 390 }],
] as const) {
  test(`multiplayer, ${way}: the guide card overlaps no other card (#397)`, async ({ browser }) => {
    test.setTimeout(240_000);
    const context = await browser.newContext({
      viewport,
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 1,
    });
    const page = await context.newPage();
    page.on('pageerror', (error) => {
      throw new Error(`uncaught page error: ${error.message}`);
    });
    try {
      await page.goto('/?guide=1');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
      await expect(page.getByTestId('guide-line')).toBeVisible({ timeout: 60_000 });
      note(`in game, ${way}, the guide card up`);

      // The crowded HUD: a multiplayer game (its top row holds chat and map), the XP card awake,
      // a chat line, and a hit on the health card.
      await page.evaluate(() => {
        interface Store {
          getState(): Record<string, unknown>;
          setState(p: object): void;
        }
        const h = (window as unknown as { __FCH__: { game: Store; comms: Store } }).__FCH__;
        const now = performance.now();
        h.comms.setState({
          messages: [
            {
              messageId: 1,
              playerId: 'b',
              displayName: 'Bramble',
              text: 'Over here by the old stump, a pile of sticks',
              receivedAt: now,
            },
          ],
        });
        h.game.setState({
          mode: 'MULTIPLAYER',
          gameCode: 'HKM234',
          lastXpGain: {
            seq: 9,
            source: 'KILL',
            gained: 25,
            multiplier: 1,
            levelsGained: 0,
            level: 2,
          },
          lastHit: { amount: 23, health: null, blocked: false, source: null, seq: 100, at: now },
        });
      });
      await expect(page.getByTestId('xp-bar')).toHaveAttribute('data-shown', 'true');
      await expect(page.getByTestId('chat-line').last()).toBeVisible();
      await expect(page.getByTestId('open-chat')).toBeVisible();

      // The guide card is placed again at most every 500 ms: measure until the layout holds still.
      type Box = { name: string; x: number; y: number; width: number; height: number };
      const read = () =>
        page.evaluate(
          (ids) => {
            const out: Box[] = [];
            for (const id of ids)
              document.querySelectorAll<HTMLElement>(`[data-testid="${id}"]`).forEach((el, i) => {
                if (Number(getComputedStyle(el).opacity) === 0) return;
                const r = el.getBoundingClientRect();
                if (r.width > 0 && r.height > 0)
                  out.push({
                    name: `${id}#${i}`,
                    x: r.x,
                    y: r.y,
                    width: r.width,
                    height: r.height,
                  });
              });
            return out;
          },
          CARDS as unknown as string[],
        );
      let boxes = await read();
      await expect
        .poll(
          async () => {
            const now = await read();
            const same = JSON.stringify(now) === JSON.stringify(boxes);
            boxes = now;
            return same;
          },
          { intervals: [700], timeout: 20_000 },
        )
        .toBe(true);

      const names = boxes.map((b) => b.name.split('#')[0]);
      for (const want of ['guide-line', 'xp-bar', 'vitals', 'chat-line'])
        expect(names, `${want} on screen`).toContain(want);
      const clashes: string[] = [];
      for (let i = 0; i < boxes.length; i++)
        for (let j = i + 1; j < boxes.length; j++) {
          const [a, b] = [boxes[i]!, boxes[j]!];
          if (
            a.x < b.x + b.width &&
            b.x < a.x + a.width &&
            a.y < b.y + b.height &&
            b.y < a.y + a.height
          )
            clashes.push(`${a.name} × ${b.name}`);
        }
      expect(clashes).toEqual([]);
      // And it is still on the screen, above the controls.
      const guide = boxes.find((b) => b.name.startsWith('guide-line'))!;
      expect(guide.y + guide.height).toBeLessThan(viewport.height * 0.6);
    } finally {
      await context.close();
    }
  });
}
