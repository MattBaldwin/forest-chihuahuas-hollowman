import { devices, expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { LONGEST_CONTENT_NAME, LONGEST_PLAYER_NAME } from '../support/longest-name';
import { acceptContentWarning } from '../support/players';

/**
 * #393 (the people lane's films, the supervisor): upright in a fight, the fire's name beside Use
 * ("Camp fire · 12 min left") lay across the player. The name beside Use keeps off the player's
 * drawn body, with the longest name a prompt can carry: the content's and a teammate's.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Handles {
  __FCH__: {
    tag: {
      pin: (s: null, onUse: boolean) => void;
      player: () => Box | null;
      pinPlayer: (b: Box | null) => void;
    };
    interaction: {
      getState(): { prompt: object | null };
      setState(p: object): void;
      subscribe(f: () => void): () => void;
    };
  };
  __heldName?: () => void;
}

/** Holds the prompt's name at `name` (synchronously: the scene sets its own prompt each change). */
async function holdName(page: Page, name: string): Promise<void> {
  await page.evaluate((n) => {
    const w = window as unknown as Handles;
    w.__heldName?.();
    const store = w.__FCH__.interaction;
    const hold = () => {
      const p = store.getState().prompt as { name?: string } | null;
      if (p?.name === n) return;
      // With no prompt of the scene's own, a stand-in (the camp stash's shape).
      const base = p ?? { target: { kind: 'STASH', id: 1 }, verb: 'Open' };
      store.setState({ prompt: { ...base, name: n } });
    };
    hold();
    w.__heldName = store.subscribe(hold);
  }, name);
}

/** The name beside Use as drawn now, the player's box, and any button it lies under. */
async function measure(page: Page) {
  return page.getByTestId('touch-use-name').evaluate((el) => {
    const r = el.getBoundingClientRect();
    const r0 = r;
    // How far the words reach past the box's inner edge, across and down: each line's rectangle
    // (a Range round the text) against the box inside its border. Not scrollWidth/Height, which
    // count the tail that points down from the name above Use (#397 follow-up 8) as overflow.
    const inner = (() => {
      const s = getComputedStyle(el);
      return {
        left: r0.left + parseFloat(s.borderLeftWidth),
        right: r0.right - parseFloat(s.borderRightWidth),
        top: r0.top + parseFloat(s.borderTopWidth),
        bottom: r0.bottom - parseFloat(s.borderBottomWidth),
      };
    })();
    const wordRects = (() => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return Array.from(range.getClientRects());
    })();
    const clippedX = Math.max(
      0,
      ...wordRects.map((q) => Math.max(inner.left - q.left, q.right - inner.right)),
    );
    const clippedY = Math.max(
      0,
      ...wordRects.map((q) => Math.max(inner.top - q.top, q.bottom - inner.bottom)),
    );
    const player = (window as unknown as Handles).__FCH__.tag.player();
    const under = Array.from(
      document.querySelectorAll<HTMLElement>('[data-touch-button][data-visible="true"]'),
    )
      .filter((b) => b.dataset.touchButton !== 'interact')
      .filter((b) => {
        const o = b.getBoundingClientRect();
        return o.left < r.right && r.left < o.right && o.top < r.bottom && r.top < o.bottom;
      })
      .map((b) => b.dataset.touchButton);
    // Room left inside the box beyond its widest line of words (#393: a box a third empty).
    const range = document.createRange();
    range.selectNodeContents(el);
    const lines = new Map<number, [number, number]>();
    for (const q of Array.from(range.getClientRects())) {
      const k = Math.round(q.top);
      const l = lines.get(k);
      lines.set(k, l ? [Math.min(l[0], q.left), Math.max(l[1], q.right)] : [q.left, q.right]);
    }
    const widest = Math.max(0, ...Array.from(lines.values(), ([a, b]) => b - a));
    const pad =
      parseFloat(getComputedStyle(el).paddingLeft) + parseFloat(getComputedStyle(el).paddingRight);
    return {
      spare: r.width - widest - pad,
      box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
      player,
      place: el.dataset.place ?? null,
      fit: el.dataset.fit ?? null,
      set: { width: el.style.width, maxWidth: el.style.maxWidth },
      clippedX,
      clippedY,
      under,
      width: innerWidth,
    };
  });
}

