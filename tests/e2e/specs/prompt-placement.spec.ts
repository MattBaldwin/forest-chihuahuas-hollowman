import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #296: the interact prompt never covers what it names, on a phone held sideways (844×390 and
 * 667×375) and upright (390×844). The test spawn stands the player in front of a resource node
 * or the camp stash at the default camera pitch; then a stack dropped at the player's feet becomes
 * the target. The game reports where it draws the target (`__FCH_PROMPT_TARGET__`, its projected
 * bounds); the prompt's box must sit above that, clear of the crosshair and every touch button,
 * and stay on screen.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

type PromptWindow = {
  __FCH_PROMPT_TARGET__: () => Rect | null;
  __FCH_TAG_INPUT__: () => {
    layout: { ring: { x: number; y: number; rx?: number; ry?: number } | null };
    keepOff?: Rect | null;
    toRing?: boolean;
  } | null;
};

/** The prompt's box against the target's drawn bounds (with a few px of tolerance). */
async function expectPromptClear(page: Page, what: string): Promise<void> {
  const prompt = page.getByTestId('interact-prompt');
  const named = page.getByTestId('touch-use-name');
  await expect(prompt.or(named).first()).toBeVisible();
  // Let the placement settle a frame or two after the target changes.
  await page.waitForTimeout(300);
  // Standing still, the tag stays put: on every frame or on none (#296 round 10: a 2 px gap
  // between the measured and the drawn size lost and found it about twelve times a second).
  const shown = await page.evaluate(
    () =>
      new Promise<string>((done) => {
        let seq = '';
        const step = () => {
          seq += document.querySelector('[data-testid="interact-prompt"]') ? 'T' : '.';
          if (seq.length >= 60) done(seq);
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
  );
  note(`${what}: tag per frame ${shown}`);
  expect(/^(T+|\.+)$/.test(shown), `the tag holds steady by ${what}: ${shown}`).toBe(true);
  const target = await page.evaluate(() =>
    (window as unknown as PromptWindow).__FCH_PROMPT_TARGET__(),
  );
  expect(target, `${what} is drawn on screen`).not.toBeNull();
  // #296 round 4: with no clear spot close to the object there is no tag at all (never one far
  // off with a line across the screen); the Use button names it instead.
  if (!(await prompt.isVisible())) {
    note(`${what}: no tag, named on Use`);
    await expect(named).toBeVisible();
    return;
  }
  const box = await prompt.boundingBox();
  const reticle = await page.getByTestId('reticle').boundingBox();
  const viewport = page.viewportSize()!;
  expect(box, 'the prompt has a box').not.toBeNull();
  note(`${what}: target ${JSON.stringify(target)}, prompt ${JSON.stringify(box)}`);
  const t = target!;
  const p = { left: box!.x, top: box!.y, right: box!.x + box!.width, bottom: box!.y + box!.height };
  const apart = (a: Rect, b: Rect, slack: number) =>
    a.right <= b.left + slack ||
    b.right <= a.left + slack ||
    a.bottom <= b.top + slack ||
    b.bottom <= a.top + slack;
  // It clears the part of the thing it keeps off (#397 blind review of 6b8eaa8b, point 4: a
  // thing whose tag points into its ring keeps it off only what stands below the ring's line; a
  // pile's stick tips may lie under it). Measured against the whole drawn box too, for the notes.
  const keepOff = await page.evaluate(
    () => (window as unknown as PromptWindow).__FCH_TAG_INPUT__()?.keepOff ?? null,
  );
  note(
    `${what}: keep-off ${JSON.stringify(keepOff)}, whole box clear ${apart(p, t, 2)}, over it by ${Math.max(0, p.bottom - t.top).toFixed(1)} px`,
  );
  expect(keepOff, 'the keep-off box').not.toBeNull();
  expect(apart(p, keepOff!, 2), `the prompt clears ${what}`).toBe(true);
  // Tied to it (#296 rounds 3 and 4): 12 to 20 px above its drawn top, or, moved aside to stay
  // clear of the crosshair, the player or the controls, right beside or below it; always with
  // the short tail, never a long pointer.
  const path = page.getByTestId('interact-tag-shape').locator('path:not(.carved-shadow)');
  expect(await path.getAttribute('data-pointer')).toBe('TAIL');
  const kind = await path.getAttribute('data-kind');
  const ring = await page.evaluate(
    () => (window as unknown as PromptWindow).__FCH_TAG_INPUT__()?.layout.ring ?? null,
  );
  if (ring?.rx !== undefined && ring.ry !== undefined) {
    // #296 round 10: with the ring's whole size known, every spot is above the ring and the
    // object (never over the ring's front edge), 12 to 20 px over the higher of the two tops.
    // Where the player's body takes every spot above, beside the ring and level with it.
    const ringBox = {
      left: ring.x - ring.rx,
      top: ring.y - ring.ry,
      right: ring.x + ring.rx,
      bottom: ring.y + ring.ry,
    };
    expect(apart(p, ringBox, 0.5), `the tag is off ${what}'s ring`).toBe(true);
    const toRing = await page.evaluate(
      () => (window as unknown as PromptWindow).__FCH_TAG_INPUT__()?.toRing ?? false,
    );
    if (toRing && p.bottom <= ringBox.top + 0.5) {
      // #397 blind review of 6b8eaa8b, points 4 and 6: a thing lying flat, or no higher than its
      // ring's line, has its tag's tail tip end 8/3 to 10/3 px outside the ring's line: the tag's
      // bottom the tail's reach (6) and that over the line, or lower where it slid along the arc.
      note(`${what}: tag into the ring, ${(ringBox.top - p.bottom).toFixed(1)} px over its top`);
      expect(ringBox.top - p.bottom, `the tag's tip ends at ${what}'s ring`).toBeLessThanOrEqual(
        6 + 10 / 3 + 1,
      );
    } else if (p.bottom <= ringBox.top + 0.5) {
      const topOf = Math.min(t.top, ringBox.top - 6);
      expect(topOf - p.bottom, `the tag sits 12 to 20 px above ${what}`).toBeGreaterThanOrEqual(11);
      expect(topOf - p.bottom, `the tag sits 12 to 20 px above ${what}`).toBeLessThanOrEqual(21);
    } else {
      expect(kind, `level with ${what}'s ring, beside it`).toMatch(/^BESIDE_/);
      expect(p.top < ring.y && p.bottom > ring.y, `level with ${what}'s ring`).toBe(true);
      const gap = Math.max(ringBox.left - p.right, p.left - ringBox.right);
      expect(gap, `the tag sits right beside ${what}'s ring`).toBeLessThanOrEqual(10);
    }
  } else if (kind === 'ABOVE' || kind === 'SHIFTED') {
    expect(t.top - p.bottom, `the tag sits 12 to 20 px above ${what}`).toBeGreaterThanOrEqual(11);
    expect(t.top - p.bottom, `the tag sits 12 to 20 px above ${what}`).toBeLessThanOrEqual(21);
  } else {
    // #296 round 7: beside, the tail's tip touches the object's ring, which lies a little outside
    // the object, so the gap is measured to the ring where there is one.
    const left = ring?.rx !== undefined ? Math.min(t.left, ring.x - ring.rx) : t.left;
    const right = ring?.rx !== undefined ? Math.max(t.right, ring.x + ring.rx) : t.right;
    const gap = Math.max(left - p.right, p.left - right, p.top - t.bottom, t.top - p.bottom);
    expect(gap, `the tag sits right beside ${what} (or its ring)`).toBeLessThanOrEqual(10);
  }
  // Clear of the crosshair (its dot and a little room round it, either way).
  const cx = reticle!.x + reticle!.width / 2;
  const cy = reticle!.y + reticle!.height / 2;
  const aim = { left: cx - 12, top: cy - 12, right: cx + 12, bottom: cy + 12 };
  expect(apart(p, aim, 0), 'the tag clears the crosshair').toBe(true);
  // Clear of every touch button, Use included (it shows with the prompt).
  const buttons = await page.evaluate(() =>
    Array.from(document.querySelectorAll('[data-touch-button][data-visible="true"]'), (el) => {
      const r = el.getBoundingClientRect();
      return {
        id: (el as HTMLElement).dataset.touchButton,
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
      };
    }),
  );
  expect(buttons.length, 'touch buttons are on screen').toBeGreaterThan(0);
  for (const b of buttons) expect(apart(p, b, 1), `the prompt clears ${b.id}`).toBe(true);
  // And the stick's ring (round 4 review: a tag for something at the feet sat across it).
  const stick = await page.getByTestId('touch-stick').boundingBox();
  expect(stick, 'the stick is on screen').not.toBeNull();
  const stickRing = {
    left: stick!.x,
    top: stick!.y,
    right: stick!.x + stick!.width,
    bottom: stick!.y + stick!.height,
  };
  expect(apart(p, stickRing, 1), 'the prompt clears the stick').toBe(true);
  // On screen.
  expect(p.top).toBeGreaterThanOrEqual(0);
  expect(p.bottom).toBeLessThanOrEqual(viewport.height);
}

/** Start single player standing in front of a deadfall pile, its prompt up. */
async function standBesideDeadfall(page: Page): Promise<void> {
  await page.goto('/?kit=1&spawn=resource-node.deadfall-pile');
  await acceptContentWarning(page);
  await page.getByTestId('menu-single-player').tap();
  await expect(page.getByTestId('game-hud')).toBeVisible();
  await expect(page.getByTestId('interact-prompt')).toContainText('Deadfall', {
    timeout: 60_000,
  });
  note('beside a deadfall pile');
}

for (const viewport of [
  { width: 844, height: 390 },
  { width: 667, height: 375 },
  { width: 390, height: 844 },
]) {
  test.describe(`phone ${viewport.width}×${viewport.height}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 1 });

    // A node and a dropped item are two tests, each on its own load, so neither phone run has
    // to fit both in one test's time. The item is dropped on open ground by the camp, where the
    // steady-frames check runs at about twice the frame rate it has among the trees.
    test('the prompt clears a node (#296)', async ({ page }) => {
      page.on('pageerror', (error) => {
        throw new Error(`uncaught page error: ${error.message}`);
      });
      await standBesideDeadfall(page);
      await expectPromptClear(page, 'the node');
    });

    test('the prompt clears a dropped item (#296)', async ({ page }) => {
      page.on('pageerror', (error) => {
        throw new Error(`uncaught page error: ${error.message}`);
      });
      await page.goto('/?kit=1&spawn=clear');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('game-hud')).toBeVisible();
      await expect(page.getByTestId('loading-screen')).toBeHidden({ timeout: 60_000 });
      note('on open ground');
      // Drop a stack at the player's feet: it becomes what the prompt names.
      await page.getByTestId('open-inventory').tap();
      await expect(page.getByTestId('inventory')).toBeVisible();
      await page.getByTestId('inv-0').focus();
      await page.keyboard.press('x');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('inventory')).toHaveCount(0);
      // On touch the tag names the thing; the verb is on the amber Use button (#296 round 3).
      await expect(page.getByTestId('interact-prompt')).toHaveAttribute('aria-label', /^Pick up /);
      await expect(page.getByTestId('touch-interact')).toContainText('Pick up');
      note('an item dropped at the feet');
      await expectPromptClear(page, 'the dropped item');
    });

    test('the prompt clears the camp stash (#296, #38)', async ({ page }) => {
      page.on('pageerror', (error) => {
        throw new Error(`uncaught page error: ${error.message}`);
      });
      await page.goto('/?kit=1&spawn=stash');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('game-hud')).toBeVisible();
      // On its tag, or on Use when no spot close to it is clear (#296 round 4).
      await expect(
        page.getByTestId('interact-prompt').or(page.getByTestId('touch-use-name')).first(),
      ).toContainText('Camp stash', { timeout: 60_000 });
      note('beside the camp stash');
      await expectPromptClear(page, 'the camp stash');
    });
  });
}