test('upright, the longest names beside Use keep off the player (#393)', async ({ browser }) => {
  test.setTimeout(180_000);
  const { defaultBrowserType: _b, ...dev } = devices['iPhone 13'];
  const context = await browser.newContext({ ...dev });
  const page = await context.newPage();
  try {
    await page.goto('/?kit=1');
    await acceptContentWarning(page);
    await page.getByTestId('menu-single-player').tap();
    await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(() => (window as unknown as Handles).__FCH__.tag.pin(null, true));
    const beside = page.getByTestId('touch-use-name');
    const use = (await page.getByTestId('touch-interact').boundingBox())!;
    // The player as the scene draws them; then held level with Use where a fight camera puts
    // them (the film: across the name), and nearer still, where only above Use is clear.
    const stands: (Box | null)[] = [
      null,
      { left: 120, top: use.y - 260, right: 196, bottom: use.y + use.height + 20 },
      { left: 150, top: use.y - 260, right: 240, bottom: use.y + use.height + 20 },
    ];
    let narrowed = false;
    let hidden = false;
    for (const stand of stands) {
      await page.evaluate((b) => (window as unknown as Handles).__FCH__.tag.pinPlayer(b), stand);
      // The longest names, and two short ones that once broke in two in a box a third empty.
      for (const name of [LONGEST_CONTENT_NAME, LONGEST_PLAYER_NAME, 'Loose stones', 'Camp fire']) {
        await holdName(page, name);
        await expect(beside).toHaveText(name, { timeout: 10_000 });
        await page.waitForTimeout(300);
        const seen = await measure(page);
        note(`${stand ? JSON.stringify(stand) : 'scene'} "${name}": ${JSON.stringify(seen)}`);
        if (seen.place === 'none') {
          // No clear place beside or above Use: not drawn at all (the in-world tag names it).
          await expect(beside).toBeHidden();
          // Not drawn, so nothing has to keep clear of it.
          await expect(beside).not.toHaveAttribute('data-keep-clear');
          hidden = true;
          continue;
        }
        await expect(beside).toBeVisible();
        // Drawn, the edge markers and tags keep clear of it, as of a HUD card.
        await expect(beside).toHaveAttribute('data-keep-clear', '');
        expect(seen.player, 'the player is drawn').not.toBeNull();
        const p = seen.player!;
        const b = seen.box;
        expect(b.right - b.left, 'drawn').toBeGreaterThan(20);
        const overlaps =
          b.left < p.right && p.left < b.right && b.top < p.bottom && p.top < b.bottom;
        expect(overlaps, `"${name}" off the player`).toBe(false);
        expect(seen.clippedX, 'nothing cut across').toBeLessThanOrEqual(1);
        expect(seen.clippedY, 'nothing cut down').toBeLessThanOrEqual(1);
        expect(seen.under, 'under no other button').toEqual([]);
        expect(seen.spare, 'the box hugs its words').toBeLessThanOrEqual(6);
        expect(b.left, 'on screen').toBeGreaterThanOrEqual(0);
        expect(b.right, 'on screen').toBeLessThanOrEqual(seen.width);
        if (stand && seen.place === 'beside' && b.right - b.left < 150) narrowed = true;
      }
    }
    expect(narrowed, 'a near player narrows the name (it wraps)').toBe(true);
    expect(hidden, 'a player right by Use, with no clear place left: no name drawn').toBe(true);
  } finally {
    await page
      .evaluate(() => (window as unknown as Handles).__FCH__.tag.pinPlayer(null))
      .catch(() => {});
    await context.close();
  }
});
